<script setup lang="ts">
import { computed, ref } from 'vue'
import { CheckSquare, Link2, Search, Square, Download } from '@lucide/vue'
import CoverImage from '../../components/CoverImage.vue'
import { api } from '../../api'
import type { ImportItem, ImportOutcome, ImportPreview } from '../../types'
import { useAdminStore } from '../../stores/admin'
import { useToastStore } from '../../stores/toast'
import { sourceLabel } from '../../utils/format'

const admin = useAdminStore()
const toast = useToastStore()

const source = ref<'netease' | 'kugou'>('netease')
const searchQuery = ref('')
const searching = ref(false)
const searchResults = ref<ImportItem[]>([])
const searchError = ref('')

const url = ref('')
const resolving = ref(false)
const preview = ref<ImportPreview | null>(null)
const resolveError = ref('')

const selected = ref<ImportItem[]>([])
const fetchCover = ref(true)
const fetchLyrics = ref(true)
const importing = ref(false)
const importProgress = ref('')
const summary = ref<ImportOutcome | null>(null)

const existingKeys = computed(() => {
  const set = new Set<string>()
  for (const song of admin.data?.songs ?? []) {
    if (song.sourceId) set.add(`${song.source}:${song.sourceId}`)
  }
  return set
})

const placeholder = computed(() =>
  source.value === 'netease'
    ? '粘贴网易云歌曲 / 歌单 / 专辑链接，例如 https://music.163.com/#/song?id=347230'
    : '粘贴酷狗歌曲链接（含 hash），例如 https://www.kugou.com/song/#hash=...',
)

function isExisting(item: ImportItem): boolean {
  return existingKeys.value.has(`${item.source}:${item.sourceId}`)
}

function isSelected(item: ImportItem): boolean {
  return selected.value.some(
    (current) => current.source === item.source && current.sourceId === item.sourceId,
  )
}

function toggle(item: ImportItem) {
  if (isExisting(item)) return
  if (isSelected(item)) {
    selected.value = selected.value.filter(
      (current) => !(current.source === item.source && current.sourceId === item.sourceId),
    )
  } else {
    selected.value = [...selected.value, item]
  }
}

function selectAll(list: ImportItem[]) {
  for (const item of list) {
    if (!isExisting(item) && !isSelected(item)) selected.value = [...selected.value, item]
  }
}

function clearSelection() {
  selected.value = []
}

function switchSource(next: 'netease' | 'kugou') {
  if (source.value === next) return
  source.value = next
  searchResults.value = []
  searchQuery.value = ''
  searchError.value = ''
  preview.value = null
  url.value = ''
  resolveError.value = ''
  selected.value = []
  summary.value = null
}

async function search() {
  const q = searchQuery.value.trim()
  if (!q) return
  searching.value = true
  searchError.value = ''
  try {
    const result = await api.admin.searchSource(source.value, q)
    searchResults.value = result.items
    if (!result.items.length) searchError.value = '没有搜索到结果'
  } catch (error) {
    searchError.value = error instanceof Error ? error.message : '搜索失败'
  } finally {
    searching.value = false
  }
}

async function resolveUrl() {
  const value = url.value.trim()
  if (!value) return
  resolving.value = true
  resolveError.value = ''
  preview.value = null
  try {
    const result = await api.admin.resolveImport(value)
    preview.value = result
    if (result.items.length) {
      selectAll(result.items)
      toast.push(`解析成功：${result.title}（${result.items.length} 首）`, 'success')
    } else {
      toast.push('链接解析成功，但没有可导入的歌曲', 'info')
    }
  } catch (error) {
    resolveError.value = error instanceof Error ? error.message : '解析失败'
  } finally {
    resolving.value = false
  }
}

function mergeOutcome(target: ImportOutcome, next: ImportOutcome) {
  target.imported += next.imported
  target.skipped += next.skipped
  target.failed += next.failed
  target.errors.push(...next.errors)
}

