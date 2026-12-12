<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ChevronDown,
  Heart,
  ListMusic,
  ListOrdered,
  Loader2,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import LyricsView from '../components/LyricsView.vue'
import QueuePanel from '../components/QueuePanel.vue'
import { api } from '../api'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { usePrefsStore } from '../stores/prefs'
import { extractCoverColor } from '../utils/color'
import { formatTime, formatTimeFromMs, sourceLabel } from '../utils/format'

const router = useRouter()
const player = usePlayerStore()
const prefs = usePrefsStore()
const library = useLibraryStore()

const lrc = ref('')
const translation = ref('')
const lyricsLoading = ref(false)
const queueOpen = ref(false)
const coverColor = ref<string | null>(null)
const dragging = ref(false)
const dragValue = ref(0)
let lyricsToken = 0

const song = computed(() => player.currentSong)
const maxDuration = computed(() => player.duration || (song.value?.durationMs || 0) / 1000)
const displayTime = computed(() => (dragging.value ? dragValue.value : player.currentTime))
const artist = computed(() =>
  song.value ? library.artists.find((item) => item.name === song.value?.artist) : undefined,
)

watch(
  () => song.value?.id,
  async (id) => {
    const token = ++lyricsToken
    lrc.value = ''
    translation.value = ''
    coverColor.value = null
    if (!id) return
    lyricsLoading.value = true
    try {
      const current = song.value
      const result =
        current && current.id.startsWith('ext:')
          ? await api.explore.lyrics({
              source: current.source === 'kugou' ? 'kugou' : 'netease',
              id: current.sourceId || '',
              title: current.title,
              artist: current.artist,
              album: current.album,
            })
          : await api.lyrics(id)
      if (token === lyricsToken) {
        lrc.value = result.lrc || ''
        translation.value = result.translation || ''
      }
    } catch {
      // 没有歌词时保持空状态
    } finally {
      if (token === lyricsToken) lyricsLoading.value = false
    }
    if (song.value?.coverUrl) {
      const color = await extractCoverColor(song.value.coverUrl)
      if (token === lyricsToken) coverColor.value = color
    }
  },
  { immediate: true },
)

function close() {
  if (window.history.length > 1) router.back()
  else router.push('/')
}

function onSeekInput(event: Event) {
  dragging.value = true
  dragValue.value = Number((event.target as HTMLInputElement).value)
}
function onSeekChange() {
  player.seek(dragValue.value)
  dragging.value = false
}
function seekMs(ms: number) {
  player.seek(ms / 1000)
}
</script>

