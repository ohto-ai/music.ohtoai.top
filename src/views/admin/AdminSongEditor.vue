<script setup lang="ts">
import { reactive, ref, watch } from 'vue'
import {
  Image,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  Wand2,
} from '@lucide/vue'
import Modal from '../../components/Modal.vue'
import CoverImage from '../../components/CoverImage.vue'
import { api } from '../../api'
import type { AdminSong, LyricsCandidate } from '../../types'
import { useToastStore } from '../../stores/toast'
import { formatTimeFromMs, sourceLabel } from '../../utils/format'

const props = defineProps<{
  modelValue: boolean
  song: AdminSong | null
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'updated', song: AdminSong): void
}>()

const toast = useToastStore()

const current = ref<AdminSong | null>(null)
const form = reactive({
  title: '',
  artist: '',
  album: '',
  albumArtist: '',
  trackNo: null as number | null,
  discNo: null as number | null,
  year: null as number | null,
  genre: '',
})

const lrc = ref('')
const translation = ref('')
const saving = ref(false)
const coverBusy = ref(false)
const lyricsBusy = ref(false)
const lyricsSearchOpen = ref(false)
const lyricsLoading = ref(false)
const searchError = ref('')
const candidates = ref<LyricsCandidate[]>([])

const coverInput = ref<HTMLInputElement | null>(null)
const lrcInput = ref<HTMLInputElement | null>(null)

function syncForm(song: AdminSong) {
  form.title = song.title
  form.artist = song.artist
  form.album = song.album
  form.albumArtist = song.albumArtist
  form.trackNo = song.trackNo
  form.discNo = song.discNo
  form.year = song.year
  form.genre = song.genre
}

watch(
  () => [props.modelValue, props.song?.id] as const,
  ([open]) => {
    if (!open || !props.song) return
    current.value = props.song
    syncForm(props.song)
    lrc.value = props.song.lrc || ''
    translation.value = props.song.lrcTranslation || ''
    lyricsSearchOpen.value = false
    candidates.value = []
    searchError.value = ''
  },
  { immediate: true },
)

function close() {
  emit('update:modelValue', false)
}

function applyUpdated(song: AdminSong) {
  current.value = song
  emit('updated', song)
}

async function saveMeta() {
  if (!current.value) return
  saving.value = true
  try {
    const updated = await api.admin.updateSong(current.value.id, { ...form })
    applyUpdated(updated)
    syncForm(updated)
    toast.push('歌曲信息已保存', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '保存失败', 'error')
  } finally {
    saving.value = false
  }
}

async function onCoverFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !current.value) return
  coverBusy.value = true
  try {
    const updated = await api.admin.uploadCover(current.value.id, file, 'custom')
    applyUpdated(updated)
    toast.push('自定义封面已更新', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '封面上传失败', 'error')
  } finally {
    coverBusy.value = false
  }
}

async function coverAction(action: 'restore' | 'remove-custom' | 'remove') {
  if (!current.value) return
  coverBusy.value = true
  try {
    const updated =
      action === 'restore'
        ? await api.admin.restoreCover(current.value.id)
        : action === 'remove-custom'
          ? await api.admin.removeCustomCover(current.value.id)
          : await api.admin.removeCover(current.value.id)
    applyUpdated(updated)
    toast.push(action === 'restore' ? '已还原原始封面' : '封面已移除', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '操作失败', 'error')
  } finally {
    coverBusy.value = false
  }
}

async function saveLyrics(showToast = true) {
  if (!current.value) return
  lyricsBusy.value = true
  try {
    await api.admin.saveLyrics(current.value.id, lrc.value, translation.value)
    const updated: AdminSong = {
      ...current.value,
      lrc: lrc.value.trim() || null,
      lrcTranslation: translation.value.trim() || null,
      hasLrc: Boolean(lrc.value.trim()),
    }
    applyUpdated(updated)
    if (showToast) toast.push('歌词已保存', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '歌词保存失败', 'error')
  } finally {
    lyricsBusy.value = false
  }
}

function clearLyrics() {
  lrc.value = ''
  translation.value = ''
  void saveLyrics()
}

async function onLrcFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  lrc.value = await file.text()
  toast.push(`已读取 ${file.name}，记得保存`, 'info')
}

