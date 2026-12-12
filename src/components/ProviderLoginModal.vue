<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import QRCode from 'qrcode'
import { RefreshCw, ShieldCheck } from '@lucide/vue'
import Modal from './Modal.vue'
import { api } from '../api'
import type { KugouQrDevice, SourceAccountStatus } from '../types'
import { useToastStore } from '../stores/toast'

const props = defineProps<{
  modelValue: boolean
  source: 'netease' | 'kugou'
  status?: SourceAccountStatus | null
}>()

const emit = defineEmits<{
  (event: 'update:modelValue', value: boolean): void
  (event: 'changed'): void
}>()

const toast = useToastStore()

interface QrState {
  key: string
  flow: 'new' | 'old'
  device?: KugouQrDevice
  dataUrl: string
  message: string
  done: boolean
  expired: boolean
  blocked: boolean
}

const qr = ref<QrState | null>(null)
const qrLoading = ref(false)
const cookieText = ref('')
const cookieSaving = ref(false)
let pollTimer: number | null = null
let pollFailures = 0

const label = () => (props.source === 'netease' ? '网易云音乐' : '酷狗音乐')

function stopPolling() {
  if (pollTimer != null) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
}

function close() {
  stopPolling()
  emit('update:modelValue', false)
}

async function startQr() {
  stopPolling()
  qrLoading.value = true
  pollFailures = 0
  qr.value = {
    key: '',
    flow: 'old',
    dataUrl: '',
    message: '正在生成二维码…',
    done: false,
    expired: false,
    blocked: false,
  }
  try {
    if (props.source === 'netease') {
      const result = await api.explore.neteaseQrCreate()
      qr.value.key = result.key
      qr.value.flow = result.flow
      qr.value.dataUrl = await QRCode.toDataURL(result.qrContent, {
        width: 260,
        margin: 1,
        color: { dark: '#111111', light: '#ffffff' },
      })
    } else {
      const result = await api.explore.kugouQrCreate()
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
      props.source === 'netease'
        ? await api.explore.neteaseQrCheck(qr.value.key, qr.value.flow)
        : await api.explore.kugouQrCheck(
            qr.value.key,
            qr.value.device as KugouQrDevice,
          )
    if (!qr.value) return
    qr.value.message = result.message
    pollFailures = 0
    if (result.status === 'success') {
      qr.value.done = true
      stopPolling()
      emit('changed')
      toast.push(`${label()}登录成功`, 'success')
      window.setTimeout(close, 900)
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

async function saveCookie() {
  const value = cookieText.value.trim()
  if (!value) return
  cookieSaving.value = true
  try {
    if (props.source === 'netease') await api.explore.neteaseCookie(value)
    else await api.explore.kugouCookie(value)
    cookieText.value = ''
    emit('changed')
    toast.push(`${label()} Cookie 已保存到当前浏览器`, 'success')
    close()
  } catch (error) {
    toast.push(error instanceof Error ? error.message : 'Cookie 保存失败', 'error')
  } finally {
    cookieSaving.value = false
  }
}

watch(
  [() => props.modelValue, () => props.source],
  ([open]) => {
    if (open) {
      cookieText.value = ''
      void startQr()
    } else {
      stopPolling()
    }
  },
  { immediate: true },
)

onBeforeUnmount(stopPolling)
</script>

<template>
  <Modal
    :model-value="modelValue"
    :title="`登录${label()}`"
    width="450px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="provider-login">
      <div v-if="status?.connected" class="connected-banner">
        当前已登录：{{ status.nickname || '账号' }}
        <span v-if="status.vip"> · {{ status.vip }}</span>
      </div>

      <div style="text-align: center">
        <div v-if="qr?.dataUrl" class="qr-box">
          <img :src="qr.dataUrl" alt="登录二维码" />
        </div>
        <div
          v-else-if="qrLoading"
          class="flex-center"
          style="justify-content: center; padding: 50px 0; gap: 10px; color: var(--text-3)"
        >
          <span class="spinner"></span>
          正在生成二维码…
        </div>
        <div v-else style="padding: 26px 0; color: var(--danger); font-size: 12px">
          {{ qr?.message }}
        </div>
        <div class="qr-status">
          <span v-if="qr?.done" style="color: var(--success)">{{ qr?.message }}</span>
          <span v-else>{{ qr?.message }}</span>
        </div>
        <div class="dim" style="font-size: 11px; margin-top: 6px">
          使用对应 App 扫描二维码，并在手机上确认登录
        </div>
        <div v-if="source === 'netease'" class="dim" style="font-size: 11px; margin-top: 6px">
          网易云可能对第三方扫码返回 8821 风控，失败时请直接使用下方 Cookie。
        </div>
        <div v-else class="dim" style="font-size: 11px; margin-top: 6px">
          酷狗二维码不稳定时，请直接使用下方 Cookie。
        </div>
      </div>

      <div class="login-divider"><span>或使用浏览器 Cookie</span></div>

      <p class="dim" style="font-size: 12px; margin: 0 0 6px">
        {{
          source === 'netease'
            ? '登录 music.163.com 后，在开发者工具 Network 中复制任意请求的 Cookie，至少包含 MUSIC_U。'
            : '登录 www.kugou.com 后，在开发者工具 Network 中复制任意请求的 Cookie，建议包含 token、userid、dfid。'
        }}
      </p>
      <p style="font-size: 12px; margin: 0 0 8px">
        <a
          :href="source === 'netease' ? 'https://music.163.com/' : 'https://www.kugou.com/'"
          target="_blank"
          rel="noopener noreferrer"
          style="color: var(--accent)"
        >
          打开{{ label() }}网页版
        </a>
      </p>
      <textarea
        v-model="cookieText"
        class="textarea mono"
        rows="5"
        :placeholder="
          source === 'netease'
            ? 'MUSIC_U=...; __csrf=...; os=pc'
            : 'token=...; userid=...; dfid=...; mid=...'
        "
      ></textarea>
      <button
        class="btn btn-primary"
        type="button"
        style="width: 100%; margin-top: 10px"
        :disabled="cookieSaving || !cookieText.trim()"
        @click="saveCookie"
      >
        <ShieldCheck :size="15" />
        {{ cookieSaving ? '保存中…' : '保存 Cookie' }}
      </button>
      <p class="dim" style="font-size: 10.5px; text-align: center; margin: 10px 0 0">
        凭证会加密保存在当前浏览器，不写入服务器数据库
      </p>
    </div>

    <template #footer>
      <button class="btn btn-sm" type="button" @click="close">关闭</button>
      <button
        class="btn btn-sm btn-primary"
        type="button"
        :disabled="qrLoading"
        @click="startQr"
      >
        <RefreshCw :size="13" />
        {{ qr?.expired ? '刷新二维码' : '重新生成' }}
      </button>
    </template>
  </Modal>
</template>

<style scoped>
.provider-login {
  min-width: 0;
}
.connected-banner {
  margin-bottom: 14px;
  padding: 9px 12px;
  border-radius: 10px;
  background: rgba(74, 222, 128, 0.08);
  border: 1px solid rgba(74, 222, 128, 0.18);
  color: var(--text-2);
  font-size: 11.5px;
  text-align: center;
}
.login-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 18px 0 12px;
  color: var(--text-3);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.login-divider::before,
.login-divider::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--border);
}
</style>