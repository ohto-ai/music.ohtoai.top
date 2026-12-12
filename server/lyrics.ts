import type { LyricsCandidate } from '../shared/types'
import { neteaseLyrics, neteaseSearch } from './netease'
import { fetchWithTimeout } from './util'

interface LrclibItem {
  id?: number
  trackName?: string
  artistName?: string
  albumName?: string
  duration?: number
  instrumental?: boolean
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

function normalize(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/[\s\-_/、,，.。'’"“”!！?？()（）[\]【】·]/g, '')
}

function similar(a: string, b: string): boolean {
  const na = normalize(a)
  const nb = normalize(b)
  if (!na || !nb) return false
  return na === nb || na.includes(nb) || nb.includes(na)
}

function artistOverlap(a: string, b: string): boolean {
  const partsA = a.split(/\s*[/、,&]\s*/).map(normalize).filter(Boolean)
  const partsB = b.split(/\s*[/、,&]\s*/).map(normalize).filter(Boolean)
  return partsA.some((part) => partsB.some((other) => part === other || part.includes(other) || other.includes(part)))
}

function uniqueCandidates(list: LyricsCandidate[]): LyricsCandidate[] {
  const seen = new Set<string>()
  const out: LyricsCandidate[] = []
  for (const item of list) {
    const key = item.lrc.slice(0, 200)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

async function lrclibSearch(
  title: string,
  artist: string,
  album: string | null,
): Promise<LyricsCandidate[]> {
  const urls: URL[] = []
  const exact = new URL('https://lrclib.net/api/search')
  exact.searchParams.set('track_name', title)
  if (artist) exact.searchParams.set('artist_name', artist)
  if (album) exact.searchParams.set('album_name', album)
  urls.push(exact)

  const broad = new URL('https://lrclib.net/api/search')
  broad.searchParams.set('q', `${title} ${artist}`.trim())
  urls.push(broad)

  for (const url of urls) {
    try {
      const response = await fetchWithTimeout(url, {
        headers: {
          'User-Agent': 'OhtoAiMusic/1.0 (https://music.ohtoai.top)',
          Accept: 'application/json',
        },
      })
      if (!response.ok) continue
      const items = (await response.json()) as LrclibItem[]
      if (!Array.isArray(items) || !items.length) continue
      return items
        .filter((item) => !item.instrumental)
        .map<LyricsCandidate>((item) => {
          const synced = item.syncedLyrics || ''
          return {
            provider: 'lrclib',
            id: item.id ? String(item.id) : undefined,
            title: item.trackName || title,
            artist: item.artistName || artist,
            album: item.albumName || null,
            durationMs: item.duration ? Math.round(item.duration * 1000) : null,
            synced: Boolean(synced) && /\[\d{1,2}:\d{2}/.test(synced),
            lrc: synced || item.plainLyrics || '',
            translation: null,
          }
        })
        .filter((item) => item.lrc.trim())
        .slice(0, 8)
    } catch {
      // 尝试下一个查询
    }
  }
  return []
}

export async function searchLyricsCandidates(options: {
  title: string
  artist: string
  album?: string | null
  source?: string | null
  sourceId?: string | null
}): Promise<LyricsCandidate[]> {
  const title = options.title.trim()
  const artist = (options.artist || '').trim()
  const album = (options.album || '').trim() || null
  const candidates: LyricsCandidate[] = []

  // 1) 歌曲本身来自网易云：直接取原歌词
  if (options.source === 'netease' && options.sourceId) {
    try {
      const lyrics = await neteaseLyrics(options.sourceId)
      if (lyrics) {
        candidates.push({
          provider: 'netease',
          id: options.sourceId,
          title,
          artist,
          album,
          durationMs: null,
          synced: /\[\d{1,2}:\d{2}/.test(lyrics.lrc),
          lrc: lyrics.lrc,
          translation: lyrics.translation || null,
        })
      }
    } catch {
      // ignore
    }
  }

  // 2) 网易云搜索匹配（本地歌曲也能搜到同步歌词）
  try {
    const results = await neteaseSearch(`${title} ${artist}`.trim(), 10)
    const matched = results.find(
      (item) => similar(item.title, title) && (!artist || artistOverlap(item.artist, artist)),
    )
    if (matched) {
      const lyrics = await neteaseLyrics(matched.sourceId)
      if (lyrics) {
        candidates.push({
          provider: 'netease',
          id: matched.sourceId,
          title: matched.title,
          artist: matched.artist,
          album: matched.album || null,
          durationMs: matched.durationMs || null,
          synced: /\[\d{1,2}:\d{2}/.test(lyrics.lrc),
          lrc: lyrics.lrc,
          translation: lyrics.translation || null,
        })
      }
    }
  } catch {
    // ignore
  }

  // 3) LRCLIB
  try {
    candidates.push(...(await lrclibSearch(title, artist, album)))
  } catch {
    // ignore
  }

  return uniqueCandidates(candidates).slice(0, 12)
}

export async function bestLyricsFor(
  title: string,
  artist: string,
  album?: string | null,
): Promise<LyricsCandidate | null> {
  const candidates = await searchLyricsCandidates({ title, artist, album })
  return candidates.find((item) => item.synced) || candidates[0] || null
}