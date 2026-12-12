export * from '../shared/types'
import type { AdminSong, Library, Playlist, SourceAccountStatus } from '../shared/types'

export type RepeatMode = 'off' | 'all' | 'one'
export type PlayMode = 'sequential' | 'repeat-all' | 'repeat-one' | 'shuffle'

export interface LocalPlaylist {
  id: string
  name: string
  songIds: string[]
  createdAt: number
  updatedAt: number
}

export interface ToastItem {
  id: number
  message: string
  type: 'info' | 'success' | 'error'
}

export interface AdminData {
  songs: AdminSong[]
  playlists: Playlist[]
  stats: Library['stats']
  accounts: {
    netease: SourceAccountStatus
    kugou: SourceAccountStatus
  }
  qualities: {
    netease: string
    kugou: string
  }
  siteName: string
}

export interface StreamResolve {
  url: string
  quality: string
}

export interface ImportOptions {
  fetchCover?: boolean
  fetchLyrics?: boolean
}

export interface ImportOutcome {
  imported: number
  skipped: number
  failed: number
  errors: string[]
}

export interface KugouQrDevice {
  guid: string
  mid: string
  dev: string
  dfid: string
}