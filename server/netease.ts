import type { Env } from './env'
import type {
  ImportItem,
  ImportPreview,
  LyricsCandidate,
  SourceAccountStatus,
} from '../shared/types'
import { getAccount, saveAccount, deleteAccount } from './accounts'
import { fetchWithTimeout, mergeCookies, upgradeHttps } from './util'

const BASE = 'https://music.163.com'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

interface NeArtist {
  id?: number
  name?: string
}

interface NeAlbum {
  id?: number
  name?: string
  picUrl?: string
  publishTime?: number
}

interface NeSong {
  id: number
  name: string
  ar?: NeArtist[]
  artists?: NeArtist[]
  al?: NeAlbum
  album?: NeAlbum
  dt?: number
  duration?: number
  fee?: number
}

interface NePlaylist {
  id: number
  name: string
  coverImgUrl?: string
  trackIds?: { id: number }[]
  tracks?: NeSong[]
}

interface NeAlbumDetail {
  album?: {
    id: number
    name: string
    picUrl?: string
    publishTime?: number
    artist?: NeArtist
    songs?: NeSong[]
  }
  songs?: NeSong[]
}

export interface NeteaseStream {
  url: string
  bitrate: number
  type: string
  level: string
}

function headers(cookie?: string | null): HeadersInit {
  return {
    'User-Agent': UA,
    Referer: 'https://music.163.com/',
    Origin: 'https://music.163.com',
    ...(cookie ? { Cookie: cookie } : {}),
  }
}

async function neRequest(
  path: string,
  options: {
    method?: string
    query?: Record<string, string | number | undefined>
    form?: Record<string, string | number | undefined>
    cookie?: string | null
    timeoutMs?: number
  } = {},
): Promise<{ data: any; response: Response }> {
  const url = path.startsWith('http') ? new URL(path) : new URL(path, BASE)
  for (const [key, value] of Object.entries(options.query || {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
  }
  const init: RequestInit = {
    method: options.method || 'GET',
    headers: headers(options.cookie),
  }
  if (options.form) {
    const body = new URLSearchParams()
    for (const [key, value] of Object.entries(options.form)) {
      if (value !== undefined && value !== null) body.set(key, String(value))
    }
    init.method = 'POST'
    init.body = body
    ;(init.headers as Record<string, string>)['Content-Type'] =
      'application/x-www-form-urlencoded'
  }
  const response = await fetchWithTimeout(url, init, options.timeoutMs ?? 15000)
  const text = await response.text()
  if (!response.ok) throw new Error(`网易云接口 HTTP ${response.status}`)
  let data: any
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('网易云接口返回了非 JSON 内容')
  }
  return { data, response }
}

function cookiePairs(cookie: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const part of cookie.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) map.set(trimmed.slice(0, eq), trimmed.slice(eq + 1))
  }
  return map
}

function filterCookie(cookie: string, keep: string[]): Map<string, string> {
  const source = cookiePairs(cookie)
  const map = new Map<string, string>()
  for (const key of keep) {
    const value = source.get(key)
    if (value) map.set(key, value)
  }
  return map
}

// 只保留播放/账号接口真正需要的字段，控制 HttpOnly Cookie 体积
export function trimNeteaseCookie(cookie: string): string {
  // 保留设备/会员鉴权可能用到的字段，同时控制 HttpOnly Cookie 体积
  const map = filterCookie(cookie, ['MUSIC_U', '__csrf', 'MUSIC_A', 'NMTID'])
  map.set('os', 'pc')
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join('; ')
}

function setCookieHeaders(response: Response): string[] {
  const anyHeaders = response.headers as Headers & { getSetCookie?: () => string[] }
  if (typeof anyHeaders.getSetCookie === 'function') return anyHeaders.getSetCookie()
  const raw = response.headers.get('set-cookie')
  if (!raw) return []
  // 按逗号拆分（仅当后面紧跟 cookie 名时），避免拆坏 Expires 里的日期
  return raw.split(/,(?=\s*[A-Za-z0-9_\-]+=)/)
}

