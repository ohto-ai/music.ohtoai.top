<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { QrCode, RefreshCw, ShieldCheck, Unlink } from '@lucide/vue'
import Modal from '../../components/Modal.vue'
import QRCode from 'qrcode'
import { api } from '../../api'
import type { KugouQrDevice } from '../../types'
import { useAdminStore } from '../../stores/admin'
import { useToastStore } from '../../stores/toast'
import {
  KUGOU_QUALITY_LABELS,
  NETEASE_QUALITY_LABELS,
  formatDate,
} from '../../utils/format'

const admin = useAdminStore()
const toast = useToastStore()

const neteaseQuality = ref('exhigh')
const kugouQuality = ref('320')
const savingQuality = ref(false)

type QrSource = 'netease' | 'kugou'

interface QrState {
  source: QrSource
  key: string
  flow: 'new' | 'old'
  dataUrl: string
  message: string
  device?: KugouQrDevice
  done: boolean
  expired: boolean
  blocked: boolean
}

const qrOpen = ref(false)
const qr = ref<QrState | null>(null)
const qrLoading = ref(false)
let pollTimer: number | null = null
let pollFailures = 0

const cookieOpen = ref(false)
const cookieSource = ref<QrSource>('netease')
const cookieText = ref('')
const cookieSaving = ref(false)

const accounts = computed(() => admin.data?.accounts)
const neteaseAccount = computed(() => accounts.value?.netease)
const kugouAccount = computed(() => accounts.value?.kugou)

watch(
  () => admin.data?.qualities,
  (qualities) => {
    if (!qualities) return
    neteaseQuality.value = qualities.netease
    kugouQuality.value = qualities.kugou
  },
  { immediate: true, deep: true },
)

function stopPolling() {
  if (pollTimer != null) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
}

function closeQr() {
  stopPolling()
  qrOpen.value = false
  qr.value = null
}

async function startQr(source: QrSource) {
  stopPolling()
  qrOpen.value = true
  qrLoading.value = true
  pollFailures = 0
  qr.value = {
    source,
    key: '',
    flow: 'old',
    dataUrl: '',
    message: '正在生成二维码…',
    done: false,
    expired: false,
    blocked: false,
  }
  try {
    if (source === 'netease') {
      const result = await api.admin.neteaseQrCreate()
      qr.value.key = result.key
      qr.value.flow = result.flow
      qr.value.dataUrl = await QRCode.toDataURL(result.qrContent, {
        width: 260,
        margin: 1,
        color: { dark: '#111111', light: '#ffffff' },
      })
    } else {
      const result = await api.admin.kugouQrCreate()
      qr.value.key = result.key
      qr.value.device = result.device
      qr.value.dataUrl =
        result.qrImage ||
        (await QRCode.toDataURL(result.qrContent, {
          width: 260,
          margin: 1,
          color: { dark: '#111111', light: '#ffffff' },
        }))
    }
    qr.value.message = '等待扫码'
    pollTimer = window.setInterval(pollQr, 2000)
  } catch (error) {
    qr.value.message = error instanceof Error ? error.message : '二维码生成失败'
    qr.value.blocked = true
  } finally {
    qrLoading.value = false
  }
}

async function pollQr() {
  if (!qr.value || !qr.value.key || qr.value.done || qr.value.expired || qr.value.blocked) return
  try {
    const result =
      qr.value.source === 'netease'
        ? await api.admin.neteaseQrCheck(qr.value.key, qr.value.flow)
        : await api.admin.kugouQrCheck(qr.value.key, qr.value.device as KugouQrDevice)
    if (!qr.value) return
    qr.value.message = result.message
    pollFailures = 0
    if (result.status === 'success') {
      qr.value.done = true
      stopPolling()
      await admin.refresh()
      toast.push(
        `${qr.value.source === 'netease' ? '网易云' : '酷狗'}账号已连接`,
        'success',
      )
      window.setTimeout(closeQr, 900)
    } else if (result.status === 'expired') {
      qr.value.expired = true
      stopPolling()
    } else if (result.status === 'blocked') {
      qr.value.blocked = true
      stopPolling()
    }
  } catch (error) {
    pollFailures += 1
    if (qr.value) qr.value.message = error instanceof Error ? error.message : '查询登录状态失败'
    if (pollFailures >= 6) stopPolling()
  }
}

