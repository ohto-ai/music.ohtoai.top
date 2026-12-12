<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  Ellipsis,
  Heart,
  ListMusic,
  Play,
  SkipForward,
  Trash2,
} from '@lucide/vue'
import CoverImage from './CoverImage.vue'
import AddToPlaylistModal from './AddToPlaylistModal.vue'
import type { Song } from '../types'
import { usePlayerStore } from '../stores/player'
import { usePrefsStore } from '../stores/prefs'
import { useToastStore } from '../stores/toast'
import { formatTimeFromMs, sourceLabel } from '../utils/format'

const props = withDefaults(
  defineProps<{
    songs: Song[]
    showAlbum?: boolean
    showSource?: boolean
    showHead?: boolean
    compact?: boolean
    emptyText?: string
    localPlaylistId?: string
    beforePlay?: (song: Song) => boolean
  }>(),
  {
    showAlbum: true,
    showSource: true,
    showHead: true,
    compact: false,
    emptyText: '这里还没有歌曲',
    localPlaylistId: '',
  },
)

const player = usePlayerStore()
const prefs = usePrefsStore()
const toast = useToastStore()

const menu = ref<{ song: Song; x: number; y: number } | null>(null)
const playlistSong = ref<Song | null>(null)
const showPlaylistModal = ref(false)

function playRow(song: Song, index: number, songs: Song[]) {
  if (props.beforePlay && props.beforePlay(song) === false) return
  if (player.currentSong?.id === song.id) {
    player.toggle()
    return
  }
  player.playSongs(songs, index)
}

function openMenu(event: MouseEvent, song: Song) {
  event.stopPropagation()
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  const width = 214
  const height = 284
  menu.value = {
    song,
    x: Math.max(8, Math.min(rect.left - width + rect.width, window.innerWidth - width - 8)),
    y: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - height - 8)),
  }
}

function openRowMenu(event: MouseEvent, song: Song) {
  event.preventDefault()
  event.stopPropagation()
  const width = 214
  const height = 284
  menu.value = {
    song,
    x: Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)),
    y: Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)),
  }
}

function closeMenu() {
  menu.value = null
}

function playNow() {
  if (!menu.value) return
  if (props.beforePlay && props.beforePlay(menu.value.song) === false) {
    closeMenu()
    return
  }
  player.playSong(menu.value.song)
  closeMenu()
}

function playNext() {
  if (!menu.value) return
  player.playNextSong(menu.value.song)
  closeMenu()
}

function addToQueue() {
  if (!menu.value) return
  player.addToQueue(menu.value.song)
  closeMenu()
}

function toggleFavorite() {
  if (!menu.value) return
  prefs.toggleFavorite(menu.value.song.id, menu.value.song)
  closeMenu()
}

function openPlaylist() {
  if (!menu.value) return
  playlistSong.value = menu.value.song
  closeMenu()
  showPlaylistModal.value = true
}

function removeFromLocalPlaylist(song: Song) {
  if (!props.localPlaylistId) return
  prefs.removeFromPlaylist(props.localPlaylistId, song.id)
  toast.push('已从歌单移除', 'info', 2000)
  closeMenu()
}

onMounted(() => window.addEventListener('click', closeMenu))
onBeforeUnmount(() => window.removeEventListener('click', closeMenu))
</script>

<template>
  <div class="song-list" :class="{ compact }">
    <div v-if="showHead" class="song-list-head">
      <span class="song-index">#</span>
      <span class="song-main">标题</span>
      <span v-if="showAlbum" class="song-album">专辑</span>
      <span v-if="showSource" class="song-source">来源</span>
      <span class="song-duration">时长</span>
      <span class="song-actions"></span>
    </div>

    <div
      v-for="(song, index) in songs"
      :key="song.id"
      class="song-row"
      :class="{ 'is-active': player.currentSong?.id === song.id }"
      @click="playRow(song, index, songs)"
      @contextmenu="openRowMenu($event, song)"
    >
      <span class="song-index">
        <span
          v-if="player.currentSong?.id === song.id && player.isPlaying"
          class="song-equalizer"
        >
          <i></i><i></i><i></i>
        </span>
        <span v-else>{{ String(index + 1).padStart(2, '0') }}</span>
      </span>

      <div class="song-main">
        <CoverImage
          :src="song.coverUrl"
          :size="36"
          :radius="8"
          :icon-size="14"
          class="song-cover"
        />
        <div class="song-main-text">
          <div class="song-title">{{ song.title }}</div>
          <div class="song-artist">{{ song.artist }}</div>
        </div>
      </div>

      <div v-if="showAlbum" class="song-album">{{ song.album || '未知专辑' }}</div>
      <div v-if="showSource" class="song-source">
        <span class="badge badge-source" :class="song.source === 'r2' ? 'local' : song.source">
          {{ sourceLabel(song.source) }}
        </span>
        <span v-if="song.requiresLogin" class="badge badge-vip">VIP</span>
      </div>
      <span class="song-duration">{{ formatTimeFromMs(song.durationMs) }}</span>
      <div class="song-actions">
        <button
          v-if="localPlaylistId"
          class="icon-btn"
          type="button"
          title="从歌单移除"
          @click.stop="removeFromLocalPlaylist(song)"
        >
          <Trash2 :size="14" />
        </button>
        <button
          v-else
          class="icon-btn favorite"
          :class="{ active: prefs.isFavorite(song.id) }"
          type="button"
          title="收藏"
          @click.stop="prefs.toggleFavorite(song.id, song)"
        >
          <Heart :size="14" :fill="prefs.isFavorite(song.id) ? 'currentColor' : 'none'" />
        </button>
        <button
          class="icon-btn"
          type="button"
          title="更多"
          @click.stop="openMenu($event, song)"
        >
          <Ellipsis :size="16" />
        </button>
      </div>
    </div>

    <div v-if="!songs.length" class="empty">
      <div class="empty-icon"><ListMusic :size="24" /></div>
      <div class="empty-title">{{ emptyText }}</div>
    </div>
  </div>

  <Teleport to="body">
    <div
      v-if="menu"
      class="context-menu"
      :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
      @click.stop
    >
      <div class="menu-label">{{ menu.song.title }}</div>
      <button type="button" @click="playNow">
        <Play :size="15" />
        立即播放
      </button>
      <button type="button" @click="playNext">
        <SkipForward :size="15" />
        下一首播放
      </button>
      <button type="button" @click="addToQueue">
        <ListMusic :size="15" />
        添加到播放队列
      </button>
      <div class="sep"></div>
      <button type="button" @click="toggleFavorite">
        <Heart :size="15" />
        {{ prefs.isFavorite(menu.song.id) ? '取消收藏' : '收藏这首歌' }}
      </button>
      <button type="button" @click="openPlaylist">
        <ListMusic :size="15" />
        添加到歌单…
      </button>
      <template v-if="localPlaylistId">
        <div class="sep"></div>
        <button type="button" @click="removeFromLocalPlaylist(menu.song)">
          <Trash2 :size="15" />
          从本歌单移除
        </button>
      </template>
    </div>
  </Teleport>

  <AddToPlaylistModal
    v-model="showPlaylistModal"
    :song="playlistSong"
  />
</template>

<style scoped>
.song-source {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.song-source .badge {
  height: 16px;
  padding: 0 5px;
  font-size: 9px;
}
</style>