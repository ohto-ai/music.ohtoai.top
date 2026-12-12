import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { LocalPlaylist, Song } from '../types'

const STORAGE_KEY = 'ohtoai-music-prefs-v1'

interface PersistedPrefs {
  favoriteIds: string[]
  playlists: LocalPlaylist[]
  recentIds: string[]
  externalSongs: Record<string, Song>
}

function readPersisted(): PersistedPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { favoriteIds: [], playlists: [], recentIds: [], externalSongs: {} }
    const parsed = JSON.parse(raw)
    const externalSongs: Record<string, Song> = {}
    if (parsed.externalSongs && typeof parsed.externalSongs === 'object') {
      for (const [id, value] of Object.entries(parsed.externalSongs)) {
        const song = value as Song
        if (song && typeof song.id === 'string' && typeof song.title === 'string') {
          externalSongs[id] = song
        }
      }
    }
    return {
      favoriteIds: Array.isArray(parsed.favoriteIds) ? parsed.favoriteIds.filter((x: unknown) => typeof x === 'string') : [],
      playlists: Array.isArray(parsed.playlists)
        ? parsed.playlists
            .filter((item: any) => item && typeof item.id === 'string' && typeof item.name === 'string')
            .map((item: any) => ({
              id: item.id,
              name: item.name,
              songIds: Array.isArray(item.songIds) ? item.songIds.filter((x: unknown) => typeof x === 'string') : [],
              createdAt: Number(item.createdAt) || Date.now(),
              updatedAt: Number(item.updatedAt) || Date.now(),
            }))
        : [],
      recentIds: Array.isArray(parsed.recentIds) ? parsed.recentIds.filter((x: unknown) => typeof x === 'string') : [],
      externalSongs,
    }
  } catch {
    return { favoriteIds: [], playlists: [], recentIds: [], externalSongs: {} }
  }
}

export const usePrefsStore = defineStore('prefs', () => {
  const initial = readPersisted()
  const favoriteIds = ref<string[]>(initial.favoriteIds)
  const playlists = ref<LocalPlaylist[]>(initial.playlists)
  const recentIds = ref<string[]>(initial.recentIds)
  const externalSongs = ref<Record<string, Song>>(initial.externalSongs)

  function persist() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          favoriteIds: favoriteIds.value,
          playlists: playlists.value,
          recentIds: recentIds.value,
          externalSongs: externalSongs.value,
        }),
      )
    } catch {
      // localStorage 可能被禁用
    }
  }

  watch([favoriteIds, playlists, recentIds, externalSongs], persist, { deep: true })

  function rememberExternalSong(song: Song) {
    if (!song.id.startsWith('ext:')) return
    externalSongs.value = { ...externalSongs.value, [song.id]: song }
  }

  const isFavorite = (id: string) => favoriteIds.value.includes(id)

  function toggleFavorite(id: string, song?: Song) {
    if (song) rememberExternalSong(song)
    if (favoriteIds.value.includes(id)) {
      favoriteIds.value = favoriteIds.value.filter((item) => item !== id)
    } else {
      favoriteIds.value = [id, ...favoriteIds.value]
    }
  }

  function addRecent(id: string) {
    recentIds.value = [id, ...recentIds.value.filter((item) => item !== id)].slice(0, 120)
  }

  function createPlaylist(name: string): LocalPlaylist {
    const now = Date.now()
    const playlist: LocalPlaylist = {
      id: crypto.randomUUID(),
      name: name.trim() || '新建歌单',
      songIds: [],
      createdAt: now,
      updatedAt: now,
    }
    playlists.value = [playlist, ...playlists.value]
    return playlist
  }

  function renamePlaylist(id: string, name: string) {
    const playlist = playlists.value.find((item) => item.id === id)
    if (!playlist) return
    playlist.name = name.trim() || playlist.name
    playlist.updatedAt = Date.now()
  }

  function deletePlaylist(id: string) {
    playlists.value = playlists.value.filter((item) => item.id !== id)
  }

  function addToPlaylist(id: string, songId: string, song?: Song): boolean {
    const playlist = playlists.value.find((item) => item.id === id)
    if (!playlist) return false
    if (playlist.songIds.includes(songId)) return false
    if (song) rememberExternalSong(song)
    playlist.songIds = [...playlist.songIds, songId]
    playlist.updatedAt = Date.now()
    return true
  }

  function removeFromPlaylist(id: string, songId: string) {
    const playlist = playlists.value.find((item) => item.id === id)
    if (!playlist) return
    playlist.songIds = playlist.songIds.filter((item) => item !== songId)
    playlist.updatedAt = Date.now()
  }

  function movePlaylistSong(id: string, songId: string, direction: -1 | 1) {
    const playlist = playlists.value.find((item) => item.id === id)
    if (!playlist) return
    const index = playlist.songIds.indexOf(songId)
    if (index < 0) return
    const target = index + direction
    if (target < 0 || target >= playlist.songIds.length) return
    const ids = [...playlist.songIds]
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    playlist.songIds = ids
    playlist.updatedAt = Date.now()
  }

  function playlistContains(id: string, songId: string): boolean {
    return playlists.value.find((item) => item.id === id)?.songIds.includes(songId) ?? false
  }

  function resolveSongs(ids: string[], baseMap: Map<string, Song>): Song[] {
    return ids
      .map((id) => baseMap.get(id) || externalSongs.value[id])
      .filter((song): song is Song => Boolean(song))
  }

  return {
    favoriteIds,
    playlists,
    recentIds,
    externalSongs,
    isFavorite,
    toggleFavorite,
    rememberExternalSong,
    addRecent,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addToPlaylist,
    removeFromPlaylist,
    movePlaylistSong,
    playlistContains,
    resolveSongs,
  }
})