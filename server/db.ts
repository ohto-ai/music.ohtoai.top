import type { Env } from './env'
import type {
  AdminSong,
  AlbumGroup,
  ArtistGroup,
  CoverMode,
  Library,
  Playlist,
  Song,
  SongSource,
} from '../shared/types'
import {
  albumIdFor,
  albumIdentity,
  artistIdFor,
  jsonObject,
} from './util'
import { getSetting, setSetting } from './accounts'

export interface SongRow {
  id: string
  title: string
  artist: string
  album: string
  album_artist: string
  track_no: number | null
  disc_no: number | null
  year: number | null
  genre: string
  duration_ms: number
  source: SongSource
  source_id: string | null
  source_extra: string | null
  audio_key: string | null
  file_name: string | null
  file_size: number | null
  cover_original_key: string | null
  cover_original_url: string | null
  cover_custom_key: string | null
  cover_mode: CoverMode
  lrc: string | null
  lrc_translation: string | null
  created_at: number
  updated_at: number
}

export interface PlaylistRow {
  id: string
  name: string
  description: string
  cover_key: string | null
  created_at: number
  updated_at: number
}

export interface PlaylistSongRow {
  playlist_id: string
  song_id: string
  position: number
}

export function encodeKeyPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

export function mediaUrl(env: Env, key: string | null): string | null {
  if (!key) return null
  const base = (env.MEDIA_BASE || '').replace(/\/+$/, '')
  if (base) return `${base}/${encodeKeyPath(key)}`
  return `/api/media/${encodeKeyPath(key)}`
}

export function coverUrlFor(env: Env, row: SongRow): string | null {
  if (row.cover_mode === 'none') return null
  if (row.cover_mode === 'custom' && row.cover_custom_key) {
    return mediaUrl(env, row.cover_custom_key)
  }
  if (row.cover_original_key) return mediaUrl(env, row.cover_original_key)
  return row.cover_original_url || null
}

export function audioUrlFor(env: Env, row: SongRow): string | null {
  if (row.source === 'r2') {
    return row.audio_key ? mediaUrl(env, row.audio_key) : null
  }
  return `/api/stream/${encodeURIComponent(row.id)}`
}

export function albumIdOf(row: SongRow): string {
  return albumIdFor(row.album, row.album_artist, row.artist)
}

export function toPublicSong(env: Env, row: SongRow): Song {
  return {
    id: row.id,
    title: row.title,
    artist: row.artist,
    album: row.album,
    albumArtist: row.album_artist,
    trackNo: row.track_no,
    discNo: row.disc_no,
    year: row.year,
    genre: row.genre,
    durationMs: row.duration_ms,
    source: row.source,
    sourceId: row.source_id,
    coverUrl: coverUrlFor(env, row),
    audioUrl: audioUrlFor(env, row),
    hasLrc: !!row.lrc,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    albumId: albumIdOf(row),
  }
}

export function toAdminSong(env: Env, row: SongRow): AdminSong {
  return {
    ...toPublicSong(env, row),
    audioKey: row.audio_key,
    fileName: row.file_name,
    fileSize: row.file_size,
    coverOriginalKey: row.cover_original_key,
    coverOriginalUrl: row.cover_original_url,
    coverOriginalUrlResolved: row.cover_original_key
      ? mediaUrl(env, row.cover_original_key)
      : row.cover_original_url,
    coverCustomKey: row.cover_custom_key,
    coverCustomUrlResolved: mediaUrl(env, row.cover_custom_key),
    coverMode: row.cover_mode,
    sourceExtra: jsonObject(row.source_extra),
    lrc: row.lrc,
    lrcTranslation: row.lrc_translation,
  }
}

export async function getSongRow(env: Env, id: string): Promise<SongRow | null> {
  return env.DB.prepare('SELECT * FROM music_songs WHERE id = ?').bind(id).first<SongRow>()
}

export async function getAllSongRows(env: Env): Promise<SongRow[]> {
  const result = await env.DB.prepare(
    'SELECT * FROM music_songs ORDER BY created_at DESC',
  ).all<SongRow>()
  return result.results ?? []
}

export async function getAllPlaylistRows(env: Env): Promise<PlaylistRow[]> {
  const result = await env.DB.prepare(
    'SELECT * FROM music_playlists ORDER BY created_at DESC',
  ).all<PlaylistRow>()
  return result.results ?? []
}

export async function getAllPlaylistSongRows(env: Env): Promise<PlaylistSongRow[]> {
  const result = await env.DB.prepare(
    'SELECT playlist_id, song_id, position FROM music_playlist_songs ORDER BY playlist_id, position',
  ).all<PlaylistSongRow>()
  return result.results ?? []
}

function compareTrack(a: SongRow, b: SongRow): number {
  const da = a.disc_no ?? 1
  const db = b.disc_no ?? 1
  if (da !== db) return da - db
  const ta = a.track_no ?? 9999
  const tb = b.track_no ?? 9999
  if (ta !== tb) return ta - tb
  return a.title.localeCompare(b.title, 'zh-CN')
}

