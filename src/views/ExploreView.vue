<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import {
  Compass,
  LogIn,
  LogOut,
  Play,
  Search,
  Shuffle,
} from '@lucide/vue'
import ProviderLoginModal from '../components/ProviderLoginModal.vue'
import SongList from '../components/SongList.vue'
import { api } from '../api'
import type { ImportItem, Song, SourceAccountStatus } from '../types'
import { usePlayerStore } from '../stores/player'
import { useToastStore } from '../stores/toast'

type Source = 'netease' | 'kugou'

interface AuthStatuses {
  netease: SourceAccountStatus
  kugou: SourceAccountStatus
}

const player = usePlayerStore()
const toast = useToastStore()

const source = ref<Source>('netease')
const query = ref('')
const searching = ref(false)
const results = ref<ImportItem[]>([])
const error = ref('')
const freeOnly = ref(false)

const providerStatus = ref<AuthStatuses | null>(null)
const authLoading = ref(false)
const loginOpen = ref(false)
const loginSource = ref<Source>('netease')

const neteaseStatus = computed(() => providerStatus.value?.netease ?? null)
const kugouStatus = computed(() => providerStatus.value?.kugou ?? null)
const currentStatus = computed(() =>
  source.value === 'netease' ? neteaseStatus.value : kugouStatus.value,
)

const resultSongs = computed<Song[]>(() => results.value.map(toSong))
const visibleResultSongs = computed(() =>
  freeOnly.value ? resultSongs.value.filter((song) => !song.requiresLogin) : resultSongs.value,
)
const freeResultCount = computed(
  () => resultSongs.value.filter((song) => !song.requiresLogin).length,
)

function toSong(item: ImportItem): Song {
  const now = Date.now()
  const extra = (item.extra || {}) as Record<string, unknown>
  const fee = Number(extra.fee ?? 0)
  const requiresLogin = item.source === 'netease' && fee === 1
  let audioUrl = ''
  if (item.source === 'netease') {
    const params = new URLSearchParams({
      source: 'netease',
      id: item.sourceId,
      json: '1',
    })
    audioUrl = `/api/explore/stream?${params.toString()}`
  } else {
    const params = new URLSearchParams({
      source: 'kugou',
      hash: item.sourceId,
      json: '1',
    })
    for (const key of ['hash320', 'hashSq', 'albumId', 'albumAudioId'] as const) {
      const value = extra[key]
      if (typeof value === 'string' && value) params.set(key, value)
    }
    audioUrl = `/api/explore/stream?${params.toString()}`
  }

  return {
    id: `ext:${item.source}:${item.sourceId}`,
    title: item.title,
    artist: item.artist,
    album: item.album,
    albumArtist: item.albumArtist || item.artist,
    trackNo: null,
    discNo: null,
    year: null,
    genre: '',
    durationMs: item.durationMs,
    source: item.source,
    sourceId: item.sourceId,
    coverUrl: item.coverUrl || null,
    audioUrl,
    hasLrc: false,
    createdAt: now,
    updatedAt: now,
    albumId: `ext-${item.source}`,
    qualityLabel: item.qualityLabel || (requiresLogin ? 'VIP' : null),
    requiresLogin,
  }
}

function switchSource(next: Source) {
  if (source.value === next) return
  source.value = next
  results.value = []
  error.value = ''
}

async function search() {
  const q = query.value.trim()
  if (!q || searching.value) return
  searching.value = true
  error.value = ''
  try {
    const result = await api.explore.search(source.value, q)
    results.value = result.items
    if (!result.items.length) error.value = '没有搜索到结果，换个关键词试试'
  } catch (err) {
    error.value = err instanceof Error ? err.message : '搜索失败'
  } finally {
    searching.value = false
  }
}

async function loadAuth() {
  authLoading.value = true
  try {
    providerStatus.value = await api.explore.authStatus()
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '读取登录状态失败', 'error')
  } finally {
    authLoading.value = false
  }
}

function openLogin(next: Source) {
  loginSource.value = next
  loginOpen.value = true
}

async function onLoginChanged() {
  await loadAuth()
}

async function logout(next: Source) {
  const name = next === 'netease' ? '网易云' : '酷狗'
  if (!window.confirm(`退出${name}登录？凭证会从当前浏览器删除。`)) return
  try {
    if (next === 'netease') await api.explore.neteaseLogout()
    else await api.explore.kugouLogout()
    await loadAuth()
    toast.push(`已退出${name}`, 'success')
  } catch (err) {
    toast.push(err instanceof Error ? err.message : '退出失败', 'error')
  }
}

