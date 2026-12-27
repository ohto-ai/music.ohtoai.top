import { Hono } from 'hono'
import type { Context } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import type { AppEnv } from './env'
import type { ImportItem, Playlist, SourceAccountStatus } from '../shared/types'
import {
  SESSION_COOKIE,
  createSsoSessionToken,
  isAdmin,
  readAdminSession,
  sameOrigin,
} from './auth'
import {
  adminPermission,
  beginSsoLogin,
  checkSsoUserPermission,
  finishSsoLogin,
  ssoConfigured,
} from './sso'
import {
  audioUrlFor,
  buildLibrary,
  getQuality,
  getSongRow,
  getAllSongRows,
  setQuality,
  toAdminSong,
} from './db'
import {
  audioExtFromMime,
  audioMimeFromExt,
  clampInt,
  fetchWithTimeout,
  getClientIp,
  isAllowedAudioExt,
  jsonObject,
  now,
  optionalInt,
  sanitizeFileName,
  sha256,
  sniffImageExt,
  text,
  uid,
} from './util'
import { getAccountCookie } from './accounts'
import {
  neteaseAccountStatus,
  neteaseCookieFromBody,
  neteaseLoginFromCookie,
  neteaseLogout,
  neteaseLyrics,
  neteaseQrCheck,
  neteaseQrCreate,
  neteaseSearch,
  resolveNeteaseStream,
  resolveNeteaseUrl,
} from './netease'
import {
  kugouAccountStatus,
  kugouCookieFromBody,
  kugouLoginFromCookie,
  kugouLogout,
  kugouQrCheck,
  kugouQrCreate,
  kugouSearch,
  resolveKugouStream,
  resolveKugouUrl,
} from './kugou'
import { importItems } from './import'
import { bestLyricsFor, searchLyricsCandidates } from './lyrics'
import { suggestPlaylistDescription, type PlaylistDescriptionSong } from './ai'
import { allowRequest } from './ratelimit'
import {
  clearVisitorAuth,
  readVisitorAuth,
  saveVisitorAuth,
  visitorStatus,
  type VisitorSource,
} from './visitor-auth'

const app = new Hono<AppEnv>()

function fail(c: Context<AppEnv>, message: string, status = 400) {
  return c.json({ error: message }, status as never)
}

async function readJson<T>(c: Context<AppEnv>): Promise<T | null> {
  try {
    return (await c.req.json()) as T
  } catch {
    return null
  }
}

function decodeFileName(value: string | undefined): string {
  if (!value) return ''
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function mediaKeyFromPath(path: string): string | null {
  const raw = path.slice('/api/media/'.length)
  if (!raw) return null
  let key: string
  try {
    key = decodeURIComponent(raw)
  } catch {
    return null
  }
  if (
    !key ||
    key.includes('\u0000') ||
    key.startsWith('/') ||
    key.split('/').some((part) => part === '' || part === '..' || part === '.')
  ) {
    return null
  }
  return key
}

function r2Headers(object: R2Object, ranged?: { offset: number; length: number }): Headers {
  const headers = new Headers()
  headers.set('Content-Type', object.httpMetadata?.contentType || 'application/octet-stream')
  headers.set('Accept-Ranges', 'bytes')
  headers.set('ETag', object.httpEtag)
  headers.set('Last-Modified', object.uploaded.toUTCString())
  headers.set(
    'Cache-Control',
    object.httpMetadata?.cacheControl || 'public, max-age=31536000, immutable',
  )
  if (ranged) {
    headers.set(
      'Content-Range',
      `bytes ${ranged.offset}-${ranged.offset + ranged.length - 1}/${object.size}`,
    )
    headers.set('Content-Length', String(ranged.length))
  } else {
    headers.set('Content-Length', String(object.size))
  }
  return headers
}

async function proxyAudio(
  c: Context<AppEnv>,
  url: string,
  source: 'netease' | 'kugou',
  cookie?: string | null,
): Promise<Response> {
  const headers = new Headers()
  const range = c.req.header('Range')
  if (range) headers.set('Range', range)
  headers.set(
    'User-Agent',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  )
  headers.set('Referer', source === 'netease' ? 'https://music.163.com/' : 'https://www.kugou.com/')
  if (cookie) headers.set('Cookie', cookie)
  const response = await fetchWithTimeout(url, { headers, redirect: 'follow' }, 20000)
  if (!response.ok && response.status !== 206) {
    return fail(c, `音频源返回 HTTP ${response.status}`, 502)
  }
  const contentType = response.headers.get('content-type') || ''
  if (/text\/html|application\/json/i.test(contentType)) {
    return fail(c, '音源没有返回音频（可能需要登录、会员或该歌曲受限）', 502)
  }
  const out = new Headers()
  for (const name of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'etag',
    'last-modified',
  ]) {
    const value = response.headers.get(name)
    if (value) out.set(name, value)
  }
  out.set('Cache-Control', 'no-store')
  return new Response(response.body, { status: response.status, headers: out })
}

// ---------------------------------------------------------------------------
// 公共接口
// ---------------------------------------------------------------------------

app.get('/api/health', (c) => c.json({ ok: true, time: now() }))

app.get('/api/config', (c) =>
  c.json({
    siteName: c.env.SITE_NAME || 'OhtoAi Music',
  }),
)

app.get('/api/library', async (c) => {
  c.header('Cache-Control', 'no-store')
  return c.json(await buildLibrary(c.env))
})

app.get('/api/songs/:id/lyrics', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  c.header('Cache-Control', 'no-store')
  return c.json({
    lrc: row.lrc || '',
    translation: row.lrc_translation || '',
  })
})

