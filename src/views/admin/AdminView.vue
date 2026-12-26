<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AudioLines,
  Compass,
  Disc3,
  ExternalLink,
  ListMusic,
  LogOut,
  Upload,
} from '@lucide/vue'
import { useAdminStore } from '../../stores/admin'
import { useToastStore } from '../../stores/toast'

const admin = useAdminStore()
const toast = useToastStore()
const route = useRoute()
const router = useRouter()

const ssoError = new URLSearchParams(window.location.search).get('sso_error')
const avatarFailed = ref(false)
watch(() => admin.avatarUrl, () => { avatarFailed.value = false })

const titles: Record<string, string> = {
  'admin-songs': '歌曲库',
  'admin-upload': '上传音乐',
  'admin-import': '导入音乐',
  'admin-playlists': '歌单',
  'admin-settings': '设置',
}

const pageTitle = computed(() => titles[String(route.name)] || '管理端')

onMounted(async () => {
  await admin.check()
  if (admin.authenticated && admin.authorized && route.path === '/admin') {
    router.replace('/admin/songs')
  }
})

function ssoLogin() {
  window.location.href = `/api/auth/sso/login?return_to=%2Fadmin&_=${Date.now()}`
}

async function logout() {
  await admin.logout()
  toast.push('已退出管理端', 'info')
  router.push('/admin')
}
</script>

<template>
  <div v-if="admin.checking" class="admin-loading">
    <span class="spinner"></span>
  </div>

  <div v-else-if="!admin.authenticated" class="admin-login">
    <div class="admin-login-card">
      <span class="logo-mark" style="width: 46px; height: 46px; border-radius: 14px">
        <AudioLines :size="24" />
      </span>
      <h1 class="admin-login-title">管理你的曲库</h1>
      <p class="admin-login-desc">
        music.ohtoai.top · 上传歌曲、导入链接、编辑封面与歌词
      </p>
      <div v-if="ssoError" style="color: var(--danger); font-size: 12px; margin-bottom: 10px">
        SSO 登录失败：{{ ssoError }}
      </div>
      <button
        class="btn btn-primary"
        type="button"
        style="width: 100%; justify-content: center"
        @click="ssoLogin"
      >
        使用 ohtoai SSO 登录
      </button>
      <p class="dim" style="text-align: center; font-size: 12px; margin-top: 12px">
        管理密码入口已移除
      </p>
      <RouterLink to="/" class="dim" style="display: block; text-align: center; margin-top: 18px; font-size: 12px">
        返回音乐站
      </RouterLink>
    </div>
  </div>

  <div v-else-if="!admin.authorized" class="admin-login">
    <div class="admin-login-card">
      <span class="logo-mark" style="width: 46px; height: 46px; border-radius: 14px">
        <AudioLines :size="24" />
      </span>
      <span
        v-if="admin.email"
        class="admin-user"
        style="margin: 0 auto 14px"
        :title="`ohtoai SSO · ${admin.email}`"
      >
        <img
          v-if="admin.avatarUrl && !avatarFailed"
          class="admin-user-avatar"
          :src="admin.avatarUrl"
          alt=""
          width="28"
          height="28"
          referrerpolicy="no-referrer"
          @error="avatarFailed = true"
        >
        <span v-else class="admin-user-avatar admin-user-avatar-fallback" aria-hidden="true">
          {{ admin.email.trim().charAt(0).toUpperCase() }}
        </span>
        <span class="admin-user-email">{{ admin.email }}</span>
      </span>
      <h1 class="admin-login-title">没有管理权限</h1>
      <p class="admin-login-desc">
        当前账户<span v-if="admin.email">（{{ admin.email }}）</span>已登录，但没有音乐管理后台权限，请联系管理员分配权限组。
      </p>
      <a
        class="btn btn-primary"
        href="https://sso.ohtoai.top/account"
        style="width: 100%; justify-content: center"
      >
        管理 SSO 账号
      </a>
      <RouterLink to="/" class="dim" style="display: block; text-align: center; margin-top: 18px; font-size: 12px">
        返回音乐站
      </RouterLink>
    </div>
  </div>

  <div v-else class="admin-shell">
    <aside class="admin-sidebar">
      <RouterLink to="/" class="logo">
        <span class="logo-mark"><AudioLines :size="19" /></span>
        <span>
          OhtoAi Music
          <span class="logo-sub">ADMIN CONSOLE</span>
        </span>
      </RouterLink>

      <nav class="admin-nav">
        <div class="nav-section">
          <div class="nav-section-title">曲库</div>
          <RouterLink to="/admin/songs" class="nav-item" active-class="active">
            <ListMusic :size="17" />
            <span class="nav-text">歌曲库</span>
          </RouterLink>
          <RouterLink to="/admin/upload" class="nav-item" active-class="active">
            <Upload :size="17" />
            <span class="nav-text">上传音乐</span>
          </RouterLink>
          <RouterLink to="/admin/playlists" class="nav-item" active-class="active">
            <Disc3 :size="17" />
            <span class="nav-text">公开歌单</span>
          </RouterLink>
        </div>
        <div class="nav-section">
          <div class="nav-section-title">访客</div>
          <RouterLink to="/explore" class="nav-item">
            <Compass :size="17" />
            <span class="nav-text">探索页</span>
          </RouterLink>
        </div>
        <div class="storage-note" style="margin: 8px 6px; font-size: 10.5px">
          外部搜索与登录已移至访客「探索」页；管理端只负责本地上传和公开歌单。
        </div>
      </nav>

      <div class="sidebar-footer" style="flex-direction: column; align-items: stretch">
        <RouterLink to="/" class="nav-item">
          <ExternalLink :size="16" />
          <span class="nav-text">查看站点</span>
        </RouterLink>
        <button class="nav-item" type="button" style="border: 0; background: transparent; cursor: pointer" @click="logout">
          <LogOut :size="16" />
          <span class="nav-text">退出登录</span>
        </button>
      </div>
    </aside>

    <div class="admin-main">
      <header class="admin-header">
        <div class="admin-header-title">{{ pageTitle }}</div>
        <span v-if="admin.data" class="badge" style="text-transform: none">
          {{ admin.data.stats.songCount }} 首 · {{ admin.data.stats.albumCount }} 张专辑
        </span>
        <div class="spacer"></div>
        <span v-if="admin.email" class="admin-user" :title="`ohtoai SSO · ${admin.email}`">
          <img
            v-if="admin.avatarUrl && !avatarFailed"
            class="admin-user-avatar"
            :src="admin.avatarUrl"
            alt=""
            width="28"
            height="28"
            referrerpolicy="no-referrer"
            @error="avatarFailed = true"
          >
          <span v-else class="admin-user-avatar admin-user-avatar-fallback" aria-hidden="true">
            {{ admin.email.trim().charAt(0).toUpperCase() }}
          </span>
          <span class="admin-user-email">{{ admin.email }}</span>
        </span>
        <RouterLink to="/" class="btn btn-sm btn-ghost">
          <ExternalLink :size="14" />
          查看站点
        </RouterLink>
      </header>
      <nav class="admin-mobile-nav">
        <RouterLink to="/admin/songs">歌曲</RouterLink>
        <RouterLink to="/admin/upload">上传</RouterLink>
        <RouterLink to="/admin/import">导入</RouterLink>
        <RouterLink to="/admin/playlists">歌单</RouterLink>
        <RouterLink to="/admin/settings">设置</RouterLink>
      </nav>
      <div class="admin-content">
        <div class="admin-content-inner">
          <router-view />
        </div>
      </div>
    </div>
  </div>
</template>