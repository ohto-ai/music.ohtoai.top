import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { ToastItem } from '../types'

let counter = 0

export const useToastStore = defineStore('toast', () => {
  const items = ref<ToastItem[]>([])

  function remove(id: number) {
    items.value = items.value.filter((item) => item.id !== id)
  }

  function push(message: string, type: ToastItem['type'] = 'info', duration = 3400) {
    const id = ++counter
    items.value.push({ id, message, type })
    if (duration > 0) {
      window.setTimeout(() => remove(id), duration)
    }
    return id
  }

  return { items, push, remove }
})