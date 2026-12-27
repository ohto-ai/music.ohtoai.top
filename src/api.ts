import type {
  AdminSong,
  ImportItem,
  ImportOptions,
  ImportOutcome,
  ImportPreview,
  Library,
  LyricsCandidate,
  Playlist,
  SourceAccountStatus,
  StreamResolve,
} from './types'
import type { AdminData, KugouQrDevice } from './types'

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(path, {
    credentials: 'include',
    cache: 'no-store',
    ...init,
    headers,
  })
  const raw = await response.text()
  let data: any = null
  try {
    data = raw ? JSON.parse(raw) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    throw new ApiError(data?.error || `请求失败（${response.status}）`, response.status)
  }
  return data as T
}

function jsonBody(value: unknown): string {
  return JSON.stringify(value)
}

export const api = {
  library: () => request<Library>('/api/library'),
  lyrics: (id: string) =>
    request<{ lrc: string; translation: string }>(`/api/songs/${encodeURIComponent(id)}/lyrics`),
  streamResolve: (id: string, quality?: string) => {
    const params = new URLSearchParams({ json: '1' })
    if (quality) params.set('quality', quality)
    return request<StreamResolve>(`/api/stream/${encodeURIComponent(id)}?${params}`)
  },
  explore: {
    search: (source: 'netease' | 'kugou', q: string, page = 1) => {
      const params = new URLSearchParams({ source, q, page: String(page) })
      return request<{ items: ImportItem[] }>(`/api/explore/search?${params}`)
    },
    authStatus: () =>
      request<{ netease: SourceAccountStatus; kugou: SourceAccountStatus }>(
        '/api/explore/auth/status',
      ),
    neteaseQrCreate: () =>
      request<{ key: string; qrContent: string; flow: 'new' | 'old' }>(
        '/api/explore/auth/netease/qr',
        { method: 'POST' },
      ),
    neteaseQrCheck: (key: string, flow: 'new' | 'old') =>
      request<{
        status: 'waiting' | 'scanned' | 'success' | 'expired' | 'blocked'
        message: string
        account?: SourceAccountStatus
      }>(
        `/api/explore/auth/netease/qr/${encodeURIComponent(key)}?flow=${flow}`,
      ),
    neteaseCookie: (cookie: string) =>
      request<SourceAccountStatus>('/api/explore/auth/netease/cookie', {
        method: 'PUT',
        body: jsonBody({ cookie }),
      }),
    neteaseLogout: () =>
      request<{ ok: true }>('/api/explore/auth/netease', { method: 'DELETE' }),
    kugouQrCreate: () =>
      request<{ key: string; qrContent: string; qrImage?: string; device: KugouQrDevice }>(
        '/api/explore/auth/kugou/qr',
        { method: 'POST' },
      ),
    kugouQrCheck: (key: string, device: KugouQrDevice) =>
      request<{
        status: 'waiting' | 'scanned' | 'success' | 'expired'
        message: string
        account?: SourceAccountStatus
      }>('/api/explore/auth/kugou/qr/check', {
        method: 'POST',
        body: jsonBody({ key, device }),
      }),
    kugouCookie: (cookie: string) =>
      request<SourceAccountStatus>('/api/explore/auth/kugou/cookie', {
        method: 'PUT',
        body: jsonBody({ cookie }),
      }),
    kugouLogout: () =>
      request<{ ok: true }>('/api/explore/auth/kugou', { method: 'DELETE' }),
    lyrics: (params: {
      source: 'netease' | 'kugou'
      id?: string
      title?: string
      artist?: string
      album?: string
    }) => {
      const query = new URLSearchParams({ source: params.source })
      for (const key of ['id', 'title', 'artist', 'album'] as const) {
        const value = params[key]
        if (value) query.set(key, value)
      }
      return request<{ lrc: string; translation: string }>(
        `/api/explore/lyrics?${query}`,
      )
    },
  },

  session: () => request<{ authenticated: boolean; authorized?: boolean; email?: string | null; avatarUrl?: string | null }>('/api/auth/session'),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),

  admin: {
    data: () => request<AdminData>('/api/admin/data'),
    createSong: (meta: Record<string, unknown>) =>
      request<AdminSong>('/api/admin/songs', { method: 'POST', body: jsonBody(meta) }),
    updateSong: (id: string, meta: Record<string, unknown>) =>
      request<AdminSong>(`/api/admin/songs/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: jsonBody(meta),
      }),
    deleteSong: (id: string) =>
      request<{ ok: true }>(`/api/admin/songs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    uploadAudio: (
      id: string,
      file: File,
      onProgress?: (ratio: number) => void,
    ): Promise<{ ok: true; key: string; size: number }> =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', `/api/admin/songs/${encodeURIComponent(id)}/audio`)
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
        xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name))
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total)
        }
        xhr.onload = () => {
          let data: any = null
          try {
            data = JSON.parse(xhr.responseText)
          } catch {
            data = null
          }
          if (xhr.status >= 200 && xhr.status < 300) resolve(data)
          else reject(new ApiError(data?.error || `上传失败（${xhr.status}）`, xhr.status))
        }
        xhr.onerror = () => reject(new ApiError('网络错误，音频上传失败', 0))
        xhr.send(file)
      }),
    uploadCover: (id: string, blob: Blob, mode: 'custom' | 'original' = 'custom') =>
      request<AdminSong>(
        `/api/admin/songs/${encodeURIComponent(id)}/cover?mode=${mode}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': blob.type || 'image/jpeg' },
          body: blob,
        },
      ),
    restoreCover: (id: string) =>
      request<AdminSong>(`/api/admin/songs/${encodeURIComponent(id)}/cover/restore`, {
        method: 'POST',
      }),
    removeCustomCover: (id: string) =>
      request<AdminSong>(`/api/admin/songs/${encodeURIComponent(id)}/cover/remove-custom`, {
        method: 'POST',
      }),
    removeCover: (id: string) =>
      request<AdminSong>(`/api/admin/songs/${encodeURIComponent(id)}/cover/none`, {
        method: 'POST',
      }),
    saveLyrics: (id: string, lrc: string, translation = '') =>
      request<{ ok: true; hasLrc: boolean }>(
        `/api/admin/songs/${encodeURIComponent(id)}/lyrics`,
        { method: 'PUT', body: jsonBody({ lrc, translation }) },
      ),
    resolveImport: (url: string) =>
      request<ImportPreview>('/api/admin/import/resolve', {
        method: 'POST',
        body: jsonBody({ url }),
      }),
    importSongs: (source: 'netease' | 'kugou', items: ImportItem[], options: ImportOptions = {}) =>
      request<ImportOutcome>('/api/admin/import', {
        method: 'POST',
        body: jsonBody({ source, items, ...options }),
      }),
    searchSource: (source: 'netease' | 'kugou', q: string, page = 1) => {
      const params = new URLSearchParams({ source, q, page: String(page) })
      return request<{ items: ImportItem[] }>(`/api/admin/source/search?${params}`)
    },
    searchLyrics: (params: {
      songId?: string
      title?: string
      artist?: string
      album?: string
    }) => {
      const query = new URLSearchParams()
      for (const [key, value] of Object.entries(params)) {
        if (value) query.set(key, value)
      }
      return request<{ candidates: LyricsCandidate[] }>(
        `/api/admin/lyrics/search?${query}`,
      )
    },
    playlists: () => request<{ playlists: Playlist[] }>('/api/admin/playlists'),
    createPlaylist: (name: string, description = '') =>
      request<Playlist>('/api/admin/playlists', {
        method: 'POST',
        body: jsonBody({ name, description }),
      }),
    updatePlaylist: (id: string, name: string, description: string) =>
      request<{ ok: true }>(`/api/admin/playlists/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: jsonBody({ name, description }),
      }),
    suggestPlaylistDescription: (name: string, songIds: string[]) =>
      request<{ description: string }>('/api/admin/playlists/suggest-description', {
        method: 'POST',
        body: jsonBody({ name, songIds }),
      }),
    deletePlaylist: (id: string) =>
      request<{ ok: true }>(`/api/admin/playlists/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    setPlaylistSongs: (id: string, songIds: string[]) =>
      request<{ ok: true; count: number }>(
        `/api/admin/playlists/${encodeURIComponent(id)}/songs`,
        { method: 'PUT', body: jsonBody({ songIds }) },
      ),
    settings: () =>
      request<{ qualities: { netease: string; kugou: string }; accounts: { netease: SourceAccountStatus; kugou: SourceAccountStatus } }>(
        '/api/admin/settings',
      ),
    saveSettings: (values: { neteaseQuality?: string; kugouQuality?: string }) =>
      request<{
        qualities: { netease: string; kugou: string }
        accounts: { netease: SourceAccountStatus; kugou: SourceAccountStatus }
      }>('/api/admin/settings', { method: 'PUT', body: jsonBody(values) }),
    neteaseQrCreate: () =>
      request<{ key: string; qrContent: string; flow: 'new' | 'old' }>(
        '/api/admin/accounts/netease/qr',
        { method: 'POST' },
      ),
    neteaseQrCheck: (key: string, flow: 'new' | 'old') =>
      request<{
        status: 'waiting' | 'scanned' | 'success' | 'expired' | 'blocked'
        message: string
      }>(
        `/api/admin/accounts/netease/qr/${encodeURIComponent(key)}?flow=${flow}`,
      ),
    neteaseCookie: (cookie: string) =>
      request<SourceAccountStatus>('/api/admin/accounts/netease/cookie', {
        method: 'PUT',
        body: jsonBody({ cookie }),
      }),
    neteaseLogout: () =>
      request<{ ok: true }>('/api/admin/accounts/netease', { method: 'DELETE' }),
    kugouQrCreate: () =>
      request<{ key: string; qrContent: string; qrImage?: string; device: KugouQrDevice }>(
        '/api/admin/accounts/kugou/qr',
        { method: 'POST' },
      ),
    kugouQrCheck: (key: string, device: KugouQrDevice) =>
      request<{ status: 'waiting' | 'scanned' | 'success' | 'expired'; message: string }>(
        '/api/admin/accounts/kugou/qr/check',
        { method: 'POST', body: jsonBody({ key, device }) },
      ),
    kugouCookie: (cookie: string) =>
      request<SourceAccountStatus>('/api/admin/accounts/kugou/cookie', {
        method: 'PUT',
        body: jsonBody({ cookie }),
      }),
    kugouLogout: () =>
      request<{ ok: true }>('/api/admin/accounts/kugou', { method: 'DELETE' }),
  },
}

export type { AdminSong, AdminData, ImportItem, ImportPreview, Library, LyricsCandidate, Playlist }