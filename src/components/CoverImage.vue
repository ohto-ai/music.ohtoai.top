<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Music2 } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    src?: string | null
    alt?: string
    size?: number | string
    radius?: number | string
    iconSize?: number
  }>(),
  {
    alt: '',
    size: '100%',
    radius: 12,
    iconSize: 22,
  },
)

const failed = ref(false)
watch(
  () => props.src,
  () => {
    failed.value = false
  },
)

const style = computed(() => ({
  width: typeof props.size === 'number' ? `${props.size}px` : props.size,
  height: typeof props.size === 'number' ? `${props.size}px` : props.size,
  borderRadius: typeof props.radius === 'number' ? `${props.radius}px` : props.radius,
}))
</script>

<template>
  <div class="cover-image" :style="style">
    <img
      v-if="src && !failed"
      :src="src"
      :alt="alt"
      loading="lazy"
      decoding="async"
      @error="failed = true"
    />
    <div v-else class="cover-fallback">
      <Music2 :size="iconSize" />
    </div>
  </div>
</template>