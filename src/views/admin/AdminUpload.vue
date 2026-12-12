<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { FileAudio, Trash2, Upload, X } from '@lucide/vue'
import CoverImage from '../../components/CoverImage.vue'
import { api } from '../../api'
import { useAdminStore } from '../../stores/admin'
import { useToastStore } from '../../stores/toast'
import { formatTimeFromMs } from '../../utils/format'

interface UploadItem {
  id: string
  file: File
  lrcText: string
  title: string
  artist: string
  album: string
  albumArtist: string
  trackNo: number | null
  discNo: number | null
  year: number | null
  genre: string
  durationMs: number
  pictureBlob?: Blob
  coverUrl?: string
  status: 'ready' | 'uploading' | 'done' | 'error'
  progress: number
  error?: string
}

const admin = useAdminStore()
const toast = useToastStore()

const items = ref<UploadItem[]>([])
const dragging = ref(false)
const parsing = ref(false)
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)
const objectUrls = new Set<string>()

const readyCount = computed(() => items.value.filter((item) => item.status === 'ready').length)
const doneCount = computed(() => items.value.filter((item) => item.status === 'done').length)

function baseName(name: string): string {
  return name.replace(/\.[^.]+$/, '')
}

function sanitizeTitle(name: string): string {
  return baseName(name).replace(/_/g, ' ').trim()
}

async function parseAudioFile(file: File, lrcText: string): Promise<UploadItem> {
  const base: UploadItem = {
    id: crypto.randomUUID(),
    file,
    lrcText,
    title: sanitizeTitle(file.name),
    artist: '',
    album: '',
    albumArtist: '',
    trackNo: null,
    discNo: null,
    year: null,
    genre: '',
    durationMs: 0,
    status: 'ready',
    progress: 0,
  }

  if (file.size > 95 * 1024 * 1024) {
    base.status = 'error'
    base.error = '文件超过 95MB，Workers 免费版单请求上限为 100MB'
    return base
  }

  try {
    const mm = await import('music-metadata')
    const metadata = await mm.parseBlob(file, { duration: true })
    const common = metadata.common
    base.title = common.title?.trim() || base.title
    base.artist = common.artist?.trim() || ''
    base.album = common.album?.trim() || ''
    base.albumArtist = common.albumArtist?.trim() || base.artist
    base.trackNo = common.trackNumber ?? null
    base.discNo = common.discNumber ?? null
    base.year = common.year ?? null
    base.genre = (common.genres || []).join(' / ')
    base.durationMs = Math.round((metadata.format.duration || 0) * 1000)

    const picture = common.picture?.[0]
    if (picture) {
      base.pictureBlob = new Blob([picture.data as unknown as BlobPart], {
        type: picture.format || 'image/jpeg',
      })
      base.coverUrl = URL.createObjectURL(base.pictureBlob)
      objectUrls.add(base.coverUrl)
    }
  } catch (error) {
    base.error = '读取音频标签失败，将使用文件名作为标题'
    toast.push(`${file.name}: ${base.error}`, 'info', 4200)
  }

  return base
}

async function handleFiles(files: FileList | File[]) {
  if (uploading.value) return
  parsing.value = true
  try {
    const list = Array.from(files)
    const audioFiles = list.filter((file) => !/\.lrc$/i.test(file.name) && (file.type.startsWith('audio/') || /\.(mp3|flac|m4a|aac|ogg|opus|wav|webm)$/i.test(file.name)))
    const lrcFiles = list.filter((file) => /\.lrc$/i.test(file.name))
    const lrcMap = new Map<string, File>()
    for (const file of lrcFiles) lrcMap.set(baseName(file.name).toLowerCase(), file)

    for (const file of audioFiles) {
      const lrcFile = lrcMap.get(baseName(file.name).toLowerCase())
      const lrcText = lrcFile ? await lrcFile.text() : ''
      const item = await parseAudioFile(file, lrcText)
      items.value.push(item)
    }

    if (!audioFiles.length) {
      toast.push('没有识别到音频文件', 'info')
    } else {
      toast.push(`已添加 ${audioFiles.length} 个文件`, 'success', 2000)
    }
  } finally {
    parsing.value = false
  }
}

function onInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.length) void handleFiles(input.files)
  input.value = ''
}

function onDrop(event: DragEvent) {
  dragging.value = false
  if (event.dataTransfer?.files?.length) void handleFiles(event.dataTransfer.files)
}

function removeItem(item: UploadItem) {
  if (item.status === 'uploading') return
  if (item.coverUrl) {
    URL.revokeObjectURL(item.coverUrl)
    objectUrls.delete(item.coverUrl)
  }
  items.value = items.value.filter((current) => current.id !== item.id)
}

function clearDone() {
  for (const item of items.value) {
    if (item.status === 'done' && item.coverUrl) {
      URL.revokeObjectURL(item.coverUrl)
      objectUrls.delete(item.coverUrl)
    }
  }
  items.value = items.value.filter((item) => item.status !== 'done')
}

