<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  ArrowDown,
  ArrowUp,
  ListMusic,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from '@lucide/vue'
import Modal from '../../components/Modal.vue'
import CoverImage from '../../components/CoverImage.vue'
import { api } from '../../api'
import type { Playlist } from '../../types'
import { useAdminStore } from '../../stores/admin'
import { useLibraryStore } from '../../stores/library'
import { useToastStore } from '../../stores/toast'
import { normalizeText } from '../../utils/format'

const admin = useAdminStore()
const library = useLibraryStore()
const toast = useToastStore()

const newName = ref('')
const creating = ref(false)

const editing = ref<Playlist | null>(null)
const editorOpen = ref(false)
const draftName = ref('')
const draftDescription = ref('')
const draftSongIds = ref<string[]>([])
const pickerQuery = ref('')
const saving = ref(false)
const aiBusy = ref(false)
let aiSeq = 0

const playlists = computed(() => admin.data?.playlists ?? [])

const currentSongs = computed(() =>
  draftSongIds.value
    .map((id) => library.songMap.get(id))
    .filter((song): song is NonNullable<typeof song> => Boolean(song)),
)

const pickerSongs = computed(() => {
  const q = normalizeText(pickerQuery.value)
  return library.songs
    .filter((song) => !draftSongIds.value.includes(song.id))
    .filter((song) =>
      q ? normalizeText(`${song.title} ${song.artist} ${song.album}`).includes(q) : true,
    )
    .slice(0, 80)
})

async function createPlaylist() {
  const name = newName.value.trim()
  if (!name || creating.value) return
  creating.value = true
  try {
    const playlist = await api.admin.createPlaylist(name)
    newName.value = ''
    await admin.refresh()
    toast.push(`歌单「${playlist.name}」已创建`, 'success')
    openEdit(playlist)
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '创建失败', 'error')
  } finally {
    creating.value = false
  }
}

function openEdit(playlist: Playlist) {
  editing.value = playlist
  draftName.value = playlist.name
  draftDescription.value = playlist.description || ''
  draftSongIds.value = [...playlist.songIds]
  pickerQuery.value = ''
  aiSeq += 1
  aiBusy.value = false
  editorOpen.value = true
}

async function suggestDescription() {
  if (aiBusy.value || saving.value) return
  if (!draftName.value.trim() && draftSongIds.value.length === 0) {
    toast.push('先填写歌单名称或添加歌曲，再让 AI 生成简介', 'error')
    return
  }
  const seq = ++aiSeq
  aiBusy.value = true
  try {
    const result = await api.admin.suggestPlaylistDescription(
      draftName.value.trim(),
      draftSongIds.value,
    )
    if (seq !== aiSeq || !editorOpen.value) return
    draftDescription.value = result.description
    toast.push('已生成简介，保存歌单后生效', 'success')
  } catch (error) {
    if (seq === aiSeq && editorOpen.value) {
      toast.push(error instanceof Error ? error.message : '生成失败', 'error')
    }
  } finally {
    if (seq === aiSeq) aiBusy.value = false
  }
}

function addSong(songId: string) {
  if (!draftSongIds.value.includes(songId)) draftSongIds.value = [...draftSongIds.value, songId]
}

function removeSong(songId: string) {
  draftSongIds.value = draftSongIds.value.filter((id) => id !== songId)
}

function moveSong(songId: string, direction: -1 | 1) {
  const index = draftSongIds.value.indexOf(songId)
  const target = index + direction
  if (index < 0 || target < 0 || target >= draftSongIds.value.length) return
  const ids = [...draftSongIds.value]
  ;[ids[index], ids[target]] = [ids[target], ids[index]]
  draftSongIds.value = ids
}

async function savePlaylist() {
  if (!editing.value) return
  if (!draftName.value.trim()) {
    toast.push('歌单名称不能为空', 'error')
    return
  }
  saving.value = true
  try {
    await api.admin.updatePlaylist(editing.value.id, draftName.value.trim(), draftDescription.value)
    await api.admin.setPlaylistSongs(editing.value.id, draftSongIds.value)
    await admin.refresh()
    editorOpen.value = false
    toast.push('歌单已保存', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '保存失败', 'error')
  } finally {
    saving.value = false
  }
}

async function removePlaylist(playlist: Playlist) {
  if (!window.confirm(`删除公开歌单「${playlist.name}」？歌曲本身不会被删除。`)) return
  try {
    await api.admin.deletePlaylist(playlist.id)
    await admin.refresh()
    toast.push('歌单已删除', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '删除失败', 'error')
  }
}
</script>

