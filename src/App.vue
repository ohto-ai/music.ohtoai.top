<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppSidebar from './components/AppSidebar.vue'
import AppTopbar from './components/AppTopbar.vue'
import MobileNav from './components/MobileNav.vue'
import PlayerBar from './components/PlayerBar.vue'
import ToastHost from './components/ToastHost.vue'
import { useLibraryStore } from './stores/library'
import { usePlayerStore } from './stores/player'
import { usePrefsStore } from './stores/prefs'
import { useToastStore } from './stores/toast'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const player = usePlayerStore()
const prefs = usePrefsStore()
const toast = useToastStore()

const isAdmin = computed(() => route.path.startsWith('/admin'))
const isNowPlaying = computed(() => route.name === 'now')
const pageKey = computed(() => route.path)

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  if (!element) return false
  const tag = element.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    element.isContentEditable
  )
}

function onKeydown(event: KeyboardEvent) {
  if (isTypingTarget(event.target)) return
  if (event.metaKey || event.ctrlKey || event.altKey) {
    if (event.ctrlKey && event.key === 'ArrowRight') {
      event.preventDefault()
      player.next()
    } else if (event.ctrlKey && event.key === 'ArrowLeft') {
      event.preventDefault()
      player.prev()
    }
    return
  }

  switch (event.key) {
    case ' ':
      event.preventDefault()
      player.toggle()
      break
    case 'ArrowRight':
      if (event.shiftKey) {
        event.preventDefault()
        player.next()
      } else {
        event.preventDefault()
        player.seek(player.currentTime + 5)
      }
      break
    case 'ArrowLeft':
      if (event.shiftKey) {
        event.preventDefault()
        player.prev()
      } else {
        event.preventDefault()
        player.seek(player.currentTime - 5)
      }
      break
    case 'ArrowUp':
      event.preventDefault()
      player.setVolume(player.volume + 0.05)
      break
    case 'ArrowDown':
      event.preventDefault()
      player.setVolume(player.volume - 0.05)
      break
    case 'm':
    case 'M':
      player.toggleMute()
      break
    case '/':
      event.preventDefault()
      document.getElementById('global-search')?.focus()
      break
  }
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  try {
    await library.load()
    const allSongs = new Map(library.songMap)
    for (const [id, song] of Object.entries(prefs.externalSongs)) {
      allSongs.set(id, song)
    }
    player.restore(allSongs)
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '加载曲库失败', 'error')
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div v-if="!isAdmin" class="app-shell" :class="{ 'has-player': player.currentSong, 'is-now-playing': isNowPlaying }">
    <AppSidebar v-if="!isNowPlaying" />
    <div class="app-main">
      <AppTopbar v-if="!isNowPlaying" />
      <main class="page-scroll" :class="{ 'now-playing-scroll': isNowPlaying }">
        <router-view v-slot="{ Component }">
          <transition name="page" mode="out-in">
            <component :is="Component" :key="pageKey" />
          </transition>
        </router-view>
      </main>
    </div>
    <PlayerBar v-if="!isNowPlaying" />
    <MobileNav v-if="!isNowPlaying" />
    <ToastHost />
  </div>

  <div v-else class="admin-root">
    <router-view v-slot="{ Component }">
      <component :is="Component" />
    </router-view>
    <ToastHost />
  </div>
</template>