function normalizeSong(song: NeSong): ImportItem {
  const artists = song.ar || song.artists || []
  const album = song.al || song.album
  return {
    key: `netease:${song.id}`,
    source: 'netease',
    sourceId: String(song.id),
    title: song.name || '未知歌曲',
    artist: artists.map((artist) => artist.name).filter(Boolean).join(' / ') || '未知歌手',
    album: album?.name || '',
    albumArtist: artists.map((artist) => artist.name).filter(Boolean).join(' / '),
    durationMs: song.dt ?? song.duration ?? 0,
    coverUrl: album?.picUrl ? upgradeHttps(album.picUrl) : null,
    extra: {
      albumId: album?.id ?? null,
      fee: song.fee ?? null,
    },
    qualityLabel: song.fee === 1 ? 'VIP' : undefined,
  }
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

export async function neteaseSearch(query: string, limit = 30, page = 1): Promise<ImportItem[]> {
  const offset = (page - 1) * limit
  const form = {
    s: query,
    type: 1,
    offset,
    limit,
    total: 'true',
    csrf_token: '',
  }

  // 不同网络出口下，网易云可能只允许其中某个搜索端点。
  // 依次尝试，并用 os=pc Cookie 提高云村接口的兼容性。
  const attempts: Array<() => Promise<NeSong[]>> = [
    async () => {
      const { data } = await neRequest('/api/search/get/web', { form })
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest(
        'https://interface.music.163.com/api/search/get/web',
        { form, cookie: 'os=pc' },
      )
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest(
        'https://interface.music.163.com/api/cloudsearch/pc',
        { form, cookie: 'os=pc' },
      )
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest('/api/cloudsearch/pc', {
        form,
        cookie: 'os=pc',
      })
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest(
        'https://interface.music.163.com/api/search/get',
        { form, cookie: 'os=pc' },
      )
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest('/api/search/get', {
        form,
        cookie: 'os=pc',
      })
      return data?.result?.songs || []
    },
    // 建议接口返回结果较少，但有时是唯一可用的入口
    async () => {
      const { data } = await neRequest('/api/search/suggest/web', {
        form: { s: query, limit },
        cookie: 'os=pc',
      })
      return data?.result?.songs || []
    },
    async () => {
      const { data } = await neRequest(
        'https://interface.music.163.com/api/search/suggest/web',
        { form: { s: query, limit }, cookie: 'os=pc' },
      )
      return data?.result?.songs || []
    },
  ]

  let songs: NeSong[] = []
  for (const attempt of attempts) {
    try {
      songs = await attempt()
      if (songs.length) break
    } catch {
      // 尝试下一个端点
    }
  }

  const items = songs.map(normalizeSong)
  if (!items.length) return items
  // 搜索接口的 album 只有 picId，没有 picUrl；用歌曲详情补全封面与时长
  if (items.some((item) => !item.coverUrl || !item.durationMs)) {
    try {
      const details = await neteaseSongDetails(songs.map((song) => song.id))
      const byId = new Map(details.map((detail) => [detail.sourceId, detail]))
      return items.map((item) => {
        const detail = byId.get(item.sourceId)
        if (!detail) return item
        return {
          ...item,
          coverUrl: item.coverUrl || detail.coverUrl,
          album: item.album || detail.album,
          durationMs: item.durationMs || detail.durationMs,
          extra: { ...item.extra, ...detail.extra },
          qualityLabel: detail.qualityLabel || item.qualityLabel,
        }
      })
    } catch {
      // 补全失败时保留搜索结果
    }
  }
  return items
}

export async function neteaseSongDetail(id: string): Promise<ImportItem | null> {
  const { data } = await neRequest('/api/song/detail', {
    query: { ids: `[${id}]` },
  })
  const songs: NeSong[] = data?.songs || []
  return songs.length ? normalizeSong(songs[0]) : null
}

async function neteaseSongDetails(ids: number[]): Promise<ImportItem[]> {
  const out: ImportItem[] = []
  for (const part of chunk(ids, 100)) {
    const { data } = await neRequest('/api/song/detail', {
      query: { ids: `[${part.join(',')}]` },
    })
    const songs: NeSong[] = data?.songs || []
    out.push(...songs.map(normalizeSong))
  }
  return out
}

async function neteasePlaylistDetail(
  id: string,
): Promise<{ title: string; coverUrl: string | null; items: ImportItem[] }> {
  const { data } = await neRequest('/api/v6/playlist/detail', {
    query: { id, n: 1000, s: 0 },
  })
  const playlist: NePlaylist | undefined = data?.playlist
  if (!playlist) throw new Error('网易云歌单不存在或不可访问')
  const ids: number[] = (playlist.trackIds || []).map((track) => track.id).slice(0, 500)
  let items: ImportItem[] = []
  if (ids.length) {
    items = await neteaseSongDetails(ids)
  } else if (playlist.tracks?.length) {
    items = playlist.tracks.slice(0, 500).map(normalizeSong)
  }
  return {
    title: playlist.name || '网易云歌单',
    coverUrl: playlist.coverImgUrl ? upgradeHttps(playlist.coverImgUrl) : null,
    items,
  }
}

async function neteaseAlbumDetail(
  id: string,
): Promise<{ title: string; coverUrl: string | null; items: ImportItem[] }> {
  // /api/album/{id} 容易触发 -462 人机校验；/api/v1/album/{id} 目前可直接使用
  let data: any
  try {
    ;({ data } = await neRequest(`/api/v1/album/${id}`))
  } catch {
    ;({ data } = await neRequest(`/api/album/${id}`))
  }
  if (!data?.album && !data?.songs?.length) {
    const detail = data as NeAlbumDetail
    if (detail?.album) {
      data = detail
    }
  }
  const album = data?.album
  if (!album) {
    throw new Error(
      data?.message || '网易云专辑不存在或不可访问（部分专辑需要先在设置中登录网易云账号）',
    )
  }
  const items = (data.songs || album.songs || []).map(normalizeSong)
  if (!items.length) throw new Error('网易云专辑里没有可导入的歌曲')
  return {
    title: album.name || '网易云专辑',
    coverUrl: album.picUrl ? upgradeHttps(album.picUrl) : null,
    items,
  }
}

export function parseNeteaseUrl(raw: string): { kind: 'song' | 'playlist' | 'album'; id: string } | null {
  let text = raw.trim()
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (!/(^|\.)music\.163\.com$/i.test(url.hostname)) return null
  const combined = decodeURIComponent(`${url.pathname}${url.search}${url.hash}`)
  let match = /(?:^|\/)song(?:\/|\?id=)(\d+)/.exec(combined)
  if (match) return { kind: 'song', id: match[1] }
  match = /(?:^|\/)playlist(?:\/|\?id=)(\d+)/.exec(combined)
  if (match) return { kind: 'playlist', id: match[1] }
  match = /(?:^|\/)(?:album)(?:\/|\?id=)(\d+)/.exec(combined)
  if (match) return { kind: 'album', id: match[1] }
  match = /(?:^|\/)discover\/toplist\?id=(\d+)/.exec(combined)
  if (match) return { kind: 'playlist', id: match[1] }
  return null
}

export async function resolveNeteaseUrl(raw: string): Promise<ImportPreview | null> {
  let text = raw.trim()
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`

  try {
    const url = new URL(text)
    if (/163cn\.tv$/i.test(url.hostname)) {
      const response = await fetchWithTimeout(url, {
        redirect: 'follow',
        headers: { 'User-Agent': UA },
      })
      text = response.url
    }
  } catch {
    // 交给下面的解析返回 null
  }

  const parsed = parseNeteaseUrl(text)
  if (!parsed) return null

  if (parsed.kind === 'song') {
    const item = await neteaseSongDetail(parsed.id)
    if (!item) throw new Error('网易云歌曲不存在或不可访问')
    return {
      source: 'netease',
      kind: 'song',
      title: item.title,
      coverUrl: item.coverUrl ?? null,
      items: [item],
    }
  }

  if (parsed.kind === 'playlist') {
    const detail = await neteasePlaylistDetail(parsed.id)
    return {
      source: 'netease',
      kind: 'playlist',
      title: detail.title,
      coverUrl: detail.coverUrl,
      items: detail.items,
    }
  }

  const detail = await neteaseAlbumDetail(parsed.id)
  return {
    source: 'netease',
    kind: 'album',
    title: detail.title,
    coverUrl: detail.coverUrl,
    items: detail.items,
  }
}

export async function neteaseLyrics(
  id: string,
  cookie?: string | null,
): Promise<{ lrc: string; translation: string } | null> {
  const { data } = await neRequest('/api/song/lyric', {
    query: { id, lv: -1, kv: -1, tv: -1 },
    cookie,
  })
  const lrc: string = data?.lrc?.lyric || ''
  const translation: string = data?.tlyric?.lyric || ''
  if (!lrc.trim()) return null
  return { lrc, translation }
}

export async function lyricsCandidatesForNetease(
  id: string,
  title: string,
  artist: string,
): Promise<LyricsCandidate[]> {
  const lyrics = await neteaseLyrics(id)
  if (!lyrics) return []
  return [
    {
      provider: 'netease',
      id,
      title,
      artist,
      album: null,
      durationMs: null,
      synced: /\[\d{1,2}:\d{2}/.test(lyrics.lrc),
      lrc: lyrics.lrc,
      translation: lyrics.translation || null,
    },
  ]
}

const NETEASE_LEVELS = ['standard', 'higher', 'exhigh', 'lossless', 'hires']

export async function resolveNeteaseStream(
  env: Env,
  id: string,
  quality: string,
  cookie: string | null,
): Promise<NeteaseStream> {
  const preferred = NETEASE_LEVELS.includes(quality) ? quality : 'exhigh'
  const levels = [...new Set([preferred, 'standard'])]
  let lastError = ''

  for (const level of levels) {
    const encodeType = level === 'lossless' || level === 'hires' ? 'flac' : 'mp3'
    try {
      const { data } = await neRequest('/api/song/enhance/player/url/v1', {
        query: { ids: `[${id}]`, level, encodeType },
        cookie,
      })
      const item = data?.data?.[0]
      if (item?.url) {
        return {
          url: upgradeHttps(String(item.url)),
          bitrate: Number(item.br) || 0,
          type: String(item.type || encodeType),
          level: String(item.level || level),
        }
      }
      const fee = Number(item?.fee ?? 0)
      const code = Number(item?.code ?? 0)
      if (fee === 1 || code === -110) {
        lastError = cookie
          ? '网易云会员歌曲：当前账号没有播放权限，请登录有会员的账号'
          : '该歌曲需要网易云会员，请先在「探索」页登录有会员的账号'
      } else if (code === 404) {
        lastError = '该歌曲当前不可用（可能已下架或地区限制），可以换一首或去酷狗搜同名歌曲'
      } else if (code && code !== 200) {
        lastError = `网易云未能播放该歌曲（code ${code}，可能受版权/地区限制）`
      } else {
        lastError = '网易云未返回播放地址（可能版权/地区限制）'
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
  }

  // 旧接口兜底
  try {
    const { data } = await neRequest('/api/song/enhance/player/url', {
      query: { ids: `[${id}]`, br: 128000 },
      cookie,
    })
    const item = data?.data?.[0]
    if (item?.url) {
      return {
        url: upgradeHttps(String(item.url)),
        bitrate: Number(item.br) || 128000,
        type: String(item.type || 'mp3'),
        level: 'standard',
      }
    }
    if (Number(item?.fee) === 1) {
      lastError = cookie
        ? '网易云会员歌曲：当前账号没有播放权限，请登录有会员的账号'
        : '该歌曲需要网易云会员，请先在「探索」页登录有会员的账号'
    }
  } catch {
    // ignore
  }

  throw new Error(lastError || '无法获取网易云播放地址')
}

export type NeteaseQrFlow = 'new' | 'old'

export async function neteaseQrCreate(): Promise<{
  key: string
  qrContent: string
  flow: NeteaseQrFlow
}> {
  // 新版桌面端扫码通道（type=3，interface.music.163.com）
  try {
    const { data } = await neRequest(
      'https://interface.music.163.com/api/login/qrcode/unikey?type=3',
      { method: 'POST' },
    )
    if (data?.unikey) {
      return {
        key: String(data.unikey),
        qrContent: `https://music.163.com/login?codekey=${data.unikey}`,
        flow: 'new',
      }
    }
  } catch {
    // 继续尝试旧通道
  }

  // 旧版 weapi 扫码通道
  try {
    const { data } = await neRequest('/api/login/qrcode/unikey?type=1', { method: 'POST' })
    if (data?.unikey) {
      return {
        key: String(data.unikey),
        qrContent: `https://music.163.com/login?codekey=${data.unikey}`,
        flow: 'old',
      }
    }
  } catch {
    // 两个通道都失败
  }

  throw new Error(
    '网易云二维码生成失败（可能触发风控）。请在设置中改用「粘贴 Cookie」登录。',
  )
}