<template>
  <div>
    <div class="admin-card">
      <h2 class="admin-card-title">公开歌单</h2>
      <p class="admin-card-desc">
        这些歌单会展示在所有访客的侧边栏与首页。访客自己的收藏和歌单保存在各自浏览器里。
      </p>
      <div class="flex gap-8" style="max-width: 480px">
        <input
          v-model="newName"
          class="input"
          placeholder="新歌单名称"
          @keydown.enter.prevent="createPlaylist"
        />
        <button class="btn btn-primary" type="button" :disabled="creating || !newName.trim()" @click="createPlaylist">
          <Plus :size="15" />
          新建
        </button>
      </div>
    </div>

    <div v-if="playlists.length" class="card-grid" style="grid-template-columns: repeat(auto-fill, minmax(280px, 1fr))">
      <div v-for="playlist in playlists" :key="playlist.id" class="admin-card" style="margin-bottom: 0">
        <div class="flex-center gap-12" style="align-items: flex-start">
          <CoverImage :src="playlist.coverUrl" :size="56" :radius="10" :icon-size="20" />
          <div style="flex: 1; min-width: 0">
            <div style="font-weight: 700" class="ellipsis">{{ playlist.name }}</div>
            <div class="dim" style="font-size: 11px">{{ playlist.songIds.length }} 首歌曲</div>
            <div v-if="playlist.description" class="dim ellipsis" style="font-size: 11px; margin-top: 2px">
              {{ playlist.description }}
            </div>
          </div>
        </div>
        <div class="flex gap-8" style="margin-top: 14px; justify-content: flex-end">
          <button class="btn btn-sm" type="button" @click="openEdit(playlist)">
            <Pencil :size="13" />
            编辑
          </button>
          <button class="btn btn-sm btn-danger" type="button" @click="removePlaylist(playlist)">
            <Trash2 :size="13" />
          </button>
        </div>
      </div>
    </div>

    <div v-else class="admin-card admin-empty">
      <ListMusic :size="24" style="opacity: 0.4; margin-bottom: 8px" />
      <div>还没有公开歌单。创建一个，把喜欢的歌曲整理成主题。</div>
    </div>

    <Modal v-model="editorOpen" :title="`编辑歌单${editing ? ` · ${editing.name}` : ''}`" width="920px">
      <div class="form-grid" style="margin-bottom: 16px">
        <label class="form-field">
          <span class="form-label">歌单名称</span>
          <input v-model="draftName" class="input" />
        </label>
        <div class="form-field">
          <span class="form-label-row">
            <label class="form-label" for="playlist-description">简介</label>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              :disabled="aiBusy || saving"
              title="让 Workers AI 根据歌单名称和歌曲生成一句简介"
              @click="suggestDescription"
            >
              <Sparkles :size="13" color="var(--accent)" />
              {{ aiBusy ? '生成中…' : 'AI 生成' }}
            </button>
          </span>
          <input
            id="playlist-description"
            v-model="draftDescription"
            class="input"
            maxlength="500"
            placeholder="可选"
          />
        </div>
      </div>

      <div class="playlist-editor">
        <div class="playlist-picker">
          <div class="search-box" style="margin: 0 0 8px; max-width: none">
            <Search :size="14" />
            <input v-model="pickerQuery" class="input" placeholder="搜索曲库，点击添加" style="height: 34px" />
          </div>
          <div class="playlist-picker-list">
            <button
              v-for="song in pickerSongs"
              :key="song.id"
              class="playlist-picker-row"
              type="button"
              @click="addSong(song.id)"
            >
              <CoverImage :src="song.coverUrl" :size="30" :radius="6" :icon-size="12" />
              <span style="min-width: 0; flex: 1; text-align: left">
                <span class="ellipsis" style="display: block; font-size: 12px; font-weight: 600">{{ song.title }}</span>
                <span class="dim ellipsis" style="display: block; font-size: 10.5px">{{ song.artist }}</span>
              </span>
              <Plus :size="14" color="var(--accent)" />
            </button>
            <div v-if="!pickerSongs.length" class="dim" style="padding: 16px; font-size: 11px; text-align: center">
              没有可添加的歌曲
            </div>
          </div>
        </div>

        <div class="playlist-current">
          <div class="flex-center" style="justify-content: space-between; margin-bottom: 8px">
            <span style="font-size: 12px; font-weight: 700">已选 {{ draftSongIds.length }} 首</span>
          </div>
          <div class="playlist-current-list">
            <div v-for="(song, index) in currentSongs" :key="song.id" class="playlist-current-row">
              <span class="dim" style="width: 20px; font-size: 10px; text-align: right">{{ index + 1 }}</span>
              <CoverImage :src="song.coverUrl" :size="30" :radius="6" :icon-size="12" />
              <span style="min-width: 0; flex: 1">
                <span class="ellipsis" style="display: block; font-size: 12px; font-weight: 600">{{ song.title }}</span>
                <span class="dim ellipsis" style="display: block; font-size: 10.5px">{{ song.artist }}</span>
              </span>
              <button class="icon-btn" type="button" title="上移" @click="moveSong(song.id, -1)">
                <ArrowUp :size="13" />
              </button>
              <button class="icon-btn" type="button" title="下移" @click="moveSong(song.id, 1)">
                <ArrowDown :size="13" />
              </button>
              <button class="icon-btn" type="button" title="移除" @click="removeSong(song.id)">
                <X :size="13" />
              </button>
            </div>
            <div v-if="!currentSongs.length" class="dim" style="padding: 16px; font-size: 11px; text-align: center">
              从左侧搜索并添加歌曲
            </div>
          </div>
        </div>
      </div>

      <template #footer>
        <button class="btn" type="button" @click="editorOpen = false">取消</button>
        <button class="btn btn-primary" type="button" :disabled="saving" @click="savePlaylist">
          {{ saving ? '保存中…' : '保存歌单' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.form-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 24px;
}
.form-label-row .btn-sm {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
}
.playlist-editor {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 16px;
  min-height: 300px;
}
.playlist-picker,
.playlist-current {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 10px;
  min-width: 0;
}
.playlist-picker-list,
.playlist-current-list {
  max-height: 320px;
  overflow-y: auto;
}
.playlist-picker-row,
.playlist-current-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 5px 6px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.playlist-picker-row:hover,
.playlist-current-row:hover {
  background: var(--surface-hover);
}
.playlist-current-row .icon-btn {
  width: 24px;
  height: 24px;
}
@media (max-width: 720px) {
  .playlist-editor {
    grid-template-columns: 1fr;
  }
}
</style>