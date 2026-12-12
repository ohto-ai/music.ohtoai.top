<script setup lang="ts">
import { Play } from '@lucide/vue'
import CoverImage from './CoverImage.vue'
import type { AlbumGroup } from '../types'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'

const props = defineProps<{ album: AlbumGroup }>()
const library = useLibraryStore()
const player = usePlayerStore()

function playAlbum(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  const songs = library.songsOfAlbum(props.album)
  if (songs.length) player.playSongs(songs, 0)
}
</script>

<template>
  <RouterLink :to="`/albums/${album.id}`" class="album-card">
    <div class="album-art">
      <CoverImage :src="album.coverUrl" :alt="album.name" radius="12px" :icon-size="30" />
      <button class="album-play" type="button" title="播放专辑" @click="playAlbum">
        <Play :size="18" fill="currentColor" style="margin-left: 2px" />
      </button>
    </div>
    <div class="album-name">{{ album.name }}</div>
    <div class="album-artist">
      {{ album.artist }}<span v-if="album.year"> · {{ album.year }}</span>
    </div>
  </RouterLink>
</template>