async function uploadAll() {
  if (uploading.value) return
  const queue = items.value.filter((item) => item.status === 'ready')
  if (!queue.length) return
  uploading.value = true
  let ok = 0
  let failed = 0

  for (const item of queue) {
    item.status = 'uploading'
    item.progress = 0
    item.error = undefined
    let createdId = ''
    try {
      const created = await api.admin.createSong({
        title: item.title || sanitizeTitle(item.file.name),
        artist: item.artist,
        album: item.album,
        albumArtist: item.albumArtist || item.artist,
        trackNo: item.trackNo,
        discNo: item.discNo,
        year: item.year,
        genre: item.genre,
        durationMs: item.durationMs,
        fileName: item.file.name,
      })
      createdId = created.id
      await api.admin.uploadAudio(created.id, item.file, (ratio) => {
        item.progress = Math.round(ratio * 100)
      })
      if (item.pictureBlob) {
        try {
          await api.admin.uploadCover(created.id, item.pictureBlob, 'original')
        } catch {
          // 封面失败不影响音频
        }
      }
      if (item.lrcText.trim()) {
        try {
          await api.admin.saveLyrics(created.id, item.lrcText)
        } catch {
          // 歌词失败不影响音频
        }
      }
      item.progress = 100
      item.status = 'done'
      ok += 1
    } catch (error) {
      item.status = 'error'
      item.error = error instanceof Error ? error.message : '上传失败'
      failed += 1
      if (createdId) {
        try {
          await api.admin.deleteSong(createdId)
        } catch {
          // ignore
        }
      }
    }
  }

  uploading.value = false
  try {
    await admin.refresh()
  } catch {
    // ignore
  }
  toast.push(`上传完成：成功 ${ok} 首${failed ? `，失败 ${failed} 首` : ''}`, failed ? 'error' : 'success', 5200)
}

onBeforeUnmount(() => {
  for (const url of objectUrls) URL.revokeObjectURL(url)
  objectUrls.clear()
})
</script>

<template>
  <div>
    <div class="admin-card">
      <h2 class="admin-card-title">上传本地音乐</h2>
      <p class="admin-card-desc">
        支持 MP3 / FLAC / M4A / AAC / OGG / WAV。会自动读取标题、歌手、专辑和嵌入封面；
        同名的 .lrc 文件会一起匹配。上传后音频存入 R2，元数据存入 D1。
      </p>

      <div
        class="upload-drop"
        :class="{ dragging }"
        @click="fileInput?.click()"
        @dragover.prevent="dragging = true"
        @dragleave.prevent="dragging = false"
        @drop.prevent="onDrop"
      >
        <FileAudio :size="30" style="opacity: 0.65; margin-bottom: 10px" />
        <div style="font-weight: 650; color: var(--text-2)">
          {{ parsing ? '正在读取音频信息…' : '点击选择文件，或把音频 / LRC 拖到这里' }}
        </div>
        <div class="dim" style="font-size: 11px; margin-top: 4px">
          可一次选择多首；单个文件上限 95MB
        </div>
      </div>
      <input
        ref="fileInput"
        type="file"
        multiple
        accept="audio/*,.mp3,.flac,.m4a,.aac,.ogg,.opus,.wav,.webm,.lrc"
        hidden
        @change="onInputChange"
      />

      <div class="flex-center" style="gap: 10px; margin-top: 16px">
        <button class="btn btn-primary" type="button" :disabled="uploading || !readyCount" @click="uploadAll">
          <Upload :size="15" />
          {{ uploading ? '正在上传…' : `开始上传${readyCount ? `（${readyCount}）` : ''}` }}
        </button>
        <button v-if="doneCount" class="btn btn-sm btn-ghost" type="button" :disabled="uploading" @click="clearDone">
          清理已完成
        </button>
        <div class="spacer"></div>
        <span v-if="items.length" class="dim" style="font-size: 11px">
          共 {{ items.length }} 个文件
        </span>
      </div>
    </div>

    <div v-if="items.length" class="admin-card">
      <div v-for="item in items" :key="item.id" class="upload-item">
        <CoverImage :src="item.coverUrl" :size="58" :radius="8" :icon-size="20" />
        <div class="upload-item-body">
          <div class="upload-item-top">
            <span class="status-dot" :class="item.status"></span>
            <input
              v-model="item.title"
              class="input"
              style="max-width: 240px; height: 32px; font-size: 12.5px; font-weight: 600"
              :disabled="item.status !== 'ready'"
            />
            <span class="dim" style="font-size: 10px">
              {{ formatTimeFromMs(item.durationMs) }} · {{ (item.file.size / 1024 / 1024).toFixed(1) }} MB
            </span>
            <span v-if="item.lrcText" class="badge badge-synced">LRC</span>
            <span v-if="item.status === 'done'" class="badge" style="color: var(--success)">已上传</span>
            <span v-if="item.status === 'error'" class="badge" style="color: var(--danger)">失败</span>
            <div class="spacer"></div>
            <button
              class="icon-btn"
              type="button"
              title="移除"
              :disabled="item.status === 'uploading'"
              @click="removeItem(item)"
            >
              <X :size="15" />
            </button>
          </div>
          <div class="flex gap-8" style="margin-top: 6px; flex-wrap: wrap">
            <input
              v-model="item.artist"
              class="input"
              placeholder="歌手"
              style="max-width: 180px; height: 30px; font-size: 12px"
              :disabled="item.status !== 'ready'"
            />
            <input
              v-model="item.album"
              class="input"
              placeholder="专辑"
              style="max-width: 200px; height: 30px; font-size: 12px"
              :disabled="item.status !== 'ready'"
            />
            <input
              v-model="item.albumArtist"
              class="input"
              placeholder="专辑歌手"
              style="max-width: 160px; height: 30px; font-size: 12px"
              :disabled="item.status !== 'ready'"
            />
          </div>
          <div v-if="item.status === 'uploading' || item.progress > 0" class="upload-progress">
            <i :style="{ width: `${item.progress}%` }"></i>
          </div>
          <div v-if="item.error" style="color: var(--danger); font-size: 11px; margin-top: 5px">
            {{ item.error }}
          </div>
        </div>
      </div>
    </div>

    <div v-else class="admin-card admin-empty">
      <Trash2 :size="22" style="opacity: 0.4; margin-bottom: 8px" />
      <div>还没有选择文件。上传后会立即出现在曲库中。</div>
    </div>
  </div>
</template>