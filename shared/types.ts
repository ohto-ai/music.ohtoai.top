export type SongSource = 'r2' | 'netease' | 'kugou'
export type CoverMode = 'original' | 'custom' | 'none'

export interface Song {
  id: string
  title: string
  artist: string
  album: string
  albumArtist: string
  trackNo: number | null
  discNo: number | null
  year: number | null
  genre: string
  durationMs: number
  source: SongSource
  sourceId: string | null
  coverUrl: string | null
  audioUrl: string | null
  hasLrc: boolean
  createdAt: number
  updatedAt: number
  albumId: string
  /** 外部搜索结果的质量标签，例如 VIP / FLAC / 320K */
  qualityLabel?: string | null
  /** 匿名访客播放前需要登录（目前用于网易云 VIP 歌曲） */
  requiresLogin?: boolean
}

export interface AdminSong extends Song {
  audioKey: string | null
  fileName: string | null
  fileSize: number | null
  coverOriginalKey: string | null
  coverOriginalUrl: string | null
  coverOriginalUrlResolved: string | null
  coverCustomKey: string | null
  coverCustomUrlResolved: string | null
  coverMode: CoverMode
  sourceExtra: Record<string, unknown> | null
  lrc: string | null
  lrcTranslation: string | null
}

export interface AlbumGroup {
  id: string
  name: string
  artist: string
  year: number | null
  coverUrl: string | null
  songIds: string[]
  songCount: number
}

export interface ArtistGroup {
  id: string
  name: string
  coverUrl: string | null
  songCount: number
  albumCount: number
}

export interface Playlist {
  id: string
  name: string
  description: string
  coverUrl: string | null
  songIds: string[]
  createdAt: number
}

export interface LibraryStats {
  songCount: number
  albumCount: number
  artistCount: number
  totalDurationMs: number
}

export interface Library {
  songs: Song[]
  albums: AlbumGroup[]
  artists: ArtistGroup[]
  playlists: Playlist[]
  stats: LibraryStats
  siteName: string
}

export interface ImportItem {
  key: string
  source: 'netease' | 'kugou'
  sourceId: string
  title: string
  artist: string
  album: string
  albumArtist?: string
  durationMs: number
  coverUrl?: string | null
  extra?: Record<string, unknown>
  qualityLabel?: string
}

export interface ImportPreview {
  source: 'netease' | 'kugou'
  kind: 'song' | 'playlist' | 'album'
  title: string
  coverUrl: string | null
  items: ImportItem[]
}

export interface SourceAccountStatus {
  connected: boolean
  nickname: string | null
  vip: string | null
  updatedAt: number | null
  note?: string
}

export interface LyricsCandidate {
  provider: 'netease' | 'kugou' | 'lrclib'
  title: string
  artist: string
  album: string | null
  durationMs: number | null
  synced: boolean
  lrc: string
  translation?: string | null
  id?: string
}

export interface SiteConfig {
  siteName: string
}

export interface AdminSettings {
  qualities: {
    netease: string
    kugou: string
  }
  accounts: {
    netease: SourceAccountStatus
    kugou: SourceAccountStatus
  }
}

export interface ApiError {
  error: string
}