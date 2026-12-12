<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ListMusic, Play, Shuffle } from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import SongList from '../components/SongList.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { formatLongDuration } from '../utils/format'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const player = usePlayerStore()

const playlist = computed(() => library.playlistMap.get(String(route.params.id)))
const songs = computed(() => library.songsOfPlaylist(playlist.value))
const totalDuration = computed(() => songs.value.reduce((sum, song) => sum + song.durationMs, 0))

function playAll() {
  if (songs.value.length) player.playSongs(songs.value, 0)
}
function shuffleAll() {
  const list = [...songs.value]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  if (list.length) player.playSongs(list, 0)
}
</script>

<template>
  <div class="page">
    <button class="btn btn-ghost" type="button" style="margin: 10px 0" @click="router.back()">
      <ArrowLeft :size="15" />
      返回
    </button>

    <template v-if="playlist">
      <div class="page-header" style="align-items: flex-end; margin-top: 0">
        <div class="flex gap-12" style="align-items: flex-end; gap: 24px; flex-wrap: wrap">
          <CoverImage
            :src="playlist.coverUrl"
            :alt="playlist.name"
            :size="180"
            :radius="16"
            :icon-size="46"
            style="box-shadow: 0 24px 60px rgba(0,0,0,.45)"
          />
          <div style="max-width: 620px">
            <div class="dim" style="font-size: 10px; letter-spacing: .16em; font-weight: 700">PLAYLIST</div>
            <h1 class="page-title" style="margin-top: 6px">{{ playlist.name }}</h1>
            <p v-if="playlist.description" class="muted" style="margin: 8px 0 0">
              {{ playlist.description }}
            </p>
            <div class="muted" style="margin-top: 8px; font-size: 12px">
              {{ songs.length }} 首歌曲 · {{ formatLongDuration(totalDuration) }}
            </div>
          </div>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" type="button" :disabled="!songs.length" @click="playAll">
            <Play :size="15" fill="currentColor" />
            播放歌单
          </button>
          <button class="btn" type="button" :disabled="!songs.length" @click="shuffleAll">
            <Shuffle :size="15" />
          </button>
        </div>
      </div>

      <SongList :songs="songs" empty-text="这个歌单还没有歌曲" />
    </template>

    <div v-else class="empty">
      <div class="empty-icon"><ListMusic :size="24" /></div>
      <div class="empty-title">找不到这个歌单</div>
      <div class="empty-desc">它可能已经被删除，或者链接有误。</div>
    </div>
  </div>
</template>