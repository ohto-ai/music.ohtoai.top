<script setup lang="ts">
import { AlertCircle, CheckCircle2, Info, X } from '@lucide/vue'
import { useToastStore } from '../stores/toast'

const toast = useToastStore()
</script>

<template>
  <Teleport to="body">
    <div class="toast-host">
      <TransitionGroup name="toast" tag="div" class="flex" style="flex-direction: column; gap: 8px">
        <div v-for="item in toast.items" :key="item.id" class="toast" :class="item.type">
          <CheckCircle2 v-if="item.type === 'success'" :size="16" color="var(--success)" />
          <AlertCircle v-else-if="item.type === 'error'" :size="16" color="var(--danger)" />
          <Info v-else :size="16" color="var(--accent)" />
          <span style="flex: 1">{{ item.message }}</span>
          <X class="toast-close" :size="14" @click="toast.remove(item.id)" />
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>