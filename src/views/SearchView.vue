<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Search, Sparkles } from '@lucide/vue'
import SongList from '../components/SongList.vue'
import AlbumCard from '../components/AlbumCard.vue'
import ArtistCard from '../components/ArtistCard.vue'
import { useLibraryStore } from '../stores/library'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const query = ref('')

watch(
  () => route.query.q,
  (value) => {
    query.value = typeof value === 'string' ? value : ''
  },
  { immediate: true },
)

const results = computed(() => library.search(query.value))
const hasQuery = computed(() => Boolean(query.value.trim()))
const total = computed(
  () => results.value.songs.length + results.value.albums.length + results.value.artists.length,
)

function submit() {
  router.replace({ name: 'search', query: query.value.trim() ? { q: query.value.trim() } : {} })
}

onMounted(() => {
  requestAnimationFrame(() => document.getElementById('search-page-input')?.focus())
})
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1 class="page-title">搜索</h1>
        <p class="page-subtitle">在本地曲库中查找歌曲、专辑和歌手</p>
      </div>
    </div>

    <div class="search-box" style="max-width: 100%; margin: 0 0 26px">
      <Search :size="17" />
      <input
        id="search-page-input"
        v-model="query"
        class="input"
        type="search"
        placeholder="输入歌曲名、歌手或专辑"
        autocomplete="off"
        style="height: 46px; font-size: 15px"
        @keydown.enter.prevent="submit"
        @input="submit"
      />
    </div>

    <template v-if="hasQuery">
      <div class="dim" style="font-size: 12px; margin-bottom: 14px">找到 {{ total }} 个结果</div>

      <section v-if="results.songs.length" class="section" style="margin-top: 0">
        <div class="section-head">
          <h2 class="section-title">歌曲 · {{ results.songs.length }}</h2>
        </div>
        <SongList :songs="results.songs" :show-head="false" :compact="true" />
      </section>

      <section v-if="results.albums.length" class="section">
        <div class="section-head">
          <h2 class="section-title">专辑 · {{ results.albums.length }}</h2>
        </div>
        <div class="card-grid">
          <AlbumCard v-for="album in results.albums" :key="album.id" :album="album" />
        </div>
      </section>

      <section v-if="results.artists.length" class="section">
        <div class="section-head">
          <h2 class="section-title">歌手 · {{ results.artists.length }}</h2>
        </div>
        <div class="card-grid" style="grid-template-columns: repeat(auto-fill, minmax(230px, 1fr))">
          <ArtistCard v-for="artist in results.artists" :key="artist.id" :artist="artist" />
        </div>
      </section>

      <div v-if="!total" class="empty">
        <div class="empty-icon"><Search :size="24" /></div>
        <div class="empty-title">没有找到「{{ query }}」</div>
        <div class="empty-desc">换个关键词试试，或者去管理端导入更多歌曲。</div>
      </div>
    </template>

    <div v-else class="empty">
      <div class="empty-icon"><Sparkles :size="24" /></div>
      <div class="empty-title">输入关键词开始搜索</div>
      <div class="empty-desc">支持歌曲名、歌手、专辑的模糊匹配</div>
    </div>
  </div>
</template>