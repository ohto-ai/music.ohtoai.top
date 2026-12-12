<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Disc3, Play, Shuffle, Sparkles, Upload } from '@lucide/vue'
import AlbumCard from '../components/AlbumCard.vue'
import ArtistCard from '../components/ArtistCard.vue'
import SongList from '../components/SongList.vue'
import CoverImage from '../components/CoverImage.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { formatLongDuration } from '../utils/format'

const library = useLibraryStore()
const player = usePlayerStore()

const recentSongs = computed(() => library.songs.slice(0, 8))
const recentAlbums = computed(() => library.albums.slice(0, 10))
const topArtists = computed(() => library.artists.slice(0, 6))
const isEmpty = computed(() => !library.loading && library.stats.songCount === 0)

function playRecent() {
  if (recentSongs.value.length) player.playSongs(recentSongs.value, 0)
}

function shuffleAll() {
  const songs = [...library.songs]
  for (let i = songs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[songs[i], songs[j]] = [songs[j], songs[i]]
  }
  if (songs.length) player.playSongs(songs, 0)
}

function playPlaylist(index: number) {
  const playlist = library.playlists[index]
  const songs = library.songsOfPlaylist(playlist)
  if (songs.length) player.playSongs(songs, 0)
}
</script>

<template>
  <div class="page">
    <section class="hero">
      <div class="hero-kicker">OhtoAi · Personal Music Library</div>
      <h1 class="hero-title">把喜欢的歌，<br />留在自己的地方。</h1>
      <p class="hero-sub">
        你的本地音乐库，加上访客自己的网易云 / 酷狗在线探索。没有广告，没有推荐算法，只有你收藏的声音。
      </p>
      <div class="hero-actions">
        <button class="btn btn-primary" type="button" :disabled="!library.songs.length" @click="playRecent">
          <Play :size="16" fill="currentColor" />
          播放最近添加
        </button>
        <button class="btn" type="button" :disabled="!library.songs.length" @click="shuffleAll">
          <Shuffle :size="16" />
          随机播放全部
        </button>
        <RouterLink v-if="!library.songs.length" to="/admin/upload" class="btn">
          <Upload :size="16" />
          去添加音乐
        </RouterLink>
      </div>
      <div class="hero-stats">
        <div>
          <div class="hero-stat-value">{{ library.stats.songCount }}</div>
          <div class="hero-stat-label">首歌曲</div>
        </div>
        <div>
          <div class="hero-stat-value">{{ library.stats.albumCount }}</div>
          <div class="hero-stat-label">张专辑</div>
        </div>
        <div>
          <div class="hero-stat-value">{{ library.stats.artistCount }}</div>
          <div class="hero-stat-label">位歌手</div>
        </div>
        <div>
          <div class="hero-stat-value">{{ formatLongDuration(library.stats.totalDurationMs) }}</div>
          <div class="hero-stat-label">总时长</div>
        </div>
      </div>
    </section>

    <div v-if="library.loading && !library.data" class="section">
      <div class="skeleton" style="height: 160px"></div>
    </div>

    <div v-else-if="isEmpty" class="empty" style="padding-top: 60px">
      <div class="empty-icon"><Sparkles :size="26" /></div>
      <div class="empty-title">曲库还是空的</div>
      <div class="empty-desc">
        去管理端上传本地音乐；访客也可以直接去探索页搜索在线歌曲。
      </div>
      <div class="page-actions" style="justify-content: center; margin-top: 18px">
        <RouterLink to="/admin/upload" class="btn btn-primary">
          <Upload :size="16" />
          上传音乐
        </RouterLink>
        <RouterLink to="/explore" class="btn">
          <Sparkles :size="16" />
          探索在线音乐
        </RouterLink>
      </div>
    </div>

    <template v-else>
      <section v-if="recentSongs.length" class="section">
        <div class="section-head">
          <h2 class="section-title">最近添加</h2>
          <RouterLink to="/songs" class="section-link">
            全部歌曲 <ArrowRight :size="12" style="vertical-align: -1px" />
          </RouterLink>
        </div>
        <SongList :songs="recentSongs" :compact="true" :show-head="false" />
      </section>

      <section v-if="recentAlbums.length" class="section">
        <div class="section-head">
          <h2 class="section-title">专辑</h2>
          <RouterLink to="/albums" class="section-link">
            全部专辑 <ArrowRight :size="12" style="vertical-align: -1px" />
          </RouterLink>
        </div>
        <div class="row-scroll">
          <AlbumCard v-for="album in recentAlbums" :key="album.id" :album="album" />
        </div>
      </section>

      <section v-if="library.playlists.length" class="section">
        <div class="section-head">
          <h2 class="section-title">精选歌单</h2>
        </div>
        <div class="card-grid" style="grid-template-columns: repeat(auto-fill, minmax(240px, 1fr))">
          <div
            v-for="(playlist, index) in library.playlists"
            :key="playlist.id"
            class="playlist-card"
            style="cursor: pointer"
            @click="playPlaylist(index)"
          >
            <CoverImage :src="playlist.coverUrl" :size="52" :radius="9" :icon-size="18" />
            <div style="min-width: 0; flex: 1">
              <div class="playlist-card-name ellipsis">{{ playlist.name }}</div>
              <div class="playlist-card-meta">{{ playlist.songIds.length }} 首</div>
            </div>
            <Play :size="15" color="var(--text-3)" />
          </div>
        </div>
      </section>

      <section v-if="topArtists.length" class="section">
        <div class="section-head">
          <h2 class="section-title">歌手</h2>
          <RouterLink to="/artists" class="section-link">
            全部歌手 <ArrowRight :size="12" style="vertical-align: -1px" />
          </RouterLink>
        </div>
        <div class="card-grid" style="grid-template-columns: repeat(auto-fill, minmax(220px, 1fr))">
          <ArtistCard v-for="artist in topArtists" :key="artist.id" :artist="artist" />
        </div>
      </section>

      <section class="section">
        <div class="section-head">
          <h2 class="section-title">快速入口</h2>
        </div>
        <div class="flex gap-12" style="flex-wrap: wrap">
          <RouterLink to="/albums" class="btn">
            <Disc3 :size="15" />
            专辑墙
          </RouterLink>
          <RouterLink to="/favorites" class="btn">
            我喜欢的音乐
          </RouterLink>
          <RouterLink to="/admin" class="btn">
            管理曲库
          </RouterLink>
        </div>
      </section>
    </template>
  </div>
</template>