async function importSelected() {
  if (!selected.value.length || importing.value) return
  importing.value = true
  summary.value = null
  const outcome: ImportOutcome = { imported: 0, skipped: 0, failed: 0, errors: [] }
  const list = [...selected.value]
  const importSource = list[0].source

  try {
    for (let i = 0; i < list.length; i += 20) {
      const chunk = list.slice(i, i + 20)
      importProgress.value = `正在导入 ${Math.min(i + chunk.length, list.length)} / ${list.length}`
      try {
        const result = await api.admin.importSongs(importSource, chunk, {
          fetchCover: fetchCover.value,
          fetchLyrics: fetchLyrics.value,
        })
        mergeOutcome(outcome, result)
      } catch (error) {
        outcome.failed += chunk.length
        outcome.errors.push(error instanceof Error ? error.message : String(error))
      }
    }
  } finally {
    importing.value = false
    importProgress.value = ''
  }

  summary.value = outcome
  selected.value = []
  try {
    await admin.refresh()
  } catch {
    // ignore
  }
  toast.push(
    `导入完成：成功 ${outcome.imported} 首，跳过 ${outcome.skipped} 首${
      outcome.failed ? `，失败 ${outcome.failed} 首` : ''
    }`,
    outcome.failed ? 'error' : 'success',
    5200,
  )
}
</script>

