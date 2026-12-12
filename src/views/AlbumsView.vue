<script setup lang="ts">
import { ArrowLeft } from '@lucide/vue'
import AlbumCard from '../components/AlbumCard.vue'
import { useLibraryStore } from '../stores/library'

const library = useLibraryStore()
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="page-title">专辑</h1>
        <p class="page-subtitle">{{ library.stats.albumCount }} 张专辑</p>
      </div>
      <RouterLink to="/" class="btn btn-ghost">
        <ArrowLeft :size="15" />
        返回首页
      </RouterLink>
    </div>

    <div v-if="library.albums.length" class="card-grid">
      <AlbumCard v-for="album in library.albums" :key="album.id" :album="album" />
    </div>
    <div v-else class="empty">
      <div class="empty-title">还没有专辑</div>
      <div class="empty-desc">上传歌曲后，专辑会自动出现在这里。</div>
    </div>
  </div>
</template>