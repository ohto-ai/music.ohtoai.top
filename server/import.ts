import type { Env } from './env'
import type { ImportItem } from '../shared/types'
import { neteaseLyrics } from './netease'
import { bestLyricsFor } from './lyrics'
import {
  fetchWithTimeout,
  imgExtFromMime,
  now,
  sniffImageExt,
  uid,
  upgradeHttps,
} from './util'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const TRUSTED_IMAGE_HOSTS = [
  'music.126.net',
  '126.net',
  'kugou.com',
  'kgimg.com',
  'kugou.net',
]

export function isTrustedImageUrl(value: string): boolean {
  try {
    const host = new URL(value).hostname.toLowerCase()
    return TRUSTED_IMAGE_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

function withParam(url: string, param: string): string {
  try {
    const parsed = new URL(upgradeHttps(url))
    if (!parsed.searchParams.has('param')) parsed.searchParams.set('param', param)
    return parsed.toString()
  } catch {
    return upgradeHttps(url)
  }
}

async function storeCover(
  env: Env,
  songId: string,
  remoteUrl: string,
): Promise<{ key: string | null; url: string | null }> {
  if (!isTrustedImageUrl(remoteUrl)) return { key: null, url: remoteUrl }
  const candidate = /kugou/i.test(remoteUrl) ? upgradeHttps(remoteUrl) : withParam(remoteUrl, '600y600')
  try {
    const response = await fetchWithTimeout(
      candidate,
      {
        headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' },
        redirect: 'follow',
      },
      15000,
    )
    if (!response.ok) return { key: null, url: candidate }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) return { key: null, url: candidate }
    const sniff = sniffImageExt(bytes)
    const ext = sniff?.ext || imgExtFromMime(response.headers.get('Content-Type') || '')
    if (!ext) return { key: null, url: candidate }
    const contentType = sniff?.mime || response.headers.get('Content-Type') || 'image/jpeg'
    const key = `covers/${songId}/original-${Date.now()}.${ext}`
    await env.BUCKET.put(key, bytes, {
      httpMetadata: {
        contentType,
        cacheControl: 'public, max-age=31536000, immutable',
      },
    })
    return { key, url: candidate }
  } catch {
    return { key: null, url: candidate }
  }
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await fn(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

export interface ImportOutcome {
  imported: number
  skipped: number
  failed: number
  errors: string[]
}

export async function importItems(
  env: Env,
  source: 'netease' | 'kugou',
  items: ImportItem[],
  options: { fetchCover: boolean; fetchLyrics: boolean; neteaseCookie: string | null },
): Promise<ImportOutcome> {
  const existing = await env.DB.prepare(
    'SELECT source_id FROM music_songs WHERE source = ? AND source_id IS NOT NULL',
  )
    .bind(source)
    .all<{ source_id: string }>()
  const existingIds = new Set((existing.results || []).map((row) => row.source_id))

  const seen = new Set<string>()
  const accepted: Array<{ id: string; item: ImportItem }> = []
  let skipped = 0

  for (const item of items) {
    const sourceId = String(item.sourceId || '').trim()
    if (!sourceId || seen.has(sourceId) || existingIds.has(sourceId)) {
      skipped += 1
      continue
    }
    seen.add(sourceId)
    accepted.push({
      id: uid(),
      item: {
        ...item,
        sourceId,
        title: (item.title || '未知歌曲').trim().slice(0, 200),
        artist: (item.artist || '未知歌手').trim().slice(0, 200),
        album: (item.album || '').trim().slice(0, 200),
        albumArtist: (item.albumArtist || item.artist || '').trim().slice(0, 200),
        durationMs: Math.max(0, Math.min(24 * 60 * 60 * 1000, Number(item.durationMs) || 0)),
        coverUrl: item.coverUrl ? upgradeHttps(item.coverUrl) : null,
      },
    })
  }

  if (!accepted.length) {
    return { imported: 0, skipped, failed: 0, errors: [] }
  }

  const ts = now()
  const statements = accepted.map(({ id, item }) =>
    env.DB.prepare(
      `INSERT INTO music_songs (
        id, title, artist, album, album_artist, track_no, disc_no, year, genre,
        duration_ms, source, source_id, source_extra, cover_original_url,
        cover_mode, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, '', ?, ?, ?, ?, ?, 'none', ?, ?)`,
    ).bind(
      id,
      item.title,
      item.artist,
      item.album,
      item.albumArtist,
      item.durationMs,
      source,
      item.sourceId,
      item.extra ? JSON.stringify(item.extra) : null,
      item.coverUrl || null,
      ts,
      ts,
    ),
  )

  const errors: string[] = []
  let inserted: Array<{ id: string; item: ImportItem }> = []

  try {
    await env.DB.batch(statements)
    inserted = accepted
  } catch (error) {
    // 批量插入失败时逐条重试，尽量导入成功的部分
    for (let i = 0; i < accepted.length; i++) {
      try {
        await statements[i].run()
        inserted.push(accepted[i])
      } catch (itemError) {
        if (errors.length < 20) {
          errors.push(
            `${accepted[i].item.title}: ${itemError instanceof Error ? itemError.message : String(itemError)}`,
          )
        }
      }
    }
    if (!inserted.length) {
      return {
        imported: 0,
        skipped,
        failed: accepted.length,
        errors: [
          error instanceof Error ? error.message : String(error),
          ...errors,
        ].slice(0, 20),
      }
    }
  }

  await mapLimit(inserted, 4, async ({ id, item }) => {
    if (options.fetchCover && item.coverUrl) {
      const stored = await storeCover(env, id, item.coverUrl)
      try {
        if (stored.key) {
          await env.DB.prepare(
            `UPDATE music_songs SET cover_original_key = ?, cover_original_url = ?, cover_mode = 'original', updated_at = ? WHERE id = ?`,
          )
            .bind(stored.key, stored.url, now(), id)
            .run()
        } else if (stored.url) {
          await env.DB.prepare(
            `UPDATE music_songs SET cover_original_url = ?, cover_mode = 'original', updated_at = ? WHERE id = ?`,
          )
            .bind(stored.url, now(), id)
            .run()
        }
      } catch {
        // 封面失败不影响歌曲本身
      }
    }

    if (options.fetchLyrics) {
      try {
        let lrc = ''
        let translation = ''
        if (source === 'netease') {
          const lyrics = await neteaseLyrics(item.sourceId, options.neteaseCookie)
          if (lyrics) {
            lrc = lyrics.lrc
            translation = lyrics.translation
          }
        } else {
          const best = await bestLyricsFor(item.title, item.artist, item.album)
          if (best) {
            lrc = best.lrc
            translation = best.translation || ''
          }
        }
        if (lrc.trim()) {
          await env.DB.prepare(
            `UPDATE music_songs SET lrc = ?, lrc_translation = ?, updated_at = ? WHERE id = ?`,
          )
            .bind(lrc, translation || null, now(), id)
            .run()
        }
      } catch {
        // 歌词失败不影响导入
      }
    }
  })

  return {
    imported: inserted.length,
    skipped,
    failed: accepted.length - inserted.length,
    errors: errors.slice(0, 20),
  }
}