async function fetchNeteaseProfile(
  cookie: string,
): Promise<{ nickname: string | null; avatar: string | null; vip: string | null }> {
  try {
    const { data } = await neRequest('/api/nuser/account/get', { cookie })
    const profile = data?.profile
    const account = data?.account
    const vipType = Number(profile?.vipType ?? account?.vipType ?? 0)
    return {
      nickname: profile?.nickname || null,
      avatar: profile?.avatarUrl || null,
      vip: vipType > 0 ? 'VIP' : '普通账号',
    }
  } catch {
    return { nickname: null, avatar: null, vip: null }
  }
}

export async function neteaseQrCheck(
  env: Env,
  key: string,
  flow: NeteaseQrFlow = 'old',
  options: { persist?: boolean } = {},
): Promise<{
  status: 'waiting' | 'scanned' | 'success' | 'expired' | 'blocked'
  message: string
  cookie?: string
  profile?: { nickname: string | null; avatar: string | null; vip: string | null }
}> {
  let data: any = null
  let response: Response | null = null

  if (flow === 'new') {
    try {
      const result = await neRequest(
        'https://interface.music.163.com/api/login/qrcode/client/login',
        { query: { key, type: 3 } },
      )
      data = result.data
      response = result.response
    } catch {
      data = null
      response = null
    }
  }

  // 新版接口失败或旧二维码时走旧通道
  if (!data) {
    const result = await neRequest('/api/login/qrcode/client/login', {
      query: { key, type: 1 },
    })
    data = result.data
    response = result.response
  }

  const code = Number(data?.code)
  const message = String(data?.message || data?.msg || '')
  if (code === 800) return { status: 'expired', message: '二维码已过期，请刷新' }
  if (code === 801) return { status: 'waiting', message: '等待扫码' }
  if (code === 802) return { status: 'scanned', message: '已扫码，请在手机上确认' }
  if (code !== 803) {
    if (
      code === 8821 ||
      code === -462 ||
      code === 8810 ||
      /切换其他登录方式|完成验证|风控|升级新版本/.test(message)
    ) {
      return {
        status: 'blocked',
        message: `网易云拦截了本次登录（${message || code}）。请改用「粘贴 Cookie」登录。`,
      }
    }
    return { status: 'waiting', message: message || '等待扫码' }
  }

  if (!response) throw new Error('网易云没有返回登录响应，请重试')
  let cookie = mergeCookies('', setCookieHeaders(response))
  if (data?.cookie) {
    const bodyCookies = String(data.cookie)
      .split(';')
      .map((part: string) => part.trim())
      .filter(Boolean)
    cookie = mergeCookies(cookie, bodyCookies)
  }
  if (!/MUSIC_U=/.test(cookie)) {
    throw new Error(
      '网易云扫码已确认，但没有返回 MUSIC_U。请改用「粘贴 Cookie」登录。',
    )
  }
  cookie = trimNeteaseCookie(cookie)
  const profile = await fetchNeteaseProfile(cookie)
  if (options.persist !== false) {
    await saveAccount(env, 'netease', cookie, profile)
  }
  return { status: 'success', message: '登录成功', cookie, profile }
}