function canPlay(song: Song): boolean {
  if (!song.requiresLogin) return true
  if (!neteaseStatus.value?.connected) return false
  if (neteaseStatus.value.vip === '普通账号') return false
  return true
}

function beforePlay(song: Song): boolean {
  if (canPlay(song)) return true
  if (!neteaseStatus.value?.connected) {
    toast.push('这首歌需要网易云会员，请先登录网易云', 'info', 3400)
    openLogin('netease')
  } else {
    toast.push('当前网易云账号不是会员，无法播放 VIP 歌曲', 'info', 3400)
  }
  return false
}

function playAll() {
  const list = visibleResultSongs.value.filter(canPlay)
  if (!list.length) {
    toast.push('没有可播放的歌曲：请登录网易云会员账号，或关闭“只看免费歌曲”', 'info', 3600)
    return
  }
  player.playSongs(list, 0)
}

function shuffleAll() {
  const list = [...visibleResultSongs.value.filter(canPlay)]
  if (!list.length) {
    toast.push('没有可播放的歌曲：请登录网易云会员账号，或关闭“只看免费歌曲”', 'info', 3600)
    return
  }
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  player.playSongs(list, 0)
}

onMounted(loadAuth)
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <div class="flex-center gap-8" style="color: var(--accent); font-size: 11px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase">
          <Compass :size="14" />
          Explore
        </div>
        <h1 class="page-title" style="margin-top: 6px">探索在线音乐</h1>
        <p class="page-subtitle">
          匿名搜索网易云 / 酷狗；免费歌曲可直接播放，高音质或酷狗播放需要你自己的账号。
        </p>
      </div>
    </div>

    <div class="card-grid" style="grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); margin-bottom: 18px">
      <div class="admin-card" style="margin-bottom: 0">
        <div class="flex-center gap-8">
          <span class="badge netease" style="height: 24px; padding: 0 9px">网易云音乐</span>
          <span class="spacer"></span>
          <span
            class="status-dot"
            :class="neteaseStatus?.connected ? 'done' : 'ready'"
          ></span>
          <span class="dim" style="font-size: 11px">
            {{ neteaseStatus?.connected ? '已登录' : '未登录' }}
          </span>
        </div>
        <div style="margin-top: 10px; min-height: 38px">
          <template v-if="neteaseStatus?.connected">
            <div style="font-weight: 650; font-size: 13px">
              {{ neteaseStatus.nickname || '网易云账号' }}
            </div>
            <div class="dim" style="font-size: 11px">
              {{ neteaseStatus.vip || '已连接' }} · 凭证仅保存在当前浏览器
            </div>
          </template>
          <div v-else class="dim" style="font-size: 12px">
            未登录时可播放免费歌曲；会员歌曲 / 无损需要登录。
          </div>
        </div>
        <div class="flex gap-8" style="margin-top: 10px">
          <button class="btn btn-sm btn-primary" type="button" @click="openLogin('netease')">
            <LogIn :size="13" />
            {{ neteaseStatus?.connected ? '重新登录' : '登录网易云' }}
          </button>
          <button
            v-if="neteaseStatus?.connected"
            class="btn btn-sm btn-ghost"
            type="button"
            @click="logout('netease')"
          >
            <LogOut :size="13" />
            退出
          </button>
        </div>
      </div>

      <div class="admin-card" style="margin-bottom: 0">
        <div class="flex-center gap-8">
          <span class="badge kugou" style="height: 24px; padding: 0 9px">酷狗音乐</span>
          <span class="spacer"></span>
          <span
            class="status-dot"
            :class="kugouStatus?.connected ? 'done' : 'ready'"
          ></span>
          <span class="dim" style="font-size: 11px">
            {{ kugouStatus?.connected ? '已登录' : '未登录' }}
          </span>
        </div>
        <div style="margin-top: 10px; min-height: 38px">
          <template v-if="kugouStatus?.connected">
            <div style="font-weight: 650; font-size: 13px">
              {{ kugouStatus.nickname || '酷狗账号' }}
            </div>
            <div class="dim" style="font-size: 11px">
              {{ kugouStatus.vip || '已连接' }} · 凭证仅保存在当前浏览器
            </div>
          </template>
          <div v-else class="dim" style="font-size: 12px">
            酷狗播放依赖登录态；未登录仍可搜索，但播放可能失败。
          </div>
        </div>
        <div class="flex gap-8" style="margin-top: 10px">
          <button class="btn btn-sm btn-primary" type="button" @click="openLogin('kugou')">
            <LogIn :size="13" />
            {{ kugouStatus?.connected ? '重新登录' : '登录酷狗' }}
          </button>
          <button
            v-if="kugouStatus?.connected"
            class="btn btn-sm btn-ghost"
            type="button"
            @click="logout('kugou')"
          >
            <LogOut :size="13" />
            退出
          </button>
        </div>
      </div>
    </div>

    <div class="import-tabs" style="margin-bottom: 14px">
      <button
        class="import-tab"
        :class="{ active: source === 'netease' }"
        type="button"
        @click="switchSource('netease')"
      >
        网易云音乐
      </button>
      <button
        class="import-tab"
        :class="{ active: source === 'kugou' }"
        type="button"
        @click="switchSource('kugou')"
      >
        酷狗音乐
      </button>
    </div>

    <div class="search-box" style="max-width: 100%; margin: 0 0 14px">
      <Search :size="17" />
      <input
        id="explore-search"
        v-model="query"
        class="input"
        type="search"
        :placeholder="`搜索${source === 'netease' ? '网易云' : '酷狗'}歌曲 / 歌手 / 专辑`"
        autocomplete="off"
        style="height: 46px; font-size: 14px"
        @keydown.enter.prevent="search"
      />
    </div>
    <div class="flex gap-8" style="margin-bottom: 12px; flex-wrap: wrap">
      <button class="btn btn-primary" type="button" :disabled="searching || !query.trim()" @click="search">
        <Search :size="14" />
        {{ searching ? '搜索中…' : '搜索' }}
      </button>
      <button class="btn btn-sm" type="button" :disabled="!visibleResultSongs.length" @click="playAll">
        <Play :size="13" fill="currentColor" />
        播放结果
      </button>
      <button class="btn btn-sm" type="button" :disabled="!visibleResultSongs.length" @click="shuffleAll">
        <Shuffle :size="13" />
        随机
      </button>
      <label
        v-if="source === 'netease'"
        class="flex-center gap-8"
        style="font-size: 12px; color: var(--text-2); cursor: pointer"
      >
        <input v-model="freeOnly" type="checkbox" style="accent-color: var(--accent)" />
        只看免费歌曲
      </label>
      <span v-if="currentStatus?.connected" class="badge" style="text-transform: none">
        {{ source === 'netease' ? '网易云' : '酷狗' }}已登录
      </span>
    </div>

    <div
      v-if="source === 'netease' && resultSongs.length"
      class="dim"
      style="font-size: 11px; margin-bottom: 10px"
    >
      带 VIP 标记的歌曲需要登录有会员的网易云账号；未登录时请选择无 VIP 标记的歌曲，或勾选「只看免费歌曲」。
    </div>

    <div v-if="error" class="admin-card" style="color: var(--danger); font-size: 12px">
      {{ error }}
    </div>

    <section v-if="visibleResultSongs.length" class="section" style="margin-top: 0">
      <div class="section-head">
        <h2 class="section-title">搜索结果 · {{ visibleResultSongs.length }}</h2>
        <span class="dim" style="font-size: 11px">
          共 {{ resultSongs.length }} 首 · 免费 {{ freeResultCount }} 首
        </span>
      </div>
      <SongList
        :songs="visibleResultSongs"
        :show-head="true"
        :show-album="true"
        :before-play="beforePlay"
      />
    </section>

    <div v-else-if="resultSongs.length" class="empty">
      <div class="empty-icon"><Compass :size="25" /></div>
      <div class="empty-title">没有符合筛选的免费歌曲</div>
      <div class="empty-desc">
        关闭「只看免费歌曲」，或登录有会员的网易云账号后播放 VIP 歌曲。
      </div>
    </div>

    <div v-else-if="!searching" class="empty">
      <div class="empty-icon"><Compass :size="25" /></div>
      <div class="empty-title">搜索一首歌，直接在这里播放</div>
      <div class="empty-desc">
        搜索不需要登录；播放会员歌曲或酷狗歌曲时，再登录自己的账号。
      </div>
      <div class="dim" style="font-size: 11px; margin-top: 12px">
        登录凭证由 Worker 加密后写入当前浏览器的 HttpOnly Cookie，不会写入 D1。
      </div>
    </div>

    <div v-if="authLoading" class="dim" style="font-size: 11px; text-align: center; margin-top: 10px">
      正在读取登录状态…
    </div>

    <ProviderLoginModal
      v-model="loginOpen"
      :source="loginSource"
      :status="loginSource === 'netease' ? neteaseStatus : kugouStatus"
      @changed="onLoginChanged"
    />
  </div>
</template>