<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ArrowRight, Search, Settings } from '@lucide/vue'

const router = useRouter()
const route = useRoute()
const query = ref('')

watch(
  () => route.query.q,
  (value) => {
    query.value = typeof value === 'string' ? value : ''
  },
  { immediate: true },
)

function submit() {
  const q = query.value.trim()
  if (!q) return
  router.push({ name: 'search', query: { q } })
}

function focusSearch() {
  document.getElementById('global-search')?.focus()
}

onMounted(() => {
  if (route.name === 'search') focusSearch()
})
</script>

<template>
  <header class="topbar">
    <div class="topbar-nav">
      <button class="icon-btn" type="button" title="后退" @click="router.back()">
        <ArrowLeft :size="17" />
      </button>
      <button class="icon-btn" type="button" title="前进" @click="router.forward()">
        <ArrowRight :size="17" />
      </button>
    </div>

    <div class="search-box">
      <Search :size="16" />
      <input
        id="global-search"
        v-model="query"
        class="input"
        type="search"
        placeholder="搜索歌曲、专辑或歌手"
        autocomplete="off"
        @keydown.enter.prevent="submit"
      />
      <span class="search-hint">/</span>
    </div>

    <div class="topbar-right">
      <RouterLink to="/admin" class="topbar-admin">
        <Settings :size="15" />
        <span>管理</span>
      </RouterLink>
    </div>
  </header>
</template>