function useCookieFromQr() {
  const source = qr.value?.source || 'netease'
  closeQr()
  openCookie(source)
}

function openCookie(source: QrSource) {
  cookieSource.value = source
  cookieText.value = ''
  cookieOpen.value = true
}

async function saveCookie() {
  const cookie = cookieText.value.trim()
  if (!cookie) return
  cookieSaving.value = true
  try {
    if (cookieSource.value === 'netease') await api.admin.neteaseCookie(cookie)
    else await api.admin.kugouCookie(cookie)
    await admin.refresh()
    cookieOpen.value = false
    toast.push('Cookie 已保存', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '保存失败', 'error')
  } finally {
    cookieSaving.value = false
  }
}

async function disconnect(source: QrSource) {
  const label = source === 'netease' ? '网易云' : '酷狗'
  if (!window.confirm(`断开${label}账号？`)) return
  try {
    if (source === 'netease') await api.admin.neteaseLogout()
    else await api.admin.kugouLogout()
    await admin.refresh()
    toast.push(`已断开${label}账号`, 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '操作失败', 'error')
  }
}

async function saveQuality() {
  savingQuality.value = true
  try {
    await api.admin.saveSettings({
      neteaseQuality: neteaseQuality.value,
      kugouQuality: kugouQuality.value,
    })
    await admin.refresh()
    toast.push('音质设置已保存', 'success')
  } catch (error) {
    toast.push(error instanceof Error ? error.message : '保存失败', 'error')
  } finally {
    savingQuality.value = false
  }
}

onBeforeUnmount(stopPolling)
</script>