app.get('/api/stream/:id', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)

  if (row.source === 'r2') {
    const url = audioUrlFor(c.env, row)
    if (!url) return fail(c, '音频尚未上传', 404)
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Cache-Control': 'no-store' },
    })
  }

  if (!row.source_id) return fail(c, '缺少音乐平台歌曲 ID', 400)

  try {
    const requested = c.req.query('quality')
    const quality = requested || (await getQuality(c.env, row.source))
    let url = ''
    let kugouCookie: string | null = null
    if (row.source === 'netease') {
      const cookie = await getAccountCookie(c.env, 'netease')
      const stream = await resolveNeteaseStream(c.env, row.source_id, quality, cookie)
      url = stream.url
    } else {
      const extra = jsonObject(row.source_extra)
      if (!extra) return fail(c, '该酷狗歌曲缺少播放信息，请重新导入', 400)
      kugouCookie = await getAccountCookie(c.env, 'kugou')
      url = await resolveKugouStream(c.env, extra, quality)
    }
    if (!url) return fail(c, '无法解析播放地址', 502)
    if (c.req.query('json') === '1') {
      return c.json({ url, quality })
    }
    if (c.req.query('proxy') === '1' || url.startsWith('http://')) {
      return await proxyAudio(
        c,
        url,
        row.source,
        row.source === 'kugou' ? kugouCookie : null,
      )
    }
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.on(['GET', 'HEAD'], '/api/media/*', async (c) => {
  const key = mediaKeyFromPath(c.req.path)
  if (!key) return c.text('Not Found', 404)

  if (c.req.method === 'HEAD') {
    const object = await c.env.BUCKET.head(key)
    if (!object) return c.text('Not Found', 404)
    return new Response(null, { status: 200, headers: r2Headers(object) })
  }

  const rangeHeader = c.req.header('Range')
  const ifNoneMatch = c.req.header('If-None-Match')
  const options = rangeHeader
    ? ({ range: c.req.raw.headers } as unknown as R2GetOptions)
    : undefined
  const object = await c.env.BUCKET.get(key, options)
  if (!object) return c.text('Not Found', 404)
  if (ifNoneMatch && ifNoneMatch === object.httpEtag) {
    return new Response(null, { status: 304 })
  }

  const range = rangeHeader
    ? (object as R2ObjectBody & { range?: { offset: number; length?: number } }).range
    : undefined
  if (range && typeof range.offset === 'number') {
    const length = range.length ?? object.size - range.offset
    return new Response(object.body, {
      status: 206,
      headers: r2Headers(object, { offset: range.offset, length }),
    })
  }
  return new Response(object.body, { status: 200, headers: r2Headers(object) })
})

// ---------------------------------------------------------------------------
// 公开探索：游客搜索 / 播放 / 登录
// ---------------------------------------------------------------------------

function visitorStatusFromProfile(
  profile: Record<string, unknown> | null,
  updatedAt: number,
): SourceAccountStatus {
  const p = profile || {}
  return {
    connected: true,
    nickname: typeof p.nickname === 'string' ? p.nickname : null,
    vip: typeof p.vip === 'string' ? p.vip : null,
    updatedAt,
    note: '仅保存在当前浏览器',
  }
}

function tooMany(c: Context<AppEnv>, message = '请求过于频繁，请稍后再试') {
  return fail(c, message, 429)
}

app.get('/api/explore/search', async (c) => {
  const ip = getClientIp(c.req.raw)
  if (!allowRequest(`${ip}:explore-search`, 30, 60_000)) {
    return tooMany(c, '搜索过于频繁，请稍后再试')
  }
  const source = c.req.query('source')
  if (source !== 'netease' && source !== 'kugou') return fail(c, 'source 参数无效', 400)
  const query = text(c.req.query('q'), 200)
  if (!query) return fail(c, '请输入搜索关键词', 400)
  const page = clampInt(c.req.query('page'), 1, 50, 1)

  const cache = typeof caches !== 'undefined' ? caches.default : null
  // 搜索实现变更时递增版本，避免旧空结果/旧结构长期占用缓存
  const EXPLORE_SEARCH_CACHE_VERSION = '2'
  const cacheUrl = new URL(c.req.url)
  cacheUrl.search = new URLSearchParams({
    v: EXPLORE_SEARCH_CACHE_VERSION,
    source,
    q: query,
    page: String(page),
  }).toString()
  const cacheKey = new Request(cacheUrl.toString(), { method: 'GET' })
  if (cache) {
    try {
      const hit = await cache.match(cacheKey)
      if (hit) return hit
    } catch {
      // 缓存不可用时继续请求上游
    }
  }

  try {
    const items =
      source === 'netease'
        ? await neteaseSearch(query, 30, page)
        : await kugouSearch(query, page, 30)
    const response = c.json({ items }, 200, {
      'Cache-Control': items.length ? 'public, max-age=300' : 'no-store',
    })
    if (cache && items.length) {
      try {
        c.executionCtx.waitUntil(
          cache.put(cacheKey, response.clone()).catch(() => undefined),
        )
      } catch {
        // ignore cache write failure
      }
    }
    return response
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.get('/api/explore/stream', async (c) => {
  const ip = getClientIp(c.req.raw)
  if (!allowRequest(`${ip}:explore-stream`, 120, 60_000)) return tooMany(c)
  const source = c.req.query('source')
  if (source !== 'netease' && source !== 'kugou') return fail(c, 'source 参数无效', 400)

  const auth = await readVisitorAuth(c, source)
  try {
    let quality = c.req.query('quality') || (await getQuality(c.env, source))
    let url = ''
    if (source === 'netease') {
      const id = text(c.req.query('id'), 32)
      if (!/^\d+$/.test(id)) return fail(c, '缺少有效的网易云歌曲 ID', 400)
      let stream: Awaited<ReturnType<typeof resolveNeteaseStream>>
      try {
        stream = await resolveNeteaseStream(c.env, id, quality, auth?.cookie ?? null)
      } catch (error) {
        if (!auth?.cookie) throw error
        // 访客登录态过期时，免费歌曲仍尝试匿名解析
        stream = await resolveNeteaseStream(c.env, id, quality, null)
      }
      url = stream.url
      quality = stream.level
    } else {
      const hash = text(c.req.query('hash'), 64).toUpperCase()
      if (!/^[A-F0-9]{32}$/.test(hash)) return fail(c, '缺少有效的酷狗 hash', 400)
      const extra: Record<string, unknown> = {
        hash,
        hash320: text(c.req.query('hash320'), 64).toUpperCase() || null,
        hashSq: text(c.req.query('hashSq'), 64).toUpperCase() || null,
        albumId: text(c.req.query('albumId'), 32) || null,
        albumAudioId: text(c.req.query('albumAudioId'), 32) || null,
      }
      // 访客模式显式传访客 Cookie；绝不回退到管理员账号。
      // 访客 Cookie 失效时，再尝试匿名解析（免费/公开歌曲仍可播放）。
      let cookieError: unknown = null
      if (auth?.cookie) {
        try {
          url = await resolveKugouStream(c.env, extra, quality, auth.cookie)
        } catch (error) {
          cookieError = error
          url = ''
        }
      }
      if (!url) {
        try {
          url = await resolveKugouStream(c.env, extra, quality, '')
        } catch (error) {
          throw cookieError || error
        }
      }
    }
    if (!url) return fail(c, '无法解析播放地址', 502)
    if (c.req.query('json') === '1') return c.json({ url, quality })
    if (c.req.query('proxy') === '1' || url.startsWith('http://')) {
      return await proxyAudio(
        c,
        url,
        source,
        source === 'kugou' ? auth?.cookie ?? null : null,
      )
    }
    return new Response(null, {
      status: 302,
      headers: { Location: url, 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.get('/api/explore/lyrics', async (c) => {
  const ip = getClientIp(c.req.raw)
  if (!allowRequest(`${ip}:explore-lyrics`, 60, 60_000)) return tooMany(c)
  const source = c.req.query('source') === 'kugou' ? 'kugou' : 'netease'
  const id = text(c.req.query('id'), 32)
  const title = text(c.req.query('title'), 200)
  const artist = text(c.req.query('artist'), 200)
  const album = text(c.req.query('album'), 200)

  try {
    let lrc = ''
    let translation = ''
    if (source === 'netease' && /^\d+$/.test(id)) {
      const lyrics = await neteaseLyrics(id)
      if (lyrics) {
        lrc = lyrics.lrc
        translation = lyrics.translation
      }
    }
    if (!lrc) {
      if (!title) return c.json({ lrc: '', translation: '' })
      if (source === 'kugou') {
        const best = await bestLyricsFor(title, artist, album)
        if (best) {
          lrc = best.lrc
          translation = best.translation || ''
        }
      } else {
        const candidates = await searchLyricsCandidates({ title, artist, album })
        const best = candidates.find((item) => item.synced) || candidates[0] || null
        if (best) {
          lrc = best.lrc
          translation = best.translation || ''
        }
      }
    }
    return c.json({ lrc, translation })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.get('/api/explore/auth/status', async (c) => {
  const [netease, kugou] = await Promise.all([
    visitorStatus(c, 'netease'),
    visitorStatus(c, 'kugou'),
  ])
  return c.json({ netease, kugou })
})

app.post('/api/explore/auth/netease/qr', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-ne-qr`, 30, 60_000)) return tooMany(c)
  try {
    return c.json(await neteaseQrCreate())
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.get('/api/explore/auth/netease/qr/:key', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-ne-qr-check`, 150, 60_000)) {
    return tooMany(c, '查询过于频繁，请稍后再试')
  }
  const flow = c.req.query('flow') === 'new' ? 'new' : 'old'
  try {
    const result = await neteaseQrCheck(c.env, c.req.param('key'), flow, {
      persist: false,
    })
    if (result.status === 'success') {
      if (!result.cookie) {
        return fail(c, '网易云没有返回 MUSIC_U，请改用粘贴 Cookie', 502)
      }
      const profile = (result.profile || {}) as Record<string, unknown>
      const ts = now()
      await saveVisitorAuth(c, 'netease', {
        cookie: result.cookie,
        profile,
        updatedAt: ts,
      })
      return c.json({
        status: 'success',
        message: '登录成功',
        account: visitorStatusFromProfile(profile, ts),
      })
    }
    return c.json({ status: result.status, message: result.message })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.put('/api/explore/auth/netease/cookie', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-ne-cookie`, 10, 60_000)) {
    return tooMany(c)
  }
  const body = await readJson<{ cookie?: string }>(c)
  const raw = text(body?.cookie, 20_000)
  if (!raw) return fail(c, 'Cookie 不能为空', 400)
  try {
    const result = await neteaseLoginFromCookie(c.env, raw, { persist: false })
    const profile = result.profile as Record<string, unknown>
    const ts = now()
    await saveVisitorAuth(c, 'netease', {
      cookie: result.cookie,
      profile,
      updatedAt: ts,
    })
    return c.json(visitorStatusFromProfile(profile, ts))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400)
  }
})

app.delete('/api/explore/auth/netease', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  clearVisitorAuth(c, 'netease')
  return c.json({ ok: true })
})

app.post('/api/explore/auth/kugou/qr', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-kg-qr`, 30, 60_000)) return tooMany(c)
  try {
    return c.json(await kugouQrCreate())
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.post('/api/explore/auth/kugou/qr/check', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-kg-qr-check`, 150, 60_000)) {
    return tooMany(c, '查询过于频繁，请稍后再试')
  }
  const body = await readJson<{
    key?: string
    device?: { guid?: string; mid?: string; dev?: string; dfid?: string }
  }>(c)
  const key = text(body?.key, 200)
  if (!key) return fail(c, '缺少二维码 key', 400)
  try {
    const result = await kugouQrCheck(c.env, key, body?.device || null, {
      persist: false,
    })
    if (result.status === 'success') {
      if (!result.cookie) {
        return fail(c, '酷狗没有返回有效 Cookie，请改用粘贴 Cookie', 502)
      }
      const profile = (result.profile || {}) as Record<string, unknown>
      const ts = now()
      await saveVisitorAuth(c, 'kugou', {
        cookie: result.cookie,
        profile,
        updatedAt: ts,
      })
      return c.json({
        status: 'success',
        message: '登录成功',
        account: visitorStatusFromProfile(profile, ts),
      })
    }
    return c.json({ status: result.status, message: result.message })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.put('/api/explore/auth/kugou/cookie', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  if (!allowRequest(`${getClientIp(c.req.raw)}:explore-kg-cookie`, 10, 60_000)) {
    return tooMany(c)
  }
  const body = await readJson<{ cookie?: string }>(c)
  const raw = text(body?.cookie, 20_000)
  if (!raw) return fail(c, 'Cookie 不能为空', 400)
  try {
    const result = await kugouLoginFromCookie(c.env, raw, { persist: false })
    const profile = result.profile as Record<string, unknown>
    const ts = now()
    await saveVisitorAuth(c, 'kugou', {
      cookie: result.cookie,
      profile,
      updatedAt: ts,
    })
    return c.json(visitorStatusFromProfile(profile, ts))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400)
  }
})

app.delete('/api/explore/auth/kugou', async (c) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  clearVisitorAuth(c, 'kugou')
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 登录
// ---------------------------------------------------------------------------

async function ssoAvatarUrl(email: string | null | undefined): Promise<string | null> {
  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized) return null
  const digest = await sha256(normalized)
  const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `https://avatar.ohtoai.top/avatar/${hash}?s=96&d=identicon`
}

app.get('/api/auth/session', async (c) => {
  const session = await readAdminSession(c.req.raw, c.env)
  const email = session?.ssoEmail ?? null
  const authorized = session
    ? await checkSsoUserPermission(c.env, session.ssoSub, adminPermission(c.env))
    : false
  return c.json({
    authenticated: Boolean(session),
    authorized,
    email,
    avatarUrl: await ssoAvatarUrl(email),
  })
})

app.get('/api/auth/sso/login', async (c) => {
  if (!ssoConfigured(c.env)) {
    return c.redirect('/admin?sso_error=sso_not_configured', 302)
  }
  const returnTo = c.req.query('return_to') || '/admin'
  return beginSsoLogin(c.env, c.req.raw, returnTo, '/admin')
})

app.get('/api/auth/sso/callback', async (c) => {
  if (!ssoConfigured(c.env)) {
    return c.redirect('/admin?sso_error=sso_not_configured', 302)
  }

  const result = await finishSsoLogin(c.env, c.req.raw)
  if (!result.ok) {
    const response = c.redirect(
      `/admin?sso_error=${encodeURIComponent(result.error)}`,
      302,
    )
    for (const cookie of result.setCookies) {
      response.headers.append('Set-Cookie', cookie)
    }
    return response
  }

  const token = await createSsoSessionToken(
    c.env,
    result.user,
    result.sessionExpiresAt,
  )
  if (!token) {
    return c.redirect('/admin?sso_error=session_not_configured', 302)
  }
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.max(
      60,
      result.sessionExpiresAt - Math.floor(Date.now() / 1000),
    ),
  })
  const response = c.redirect(result.returnTo || '/admin', 303)
  for (const cookie of result.setCookies) {
    response.headers.append('Set-Cookie', cookie)
  }
  return response
})

app.post('/api/auth/logout', async (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 管理端鉴权
// ---------------------------------------------------------------------------

app.use('/api/admin/*', async (c, next) => {
  if (!sameOrigin(c.req.raw)) return fail(c, '跨域请求被拒绝', 403)
  const session = await readAdminSession(c.req.raw, c.env)
  if (!session) return fail(c, '未登录或登录已过期', 401)
  const allowed = await checkSsoUserPermission(
    c.env,
    session.ssoSub,
    adminPermission(c.env),
  )
  if (!allowed) {
    return fail(
      c,
      `当前账户（${session.ssoEmail}）已登录，但没有音乐管理后台权限，请联系管理员分配权限组`,
      403,
    )
  }
  await next()
})

// ---------------------------------------------------------------------------
// 管理端：数据 / 歌曲
// ---------------------------------------------------------------------------

app.get('/api/admin/data', async (c) => {
  const [rows, library, netease, kugou, neteaseQuality, kugouQuality] = await Promise.all([
    getAllSongRows(c.env),
    buildLibrary(c.env),
    neteaseAccountStatus(c.env),
    kugouAccountStatus(c.env),
    getQuality(c.env, 'netease'),
    getQuality(c.env, 'kugou'),
  ])
  c.header('Cache-Control', 'no-store')
  return c.json({
    songs: rows.map((row) => toAdminSong(c.env, row)),
    playlists: library.playlists,
    stats: library.stats,
    accounts: { netease, kugou },
    qualities: { netease: neteaseQuality, kugou: kugouQuality },
    siteName: c.env.SITE_NAME || 'OhtoAi Music',
  })
})

app.post('/api/admin/songs', async (c) => {
  const body = await readJson<Record<string, unknown>>(c)
  const title = text(body?.title, 200)
  if (!title) return fail(c, '标题不能为空', 400)
  const artist = text(body?.artist, 200)
  const album = text(body?.album, 200)
  const albumArtist = text(body?.albumArtist, 200) || artist
  const genre = text(body?.genre, 100)
  const trackNo = optionalInt(body?.trackNo)
  const discNo = optionalInt(body?.discNo)
  const year = optionalInt(body?.year)
  const durationMs = clampInt(body?.durationMs, 0, 24 * 60 * 60 * 1000, 0)
  const fileName = sanitizeFileName(text(body?.fileName, 200)) || null

  const id = uid()
  const ts = now()
  await c.env.DB.prepare(
    `INSERT INTO music_songs (
      id, title, artist, album, album_artist, track_no, disc_no, year, genre,
      duration_ms, source, source_id, source_extra, file_name, cover_mode, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'r2', NULL, NULL, ?, 'none', ?, ?)`,
  )
    .bind(
      id,
      title,
      artist,
      album,
      albumArtist,
      trackNo,
      discNo,
      year,
      genre,
      durationMs,
      fileName,
      ts,
      ts,
    )
    .run()

  const row = await getSongRow(c.env, id)
  return c.json(toAdminSong(c.env, row!))
})

app.put('/api/admin/songs/:id', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  const body = await readJson<Record<string, unknown>>(c)
  if (!body) return fail(c, '请求体不是合法 JSON', 400)

  const title = body.title === undefined ? row.title : text(body.title, 200)
  if (!title) return fail(c, '标题不能为空', 400)
  const artist = body.artist === undefined ? row.artist : text(body.artist, 200)
  const album = body.album === undefined ? row.album : text(body.album, 200)
  const albumArtist =
    body.albumArtist === undefined ? row.album_artist : text(body.albumArtist, 200) || artist
  const genre = body.genre === undefined ? row.genre : text(body.genre, 100)
  const trackNo = body.trackNo === undefined ? row.track_no : optionalInt(body.trackNo)
  const discNo = body.discNo === undefined ? row.disc_no : optionalInt(body.discNo)
  const year = body.year === undefined ? row.year : optionalInt(body.year)

  await c.env.DB.prepare(
    `UPDATE music_songs SET
      title = ?, artist = ?, album = ?, album_artist = ?, track_no = ?, disc_no = ?,
      year = ?, genre = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(title, artist, album, albumArtist, trackNo, discNo, year, genre, now(), row.id)
    .run()

  return c.json(toAdminSong(c.env, (await getSongRow(c.env, row.id))!))
})

app.delete('/api/admin/songs/:id', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  const keys = [row.audio_key, row.cover_original_key, row.cover_custom_key].filter(
    (key): key is string => Boolean(key),
  )
  try {
    if (keys.length) await c.env.BUCKET.delete(keys)
  } catch {
    // 存储删除失败不阻止数据库清理
  }
  await c.env.DB.prepare('DELETE FROM music_playlist_songs WHERE song_id = ?').bind(row.id).run()
  await c.env.DB.prepare('DELETE FROM music_songs WHERE id = ?').bind(row.id).run()
  return c.json({ ok: true })
})

app.put('/api/admin/songs/:id/audio', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  if (row.source !== 'r2') return fail(c, '外部导入的歌曲不支持上传音频', 400)

  const length = Number(c.req.header('Content-Length') || 0)
  if (length > 95 * 1024 * 1024) return fail(c, '文件超过 95MB 限制', 413)
  const contentType = c.req.header('Content-Type') || 'application/octet-stream'
  const fileName = sanitizeFileName(decodeFileName(c.req.header('x-file-name'))) || row.file_name || 'audio'
  const ext = audioExtFromMime(contentType, fileName)
  if (!isAllowedAudioExt(ext)) return fail(c, `不支持的音频格式：${ext || '未知'}`, 415)

  const body = c.req.raw.body
  if (!body) return fail(c, '请求体为空', 400)

  const key = `audio/${row.id}.${ext}`
  const object = await c.env.BUCKET.put(key, body, {
    httpMetadata: {
      contentType: audioMimeFromExt(ext),
      cacheControl: 'public, max-age=31536000, immutable',
    },
  })

  if (row.audio_key && row.audio_key !== key) {
    try {
      await c.env.BUCKET.delete(row.audio_key)
    } catch {
      // ignore
    }
  }

  await c.env.DB.prepare(
    'UPDATE music_songs SET audio_key = ?, file_name = ?, file_size = ?, updated_at = ? WHERE id = ?',
  )
    .bind(key, fileName, object.size, now(), row.id)
    .run()

  return c.json({ ok: true, key, size: object.size })
})

app.put('/api/admin/songs/:id/cover', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  const length = Number(c.req.header('Content-Length') || 0)
  if (length > 12 * 1024 * 1024) return fail(c, '封面超过 12MB 限制', 413)

  const bytes = new Uint8Array(await c.req.arrayBuffer())
  const sniff = sniffImageExt(bytes)
  if (!sniff) return fail(c, '只支持 JPG / PNG / WebP / GIF 图片', 415)

  const mode = c.req.query('mode') === 'original' ? 'original' : 'custom'
  const key = `covers/${row.id}/${mode}-${Date.now()}.${sniff.ext}`
  await c.env.BUCKET.put(key, bytes, {
    httpMetadata: {
      contentType: sniff.mime,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  })

  const oldKey = mode === 'custom' ? row.cover_custom_key : row.cover_original_key
  if (oldKey && oldKey !== key) {
    try {
      await c.env.BUCKET.delete(oldKey)
    } catch {
      // ignore
    }
  }

  if (mode === 'custom') {
    await c.env.DB.prepare(
      `UPDATE music_songs SET cover_custom_key = ?, cover_mode = 'custom', updated_at = ? WHERE id = ?`,
    )
      .bind(key, now(), row.id)
      .run()
  } else {
    await c.env.DB.prepare(
      `UPDATE music_songs SET cover_original_key = ?, cover_original_url = NULL, cover_mode = 'original', updated_at = ? WHERE id = ?`,
    )
      .bind(key, now(), row.id)
      .run()
  }

  return c.json(toAdminSong(c.env, (await getSongRow(c.env, row.id))!))
})

async function applyCoverMode(
  c: Context<AppEnv>,
  rowId: string,
  action: 'restore' | 'remove-custom' | 'none',
) {
  const row = await getSongRow(c.env, rowId)
  if (!row) return fail(c, '歌曲不存在', 404)
  if (action === 'none') {
    await c.env.DB.prepare(`UPDATE music_songs SET cover_mode = 'none', updated_at = ? WHERE id = ?`)
      .bind(now(), row.id)
      .run()
  } else if (action === 'remove-custom') {
    if (row.cover_custom_key) {
      try {
        await c.env.BUCKET.delete(row.cover_custom_key)
      } catch {
        // ignore
      }
    }
    const mode = row.cover_original_key || row.cover_original_url ? 'original' : 'none'
    await c.env.DB.prepare(
      `UPDATE music_songs SET cover_custom_key = NULL, cover_mode = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(mode, now(), row.id)
      .run()
  } else {
    // 还原原始封面：同时丢弃自定义封面，保持状态干净
    if (row.cover_custom_key) {
      try {
        await c.env.BUCKET.delete(row.cover_custom_key)
      } catch {
        // ignore
      }
    }
    const mode = row.cover_original_key || row.cover_original_url ? 'original' : 'none'
    await c.env.DB.prepare(
      `UPDATE music_songs SET cover_custom_key = NULL, cover_mode = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(mode, now(), row.id)
      .run()
  }
  return c.json(toAdminSong(c.env, (await getSongRow(c.env, row.id))!))
}

app.post('/api/admin/songs/:id/cover/restore', (c) =>
  applyCoverMode(c, c.req.param('id'), 'restore'),
)
app.post('/api/admin/songs/:id/cover/remove-custom', (c) =>
  applyCoverMode(c, c.req.param('id'), 'remove-custom'),
)
app.post('/api/admin/songs/:id/cover/none', (c) => applyCoverMode(c, c.req.param('id'), 'none'))

app.put('/api/admin/songs/:id/lyrics', async (c) => {
  const row = await getSongRow(c.env, c.req.param('id'))
  if (!row) return fail(c, '歌曲不存在', 404)
  const body = await readJson<{ lrc?: string; translation?: string }>(c)
  if (!body) return fail(c, '请求体不是合法 JSON', 400)
  const lrc = typeof body.lrc === 'string' ? body.lrc.slice(0, 200_000) : ''
  const translation = typeof body.translation === 'string' ? body.translation.slice(0, 100_000) : ''
  await c.env.DB.prepare(
    'UPDATE music_songs SET lrc = ?, lrc_translation = ?, updated_at = ? WHERE id = ?',
  )
    .bind(lrc.trim() || null, translation.trim() || null, now(), row.id)
    .run()
  return c.json({ ok: true, hasLrc: Boolean(lrc.trim()) })
})

// ---------------------------------------------------------------------------
// 管理端：导入
// ---------------------------------------------------------------------------

app.post('/api/admin/import/resolve', async (c) => {
  const body = await readJson<{ url?: string }>(c)
  const url = text(body?.url, 2048)
  if (!url) return fail(c, '请提供音乐链接', 400)

  const errors: string[] = []
  let preview = null as Awaited<ReturnType<typeof resolveNeteaseUrl>>
  try {
    preview = await resolveNeteaseUrl(url)
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error))
  }
  if (!preview) {
    try {
      preview = await resolveKugouUrl(url)
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }
  if (!preview) {
    return fail(
      c,
      errors.join('；') ||
        '无法识别这个链接。支持网易云歌曲/歌单/专辑链接，以及酷狗歌曲链接（hash 形式）。',
      400,
    )
  }
  return c.json(preview)
})

app.post('/api/admin/import', async (c) => {
  const body = await readJson<{
    source?: string
    items?: ImportItem[]
    fetchCover?: boolean
    fetchLyrics?: boolean
  }>(c)
  if (!body || (body.source !== 'netease' && body.source !== 'kugou')) {
    return fail(c, 'source 必须是 netease 或 kugou', 400)
  }
  const items = Array.isArray(body.items) ? body.items : []
  if (!items.length) return fail(c, '没有可导入的歌曲', 400)
  if (items.length > 50) {
    return fail(c, '单次最多导入 50 首，请分批导入', 400)
  }

  const source = body.source
  const neteaseCookie = source === 'netease' ? await getAccountCookie(c.env, 'netease') : null
  const outcome = await importItems(c.env, source, items, {
    fetchCover: body.fetchCover !== false,
    fetchLyrics: body.fetchLyrics !== false && items.length <= 20,
    neteaseCookie,
  })
  return c.json(outcome)
})

app.get('/api/admin/source/search', async (c) => {
  const source = c.req.query('source')
  const query = text(c.req.query('q'), 200)
  const page = clampInt(c.req.query('page'), 1, 100, 1)
  if (source !== 'netease' && source !== 'kugou') return fail(c, 'source 参数无效', 400)
  if (!query) return fail(c, '请输入搜索关键词', 400)

  try {
    const items =
      source === 'netease'
        ? await neteaseSearch(query, 30, page)
        : await kugouSearch(query, page, 30)
    return c.json({ items })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

// ---------------------------------------------------------------------------
// 管理端：歌词
// ---------------------------------------------------------------------------

app.get('/api/admin/lyrics/search', async (c) => {
  const songId = c.req.query('songId')
  let title = text(c.req.query('title'), 200)
  let artist = text(c.req.query('artist'), 200)
  let album = text(c.req.query('album'), 200)
  let source: string | null = null
  let sourceId: string | null = null

  if (songId) {
    const row = await getSongRow(c.env, songId)
    if (!row) return fail(c, '歌曲不存在', 404)
    title = row.title
    artist = row.artist
    album = row.album
    source = row.source
    sourceId = row.source_id
  }
  if (!title) return fail(c, '缺少歌曲标题', 400)

  try {
    const candidates = await searchLyricsCandidates({ title, artist, album, source, sourceId })
    return c.json({ candidates })
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

// ---------------------------------------------------------------------------
// 管理端：歌单
// ---------------------------------------------------------------------------

app.get('/api/admin/playlists', async (c) => {
  const library = await buildLibrary(c.env)
  return c.json({ playlists: library.playlists })
})

// AI 推荐歌单简介（Workers AI，按 Neurons 计费）。只返回建议、不写库；
// 管理员确认后由 PUT /api/admin/playlists/:id 保存。name / songIds 来自编辑弹窗里的草稿，
// 歌曲元数据由服务端按 id 从曲库读取，不信任请求体里的标题。
app.post('/api/admin/playlists/suggest-description', async (c) => {
  if (!c.env.AI) {
    return fail(c, '服务端未配置 Workers AI 绑定（wrangler.toml 的 [ai] binding = "AI"）', 503)
  }
  const body = await readJson<{ name?: unknown; songIds?: unknown }>(c)
  if (!body) return fail(c, '请求体不是合法 JSON', 400)

  const name = text(body.name, 120)
  const rawIds = Array.isArray(body.songIds) ? body.songIds : []
  const songIds: string[] = []
  for (const raw of rawIds) {
    if (typeof raw === 'string' && raw && !songIds.includes(raw)) songIds.push(raw)
    if (songIds.length >= 60) break
  }
  if (!name && songIds.length === 0) {
    return fail(c, '缺少歌单名称和歌曲，无法生成简介', 400)
  }

  const songs: PlaylistDescriptionSong[] = []
  if (songIds.length > 0) {
    const placeholders = songIds.map(() => '?').join(', ')
    const { results } = await c.env.DB
      .prepare(`SELECT id, title, artist, album, genre FROM music_songs WHERE id IN (${placeholders})`)
      .bind(...songIds)
      .all<{ id: string; title: string; artist: string; album: string; genre: string }>()
    const byId = new Map((results || []).map((row) => [row.id, row]))
    for (const id of songIds) {
      const row = byId.get(id)
      if (!row) continue
      songs.push({
        title: text(row.title, 120),
        artist: text(row.artist, 100),
        album: text(row.album, 100),
        genre: text(row.genre, 50),
      })
    }
    if (!name && songs.length === 0) {
      return fail(c, '歌单里的歌曲已不在曲库中，无法生成简介', 400)
    }
  }

  try {
    const description = await suggestPlaylistDescription(c.env.AI, { name, songs })
    return c.json({ description })
  } catch (err) {
    console.error('suggest-description AI run failed:', err)
    return fail(c, 'AI 生成简介失败，请稍后再试', 502)
  }
})

app.post('/api/admin/playlists', async (c) => {
  const body = await readJson<{ name?: string; description?: string }>(c)
  const name = text(body?.name, 120)
  if (!name) return fail(c, '歌单名称不能为空', 400)
  const description = text(body?.description, 500)
  const id = uid()
  const ts = now()
  await c.env.DB.prepare(
    'INSERT INTO music_playlists (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(id, name, description, ts, ts)
    .run()
  const playlist: Playlist = {
    id,
    name,
    description,
    coverUrl: null,
    songIds: [],
    createdAt: ts,
  }
  return c.json(playlist)
})

app.put('/api/admin/playlists/:id', async (c) => {
  const id = c.req.param('id')
  const row = await c.env.DB.prepare('SELECT * FROM music_playlists WHERE id = ?')
    .bind(id)
    .first<{ id: string; name: string; description: string }>()
  if (!row) return fail(c, '歌单不存在', 404)
  const body = await readJson<{ name?: string; description?: string }>(c)
  if (!body) return fail(c, '请求体不是合法 JSON', 400)
  const name = body.name === undefined ? row.name : text(body.name, 120)
  if (!name) return fail(c, '歌单名称不能为空', 400)
  const description = body.description === undefined ? row.description : text(body.description, 500)
  await c.env.DB.prepare('UPDATE music_playlists SET name = ?, description = ?, updated_at = ? WHERE id = ?')
    .bind(name, description, now(), id)
    .run()
  return c.json({ ok: true })
})

app.delete('/api/admin/playlists/:id', async (c) => {
  const id = c.req.param('id')
  await c.env.DB.prepare('DELETE FROM music_playlist_songs WHERE playlist_id = ?').bind(id).run()
  await c.env.DB.prepare('DELETE FROM music_playlists WHERE id = ?').bind(id).run()
  return c.json({ ok: true })
})

app.put('/api/admin/playlists/:id/songs', async (c) => {
  const id = c.req.param('id')
  const playlist = await c.env.DB.prepare('SELECT id FROM music_playlists WHERE id = ?')
    .bind(id)
    .first<{ id: string }>()
  if (!playlist) return fail(c, '歌单不存在', 404)
  const body = await readJson<{ songIds?: string[] }>(c)
  if (!body || !Array.isArray(body.songIds)) return fail(c, 'songIds 必须是数组', 400)

  const all = await c.env.DB.prepare('SELECT id FROM music_songs').all<{ id: string }>()
  const valid = new Set((all.results || []).map((row) => row.id))
  const ids: string[] = []
  for (const raw of body.songIds) {
    if (typeof raw === 'string' && valid.has(raw) && !ids.includes(raw)) ids.push(raw)
  }
  if (ids.length > 1000) ids.length = 1000

  await c.env.DB.prepare('DELETE FROM music_playlist_songs WHERE playlist_id = ?').bind(id).run()
  for (let i = 0; i < ids.length; i += 100) {
    const statements = ids.slice(i, i + 100).map((songId, offset) =>
      c.env.DB.prepare(
        'INSERT INTO music_playlist_songs (playlist_id, song_id, position) VALUES (?, ?, ?)',
      ).bind(id, songId, i + offset),
    )
    await c.env.DB.batch(statements)
  }
  return c.json({ ok: true, count: ids.length })
})

// ---------------------------------------------------------------------------
// 管理端：设置 / 音乐平台账号
// ---------------------------------------------------------------------------

async function settingsPayload(env: AppEnv['Bindings']) {
  const [netease, kugou, neteaseQuality, kugouQuality] = await Promise.all([
    neteaseAccountStatus(env),
    kugouAccountStatus(env),
    getQuality(env, 'netease'),
    getQuality(env, 'kugou'),
  ])
  return {
    qualities: { netease: neteaseQuality, kugou: kugouQuality },
    accounts: { netease, kugou },
  }
}

app.get('/api/admin/settings', async (c) => c.json(await settingsPayload(c.env)))

app.put('/api/admin/settings', async (c) => {
  const body = await readJson<{ neteaseQuality?: string; kugouQuality?: string }>(c)
  if (!body) return fail(c, '请求体不是合法 JSON', 400)
  if (body.neteaseQuality) {
    const ok = await setQuality(c.env, 'netease', text(body.neteaseQuality, 20))
    if (!ok) return fail(c, '网易云音质参数无效', 400)
  }
  if (body.kugouQuality) {
    const ok = await setQuality(c.env, 'kugou', text(body.kugouQuality, 20))
    if (!ok) return fail(c, '酷狗音质参数无效', 400)
  }
  return c.json(await settingsPayload(c.env))
})

app.post('/api/admin/accounts/netease/qr', async (c) => {
  try {
    return c.json(await neteaseQrCreate())
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.get('/api/admin/accounts/netease/qr/:key', async (c) => {
  try {
    const flow = c.req.query('flow') === 'new' ? 'new' : 'old'
    return c.json(await neteaseQrCheck(c.env, c.req.param('key'), flow))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.put('/api/admin/accounts/netease/cookie', async (c) => {
  const body = await readJson<{ cookie?: string }>(c)
  const cookie = text(body?.cookie, 20_000)
  if (!cookie) return fail(c, 'Cookie 不能为空', 400)
  try {
    return c.json(await neteaseCookieFromBody(c.env, cookie))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400)
  }
})

app.delete('/api/admin/accounts/netease', async (c) => {
  await neteaseLogout(c.env)
  return c.json({ ok: true })
})

app.post('/api/admin/accounts/kugou/qr', async (c) => {
  try {
    return c.json(await kugouQrCreate())
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.post('/api/admin/accounts/kugou/qr/check', async (c) => {
  const body = await readJson<{
    key?: string
    device?: { guid?: string; mid?: string; dev?: string; dfid?: string }
  }>(c)
  const key = text(body?.key, 200)
  if (!key) return fail(c, '缺少二维码 key', 400)
  try {
    return c.json(await kugouQrCheck(c.env, key, body?.device || null))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 502)
  }
})

app.put('/api/admin/accounts/kugou/cookie', async (c) => {
  const body = await readJson<{ cookie?: string }>(c)
  const cookie = text(body?.cookie, 20_000)
  if (!cookie) return fail(c, 'Cookie 不能为空', 400)
  try {
    return c.json(await kugouCookieFromBody(c.env, cookie))
  } catch (error) {
    return fail(c, error instanceof Error ? error.message : String(error), 400)
  }
})

app.delete('/api/admin/accounts/kugou', async (c) => {
  await kugouLogout(c.env)
  return c.json({ ok: true })
})

// ---------------------------------------------------------------------------
// 兜底
// ---------------------------------------------------------------------------

app.notFound((c) => c.json({ error: '接口不存在' }, 404))

app.onError((error, c) => {
  console.error('[api]', error)
  return c.json({ error: error instanceof Error ? error.message : '服务器错误' }, 500)
})

export { app }