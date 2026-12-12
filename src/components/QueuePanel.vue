<script setup lang="ts">
import { ListMusic, Trash2, X } from '@lucide/vue'
import CoverImage from './CoverImage.vue'
import { usePlayerStore } from '../stores/player'
import { useToastStore } from '../stores/toast'

const emit = defineEmits<{
  (event: 'close'): void
}>()

const player = usePlayerStore()
const toast = useToastStore()

function clear() {
  player.clearQueue()
  toast.push('已清空播放队列', 'info', 2000)
  emit('close')
}
</script>

<template>
  <div class="queue-panel" @click.stop>
    <div class="queue-head">
      <span class="flex-center gap-8">
        <ListMusic :size="15" />
        播放队列
        <span class="dim" style="font-weight: 500">{{ player.queue.length }}</span>
      </span>
      <span class="flex-center gap-8">
        <button class="icon-btn" type="button" title="清空队列" @click="clear">
          <Trash2 :size="14" />
        </button>
        <button class="icon-btn" type="button" title="关闭" @click="emit('close')">
          <X :size="15" />
        </button>
      </span>
    </div>
    <div class="queue-list">
      <div
        v-for="(song, index) in player.queue"
        :key="`${song.id}-${index}`"
        class="queue-row"
        :class="{ 'is-active': index === player.currentIndex }"
        @click="player.jumpTo(index)"
      >
        <CoverImage :src="song.coverUrl" :size="34" :radius="7" :icon-size="14" />
        <div class="queue-row-text">
          <div class="queue-row-title">{{ song.title }}</div>
          <div class="queue-row-artist">{{ song.artist }}</div>
        </div>
        <button
          class="icon-btn"
          type="button"
          title="从队列移除"
          @click.stop="player.removeFromQueue(index)"
        >
          <X :size="13" />
        </button>
      </div>
      <div v-if="!player.queue.length" class="empty" style="padding: 34px 12px">
        <div class="empty-icon"><ListMusic :size="22" /></div>
        <div class="empty-title">队列是空的</div>
      </div>
    </div>
  </div>
</template>