<template>
  <div>
    <div v-if="!admin.data" class="admin-card">
      <div class="skeleton" style="height: 120px"></div>
    </div>

    <template v-else>
      <div class="admin-card">
        <h2 class="admin-card-title">播放音质</h2>
        <p class="admin-card-desc">
          音质越高，播放地址越可能需要对应平台的会员账号。解析失败时会自动回退到标准音质。
        </p>
        <div class="form-grid" style="max-width: 720px">
          <label class="form-field">
            <span class="form-label">网易云默认音质</span>
            <select v-model="neteaseQuality" class="select">
              <option v-for="(label, value) in NETEASE_QUALITY_LABELS" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>
          <label class="form-field">
            <span class="form-label">酷狗默认音质</span>
            <select v-model="kugouQuality" class="select">
              <option v-for="(label, value) in KUGOU_QUALITY_LABELS" :key="value" :value="value">
                {{ label }}
              </option>
            </select>
          </label>
        </div>
        <div class="flex" style="justify-content: flex-end; margin-top: 14px">
          <button class="btn btn-primary btn-sm" type="button" :disabled="savingQuality" @click="saveQuality">
            {{ savingQuality ? '保存中…' : '保存音质设置' }}
          </button>
        </div>
      </div>

      <div class="card-grid" style="grid-template-columns: repeat(auto-fit, minmax(340px, 1fr))">
        <div class="admin-card">
          <div class="flex-center gap-8">
            <span class="badge netease" style="font-size: 11px; padding: 0 9px; height: 24px">网易云音乐</span>
            <span class="spacer"></span>
            <span
              class="status-dot"
              :class="neteaseAccount?.connected ? 'done' : 'ready'"
            ></span>
            <span class="dim" style="font-size: 11px">
              {{ neteaseAccount?.connected ? '已连接' : '未登录' }}
            </span>
          </div>
          <div style="margin-top: 12px">
            <template v-if="neteaseAccount?.connected">
              <div style="font-weight: 700">{{ neteaseAccount.nickname || '网易云账号' }}</div>
              <div class="dim" style="font-size: 11px">
                {{ neteaseAccount.vip || '账号信息不可用' }}
                <span v-if="neteaseAccount.updatedAt"> · {{ formatDate(neteaseAccount.updatedAt) }} 更新</span>
              </div>
            </template>
            <div v-else class="dim" style="font-size: 12px">
              扫码登录后可解析会员歌曲与更高音质。普通歌单和标准音质无需登录。
              若扫码提示“请切换其他登录方式”，请改用「粘贴 Cookie」。
            </div>
          </div>
          <div class="flex gap-8" style="margin-top: 16px; flex-wrap: wrap">
            <button class="btn btn-sm" type="button" @click="startQr('netease')">
              <QrCode :size="13" />
              扫码登录
            </button>
            <button class="btn btn-sm btn-ghost" type="button" @click="openCookie('netease')">
              <ShieldCheck :size="13" />
              粘贴 Cookie
            </button>
            <button
              v-if="neteaseAccount?.connected"
              class="btn btn-sm btn-danger"
              type="button"
              @click="disconnect('netease')"
            >
              <Unlink :size="13" />
              断开
            </button>
          </div>
        </div>

        <div class="admin-card">
          <div class="flex-center gap-8">
            <span class="badge kugou" style="font-size: 11px; padding: 0 9px; height: 24px">酷狗音乐</span>
            <span class="spacer"></span>
            <span class="status-dot" :class="kugouAccount?.connected ? 'done' : 'ready'"></span>
            <span class="dim" style="font-size: 11px">
              {{ kugouAccount?.connected ? '已连接' : '未登录' }}
            </span>
          </div>
          <div style="margin-top: 12px">
            <template v-if="kugouAccount?.connected">
              <div style="font-weight: 700">{{ kugouAccount.nickname || '酷狗账号' }}</div>
              <div class="dim" style="font-size: 11px">
                {{ kugouAccount.vip || '已保存 Cookie' }}
                <span v-if="kugouAccount.updatedAt"> · {{ formatDate(kugouAccount.updatedAt) }} 更新</span>
              </div>
              <div v-if="kugouAccount.note" style="color: var(--warning); font-size: 11px; margin-top: 4px">
                {{ kugouAccount.note }}
              </div>
            </template>
            <div v-else class="dim" style="font-size: 12px">
              酷狗接口有较强的设备验证。扫码登录或粘贴浏览器 Cookie 后，站内播放成功率和音质会更高。
            </div>
          </div>
          <div class="flex gap-8" style="margin-top: 16px; flex-wrap: wrap">
            <button class="btn btn-sm" type="button" @click="startQr('kugou')">
              <QrCode :size="13" />
              扫码登录
            </button>
            <button class="btn btn-sm btn-ghost" type="button" @click="openCookie('kugou')">
              <ShieldCheck :size="13" />
              粘贴 Cookie
            </button>
            <button
              v-if="kugouAccount?.connected"
              class="btn btn-sm btn-danger"
              type="button"
              @click="disconnect('kugou')"
            >
              <Unlink :size="13" />
              断开
            </button>
          </div>
        </div>
      </div>

      <div class="admin-card">
        <h2 class="admin-card-title">关于音源</h2>
        <p class="admin-card-desc" style="margin-bottom: 0">
          站点只保存链接与元数据，不下载音乐文件。播放时由 Worker 实时向平台解析播放地址；
          地址会过期，因此每次播放都会重新解析。若酷狗解析失败，通常是设备验证或账号地区限制，
          可重新登录或粘贴完整的浏览器 Cookie。请确保导入内容仅用于你有权使用的个人场景。
        </p>
      </div>
    </template>

    <Modal v-model="qrOpen" :title="qr?.source === 'kugou' ? '扫码登录酷狗音乐' : '扫码登录网易云音乐'" width="390px" @update:model-value="!$event && closeQr()">
      <div style="text-align: center">
        <div v-if="qr?.dataUrl" class="qr-box">
          <img :src="qr.dataUrl" alt="登录二维码" />
        </div>
        <div v-else-if="qrLoading" class="flex-center" style="justify-content: center; padding: 60px 0; gap: 10px; color: var(--text-3)">
          <span class="spinner"></span>
          正在生成二维码…
        </div>
        <div v-else style="padding: 30px 0; color: var(--danger); font-size: 12px">
          {{ qr?.message }}
          <div v-if="qr?.source === 'kugou'" class="dim" style="margin-top: 8px; font-size: 11px">
            酷狗二维码接口偶尔会触发风控。可以关闭这个窗口，改用「粘贴 Cookie」。
          </div>
        </div>
        <div class="qr-status">
          <span v-if="qr?.done" style="color: var(--success)">{{ qr.message }}</span>
          <span v-else>{{ qr?.message }}</span>
        </div>
        <div class="dim" style="font-size: 11px; margin-top: 8px">
          使用对应 App 扫描二维码，并在手机上确认登录
        </div>
        <div class="qr-fallback">
          <div v-if="qr?.source === 'netease'" class="dim" style="font-size: 11px; margin-bottom: 8px">
            网易云近期可能对第三方扫码返回 8821 风控。若提示“请切换其他登录方式”，请在浏览器登录后粘贴 Cookie。
          </div>
          <div v-else class="dim" style="font-size: 11px; margin-bottom: 8px">
            酷狗扫码不稳定时，可直接粘贴浏览器 Cookie。
          </div>
          <button
            class="btn btn-sm"
            :class="{ 'btn-primary': qr?.blocked }"
            type="button"
            @click="useCookieFromQr"
          >
            改用 Cookie 登录
          </button>
        </div>
      </div>
      <template #footer>
        <button class="btn btn-sm" type="button" @click="closeQr">关闭</button>
        <button
          class="btn btn-sm btn-primary"
          type="button"
          :disabled="qrLoading"
          @click="qr && startQr(qr.source)"
        >
          <RefreshCw :size="13" />
          {{ qr?.expired ? '刷新二维码' : '重新生成' }}
        </button>
      </template>
    </Modal>

    <Modal
      v-model="cookieOpen"
      :title="cookieSource === 'netease' ? '粘贴网易云 Cookie' : '粘贴酷狗 Cookie'"
      width="560px"
    >
      <p class="dim" style="font-size: 12px; margin-top: 0">
        {{
          cookieSource === 'netease'
            ? '在浏览器登录 music.163.com，打开开发者工具 → Network，刷新页面，复制任意 music.163.com 请求的 Cookie 请求头。至少需要包含 MUSIC_U。'
            : '在浏览器登录 www.kugou.com，打开开发者工具 → Network，刷新页面，复制任意 kugou.com 请求的 Cookie 请求头（建议包含 token、userid、dfid 等字段）。'
        }}
      </p>
      <p style="font-size: 12px; margin-top: 0">
        <a
          :href="cookieSource === 'netease' ? 'https://music.163.com/' : 'https://www.kugou.com/'"
          target="_blank"
          rel="noopener noreferrer"
          style="color: var(--accent)"
        >
          {{ cookieSource === 'netease' ? '打开网易云音乐网页版' : '打开酷狗音乐网页版' }}
        </a>
      </p>
      <textarea
        v-model="cookieText"
        class="textarea mono"
        rows="7"
        placeholder="MUSIC_U=...; __csrf=...; ..."
      ></textarea>
      <template #footer>
        <button class="btn" type="button" @click="cookieOpen = false">取消</button>
        <button class="btn btn-primary" type="button" :disabled="cookieSaving || !cookieText.trim()" @click="saveCookie">
          {{ cookieSaving ? '保存中…' : '保存 Cookie' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.qr-fallback {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
</style>