export async function buildLibrary(env: Env): Promise<Library> {
  const [songRows, playlistRows, playlistSongRows] = await Promise.all([
    getAllSongRows(env),
    getAllPlaylistRows(env),
    getAllPlaylistSongRows(env),
  ])

  const songs = songRows.map((row) => toPublicSong(env, row))
  const songById = new Map(songRows.map((row) => [row.id, row]))

  const albumMap = new Map<
    string,
    {
      identity: string
      name: string
      artist: string
      year: number | null
      coverUrl: string | null
      rows: SongRow[]
      latest: number
    }
  >()

  for (const row of songRows) {
    const identity = albumIdentity(row.album, row.album_artist, row.artist)
    let album = albumMap.get(identity)
    if (!album) {
      album = {
        identity,
        name: row.album || '未知专辑',
        artist: row.album_artist || row.artist || '未知歌手',
        year: row.year,
        coverUrl: coverUrlFor(env, row),
        rows: [],
        latest: row.created_at,
      }
      albumMap.set(identity, album)
    }
    album.rows.push(row)
    album.latest = Math.max(album.latest, row.created_at)
    if (!album.coverUrl) album.coverUrl = coverUrlFor(env, row)
    if (!album.year && row.year) album.year = row.year
  }

  const albums: AlbumGroup[] = [...albumMap.values()]
    .sort((a, b) => b.latest - a.latest)
    .map((album) => {
      const rows = [...album.rows].sort(compareTrack)
      return {
        id: albumIdFor(album.name, album.artist, album.artist),
        name: album.name,
        artist: album.artist,
        year: album.year,
        coverUrl: album.coverUrl,
        songIds: rows.map((row) => row.id),
        songCount: rows.length,
      }
    })

  const artistMap = new Map<
    string,
    { name: string; coverUrl: string | null; songCount: number; albums: Set<string> }
  >()
  for (const row of songRows) {
    const name = row.artist || '未知歌手'
    let artist = artistMap.get(name)
    if (!artist) {
      artist = {
        name,
        coverUrl: coverUrlFor(env, row),
        songCount: 0,
        albums: new Set(),
      }
      artistMap.set(name, artist)
    }
    artist.songCount += 1
    artist.albums.add(albumIdOf(row))
    if (!artist.coverUrl) artist.coverUrl = coverUrlFor(env, row)
  }

  const artists: ArtistGroup[] = [...artistMap.values()]
    .sort((a, b) => b.songCount - a.songCount)
    .map((artist) => ({
      id: artistIdFor(artist.name),
      name: artist.name,
      coverUrl: artist.coverUrl,
      songCount: artist.songCount,
      albumCount: artist.albums.size,
    }))

  const playlistSongs = new Map<string, string[]>()
  for (const row of playlistSongRows) {
    if (!songById.has(row.song_id)) continue
    const list = playlistSongs.get(row.playlist_id) || []
    list.push(row.song_id)
    playlistSongs.set(row.playlist_id, list)
  }

  const playlists: Playlist[] = playlistRows.map((row) => {
    const ids = playlistSongs.get(row.id) || []
    const firstSong = ids.length ? songById.get(ids[0]) : null
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      coverUrl: row.cover_key
        ? mediaUrl(env, row.cover_key)
        : firstSong
          ? coverUrlFor(env, firstSong)
          : null,
      songIds: ids,
      createdAt: row.created_at,
    }
  })

  const totalDurationMs = songRows.reduce((sum, row) => sum + (row.duration_ms || 0), 0)

  return {
    songs,
    albums,
    artists,
    playlists,
    stats: {
      songCount: songRows.length,
      albumCount: albums.length,
      artistCount: artists.length,
      totalDurationMs,
    },
    siteName: env.SITE_NAME || 'OhtoAi Music',
  }
}

const NETEASE_QUALITIES = ['standard', 'higher', 'exhigh', 'lossless', 'hires']
const KUGOU_QUALITIES = ['128', '320', 'flac']

export async function getQuality(env: Env, source: 'netease' | 'kugou'): Promise<string> {
  try {
    if (source === 'netease') {
      const value = await getSetting(
        env,
        'netease_quality',
        env.DEFAULT_NETEASE_QUALITY || 'exhigh',
      )
      return NETEASE_QUALITIES.includes(value) ? value : 'exhigh'
    }
    const value = await getSetting(env, 'kugou_quality', env.DEFAULT_KUGOU_QUALITY || '320')
    return KUGOU_QUALITIES.includes(value) ? value : '320'
  } catch {
    // settings 表缺失/暂时不可用时回退到环境默认值，不阻塞播放
    return source === 'netease'
      ? env.DEFAULT_NETEASE_QUALITY || 'exhigh'
      : env.DEFAULT_KUGOU_QUALITY || '320'
  }
}

export async function setQuality(
  env: Env,
  source: 'netease' | 'kugou',
  value: string,
): Promise<boolean> {
  const allowed = source === 'netease' ? NETEASE_QUALITIES : KUGOU_QUALITIES
  if (!allowed.includes(value)) return false
  await setSetting(env, `${source}_quality`, value)
  return true
}