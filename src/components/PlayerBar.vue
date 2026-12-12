<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Heart,
  ListMusic,
  ListOrdered,
  Loader2,
  MicVocal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from '@lucide/vue'
import CoverImage from './CoverImage.vue'
import QueuePanel from './QueuePanel.vue'
import { usePlayerStore } from '../stores/player'
import { usePrefsStore } from '../stores/prefs'
import { formatTime, sourceLabel } from '../utils/format'

const player = usePlayerStore()
const prefs = usePrefsStore()
const router = useRouter()

const showQueue = ref(false)
const dragging = ref(false)
const dragValue = ref(0)

const maxDuration = computed(
  () => player.duration || (player.currentSong?.durationMs || 0) / 1000,
)
const displayTime = computed(() =>
  dragging.value ? dragValue.value : player.currentTime,
)
const progressStyle = computed<Record<string, string>>(() => {
  const max = maxDuration.value
  const percent = max > 0 ? Math.min(100, Math.max(0, (displayTime.value / max) * 100)) : 0
  return { '--progress': `${percent}%` }
})
const volumeStyle = computed<Record<string, string>>(() => ({
  '--progress': `${Math.round((player.muted ? 0 : player.volume) * 100)}%`,
}))

function onSeekInput(event: Event) {
  dragging.value = true
  dragValue.value = Number((event.target as HTMLInputElement).value)
}
function onSeekChange() {
  player.seek(dragValue.value)
  dragging.value = false
}
function onVolumeInput(event: Event) {
  player.setVolume(Number((event.target as HTMLInputElement).value))
}
function openNowPlaying() {
  if (player.currentSong) router.push('/now')
}
</script>

<template>
  <div v-if="player.currentSong" class="player-bar" :class="{ playing: player.isPlaying }">
    <div class="player-left">
      <div :key="player.currentSong.id" class="player-track">
        <div class="player-cover" @click="openNowPlaying">
          <CoverImage :src="player.currentSong.coverUrl" :size="52" :radius="10" :icon-size="18" />
          <span class="player-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
        <div class="player-song" @click="openNowPlaying">
          <div class="player-song-title">{{ player.currentSong.title }}</div>
          <div class="player-song-artist">
            {{ player.currentSong.artist }}
            <span
              class="badge badge-source"
              :class="player.currentSong.source === 'r2' ? 'local' : player.currentSong.source"
              style="margin-left: 5px"
            >
              {{ sourceLabel(player.currentSong.source) }}
            </span>
          </div>
        </div>
      </div>
      <button
        class="icon-btn favorite"
        :class="{ active: prefs.isFavorite(player.currentSong.id) }"
        type="button"
        title="收藏"
        @click="prefs.toggleFavorite(player.currentSong.id, player.currentSong)"
      >
        <Heart
          :size="16"
          :fill="prefs.isFavorite(player.currentSong.id) ? 'currentColor' : 'none'"
        />
      </button>
    </div>

    <div class="player-center">
      <div class="player-controls">
        <button
          class="icon-btn player-mode"
          :class="{ active: player.mode !== 'sequential' }"
          type="button"
          :title="`播放模式：${player.modeLabel}（点击切换）`"
          :aria-label="`播放模式：${player.modeLabel}`"
          @click="player.cyclePlayMode()"
        >
          <ListOrdered v-if="player.mode === 'sequential'" :size="15" />
          <Repeat v-else-if="player.mode === 'repeat-all'" :size="15" />
          <Repeat1 v-else-if="player.mode === 'repeat-one'" :size="15" />
          <Shuffle v-else :size="15" />
        </button>
        <button class="icon-btn player-skip" type="button" title="上一首" @click="player.prev()">
          <SkipBack :size="17" fill="currentColor" />
        </button>
        <button class="player-play" type="button" title="播放/暂停" @click="player.toggle()">
          <Loader2 v-if="player.loading" :size="18" class="spin" />
          <Pause v-else-if="player.isPlaying" :size="18" fill="currentColor" />
          <Play v-else :size="18" fill="currentColor" style="margin-left: 2px" />
        </button>
        <button class="icon-btn player-skip" type="button" title="下一首" @click="player.next()">
          <SkipForward :size="17" fill="currentColor" />
        </button>
      </div>
      <div class="player-progress">
        <span class="player-time">{{ formatTime(displayTime) }}</span>
        <input
          class="range"
          type="range"
          min="0"
          :max="maxDuration || 0"
          step="0.1"
          :value="displayTime"
          :style="progressStyle"
          aria-label="播放进度"
          @input="onSeekInput"
          @change="onSeekChange"
        />
        <span class="player-time">{{ formatTime(maxDuration) }}</span>
      </div>
    </div>

    <div class="player-right">
      <button class="icon-btn player-lyrics" type="button" title="歌词" @click="openNowPlaying">
        <MicVocal :size="16" />
      </button>
      <button
        class="icon-btn queue-toggle"
        :class="{ active: showQueue }"
        type="button"
        title="播放队列"
        @click="showQueue = !showQueue"
      >
        <ListMusic :size="16" />
        <span v-if="player.queue.length" class="queue-badge">{{ player.queue.length }}</span>
      </button>
      <button class="icon-btn" type="button" title="静音" @click="player.toggleMute()">
        <VolumeX v-if="player.muted || player.volume === 0" :size="16" />
        <Volume2 v-else :size="16" />
      </button>
      <input
        class="range player-volume"
        type="range"
        min="0"
        max="1"
        step="0.01"
        :value="player.muted ? 0 : player.volume"
        :style="volumeStyle"
        aria-label="音量"
        @input="onVolumeInput"
      />
    </div>

    <QueuePanel v-if="showQueue" @close="showQueue = false" />
  </div>
</template>

<style scoped>
.queue-toggle {
  position: relative;
}
.spin {
  animation: spin 0.9s linear infinite;
}
</style>