<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AudioLines,
  Compass,
  Disc3,
  Heart,
  Home,
  ListMusic,
  MicVocal,
  Plus,
  Settings,
  Sparkles,
} from '@lucide/vue'
import { useLibraryStore } from '../stores/library'
import { usePrefsStore } from '../stores/prefs'

const library = useLibraryStore()
const prefs = usePrefsStore()
const router = useRouter()
const route = useRoute()

const creating = ref(false)
const newName = ref('')

const favoriteCount = computed(() => prefs.favoriteIds.length)

function createPlaylist() {
  const name = newName.value.trim()
  if (!name) {
    creating.value = false
    return
  }
  const playlist = prefs.createPlaylist(name)
  newName.value = ''
  creating.value = false
  router.push(`/my/${playlist.id}`)
}

function startCreate() {
  creating.value = true
  requestAnimationFrame(() => {
    document.getElementById('sidebar-new-playlist')?.focus()
  })
}
</script>

<template>
  <aside class="sidebar">
    <RouterLink to="/" class="logo">
      <span class="logo-mark"><AudioLines :size="19" /></span>
      <span>
        OhtoAi Music
        <span class="logo-sub">PERSONAL LIBRARY</span>
      </span>
    </RouterLink>

    <div class="sidebar-scroll">
      <div class="nav-section">
        <RouterLink to="/" class="nav-item" active-class="" exact-active-class="active">
          <Home :size="17" />
          <span class="nav-text">首页</span>
        </RouterLink>
        <RouterLink to="/songs" class="nav-item" active-class="active">
          <ListMusic :size="17" />
          <span class="nav-text">歌曲</span>
          <span class="nav-count">{{ library.stats.songCount }}</span>
        </RouterLink>
        <RouterLink to="/albums" class="nav-item" active-class="active">
          <Disc3 :size="17" />
          <span class="nav-text">专辑</span>
          <span class="nav-count">{{ library.stats.albumCount }}</span>
        </RouterLink>
        <RouterLink to="/artists" class="nav-item" active-class="active">
          <MicVocal :size="17" />
          <span class="nav-text">歌手</span>
          <span class="nav-count">{{ library.stats.artistCount }}</span>
        </RouterLink>
        <RouterLink to="/search" class="nav-item" active-class="active">
          <Sparkles :size="17" />
          <span class="nav-text">搜索</span>
        </RouterLink>
        <RouterLink to="/explore" class="nav-item" active-class="active">
          <Compass :size="17" />
          <span class="nav-text">探索在线音乐</span>
        </RouterLink>
      </div>

      <div class="nav-section">
        <div class="nav-section-title">我的音乐</div>
        <RouterLink to="/favorites" class="nav-item" active-class="active">
          <Heart :size="17" />
          <span class="nav-text">我喜欢的音乐</span>
          <span class="nav-count">{{ favoriteCount }}</span>
        </RouterLink>
      </div>

      <div class="nav-section">
        <div class="nav-section-title">
          我的歌单
          <span class="nav-create" title="新建歌单" @click.stop="startCreate">
            <Plus :size="13" />
          </span>
        </div>
        <input
          v-if="creating"
          id="sidebar-new-playlist"
          v-model="newName"
          class="input sidebar-input"
          placeholder="歌单名称，回车创建"
          @keydown.enter.prevent="createPlaylist"
          @keydown.esc="creating = false"
          @blur="createPlaylist"
        />
        <RouterLink
          v-for="playlist in prefs.playlists"
          :key="playlist.id"
          :to="`/my/${playlist.id}`"
          class="nav-item"
          active-class="active"
        >
          <ListMusic :size="16" />
          <span class="nav-text ellipsis">{{ playlist.name }}</span>
          <span class="nav-count">{{ playlist.songIds.length }}</span>
        </RouterLink>
        <div v-if="!prefs.playlists.length && !creating" class="dim" style="padding: 6px 12px; font-size: 11px">
          还没有自建歌单
        </div>
      </div>

      <div v-if="library.playlists.length" class="nav-section">
        <div class="nav-section-title">公开歌单</div>
        <RouterLink
          v-for="playlist in library.playlists"
          :key="playlist.id"
          :to="`/playlists/${playlist.id}`"
          class="nav-item"
          active-class="active"
        >
          <Disc3 :size="16" />
          <span class="nav-text ellipsis">{{ playlist.name }}</span>
          <span class="nav-count">{{ playlist.songIds.length }}</span>
        </RouterLink>
      </div>

      <div v-if="!library.stats.songCount" class="storage-note" style="margin: 12px 6px">
        曲库还是空的。管理端上传本地歌曲；访客可以在「探索」页搜索网易云 / 酷狗。
      </div>
    </div>

    <div class="sidebar-footer">
      <RouterLink to="/admin" class="nav-item" style="flex: 1" :class="{ active: route.path.startsWith('/admin') }">
        <Settings :size="16" />
        <span class="nav-text">管理</span>
      </RouterLink>
      <span class="badge" style="text-transform: none">CF</span>
    </div>
  </aside>
</template>