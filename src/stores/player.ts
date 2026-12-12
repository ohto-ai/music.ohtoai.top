import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { api } from '../api'
import type { PlayMode, Song } from '../types'
import { usePrefsStore } from './prefs'
import { useToastStore } from './toast'

const PERSIST_KEY = 'ohtoai-music-player-v1'

interface PersistedPlayer {
  queueIds: string[]
  currentIndex: number
  time: number
  volume: number
  muted: boolean
  mode: PlayMode
}

const PLAY_MODES: PlayMode[] = ['sequential', 'repeat-all', 'repeat-one', 'shuffle']
const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  sequential: '顺序播放',
  'repeat-all': '列表循环',
  'repeat-one': '单曲循环',
  shuffle: '随机播放',
}

function normalizeMode(value: unknown, legacyShuffle?: unknown, legacyRepeat?: unknown): PlayMode {
  if (PLAY_MODES.includes(value as PlayMode)) return value as PlayMode
  if (legacyShuffle) return 'shuffle'
  if (legacyRepeat === 'one') return 'repeat-one'
  if (legacyRepeat === 'all') return 'repeat-all'
  return 'sequential'
}

let audio: HTMLAudioElement | null = null
let loadToken = 0
let pendingSeekMs: number | null = null
let lastSaveAt = 0
let mediaSessionBound = false
let currentProxySrc: string | null = null

// 音频律动分析：低频频段能量 → CSS 变量 --beat-level
const BEAT_VAR = '--beat-level'
const BEAT_CLASS = 'beat-live'

let audioCtx: AudioContext | null = null
let analyser: AnalyserNode | null = null
let beatGain: GainNode | null = null
let beatBins: Uint8Array<ArrayBuffer> | null = null
let beatFrame = 0
let beatLevel = 0
let beatPeak = 0.12
let beatPaintedAt = 0
let visibilityBound = false

