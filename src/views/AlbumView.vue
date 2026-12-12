<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Play, Shuffle } from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import SongList from '../components/SongList.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { formatLongDuration } from '../utils/format'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const player = usePlayerStore()

const album = computed(() => library.albumMap.get(String(route.params.id)))
const songs = computed(() => library.songsOfAlbum(album.value))
const artist = computed(() => library.artists.find((item) => item.name === album.value?.artist))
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

    <div v-if="album" class="page-header" style="align-items: flex-end; margin-top: 0">
      <div class="flex gap-12" style="align-items: flex-end; gap: 24px; flex-wrap: wrap">
        <CoverImage
          :src="album.coverUrl"
          :alt="album.name"
          :size="190"
          :radius="16"
          :icon-size="48"
          style="box-shadow: 0 24px 60px rgba(0,0,0,.45)"
        />
        <div>
          <div class="dim" style="font-size: 10px; letter-spacing: .16em; font-weight: 700">ALBUM</div>
          <h1 class="page-title" style="margin-top: 6px">{{ album.name }}</h1>
          <div class="flex-center gap-8" style="margin-top: 10px; color: var(--text-2); font-size: 13px; flex-wrap: wrap">
            <RouterLink
              v-if="artist"
              :to="`/artists/${artist.id}`"
              style="font-weight: 600"
            >{{ album.artist }}</RouterLink>
            <span v-else>{{ album.artist }}</span>
            <span v-if="album.year">· {{ album.year }}</span>
            <span>· {{ songs.length }} 首</span>
            <span>· {{ formatLongDuration(totalDuration) }}</span>
          </div>
        </div>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" :disabled="!songs.length" @click="playAll">
          <Play :size="15" fill="currentColor" />
          播放专辑
        </button>
        <button class="btn" type="button" :disabled="!songs.length" @click="shuffleAll">
          <Shuffle :size="15" />
        </button>
      </div>
    </div>

    <SongList v-if="album" :songs="songs" :show-album="false" :show-head="false" />
    <div v-else class="empty">
      <div class="empty-title">找不到这张专辑</div>
      <div class="empty-desc">它可能已经被删除，或者链接有误。</div>
    </div>
  </div>
</template>