import { defineStore } from 'pinia'
import { ref } from 'vue'
import { api } from '../api'
import type { AdminData } from '../types'
import { useLibraryStore } from './library'

export const useAdminStore = defineStore('admin', () => {
  const authenticated = ref(false)
  const checking = ref(true)
  const loading = ref(false)
  const data = ref<AdminData | null>(null)
  const error = ref<string | null>(null)
  const library = useLibraryStore()

  async function check(): Promise<void> {
    checking.value = true
    try {
      const session = await api.session()
      authenticated.value = session.authenticated
      if (authenticated.value) await load()
    } catch {
      authenticated.value = false
    } finally {
      checking.value = false
    }
  }

  async function login(password: string): Promise<void> {
    await api.login(password)
    authenticated.value = true
    await load()
  }

  async function logout(): Promise<void> {
    try {
      await api.logout()
    } finally {
      authenticated.value = false
      data.value = null
    }
  }

  async function load(): Promise<void> {
    loading.value = true
    error.value = null
    try {
      data.value = await api.admin.data()
    } catch (err: any) {
      if (err?.status === 401) {
        authenticated.value = false
      } else {
        error.value = err instanceof Error ? err.message : String(err)
      }
      throw err
    } finally {
      loading.value = false
    }
  }

  async function refresh(): Promise<void> {
    await Promise.all([load(), library.refresh()])
  }

  return {
    authenticated,
    checking,
    loading,
    data,
    error,
    check,
    login,
    logout,
    load,
    refresh,
  }
})