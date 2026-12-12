import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '../api'
import type { AlbumGroup, ArtistGroup, Library, Playlist, Song } from '../types'
import { normalizeText } from '../utils/format'

export const useLibraryStore = defineStore('library', () => {
  const data = ref<Library | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let request: Promise<void> | null = null

  const songs = computed<Song[]>(() => data.value?.songs ?? [])
  const albums = computed<AlbumGroup[]>(() => data.value?.albums ?? [])
  const artists = computed<ArtistGroup[]>(() => data.value?.artists ?? [])
  const playlists = computed<Playlist[]>(() => data.value?.playlists ?? [])
  const stats = computed(() => data.value?.stats ?? { songCount: 0, albumCount: 0, artistCount: 0, totalDurationMs: 0 })

  const songMap = computed(() => new Map(songs.value.map((song) => [song.id, song])))
  const albumMap = computed(() => new Map(albums.value.map((album) => [album.id, album])))
  const artistMap = computed(() => new Map(artists.value.map((artist) => [artist.id, artist])))
  const playlistMap = computed(() => new Map(playlists.value.map((playlist) => [playlist.id, playlist])))

  async function load(force = false): Promise<void> {
    if (data.value && !force) return
    if (request && !force) return request
    loading.value = true
    error.value = null
    request = (async () => {
      try {
        data.value = await api.library()
      } catch (err) {
        error.value = err instanceof Error ? err.message : String(err)
        throw err
      } finally {
        loading.value = false
        request = null
      }
    })()
    return request
  }

  async function refresh(): Promise<void> {
    return load(true)
  }

  function songsByIds(ids: string[]): Song[] {
    const map = songMap.value
    return ids.map((id) => map.get(id)).filter((song): song is Song => Boolean(song))
  }

  function songsOfAlbum(album: AlbumGroup | null | undefined): Song[] {
    return album ? songsByIds(album.songIds) : []
  }

  function songsOfArtist(name: string): Song[] {
    const normalized = normalizeText(name)
    return songs.value.filter((song) => normalizeText(song.artist) === normalized)
  }

  function albumsOfArtist(name: string): AlbumGroup[] {
    const normalized = normalizeText(name)
    return albums.value.filter((album) => normalizeText(album.artist) === normalized)
  }

  function songsOfPlaylist(playlist: Playlist | null | undefined): Song[] {
    return playlist ? songsByIds(playlist.songIds) : []
  }

  function search(query: string): { songs: Song[]; albums: AlbumGroup[]; artists: ArtistGroup[] } {
    const q = normalizeText(query)
    if (!q) return { songs: [], albums: [], artists: [] }
    const matchSongs = songs.value.filter((song) =>
      normalizeText(`${song.title} ${song.artist} ${song.album}`).includes(q),
    )
    const matchAlbums = albums.value.filter((album) =>
      normalizeText(`${album.name} ${album.artist}`).includes(q),
    )
    const matchArtists = artists.value.filter((artist) => normalizeText(artist.name).includes(q))
    return {
      songs: matchSongs.slice(0, 60),
      albums: matchAlbums.slice(0, 30),
      artists: matchArtists.slice(0, 30),
    }
  }

  return {
    data,
    loading,
    error,
    songs,
    albums,
    artists,
    playlists,
    stats,
    songMap,
    albumMap,
    artistMap,
    playlistMap,
    load,
    refresh,
    songsByIds,
    songsOfAlbum,
    songsOfArtist,
    albumsOfArtist,
    songsOfPlaylist,
    search,
  }
})