function readPersisted(): PersistedPlayer | null {
  try {
    const raw = localStorage.getItem(PERSIST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return {
      queueIds: Array.isArray(parsed.queueIds) ? parsed.queueIds.filter((x: unknown) => typeof x === 'string') : [],
      currentIndex: Number(parsed.currentIndex) || 0,
      time: Number(parsed.time) || 0,
      volume: typeof parsed.volume === 'number' ? Math.min(1, Math.max(0, parsed.volume)) : 0.8,
      muted: Boolean(parsed.muted),
      mode: normalizeMode(parsed.mode, parsed.shuffle, parsed.repeat),
    }
  } catch {
    return null
  }
}

export const usePlayerStore = defineStore('player', () => {
  const prefs = usePrefsStore()
  const toast = useToastStore()

  const queue = ref<Song[]>([])
  const currentIndex = ref(-1)
  const isPlaying = ref(false)
  const currentTime = ref(0)
  const duration = ref(0)
  const volume = ref(0.8)
  const muted = ref(false)
  const mode = ref<PlayMode>('sequential')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const usingProxy = ref(false)

  let shuffleHistory: number[] = []

  const currentSong = computed<Song | null>(() => queue.value[currentIndex.value] ?? null)
  const modeLabel = computed(() => PLAY_MODE_LABELS[mode.value])

  function saveState() {
    try {
      localStorage.setItem(
        PERSIST_KEY,
        JSON.stringify({
          queueIds: queue.value.map((song) => song.id),
          currentIndex: currentIndex.value,
          time: currentTime.value,
          volume: volume.value,
          muted: muted.value,
          mode: mode.value,
        } satisfies PersistedPlayer),
      )
    } catch {
      // ignore
    }
  }

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return
    const song = currentSong.value
    if (!song) {
      navigator.mediaSession.metadata = null
      return
    }
    const artwork = song.coverUrl
      ? [
          {
            src: new URL(song.coverUrl, location.href).href,
            sizes: '512x512',
            type: 'image/jpeg',
          },
        ]
      : []
    if (typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: song.title,
        artist: song.artist || '未知歌手',
        album: song.album || '',
        artwork,
      })
    }
    navigator.mediaSession.playbackState = isPlaying.value ? 'playing' : 'paused'
  }

  function bindMediaSession() {
    if (mediaSessionBound || !('mediaSession' in navigator)) return
    mediaSessionBound = true
    try {
      navigator.mediaSession.setActionHandler('play', () => toggle())
      navigator.mediaSession.setActionHandler('pause', () => toggle())
      navigator.mediaSession.setActionHandler('previoustrack', () => prev())
      navigator.mediaSession.setActionHandler('nexttrack', () => next())
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        seek(currentTime.value - (details.seekOffset || 10))
      })
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        seek(currentTime.value + (details.seekOffset || 10))
      })
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime != null) seek(details.seekTime)
      })
    } catch {
      // 某些浏览器不支持全部 action
    }
  }

  /**
   * 在用户手势里尽量把 AudioContext 解锁为 running。
   * 分析器只在 running 时接入，避免挂起的上下文把声音吞掉。
   */
  function unlockBeatContext() {
    if (typeof window === 'undefined') return
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      try {
        audioCtx = new Ctor()
      } catch {
        audioCtx = null
        return
      }
    }
    if (!visibilityBound) {
      visibilityBound = true
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && audioCtx && isPlaying.value) {
          void audioCtx.resume().catch(() => undefined)
        }
      })
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume().catch(() => undefined)
    }
  }

  function attachBeatAnalyser(): boolean {
    if (analyser) return true
    if (!audioCtx || audioCtx.state !== 'running' || !audio) return false
    let source: MediaElementAudioSourceNode | null = null
    let connected = false
    try {
      source = audioCtx.createMediaElementSource(audio)
      const node = audioCtx.createAnalyser()
      node.fftSize = 1024
      node.smoothingTimeConstant = 0.5
      const gain = audioCtx.createGain()
      gain.gain.value = muted.value ? 0 : volume.value
      source.connect(node)
      node.connect(gain)
      gain.connect(audioCtx.destination)
      connected = true
      analyser = node
      beatGain = gain
      beatBins = new Uint8Array(node.frequencyBinCount)
      // 接入图之后元素自身的 volume/muted 不再可靠，统一交给 GainNode
      audio.volume = 1
      audio.muted = false
      document.documentElement.classList.add(BEAT_CLASS)
      return true
    } catch {
      // 音源节点已接管输出，接不上分析链时直接连到输出，避免静音
      if (source && !connected) {
        try {
          source.connect(audioCtx.destination)
        } catch {
          // ignore
        }
      }
      return false
    }
  }

  function syncOutputGain() {
    if (!beatGain || !audioCtx) return false
    beatGain.gain.setTargetAtTime(
      muted.value ? 0 : volume.value,
      audioCtx.currentTime,
      0.02,
    )
    return true
  }

  function startBeatLoop() {
    if (typeof window === 'undefined') return
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    if (!attachBeatAnalyser()) {
      if (audioCtx && audioCtx.state === 'suspended') {
        void audioCtx
          .resume()
          .then(() => {
            if (isPlaying.value && !beatFrame && attachBeatAnalyser()) {
              beatFrame = requestAnimationFrame(beatTick)
            }
          })
          .catch(() => undefined)
      }
      return
    }
    if (!beatFrame) beatFrame = requestAnimationFrame(beatTick)
  }

  function beatTick(now: number) {
    beatFrame = 0
    if (!analyser || !beatBins) return

    analyser.getByteFrequencyData(beatBins)
    const binHz = (audioCtx?.sampleRate || 48000) / analyser.fftSize
    const from = Math.max(1, Math.round(36 / binHz))
    const to = Math.min(beatBins.length, Math.max(from + 2, Math.round(220 / binHz)))
    let sum = 0
    for (let i = from; i < to; i += 1) sum += beatBins[i]

    // 自动增益：用缓慢衰减的峰值归一化，让安静的歌也有起伏
    const raw = sum / (Math.max(1, to - from) * 255)
    beatPeak = Math.max(0.08, raw, beatPeak * 0.996)
    const target = Math.min(1, raw / beatPeak)
    beatLevel += (target - beatLevel) * (target > beatLevel ? 0.7 : 0.12)

    if (now - beatPaintedAt > 32) {
      beatPaintedAt = now
      document.documentElement.style.setProperty(BEAT_VAR, beatLevel.toFixed(3))
    }

    if (isPlaying.value || beatLevel > 0.01) {
      beatFrame = requestAnimationFrame(beatTick)
    } else {
      beatLevel = 0
      beatPeak = 0.12
      document.documentElement.style.setProperty(BEAT_VAR, '0')
    }
  }

  function ensureAudio(): HTMLAudioElement {
    if (audio) return audio
    audio = new Audio()
    // 跨域音源需要 CORS 模式才能被 Web Audio 分析（R2 已配置 CORS）
    audio.crossOrigin = 'anonymous'
    audio.preload = 'metadata'
    audio.volume = volume.value
    audio.muted = muted.value

    audio.addEventListener('timeupdate', () => {
      if (!audio) return
      currentTime.value = Number.isFinite(audio.currentTime) ? audio.currentTime : 0
      if (Date.now() - lastSaveAt > 5000) {
        lastSaveAt = Date.now()
        saveState()
      }
    })
    audio.addEventListener('loadedmetadata', () => {
      if (!audio) return
      const actual = audio.duration
      duration.value =
        Number.isFinite(actual) && actual > 0
          ? actual
          : (currentSong.value?.durationMs || 0) / 1000
      if (pendingSeekMs != null) {
        try {
          audio.currentTime = Math.min(pendingSeekMs / 1000, duration.value || pendingSeekMs / 1000)
        } catch {
          // ignore
        }
        pendingSeekMs = null
      }
    })
    audio.addEventListener('durationchange', () => {
      if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
        duration.value = audio.duration
      }
    })
    audio.addEventListener('play', () => {
      isPlaying.value = true
      loading.value = false
      error.value = null
      updateMediaSession()
      if (currentSong.value) prefs.addRecent(currentSong.value.id)
    })
    audio.addEventListener('pause', () => {
      isPlaying.value = false
      updateMediaSession()
      saveState()
    })
    audio.addEventListener('playing', () => {
      loading.value = false
      startBeatLoop()
    })
    audio.addEventListener('waiting', () => {
      loading.value = true
    })
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onAudioError)

    bindMediaSession()
    window.addEventListener('beforeunload', saveState)
    return audio
  }

  async function loadCurrent(autoplay = true, seekSeconds?: number) {
    const song = currentSong.value
    if (!song) return
    unlockBeatContext()
    const token = ++loadToken
    loading.value = true
    error.value = null
    usingProxy.value = false
    currentProxySrc = null

    try {
      let src = song.audioUrl
      let proxySrc: string | null = null

      if (song.id.startsWith('ext:') && song.audioUrl) {
        // 访客探索页的外部歌曲：audioUrl 是解析接口（json=1）
        const response = await fetch(song.audioUrl, { credentials: 'include' })
        if (!response.ok) {
          let data: any = null
          try {
            data = await response.json()
          } catch {
            data = null
          }
          throw new Error(data?.error || `播放失败（${response.status}）`)
        }
        const data = (await response.json()) as { url?: string }
        if (token !== loadToken) return
        let proxyUrl: string | null = null
        if (song.audioUrl.includes('json=1')) {
          const url = new URL(song.audioUrl, location.href)
          url.searchParams.delete('json')
          url.searchParams.set('proxy', '1')
          proxyUrl = url.toString()
        }
        if (song.source === 'kugou') {
          // 酷狗 CDN 在部分网络/地区会拒绝浏览器直连，优先走 Worker 代理
          src = proxyUrl || ''
          proxySrc = null
          usingProxy.value = true
        } else {
          src = data.url || ''
          proxySrc = proxyUrl
        }
      } else if (song.source !== 'r2') {
        const resolved = await api.streamResolve(song.id)
        if (token !== loadToken) return
        const proxyUrl = `/api/stream/${encodeURIComponent(song.id)}?proxy=1`
        if (song.source === 'kugou') {
          src = proxyUrl
          proxySrc = null
          usingProxy.value = true
        } else {
          src = resolved.url
          proxySrc = proxyUrl
        }
      }
      if (!src) throw new Error('这首歌还没有可播放的音频')
      currentProxySrc = proxySrc

      const el = ensureAudio()
      delete el.dataset.proxy
      el.dataset.songId = song.id
      el.src = src
      if (beatGain) {
        el.volume = 1
        el.muted = false
      } else {
        el.volume = volume.value
        el.muted = muted.value
      }
      duration.value = song.durationMs ? song.durationMs / 1000 : 0
      pendingSeekMs =
        seekSeconds != null ? Math.max(0, seekSeconds) * 1000 : null
      el.load()
      currentTime.value = seekSeconds != null ? seekSeconds : 0
      updateMediaSession()
      if (autoplay) {
        try {
          await el.play()
        } catch (playError) {
          loading.value = false
          if (playError instanceof DOMException && playError.name === 'NotAllowedError') {
            error.value = '浏览器阻止了自动播放，请点击播放'
          } else if (proxySrc && !usingProxy.value) {
            // 直连失败（CDN/热链/编码问题）时自动切到 Worker 代理
            usingProxy.value = true
            const message = playError instanceof Error ? playError.message : String(playError)
            if (/supported sources|NotSupported/i.test(message)) {
              el.src = proxySrc
              el.dataset.proxy = '1'
              pendingSeekMs = Math.max(0, currentTime.value) * 1000
              el.load()
              try {
                await el.play()
              } catch (retryError) {
                error.value = friendlyPlaybackError(
                  retryError instanceof Error ? retryError.message : String(retryError),
                  song.source,
                )
                toast.push(error.value, 'error')
              }
            } else {
              error.value = friendlyPlaybackError(message, song.source)
              toast.push(error.value, 'error')
            }
          } else {
            error.value = friendlyPlaybackError(
              playError instanceof Error ? playError.message : String(playError),
              song.source,
            )
            toast.push(error.value, 'error')
          }
        }
      }
    } catch (err) {
      if (token !== loadToken) return
      loading.value = false
      isPlaying.value = false
      currentTime.value = 0
      duration.value = (song.durationMs || 0) / 1000
      error.value = err instanceof Error ? err.message : String(err)
      // 解析失败时停掉上一首，避免界面显示新歌但旧音频还在响
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      currentProxySrc = null
      toast.push(error.value, 'error')
    }
  }

  function onEnded() {
    next(true)
  }

  function onAudioError() {
    const song = currentSong.value
    if (!song) return
    loading.value = false
    if (currentProxySrc && !usingProxy.value) {
      usingProxy.value = true
      const el = ensureAudio()
      const resumeAt = currentTime.value
      el.src = currentProxySrc
      el.dataset.proxy = '1'
      pendingSeekMs = resumeAt * 1000
      el.load()
      el.play().catch(() => {
        error.value = '播放失败，音源可能受限'
        toast.push(error.value, 'error')
      })
      return
    }
    isPlaying.value = false
    error.value = friendlyPlaybackError(audio?.error?.message || '', song.source)
    toast.push(error.value, 'error')
  }

  function friendlyPlaybackError(message: string, source: Song['source']): string {
    if (/supported sources|NotSupported|no supported source/i.test(message)) {
      return source === 'kugou'
        ? '酷狗音源暂时无法播放，请重新登录酷狗或换一首'
        : source === 'netease'
          ? '网易云音源暂时无法播放，请换一首或登录会员账号'
          : '音源暂时不可用，请换一首'
    }
    return message || '播放失败，可能是音源限制或网络问题'
  }

  function playSongs(songs: Song[], startIndex = 0) {
    if (!songs.length) return
    queue.value = [...songs]
    currentIndex.value = Math.max(0, Math.min(startIndex, songs.length - 1))
    shuffleHistory = []
    void loadCurrent(true)
  }

  function playSong(song: Song) {
    if (currentSong.value?.id === song.id) {
      toggle()
      return
    }
    queue.value = [song]
    currentIndex.value = 0
    shuffleHistory = []
    void loadCurrent(true)
  }

  function jumpTo(index: number) {
    if (index < 0 || index >= queue.value.length) return
    if (index === currentIndex.value) {
      toggle()
      return
    }
    if (mode.value === 'shuffle') shuffleHistory.push(currentIndex.value)
    currentIndex.value = index
    void loadCurrent(true)
  }

  function toggle() {
    const song = currentSong.value
    if (!song) return
    unlockBeatContext()
    const el = ensureAudio()
    if (isPlaying.value) {
      el.pause()
      return
    }
    if (!el.src || el.dataset.songId !== song.id) {
      void loadCurrent(true, currentTime.value)
    } else {
      el.play().catch((err) => {
        error.value = err instanceof Error ? err.message : '播放失败'
        toast.push(error.value, 'error')
      })
    }
  }

  function next(auto = false) {
    if (!queue.value.length) return

    // 单曲循环：自动播完才重播；手动点下一首仍然前进
    if (mode.value === 'repeat-one' && auto) {
      const el = ensureAudio()
      el.currentTime = 0
      el.play().catch(() => undefined)
      return
    }

    if (mode.value === 'shuffle') {
      if (queue.value.length > 1) {
        let target = currentIndex.value
        while (target === currentIndex.value) {
          target = Math.floor(Math.random() * queue.value.length)
        }
        shuffleHistory.push(currentIndex.value)
        currentIndex.value = target
        void loadCurrent(true)
        return
      }
      // 只有一首歌时，手动下一首重播；自动播完则停止
      if (auto) {
        isPlaying.value = false
        return
      }
      void loadCurrent(true)
      return
    }

    if (currentIndex.value + 1 < queue.value.length) {
      currentIndex.value += 1
      void loadCurrent(true)
      return
    }

    // 列表循环 / 单曲循环手动下一首：回到开头
    if (mode.value === 'repeat-all' || mode.value === 'repeat-one') {
      currentIndex.value = 0
      void loadCurrent(true)
      return
    }

    // 顺序播放到底：自动结束或手动停止
    if (auto) {
      isPlaying.value = false
    } else {
      ensureAudio().pause()
      isPlaying.value = false
    }
  }

  function prev() {
    if (!queue.value.length) return
    const el = ensureAudio()
    if (el.currentTime > 3) {
      el.currentTime = 0
      currentTime.value = 0
      return
    }

    if (mode.value === 'shuffle' && shuffleHistory.length) {
      const target = shuffleHistory.pop()!
      currentIndex.value = Math.max(0, Math.min(target, queue.value.length - 1))
      void loadCurrent(true)
      return
    }

    if (currentIndex.value > 0) {
      currentIndex.value -= 1
      void loadCurrent(true)
      return
    }

    // 顺序播放：第一首再按上一首只回到开头；循环模式则跳到最后一首
    if (mode.value === 'sequential') {
      el.currentTime = 0
      currentTime.value = 0
      return
    }
    currentIndex.value = queue.value.length - 1
    void loadCurrent(true)
  }

  function seek(seconds: number) {
    const max = duration.value || (currentSong.value?.durationMs || 0) / 1000
    const target = Math.max(0, max > 0 ? Math.min(seconds, max) : seconds)
    currentTime.value = target
    if (audio) {
      try {
        audio.currentTime = target
      } catch {
        // ignore
      }
    }
    saveState()
  }

  function setVolume(value: number) {
    volume.value = Math.max(0, Math.min(1, value))
    if (volume.value > 0) muted.value = false
    if (!syncOutputGain() && audio) audio.volume = volume.value
    saveState()
  }

  function toggleMute() {
    muted.value = !muted.value
    if (!syncOutputGain() && audio) audio.muted = muted.value
    saveState()
  }

  function cyclePlayMode() {
    const index = PLAY_MODES.indexOf(mode.value)
    mode.value = PLAY_MODES[(index + 1) % PLAY_MODES.length]
    if (mode.value !== 'shuffle') shuffleHistory = []
    saveState()
    toast.push(`播放模式：${PLAY_MODE_LABELS[mode.value]}`, 'info', 1600)
  }

  function addToQueue(song: Song) {
    queue.value = [...queue.value, song]
    if (currentIndex.value < 0) currentIndex.value = 0
    toast.push(`已加入队列：${song.title}`, 'success', 2000)
  }

  function playNextSong(song: Song) {
    const insertAt = currentIndex.value + 1
    const nextQueue = [...queue.value]
    nextQueue.splice(insertAt, 0, song)
    queue.value = nextQueue
    if (currentIndex.value < 0) currentIndex.value = 0
    toast.push(`下一首播放：${song.title}`, 'success', 2000)
  }

  function removeFromQueue(index: number) {
    if (index < 0 || index >= queue.value.length) return
    const removingCurrent = index === currentIndex.value
    queue.value = queue.value.filter((_, i) => i !== index)
    if (removingCurrent) {
      currentIndex.value = Math.min(index, queue.value.length - 1)
      if (queue.value.length) void loadCurrent(true)
      else stop()
    } else if (index < currentIndex.value) {
      currentIndex.value -= 1
    }
  }

  function clearQueue() {
    stop()
  }

  function stop() {
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    }
    currentProxySrc = null
    queue.value = []
    currentIndex.value = -1
    currentTime.value = 0
    duration.value = 0
    isPlaying.value = false
    loading.value = false
    error.value = null
    saveState()
  }

  function restore(songMap: Map<string, Song>) {
    const saved = readPersisted()
    if (!saved) return
    volume.value = saved.volume
    muted.value = saved.muted
    mode.value = saved.mode
    if (audio) {
      if (!syncOutputGain()) {
        audio.volume = volume.value
        audio.muted = muted.value
      }
    }
    if (!saved.queueIds.length) return
    const songs = saved.queueIds.map((id) => songMap.get(id)).filter((song): song is Song => Boolean(song))
    if (!songs.length) return
    queue.value = songs
    currentIndex.value = Math.max(0, Math.min(saved.currentIndex, songs.length - 1))
    currentTime.value = Math.max(0, saved.time || 0)
    duration.value = (currentSong.value?.durationMs || 0) / 1000
    updateMediaSession()
  }

  // 队列/设置变化时落盘
  watch(
    [
      () => queue.value.map((song) => song.id).join(','),
      currentIndex,
      volume,
      muted,
      mode,
    ],
    saveState,
  )

  return {
    queue,
    currentIndex,
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    mode,
    modeLabel,
    loading,
    error,
    usingProxy,
    playSongs,
    playSong,
    jumpTo,
    toggle,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    cyclePlayMode,
    addToQueue,
    playNextSong,
    removeFromQueue,
    clearQueue,
    stop,
    restore,
  }
})