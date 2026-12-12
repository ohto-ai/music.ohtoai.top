<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Check, ListMusic, Pencil, Play, Shuffle, Trash2, X } from '@lucide/vue'
import CoverImage from '../components/CoverImage.vue'
import SongList from '../components/SongList.vue'
import { useLibraryStore } from '../stores/library'
import { usePlayerStore } from '../stores/player'
import { usePrefsStore } from '../stores/prefs'
import { useToastStore } from '../stores/toast'
import { formatLongDuration } from '../utils/format'

const route = useRoute()
const router = useRouter()
const library = useLibraryStore()
const player = usePlayerStore()
const prefs = usePrefsStore()
const toast = useToastStore()

const playlist = computed(() => prefs.playlists.find((item) => item.id === String(route.params.id)))
const songs = computed(() =>
  playlist.value ? prefs.resolveSongs(playlist.value.songIds, library.songMap) : [],
)
const totalDuration = computed(() => songs.value.reduce((sum, song) => sum + song.durationMs, 0))

const editing = ref(false)
const draftName = ref('')

function beginRename() {
  draftName.value = playlist.value?.name || ''
  editing.value = true
}
function saveRename() {
  if (!playlist.value) return
  const name = draftName.value.trim()
  if (name) prefs.renamePlaylist(playlist.value.id, name)
  editing.value = false
}
function removePlaylist() {
  if (!playlist.value) return
  if (!window.confirm(`删除歌单「${playlist.value.name}」？`)) return
  prefs.deletePlaylist(playlist.value.id)
  toast.push('已删除歌单', 'success')
  router.push('/favorites')
}

function playAll() {
  if (songs.value.length) player.playSongs(songs.value, 0)
}
function shuffleAll() {
  const list = [...songs.value]
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  if (list.length) player.playSongs(list, 0)
}
</script>

<template>
  <div class="page">
    <template v-if="playlist">
      <div class="page-header" style="align-items: flex-end; margin-top: 18px">
        <div class="flex gap-12" style="align-items: flex-end; gap: 24px; flex-wrap: wrap">
          <CoverImage
            :src="songs[0]?.coverUrl"
            :size="170"
            :radius="16"
            :icon-size="46"
            style="box-shadow: 0 24px 60px rgba(0,0,0,.45)"
          />
          <div style="max-width: 620px">
            <div class="dim" style="font-size: 10px; letter-spacing: .16em; font-weight: 700">MY PLAYLIST</div>
            <div v-if="editing" class="flex-center gap-8" style="margin-top: 6px">
              <input
                v-model="draftName"
                class="input"
                style="font-size: 22px; font-weight: 750; height: 44px; max-width: 360px"
                @keydown.enter.prevent="saveRename"
                @keydown.esc="editing = false"
              />
              <button class="icon-btn" type="button" @click="saveRename">
                <Check :size="17" />
              </button>
              <button class="icon-btn" type="button" @click="editing = false">
                <X :size="17" />
              </button>
            </div>
            <h1 v-else class="page-title" style="margin-top: 6px">
              {{ playlist.name }}
              <button class="icon-btn" type="button" title="重命名" style="vertical-align: 4px" @click="beginRename">
                <Pencil :size="15" />
              </button>
            </h1>
            <div class="muted" style="margin-top: 8px; font-size: 12px">
              {{ songs.length }} 首歌曲 · {{ formatLongDuration(totalDuration) }}
            </div>
            <div class="dim" style="font-size: 11px; margin-top: 4px">
              保存在当前浏览器 · 右键歌曲可以从歌单移除
            </div>
          </div>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" type="button" :disabled="!songs.length" @click="playAll">
            <Play :size="15" fill="currentColor" />
            播放歌单
          </button>
          <button class="btn" type="button" :disabled="!songs.length" @click="shuffleAll">
            <Shuffle :size="15" />
          </button>
          <button class="btn btn-danger" type="button" @click="removePlaylist">
            <Trash2 :size="15" />
          </button>
        </div>
      </div>

      <SongList
        :songs="songs"
        :local-playlist-id="playlist.id"
        empty-text="歌单还是空的，在歌曲右键菜单里添加"
      />
    </template>

    <div v-else class="empty">
      <div class="empty-icon"><ListMusic :size="24" /></div>
      <div class="empty-title">找不到这个歌单</div>
      <div class="empty-desc">它可能已经被删除，或者只存在于另一台设备。</div>
    </div>
  </div>
</template>