<template>
  <div>
    <div class="admin-card">
      <h2 class="admin-card-title">从音乐平台导入</h2>
      <p class="admin-card-desc">
        只保存歌曲链接与元数据，不把音乐文件下载到 R2。播放时实时解析音源；
        网易云高音质需要登录账号，酷狗站内播放也依赖登录 Cookie。
      </p>

      <div class="import-tabs">
        <button class="import-tab" :class="{ active: source === 'netease' }" type="button" @click="switchSource('netease')">
          网易云音乐
        </button>
        <button class="import-tab" :class="{ active: source === 'kugou' }" type="button" @click="switchSource('kugou')">
          酷狗音乐
        </button>
      </div>

      <div style="margin-top: 16px">
        <div class="form-label" style="margin-bottom: 5px">粘贴链接</div>
        <div class="import-search" style="margin: 0">
          <input v-model="url" class="input" :placeholder="placeholder" @keydown.enter.prevent="resolveUrl" />
          <button class="btn btn-primary" type="button" :disabled="resolving || !url.trim()" @click="resolveUrl">
            <Link2 :size="14" />
            {{ resolving ? '解析中…' : '解析链接' }}
          </button>
        </div>
        <div v-if="resolveError" style="color: var(--danger); font-size: 12px; margin-top: 6px">
          {{ resolveError }}
        </div>
        <div v-if="source === 'kugou'" class="dim" style="font-size: 11px; margin-top: 6px">
          酷狗链接解析依赖页面中的 hash。若链接解析失败，可直接用下方搜索导入。
        </div>
      </div>

      <div v-if="preview" style="margin-top: 16px">
        <div class="import-preview-head">
          <CoverImage :src="preview.coverUrl" :size="54" :radius="9" :icon-size="18" />
          <div style="flex: 1; min-width: 0">
            <div class="flex-center gap-8" style="flex-wrap: wrap">
              <span class="badge badge-source" :class="preview.source">{{ sourceLabel(preview.source) }}</span>
              <span class="dim" style="font-size: 11px">{{ preview.kind }}</span>
            </div>
            <div style="font-weight: 700; margin-top: 3px" class="ellipsis">{{ preview.title }}</div>
            <div class="dim" style="font-size: 11px">{{ preview.items.length }} 首歌曲</div>
          </div>
          <button class="btn btn-sm" type="button" @click="selectAll(preview.items)">
            <CheckSquare :size="13" />
            全选
          </button>
        </div>

        <div class="import-list">
          <div
            v-for="(item, index) in preview.items"
            :key="`${item.source}-${item.sourceId}-${index}`"
            class="import-row"
            :class="{ selected: isSelected(item) }"
            @click="toggle(item)"
          >
            <input
              type="checkbox"
              :checked="isSelected(item)"
              :disabled="isExisting(item)"
              style="accent-color: var(--accent)"
              @click.stop
              @change="toggle(item)"
            />
            <CoverImage :src="item.coverUrl" :size="34" :radius="6" :icon-size="13" />
            <div class="import-row-main">
              <div class="import-row-title">{{ item.title }}</div>
              <div class="import-row-sub">{{ item.artist }} · {{ item.album || '未知专辑' }}</div>
            </div>
            <span v-if="item.qualityLabel" class="badge badge-vip">{{ item.qualityLabel }}</span>
            <span v-if="isExisting(item)" class="badge">已导入</span>
          </div>
        </div>
      </div>
    </div>

    <div class="admin-card">
      <h2 class="admin-card-title">搜索导入</h2>
      <p class="admin-card-desc">
        在 {{ source === 'netease' ? '网易云' : '酷狗' }} 曲库中搜索，勾选后导入。单次导入会自动分批处理。
      </p>
      <div class="import-search">
        <input
          v-model="searchQuery"
          class="input"
          :placeholder="`搜索${source === 'netease' ? '网易云' : '酷狗'}歌曲 / 歌手`"
          @keydown.enter.prevent="search"
        />
        <button class="btn" type="button" :disabled="searching || !searchQuery.trim()" @click="search">
          <Search :size="14" />
          {{ searching ? '搜索中…' : '搜索' }}
        </button>
      </div>
      <div v-if="searchError" style="color: var(--danger); font-size: 12px">{{ searchError }}</div>

      <div v-if="searchResults.length" class="import-list">
        <div class="flex" style="justify-content: flex-end; margin-bottom: 6px">
          <button class="btn btn-sm btn-ghost" type="button" @click="selectAll(searchResults)">
            <CheckSquare :size="13" />
            全选本次结果
          </button>
        </div>
        <div
          v-for="(item, index) in searchResults"
          :key="`${item.sourceId}-${index}`"
          class="import-row"
          :class="{ selected: isSelected(item) }"
          @click="toggle(item)"
        >
          <input
            type="checkbox"
            :checked="isSelected(item)"
            :disabled="isExisting(item)"
            style="accent-color: var(--accent)"
            @click.stop
            @change="toggle(item)"
          />
          <CoverImage :src="item.coverUrl" :size="36" :radius="7" :icon-size="14" />
          <div class="import-row-main">
            <div class="import-row-title">{{ item.title }}</div>
            <div class="import-row-sub">{{ item.artist }} · {{ item.album || '未知专辑' }}</div>
          </div>
          <span v-if="item.qualityLabel" class="badge badge-vip">{{ item.qualityLabel }}</span>
          <span v-if="isExisting(item)" class="badge">已导入</span>
        </div>
      </div>
    </div>

    <div v-if="selected.length" class="admin-card" style="position: sticky; bottom: 16px; z-index: 10; background: #14141d">
      <div class="flex-center gap-12" style="flex-wrap: wrap">
        <span style="font-weight: 700">已选择 {{ selected.length }} 首</span>
        <span class="dim" style="font-size: 11px">{{ sourceLabel(selected[0].source) }}</span>
        <div class="spacer"></div>
        <label class="flex-center gap-8" style="font-size: 12px; color: var(--text-2)">
          <input v-model="fetchCover" type="checkbox" style="accent-color: var(--accent)" />
          下载封面
        </label>
        <label class="flex-center gap-8" style="font-size: 12px; color: var(--text-2)">
          <input v-model="fetchLyrics" type="checkbox" style="accent-color: var(--accent)" />
          自动获取歌词
        </label>
        <button class="btn btn-sm btn-ghost" type="button" :disabled="importing" @click="clearSelection">
          <Square :size="13" />
          清空
        </button>
        <button class="btn btn-primary" type="button" :disabled="importing" @click="importSelected">
          <Download :size="14" />
          {{ importing ? importProgress || '正在导入…' : `导入 ${selected.length} 首` }}
        </button>
      </div>
    </div>

    <div v-if="summary" class="admin-card">
      <div style="font-weight: 700; margin-bottom: 6px">上次导入结果</div>
      <div class="flex gap-12" style="font-size: 12px; flex-wrap: wrap">
        <span>成功 <b style="color: var(--success)">{{ summary.imported }}</b></span>
        <span>跳过 <b>{{ summary.skipped }}</b></span>
        <span>失败 <b :style="{ color: summary.failed ? 'var(--danger)' : undefined }">{{ summary.failed }}</b></span>
      </div>
      <div v-if="summary.errors.length" class="dim" style="font-size: 11px; margin-top: 8px; white-space: pre-line">
        {{ summary.errors.slice(0, 8).join('\n') }}
      </div>
    </div>

    <div class="dim" style="font-size: 11px; text-align: center; margin-top: 8px">
      音质与登录设置请前往
      <RouterLink to="/admin/settings" style="color: var(--accent)">音源与设置</RouterLink>
      。导入内容请确保你有权在个人站点中使用。
    </div>
  </div>
</template>