async function searchLyrics() {
  if (!current.value) return
  lyricsSearchOpen.value = true
  lyricsLoading.value = true
  searchError.value = ''
  candidates.value = []
  try {
    const result = await api.admin.searchLyrics({ songId: current.value.id })
    candidates.value = result.candidates
    if (!result.candidates.length) searchError.value = '没有找到匹配的歌词，可以手动粘贴或上传 .lrc'
  } catch (error) {
    searchError.value = error instanceof Error ? error.message : '搜索失败'
  } finally {
    lyricsLoading.value = false
  }
}

function useCandidate(candidate: LyricsCandidate) {
  lrc.value = candidate.lrc
  translation.value = candidate.translation || ''
  lyricsSearchOpen.value = false
  toast.push('已填入歌词，记得点击保存', 'success')
}
</script>

<template>
  <Modal
    :model-value="modelValue"
    :title="`编辑歌曲${current ? ` · ${current.title}` : ''}`"
    width="780px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-if="current" class="editor">
      <div class="editor-cover-block">
        <CoverImage :src="current.coverUrl" :size="132" :radius="14" :icon-size="36" />
        <div style="flex: 1; min-width: 0">
          <div class="flex-center gap-8" style="flex-wrap: wrap">
            <span class="badge badge-source" :class="current.source === 'r2' ? 'local' : current.source">
              {{ sourceLabel(current.source) }}
            </span>
            <span v-if="current.coverMode === 'custom'" class="badge badge-synced">自定义封面</span>
            <span v-else-if="current.coverMode === 'none'" class="badge">无封面</span>
            <span v-else class="badge">原始封面</span>
          </div>
          <div class="dim" style="font-size: 11px; margin-top: 8px">
            {{ current.fileName || current.sourceId || current.id }}
            <span v-if="current.fileSize"> · {{ (current.fileSize / 1024 / 1024).toFixed(1) }} MB</span>
          </div>
          <div class="flex gap-8" style="flex-wrap: wrap; margin-top: 12px">
            <button class="btn btn-sm" type="button" :disabled="coverBusy" @click="coverInput?.click()">
              <Upload :size="13" />
              上传自定义封面
            </button>
            <button
              class="btn btn-sm"
              type="button"
              :disabled="coverBusy || !current.coverOriginalUrlResolved"
              @click="coverAction('restore')"
            >
              <RotateCcw :size="13" />
              还原原始封面
            </button>
            <button
              v-if="current.coverMode === 'custom'"
              class="btn btn-sm"
              type="button"
              :disabled="coverBusy"
              @click="coverAction('remove-custom')"
            >
              移除自定义
            </button>
            <button class="btn btn-sm btn-ghost" type="button" :disabled="coverBusy" @click="coverAction('remove')">
              移除封面
            </button>
          </div>
          <div
            v-if="current.coverMode === 'custom' && current.coverOriginalUrlResolved"
            class="flex-center gap-8"
            style="margin-top: 10px"
          >
            <span class="dim" style="font-size: 10px">原始封面</span>
            <CoverImage :src="current.coverOriginalUrlResolved" :size="30" :radius="6" :icon-size="12" />
          </div>
          <input ref="coverInput" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden @change="onCoverFile" />
        </div>
      </div>

      <div class="form-grid" style="margin-top: 20px">
        <label class="form-field full">
          <span class="form-label">标题</span>
          <input v-model="form.title" class="input" />
        </label>
        <label class="form-field">
          <span class="form-label">歌手</span>
          <input v-model="form.artist" class="input" />
        </label>
        <label class="form-field">
          <span class="form-label">专辑</span>
          <input v-model="form.album" class="input" />
        </label>
        <label class="form-field">
          <span class="form-label">专辑歌手</span>
          <input v-model="form.albumArtist" class="input" />
        </label>
        <label class="form-field">
          <span class="form-label">流派</span>
          <input v-model="form.genre" class="input" />
        </label>
        <label class="form-field">
          <span class="form-label">音轨号</span>
          <input v-model.number="form.trackNo" class="input" type="number" min="0" />
        </label>
        <label class="form-field">
          <span class="form-label">碟号</span>
          <input v-model.number="form.discNo" class="input" type="number" min="0" />
        </label>
        <label class="form-field">
          <span class="form-label">年份</span>
          <input v-model.number="form.year" class="input" type="number" min="0" />
        </label>
        <div class="form-field">
          <span class="form-label">时长</span>
          <input class="input" :value="formatTimeFromMs(current.durationMs)" disabled />
        </div>
      </div>

      <div class="flex" style="justify-content: flex-end; margin-top: 12px">
        <button class="btn btn-sm" type="button" :disabled="saving" @click="saveMeta">
          {{ saving ? '保存中…' : '保存歌曲信息' }}
        </button>
      </div>

      <div class="editor-divider"></div>

      <div class="flex-center" style="justify-content: space-between; gap: 10px; flex-wrap: wrap">
        <div>
          <div style="font-weight: 700; font-size: 13px">歌词</div>
          <div class="dim" style="font-size: 11px">
            {{ lrc.trim() ? '已填写歌词' : '暂无歌词' }} · 支持 LRC 时间轴
          </div>
        </div>
        <div class="flex gap-8" style="flex-wrap: wrap">
          <button class="btn btn-sm" type="button" :disabled="lyricsLoading" @click="searchLyrics">
            <Search :size="13" />
            搜索歌词
          </button>
          <button class="btn btn-sm" type="button" @click="lrcInput?.click()">
            <Upload :size="13" />
            上传 .lrc
          </button>
          <button class="btn btn-sm btn-ghost" type="button" @click="clearLyrics">清空</button>
          <input ref="lrcInput" type="file" accept=".lrc,text/plain" hidden @change="onLrcFile" />
        </div>
      </div>

      <div v-if="lyricsSearchOpen" class="lyrics-candidates">
        <div v-if="lyricsLoading" class="flex-center gap-8" style="padding: 14px; color: var(--text-3)">
          <span class="spinner" style="width: 14px; height: 14px"></span>
          正在搜索网易云与 LRCLIB…
        </div>
        <div v-else-if="searchError" class="dim" style="padding: 14px; font-size: 12px">
          {{ searchError }}
        </div>
        <button
          v-for="(candidate, index) in candidates"
          :key="`${candidate.provider}-${index}`"
          class="lyrics-candidate"
          type="button"
          @click="useCandidate(candidate)"
        >
          <div style="min-width: 0; flex: 1">
            <div class="flex-center gap-8" style="flex-wrap: wrap">
              <span class="badge" style="text-transform: none">{{ candidate.provider }}</span>
              <span v-if="candidate.synced" class="badge badge-synced">逐行</span>
              <span style="font-weight: 600; font-size: 12.5px">{{ candidate.title }}</span>
              <span class="dim" style="font-size: 11px">{{ candidate.artist }}</span>
            </div>
            <div class="dim ellipsis" style="font-size: 11px; margin-top: 3px">
              {{ candidate.lrc.replace(/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/g, '').trim().slice(0, 110) }}
            </div>
          </div>
          <Wand2 :size="15" color="var(--accent)" />
        </button>
      </div>

      <div class="form-grid" style="margin-top: 12px">
        <label class="form-field full">
          <span class="form-label">LRC 歌词</span>
          <textarea
            v-model="lrc"
            class="textarea mono"
            rows="10"
            placeholder="[00:12.00]歌词第一行&#10;[00:18.50]歌词第二行"
          ></textarea>
        </label>
        <label class="form-field full">
          <span class="form-label">翻译歌词（可选）</span>
          <textarea v-model="translation" class="textarea mono" rows="3"></textarea>
        </label>
      </div>
      <div class="flex" style="justify-content: flex-end; margin-top: 12px">
        <button class="btn btn-sm btn-primary" type="button" :disabled="lyricsBusy" @click="saveLyrics()">
          {{ lyricsBusy ? '保存中…' : '保存歌词' }}
        </button>
      </div>
    </div>

    <template #footer>
      <button class="btn" type="button" @click="close">关闭</button>
    </template>
  </Modal>
</template>

<style scoped>
.editor-cover-block {
  display: flex;
  gap: 18px;
  align-items: flex-start;
}
.editor-divider {
  height: 1px;
  background: var(--border);
  margin: 22px 0 18px;
}
.lyrics-candidates {
  margin-top: 10px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  max-height: 240px;
  overflow-y: auto;
}
.lyrics-candidate {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  background: transparent;
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
.lyrics-candidate:last-child {
  border-bottom: 0;
}
.lyrics-candidate:hover {
  background: var(--surface-hover);
}
@media (max-width: 620px) {
  .editor-cover-block {
    flex-direction: column;
  }
}
</style>