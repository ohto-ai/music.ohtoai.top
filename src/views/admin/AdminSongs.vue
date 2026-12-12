<script setup lang="ts">
import { computed, ref } from 'vue'
import { Pencil, Play, Search, Trash2, Upload } from '@lucide/vue'
import CoverImage from '../../components/CoverImage.vue'
import AdminSongEditor from './AdminSongEditor.vue'
import { api } from '../../api'
import type { AdminSong } from '../../types'
import { useAdminStore } from '../../stores/admin'
import { usePlayerStore } from '../../stores/player'
import { useToastStore } from '../../stores/toast'
import { formatTimeFromMs, normalizeText, sourceLabel } from '../../utils/format'

const admin = useAdminStore()
const player = usePlayerStore()
const toast = useToastStore()

const query = ref('')
const sourceFilter = ref<'all' | 'r2' | 'netease' | 'kugou'>('all')
const editorOpen = ref(false)
const editorSong = ref<AdminSong | null>(null)

const songs = computed(() => admin.data?.songs ?? [])

const filtered = computed(() => {
  const q = normalizeText(query.value)
  return songs.value.filter((song) => {
    if (sourceFilter.value !== 'all' && song.source !== sourceFilter.value) return false
    if (!q) return true
    return normalizeText(`${song.title} ${song.artist} ${song.album}`).includes(q)
  })
})

function openEditor(song: AdminSong) {
  editorSong.value = song
  editorOpen.value = true
}

async function onUpdated(song: AdminSong) {
  editorSong.value = song
  await admin.refresh()
}

async function removeSong(song: AdminSong) {
  if (!window.confirm(`删除「${song.title}」？${song.source === 'r2' ? '音频与封面会从 R2 一并删除。' : ''}`)) {
    return
  }
  try {
    await api.admin.deleteSong(song.id)
    if (editorSong.value?.id === song.id) editorOpen.value = false
    await admin.refresh()
    toast.push('歌曲已删除', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '删除失败', 'error')
  }
}

function play(song: AdminSong) {
  player.playSong(song)
}
</script>

<template>
  <div>
    <div class="admin-toolbar">
      <div class="search-box" style="margin: 0">
        <Search :size="15" />
        <input v-model="query" class="input" placeholder="搜索标题、歌手或专辑" />
      </div>
      <select v-model="sourceFilter" class="select" style="width: 132px">
        <option value="all">全部来源</option>
        <option value="r2">本地 R2</option>
        <option value="netease">网易云</option>
        <option value="kugou">酷狗</option>
      </select>
      <span class="dim" style="font-size: 11px">{{ filtered.length }} 首</span>
      <div class="spacer"></div>
      <RouterLink to="/admin/upload" class="btn btn-primary btn-sm">
        <Upload :size="14" />
        上传音乐
      </RouterLink>
    </div>

    <div v-if="admin.loading && !admin.data" class="admin-card">
      <div class="skeleton" style="height: 120px"></div>
    </div>

    <div v-else-if="filtered.length" class="admin-card" style="padding: 6px 10px">
      <table class="admin-table">
        <thead>
          <tr>
            <th>歌曲</th>
            <th class="hide-mobile">专辑</th>
            <th>来源</th>
            <th class="hide-mobile">时长</th>
            <th class="hide-mobile">歌词</th>
            <th style="text-align: right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="song in filtered" :key="song.id">
            <td>
              <div class="cell-main">
                <CoverImage :src="song.coverUrl" :size="38" :radius="7" :icon-size="14" />
                <div style="min-width: 0">
                  <div class="cell-title">{{ song.title }}</div>
                  <div class="cell-sub">{{ song.artist || '未知歌手' }}</div>
                </div>
              </div>
            </td>
            <td class="hide-mobile">
              <div class="cell-sub" style="max-width: 220px">{{ song.album || '—' }}</div>
            </td>
            <td>
              <span class="badge badge-source" :class="song.source === 'r2' ? 'local' : song.source">
                {{ sourceLabel(song.source) }}
              </span>
            </td>
            <td class="hide-mobile">
              <span class="dim" style="font-size: 11px">{{ formatTimeFromMs(song.durationMs) }}</span>
            </td>
            <td class="hide-mobile">
              <span v-if="song.hasLrc" class="badge badge-synced">有</span>
              <span v-else class="dim" style="font-size: 11px">—</span>
            </td>
            <td>
              <div class="cell-actions">
                <button class="icon-btn" type="button" title="播放" @click="play(song)">
                  <Play :size="15" />
                </button>
                <button class="icon-btn" type="button" title="编辑" @click="openEditor(song)">
                  <Pencil :size="15" />
                </button>
                <button class="icon-btn" type="button" title="删除" @click="removeSong(song)">
                  <Trash2 :size="15" />
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-else class="admin-card admin-empty">
      <div style="font-weight: 650; color: var(--text-2); margin-bottom: 4px">
        {{ songs.length ? '没有匹配的歌曲' : '曲库还是空的' }}
      </div>
      <div>上传本地音乐；访客可以在「探索」页自己搜索网易云 / 酷狗。</div>
      <div class="flex gap-8" style="justify-content: center; margin-top: 16px">
        <RouterLink to="/admin/upload" class="btn btn-primary btn-sm">
          <Upload :size="14" />
          上传音乐
        </RouterLink>
      </div>
    </div>

    <AdminSongEditor v-model="editorOpen" :song="editorSong" @updated="onUpdated" />
  </div>
</template>