<template>
  <div class="now-screen" :style="{ '--np-color': coverColor || 'var(--accent)' }">
    <div class="now-bg">
      <div class="now-bg-color"></div>
      <img v-if="song?.coverUrl" class="now-bg-img" :src="song.coverUrl" alt="" />
    </div>

    <div class="now-top">
      <button class="icon-btn" type="button" title="收起" @click="close">
        <ChevronDown :size="20" />
      </button>
      <div class="now-top-title">Now Playing</div>
      <button
        class="icon-btn"
        :class="{ active: queueOpen }"
        type="button"
        title="播放队列"
        @click="queueOpen = !queueOpen"
      >
        <ListMusic :size="18" />
      </button>
    </div>

    <template v-if="song">
      <div class="now-content">
        <div class="now-left">
          <div class="now-cover">
            <CoverImage :src="song.coverUrl" :alt="song.title" :icon-size="56" radius="22px" />
          </div>
          <div class="now-meta">
            <h1 class="now-title">{{ song.title }}</h1>
            <div class="now-artist">
              <RouterLink v-if="artist" :to="`/artists/${artist.id}`">{{ song.artist }}</RouterLink>
              <span v-else>{{ song.artist }}</span>
            </div>
            <div class="now-meta-row">
              <span class="badge badge-source" :class="song.source === 'r2' ? 'local' : song.source">
                {{ sourceLabel(song.source) }}
              </span>
              <RouterLink
                v-if="song.album && !song.id.startsWith('ext:')"
                :to="`/albums/${song.albumId}`"
                class="dim"
                style="font-size: 12px"
              >
                {{ song.album }}
              </RouterLink>
              <span v-else-if="song.album" class="dim" style="font-size: 12px">
                {{ song.album }}
              </span>
              <span class="dim" style="font-size: 11px">{{ formatTimeFromMs(song.durationMs) }}</span>
              <button
                class="icon-btn"
                :class="{ active: prefs.isFavorite(song.id) }"
                type="button"
                title="收藏"
                style="margin-left: auto"
                @click="prefs.toggleFavorite(song.id, song)"
              >
                <Heart :size="17" :fill="prefs.isFavorite(song.id) ? 'currentColor' : 'none'" />
              </button>
            </div>
          </div>

          <div class="now-controls">
            <div class="player-progress">
              <span class="player-time">{{ formatTime(displayTime) }}</span>
              <input
                class="range"
                type="range"
                min="0"
                :max="maxDuration || 0"
                step="0.1"
                :value="displayTime"
                aria-label="播放进度"
                @input="onSeekInput"
                @change="onSeekChange"
              />
              <span class="player-time">{{ formatTime(maxDuration) }}</span>
            </div>
            <div class="now-buttons">
              <button
                class="icon-btn"
                :class="{ active: player.mode !== 'sequential' }"
                type="button"
                :title="`播放模式：${player.modeLabel}（点击切换）`"
                :aria-label="`播放模式：${player.modeLabel}`"
                @click="player.cyclePlayMode()"
              >
                <ListOrdered v-if="player.mode === 'sequential'" :size="17" />
                <Repeat v-else-if="player.mode === 'repeat-all'" :size="17" />
                <Repeat1 v-else-if="player.mode === 'repeat-one'" :size="17" />
                <Shuffle v-else :size="17" />
              </button>
              <button class="icon-btn" type="button" title="上一首" @click="player.prev()">
                <SkipBack :size="19" fill="currentColor" />
              </button>
              <button class="now-play" type="button" title="播放/暂停" @click="player.toggle()">
                <Loader2 v-if="player.loading" :size="22" class="spin" />
                <Pause v-else-if="player.isPlaying" :size="22" fill="currentColor" />
                <Play v-else :size="22" fill="currentColor" style="margin-left: 3px" />
              </button>
              <button class="icon-btn" type="button" title="下一首" @click="player.next()">
                <SkipForward :size="19" fill="currentColor" />
              </button>
              <button class="icon-btn" type="button" title="静音" @click="player.toggleMute()">
                <VolumeX v-if="player.muted || player.volume === 0" :size="17" />
                <Volume2 v-else :size="17" />
              </button>
              <input
                class="range"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="player.muted ? 0 : player.volume"
                style="width: 90px"
                aria-label="音量"
                @input="player.setVolume(Number(($event.target as HTMLInputElement).value))"
              />
            </div>
          </div>
        </div>

        <div class="now-right">
          <LyricsView
            :lrc="lrc"
            :translation="translation"
            :current-time-ms="player.currentTime * 1000"
            :loading="lyricsLoading"
            @seek="seekMs"
          />
        </div>
      </div>
    </template>

    <div v-else class="empty" style="flex: 1; display: grid; place-items: center">
      <div>
        <div class="empty-icon"><MicVocal :size="26" /></div>
        <div class="empty-title">还没有正在播放的歌曲</div>
        <div class="empty-desc">从曲库里挑一首开始吧。</div>
        <button class="btn btn-primary" type="button" style="margin-top: 16px" @click="router.push('/')">
          回到首页
        </button>
      </div>
    </div>

    <QueuePanel v-if="queueOpen" @close="queueOpen = false" />
  </div>
</template>

<style scoped>
.spin {
  animation: spin 0.9s linear infinite;
}
</style>