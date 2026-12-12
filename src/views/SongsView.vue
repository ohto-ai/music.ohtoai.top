<script setup lang="ts">
import { computed, ref } from 'vue'
import { Play, Search, Shuffle } from '@lucide/vue'
import SongList from '../components/SongList.vue'
import type { Song } from '../types'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { formatLongDuration, normalizeText } from '../utils/format'

const library = useLibraryStore()
const player = usePlayerStore()
const query = ref('')
const sort = ref<'recent' | 'title' | 'artist' | 'album'>('recent')

const filtered = computed<Song[]>(() => {
  const q = normalizeText(query.value)
  const list = q
    ? library.songs.filter((song) =>
        normalizeText(`${song.title} ${song.artist} ${song.album}`).includes(q),
      )
    : [...library.songs]
  if (sort.value === 'title') list.sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  else if (sort.value === 'artist') list.sort((a, b) => a.artist.localeCompare(b.artist, 'zh-CN'))
  else if (sort.value === 'album') list.sort((a, b) => a.album.localeCompare(b.album, 'zh-CN'))
  else list.sort((a, b) => b.createdAt - a.createdAt)
  return list
})

function playAll() {
  if (filtered.value.length) player.playSongs(filtered.value, 0)
}

function shuffleAll() {
  const list = [...filtered.value]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  if (list.length) player.playSongs(list, 0)
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="page-title">全部歌曲</h1>
        <p class="page-subtitle">
          {{ library.stats.songCount }} 首 · {{ formatLongDuration(library.stats.totalDurationMs) }}
        </p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" :disabled="!filtered.length" @click="playAll">
          <Play :size="15" fill="currentColor" />
          播放全部
        </button>
        <button class="btn" type="button" :disabled="!filtered.length" @click="shuffleAll">
          <Shuffle :size="15" />
          随机
        </button>
      </div>
    </div>

    <div class="admin-toolbar" style="margin-bottom: 10px">
      <div class="search-box" style="margin: 0; max-width: 320px">
        <Search :size="15" />
        <input v-model="query" class="input" placeholder="在歌曲中筛选" />
      </div>
      <select v-model="sort" class="select" style="width: 150px">
        <option value="recent">最近添加</option>
        <option value="title">按标题</option>
        <option value="artist">按歌手</option>
        <option value="album">按专辑</option>
      </select>
      <span class="dim" style="font-size: 11px">共 {{ filtered.length }} 首</span>
    </div>

    <SongList :songs="filtered" empty-text="没有匹配的歌曲" />
  </div>
</template>