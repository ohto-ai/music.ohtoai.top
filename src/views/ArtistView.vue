<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Play, Shuffle } from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import AlbumCard from '../components/AlbumCard.vue'
import SongList from '../components/SongList.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const player = usePlayerStore()

const artist = computed(() => library.artistMap.get(String(route.params.id)))
const songs = computed(() => (artist.value ? library.songsOfArtist(artist.value.name) : []))
const albums = computed(() => (artist.value ? library.albumsOfArtist(artist.value.name) : []))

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

    <div v-if="artist" class="page-header" style="align-items: flex-end; margin-top: 0">
      <div class="flex gap-12" style="align-items: flex-end; gap: 24px; flex-wrap: wrap">
        <CoverImage
          :src="artist.coverUrl"
          :alt="artist.name"
          :size="170"
          radius="50%"
          :icon-size="44"
          style="box-shadow: 0 24px 60px rgba(0,0,0,.45)"
        />
        <div>
          <div class="dim" style="font-size: 10px; letter-spacing: .16em; font-weight: 700">ARTIST</div>
          <h1 class="page-title" style="margin-top: 6px">{{ artist.name }}</h1>
          <div class="muted" style="margin-top: 8px; font-size: 13px">
            {{ artist.songCount }} 首歌曲 · {{ artist.albumCount }} 张专辑
          </div>
        </div>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" type="button" :disabled="!songs.length" @click="playAll">
          <Play :size="15" fill="currentColor" />
          播放全部
        </button>
        <button class="btn" type="button" :disabled="!songs.length" @click="shuffleAll">
          <Shuffle :size="15" />
        </button>
      </div>
    </div>

    <template v-if="artist">
      <section v-if="albums.length" class="section">
        <div class="section-head">
          <h2 class="section-title">专辑</h2>
        </div>
        <div class="card-grid">
          <AlbumCard v-for="album in albums" :key="album.id" :album="album" />
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">歌曲</h2>
        </div>
        <SongList :songs="songs" :show-album="true" :show-head="false" />
      </section>
    </template>

    <div v-else class="empty">
      <div class="empty-title">找不到这位歌手</div>
      <div class="empty-desc">它可能已经被删除，或者链接有误。</div>
    </div>
  </div>
</template>