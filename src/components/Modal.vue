<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue'
import { X } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    title?: string
    width?: string
    closeable?: boolean
  }>(),
  {
    title: '',
    width: '580px',
    closeable: true,
  },
)

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
}>()

function close() {
  if (props.closeable) emit('update:modelValue', false)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && props.modelValue) close()
}

watch(
  () => props.modelValue,
  (value) => {
    document.body.style.overflow = value ? 'hidden' : ''
    if (value) window.addEventListener('keydown', onKeydown)
    else window.removeEventListener('keydown', onKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  document.body.style.overflow = ''
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="modelValue"
        class="modal-backdrop"
        @click.self="close"
        @keydown.esc="close"
      >
        <div class="modal-card" :style="{ '--modal-width': width }">
          <div v-if="title || closeable" class="modal-head">
            <div class="modal-title">{{ title }}</div>
            <button v-if="closeable" class="icon-btn modal-close" type="button" @click="close">
              <X :size="17" />
            </button>
          </div>
          <div class="modal-body">
            <slot />
          </div>
          <div v-if="$slots.footer" class="modal-foot">
            <slot name="footer" />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>