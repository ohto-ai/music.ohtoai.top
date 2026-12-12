<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Plus } from '@lucide/vue'
import Modal from './Modal.vue'
import type { Song } from '../types'
import { usePrefsStore } from '../stores/prefs'
import { useToastStore } from '../stores/toast'

const props = defineProps<{
  modelValue: boolean
  song: Song | null
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
}>()

const prefs = usePrefsStore()
const toast = useToastStore()
const newName = ref('')

const playlists = computed(() => prefs.playlists)

function add(playlistId: string) {
  if (!props.song) return
  const ok = prefs.addToPlaylist(playlistId, props.song.id, props.song)
  if (ok) toast.push('已添加到歌单', 'success', 2000)
  else toast.push('这首歌已经在歌单里了', 'info', 2000)
  emit('update:modelValue', false)
}

function createAndAdd() {
  const name = newName.value.trim()
  if (!name || !props.song) return
  const playlist = prefs.createPlaylist(name)
  prefs.addToPlaylist(playlist.id, props.song.id, props.song)
  newName.value = ''
  toast.push(`已创建歌单「${playlist.name}」`, 'success')
  emit('update:modelValue', false)
}
</script>

<template>
  <Modal
    :model-value="modelValue"
    title="添加到歌单"
    width="460px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="song" class="add-to-playlist-song">
      <div class="ellipsis" style="font-weight: 650">{{ song.title }}</div>
      <div class="dim ellipsis" style="font-size: 11px">{{ song.artist }}</div>
    </div>

    <div class="playlist-choices">
      <button
        v-for="playlist in playlists"
        :key="playlist.id"
        class="playlist-choice"
        type="button"
        @click="add(playlist.id)"
      >
        <span class="playlist-choice-name">{{ playlist.name }}</span>
        <span class="dim" style="font-size: 11px">{{ playlist.songIds.length }} 首</span>
        <Check
          v-if="song && playlist.songIds.includes(song.id)"
          :size="15"
          color="var(--accent)"
        />
      </button>
      <div v-if="!playlists.length" class="admin-empty" style="padding: 22px">
        还没有自建歌单，在下面新建一个吧。
      </div>
    </div>

    <div class="flex" style="gap: 8px; margin-top: 16px">
      <input
        v-model="newName"
        class="input"
        placeholder="新歌单名称"
        @keydown.enter.prevent="createAndAdd"
      />
      <button class="btn" type="button" :disabled="!newName.trim()" @click="createAndAdd">
        <Plus :size="15" />
        新建并添加
      </button>
    </div>
  </Modal>
</template>

<style scoped>
.add-to-playlist-song {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--surface);
  margin-bottom: 14px;
}
.playlist-choices {
  max-height: 300px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.playlist-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
  text-align: left;
}
.playlist-choice:hover {
  background: var(--surface-hover);
}
.playlist-choice-name {
  flex: 1;
  font-size: 12.5px;
  font-weight: 600;
}
</style>