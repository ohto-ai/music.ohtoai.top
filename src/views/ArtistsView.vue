<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import ArtistCard from '../components/ArtistCard.vue'
import { useLibraryStore } from '../stores/library'

const library = useLibraryStore()
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="page-title">歌手</h1>
        <p class="page-subtitle">{{ library.stats.artistCount }} 位歌手</p>
      </div>
      <RouterLink to="/" class="btn btn-ghost">
        <ArrowLeft :size="15" />
        返回首页
      </RouterLink>
    </div>

    <div
      v-if="library.artists.length"
      class="card-grid"
      style="grid-template-columns: repeat(auto-fill, minmax(230px, 1fr))"
    >
      <ArtistCard v-for="artist in library.artists" :key="artist.id" :artist="artist" />
    </div>
    <div v-else class="empty">
      <div class="empty-title">还没有歌手</div>
      <div class="empty-desc">上传歌曲并填写歌手后，这里会自动汇总。</div>
    </div>
  </div>
</template>