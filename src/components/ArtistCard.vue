<script setup lang="ts">
import CoverImage from './CoverImage.vue'
import type { ArtistGroup } from '../types'

defineProps<{ artist: ArtistGroup }>()
</script>

<template>
  <RouterLink :to="`/artists/${artist.id}`" class="artist-card">
    <CoverImage :src="artist.coverUrl" :size="54" radius="50%" :icon-size="20" />
    <div style="min-width: 0">
      <div class="artist-card-name ellipsis">{{ artist.name }}</div>
      <div class="artist-card-meta">{{ artist.songCount }} 首 · {{ artist.albumCount }} 张专辑</div>
    </div>
  </RouterLink>
</template>