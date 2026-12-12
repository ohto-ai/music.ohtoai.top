<script setup lang="ts">
import { computed } from 'vue'
import { Heart, Play, Shuffle } from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import SongList from '../components/SongList.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { usePrefsStore } from '../stores/prefs'
import { formatLongDuration } from '../utils/format'

const library = useLibraryStore()
const player = usePlayerStore()
const prefs = usePrefsStore()

const songs = computed(() => prefs.resolveSongs(prefs.favoriteIds, library.songMap))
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
    <div class="page-header" style="align-items: flex-end">
      <div class="flex gap-12" style="align-items: flex-end; gap: 24px; flex-wrap: wrap">
        <CoverImage
          :src="songs[0]?.coverUrl"
          :size="170"
          :radius="16"
          :icon-size="46"
          style="box-shadow: 0 24px 60px rgba(0,0,0,.45)"
        />
        <div>
          <div class="dim" style="font-size: 10px; letter-spacing: .16em; font-weight: 700">FAVORITES</div>
          <h1 class="page-title" style="margin-top: 6px">我喜欢的音乐</h1>
          <div class="flex-center gap-8" style="margin-top: 8px; color: var(--text-2); font-size: 12px">
            <Heart :size="13" fill="currentColor" style="color: var(--accent)" />
            {{ songs.length }} 首歌曲 · {{ formatLongDuration(totalDuration) }}
          </div>
          <div class="dim" style="font-size: 11px; margin-top: 4px">
            收藏保存在当前浏览器，不会上传到服务器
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

    <SongList :songs="songs" empty-text="还没有收藏歌曲，点击歌曲右侧的爱心收藏" />
  </div>
</template>