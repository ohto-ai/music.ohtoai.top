<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { ComponentPublicInstance } from 'vue'
import { MicVocal } from '@lucide/vue'
import { activeLineIndex, parseLrc } from '../utils/lrc'

const props = defineProps<{
  lrc: string
  translation?: string
  currentTimeMs: number
  loading?: boolean
}>()

const emit = defineEmits<{
  (event: 'seek', timeMs: number): void
}>()

const container = ref<HTMLElement | null>(null)
const lineRefs = new Map<number, HTMLElement>()

const lines = computed(() => parseLrc(props.lrc, props.translation))
const activeIndex = computed(() => activeLineIndex(lines.value, props.currentTimeMs))
const rawLines = computed(() => (props.lrc || '').split(/\r?\n/).filter((line) => line.trim()))

function setLineRef(index: number, element: Element | ComponentPublicInstance | null) {
  if (element instanceof HTMLElement) lineRefs.set(index, element)
  else lineRefs.delete(index)
}

function scrollToActive() {
  const index = activeIndex.value
  if (index < 0) return
  const element = lineRefs.get(index)
  const box = container.value
  if (!element || !box) return
  const top = element.offsetTop - box.clientHeight / 2 + element.clientHeight / 2
  box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
}

watch([activeIndex, () => lines.value.length], () => {
  nextTick(scrollToActive)
})

onBeforeUnmount(() => lineRefs.clear())
</script>

<template>
  <div class="lyrics-wrap">
    <div v-if="loading" class="lyrics-loading">
      <span class="spinner"></span>
      <span>正在加载歌词…</span>
    </div>
    <div v-else-if="lines.length" ref="container" class="now-lyrics">
      <div
        v-for="(line, index) in lines"
        :key="`${line.timeMs}-${index}`"
        :ref="(el) => setLineRef(index, el)"
        class="lyric-line"
        :class="{ active: index === activeIndex }"
        @click="emit('seek', line.timeMs)"
      >
        {{ line.text }}
        <span v-if="line.translation" class="lyric-translation">{{ line.translation }}</span>
      </div>
    </div>
    <div v-else-if="rawLines.length" class="now-lyrics raw-lyrics">
      <div v-for="(line, index) in rawLines" :key="index" class="lyric-line static">{{ line }}</div>
    </div>
    <div v-else class="now-empty-lyrics">
      <div>
        <MicVocal :size="28" style="opacity: 0.5; margin-bottom: 10px" />
        <div>暂无歌词</div>
        <div class="dim" style="font-size: 11px; margin-top: 4px">
          管理端可以上传 .lrc 或在线搜索歌词
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.lyrics-wrap {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.lyrics-loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--text-3);
  font-size: 12px;
}
.now-lyrics {
  flex: 1;
}
.raw-lyrics .lyric-line.static {
  cursor: default;
  color: rgba(255, 255, 255, 0.55);
}
</style>