export async function neteaseLoginFromCookie(
  env: Env,
  rawCookie: string,
  options: { persist?: boolean } = {},
): Promise<{
  cookie: string
  profile: { nickname: string | null; avatar: string | null; vip: string | null }
}> {
  const cookie = trimNeteaseCookie(mergeCookies(rawCookie, []))
  if (!/MUSIC_U=/.test(cookie)) {
    throw new Error('Cookie 中缺少 MUSIC_U，请从已登录的 music.163.com 复制完整 Cookie')
  }
  const profile = await fetchNeteaseProfile(cookie)
  if (options.persist !== false) {
    await saveAccount(env, 'netease', cookie, profile)
  }
  return { cookie, profile }
}

export async function neteaseAccountStatus(env: Env): Promise<SourceAccountStatus> {
  const account = await getAccount(env, 'netease')
  if (!account) {
    return { connected: false, nickname: null, vip: null, updatedAt: null }
  }
  const profile = account.profile || {}
  return {
    connected: true,
    nickname: typeof profile.nickname === 'string' ? profile.nickname : null,
    vip: typeof profile.vip === 'string' ? profile.vip : null,
    updatedAt: account.updatedAt,
  }
}

export async function neteaseLogout(env: Env): Promise<void> {
  await deleteAccount(env, 'netease')
}

export async function neteaseCookieFromBody(
  env: Env,
  rawCookie: string,
): Promise<SourceAccountStatus> {
  await neteaseLoginFromCookie(env, rawCookie, { persist: true })
  return neteaseAccountStatus(env)
}