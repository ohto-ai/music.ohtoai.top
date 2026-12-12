import type { Env } from './env'
import type { ImportItem, ImportPreview, SourceAccountStatus } from '../shared/types'
import { getAccount, saveAccount, deleteAccount } from './accounts'
import { md5 } from './md5'
import {
  fetchWithTimeout,
  kugouMidFromSeed,
  mergeCookies,
  randomAlphanumeric,
  upgradeHttps,
} from './util'

const APPID = 3116
const CLIENTVER = 11440
const SIG_ANDROID_SALT = 'LnT6xpN3khm36zse0QzvmgTZ3waWdRSA'
const SIG_WEB_SALT = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt'
const SIGN_KEY_SALT = '185672dd44712f60bb1736df5a377e82'
const UA_WEB =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const UA_ANDROID = 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi'

interface KgSearchItem {
  FileHash?: string
  HQFileHash?: string
  SQFileHash?: string
  AlbumID?: string | number
  MixSongID?: string | number
  SongName?: string
  SingerName?: string
  AlbumName?: string
  Duration?: number
  Image?: string
  FileName?: string
}

interface KgSearchResponse {
  data?: {
    lists?: KgSearchItem[]
    total?: number
  }
}

interface KgDevice {
  guid: string
  mid: string
  dev: string
  dfid: string
}

function signWeb(params: Record<string, string | number>): string {
  const body = Object.keys(params)
    .map((key) => `${key}=${params[key]}`)
    .sort()
    .join('')
  return md5(`${SIG_WEB_SALT}${body}${SIG_WEB_SALT}`)
}

function signAndroid(params: Record<string, string | number>, data = ''): string {
  const body = Object.keys(params)
    .sort()
    .map((key) => `${key}=${typeof params[key] === 'object' ? JSON.stringify(params[key]) : params[key]}`)
    .join('')
  return md5(`${SIG_ANDROID_SALT}${body}${data}${SIG_ANDROID_SALT}`)
}

function cookieMap(cookie: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of cookie.split(';')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    const eq = trimmed.indexOf('=')
    if (eq > 0) out[trimmed.slice(0, eq)] = trimmed.slice(eq + 1)
  }
  return out
}

function makeDevice(): KgDevice {
  const guid = crypto.randomUUID()
  return {
    guid,
    mid: kugouMidFromSeed(guid),
    dev: randomAlphanumeric(16),
    dfid: randomAlphanumeric(24),
  }
}

function deviceCookie(device: KgDevice): string {
  return [
    `kg_mid=${device.mid}`,
    `kg_dfid=${device.dfid}`,
    `mid=${device.mid}`,
    `dfid=${device.dfid}`,
    `KUGOU_API_GUID=${device.guid}`,
    `KUGOU_API_MID=${device.mid}`,
    `KUGOU_API_DEV=${device.dev}`,
  ].join('; ')
}

function deviceFromCookie(cookie: string): KgDevice {
  const map = cookieMap(cookie)
  return {
    guid: map.KUGOU_API_GUID || map.kg_mid || crypto.randomUUID(),
    mid: map.KUGOU_API_MID || map.mid || map.kg_mid || kugouMidFromSeed(crypto.randomUUID()),
    dev: map.KUGOU_API_DEV || randomAlphanumeric(16),
    dfid: map.dfid || map.kg_dfid || randomAlphanumeric(24),
  }
}

function normalizeSearchItem(item: KgSearchItem): ImportItem {
  const hash = String(item.FileHash || '').toUpperCase()
  const albumId = item.AlbumID ? String(item.AlbumID) : null
  const albumAudioId = item.MixSongID ? String(item.MixSongID) : null
  const image = item.Image ? upgradeHttps(item.Image.replace('{size}', '480')) : null
  return {
    key: `kugou:${hash}`,
    source: 'kugou',
    sourceId: hash,
    title: item.SongName || '未知歌曲',
    artist: item.SingerName || '未知歌手',
    album: item.AlbumName || '',
    albumArtist: item.SingerName || '',
    durationMs: (item.Duration || 0) * 1000,
    coverUrl: image,
    extra: {
      hash,
      hash320: item.HQFileHash || null,
      hashSq: item.SQFileHash || null,
      albumId,
      albumAudioId,
    },
    qualityLabel: item.SQFileHash ? 'FLAC' : item.HQFileHash ? '320K' : '128K',
  }
}

export async function kugouSearch(query: string, page = 1, limit = 30): Promise<ImportItem[]> {
  const url = new URL('https://songsearch.kugou.com/song_search_v2')
  url.searchParams.set('keyword', query)
  url.searchParams.set('page', String(page))
  url.searchParams.set('pagesize', String(limit))
  url.searchParams.set('filter', '1')
  url.searchParams.set('platform', 'WebFilter')
  url.searchParams.set('userid', '0')
  url.searchParams.set('clientver', '2000')
  url.searchParams.set('iscorrection', '1')
  url.searchParams.set('privilege_filter', '0')
  const response = await fetchWithTimeout(url, {
    headers: {
      'User-Agent': UA_WEB,
      Referer: 'https://www.kugou.com/',
    },
  })
  if (!response.ok) throw new Error(`酷狗搜索 HTTP ${response.status}`)
  const data = (await response.json()) as KgSearchResponse
  return (data?.data?.lists || []).map(normalizeSearchItem).filter((item) => item.sourceId)
}

async function kugouMobileInfo(hash: string): Promise<ImportItem | null> {
  const url = new URL('https://m.kugou.com/app/i/getSongInfo.php')
  url.searchParams.set('cmd', 'playInfo')
  url.searchParams.set('hash', hash.toUpperCase())
  const response = await fetchWithTimeout(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
      Referer: 'https://m.kugou.com/',
    },
  })
  if (!response.ok) return null
  const data: any = await response.json()
  if (!data || data.errcode) return null
  const extra = data.extra || {}
  const item: ImportItem = {
    key: `kugou:${hash.toUpperCase()}`,
    source: 'kugou',
    sourceId: hash.toUpperCase(),
    title: data.songName || data.fileName || '未知歌曲',
    artist: data.singerName || '未知歌手',
    album: '',
    albumArtist: data.singerName || '',
    durationMs:
      Number(extra['128timelength']) ||
      (Number(data.timeLength) > 1000
        ? Number(data.timeLength)
        : Number(data.timeLength || 0) * 1000),
    coverUrl: null,
    extra: {
      hash: hash.toUpperCase(),
      hash320: extra['320hash'] || null,
      hashSq: extra.sqhash || null,
      albumId: data.albumid ? String(data.albumid) : null,
      albumAudioId: data.audio_id ? String(data.audio_id) : null,
    },
    qualityLabel: extra.sqhash ? 'FLAC' : extra['320hash'] ? '320K' : '128K',
  }
  // 用搜索补全专辑名和封面
  try {
    const results = await kugouSearch(item.title, 1, 20)
    const matched = results.find(
      (candidate) =>
        candidate.sourceId.toUpperCase() === hash.toUpperCase() ||
        (candidate.title === item.title && candidate.artist === item.artist),
    )
    if (matched) {
      item.album = matched.album
      item.coverUrl = matched.coverUrl
      item.extra = { ...item.extra, ...matched.extra }
      item.durationMs = matched.durationMs || item.durationMs
      item.qualityLabel = matched.qualityLabel
    }
  } catch {
    // 搜索补全失败不影响导入
  }
  return item
}

export function parseKugouHash(raw: string): { hash: string; albumId: string | null } | null {
  const hashMatch = /(?:^|[&#?])hash=([a-fA-F0-9]{32})/.exec(raw)
  if (!hashMatch) return null
  const albumMatch = /(?:^|[&#?])album_?id=(\d+)/i.exec(raw)
  return { hash: hashMatch[1].toUpperCase(), albumId: albumMatch ? albumMatch[1] : null }
}

async function kugouExtractFromPage(raw: string): Promise<{ hash: string; albumId: string | null } | null> {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (!/(^|\.)kugou\.com$/i.test(url.hostname)) return null
  try {
    const response = await fetchWithTimeout(url, {
      headers: { 'User-Agent': UA_WEB, Referer: 'https://www.kugou.com/' },
    })
    const html = await response.text()
    const hashMatch = /"hash"\s*:\s*"([A-Fa-f0-9]{32})"/.exec(html)
    if (!hashMatch) return null
    const albumMatch = /"album_id"\s*:\s*"?(\d+)"?/.exec(html)
    return { hash: hashMatch[1].toUpperCase(), albumId: albumMatch ? albumMatch[1] : null }
  } catch {
    return null
  }
}

export async function resolveKugouUrl(raw: string): Promise<ImportPreview | null> {
  const parsed = parseKugouHash(raw) || (await kugouExtractFromPage(raw))
  if (!parsed) return null
  const item = await kugouMobileInfo(parsed.hash)
  if (!item) throw new Error('酷狗歌曲不存在或不可访问')
  if (parsed.albumId && item.extra && !item.extra.albumId) {
    item.extra.albumId = parsed.albumId
  }
  return {
    source: 'kugou',
    kind: 'song',
    title: item.title,
    coverUrl: item.coverUrl ?? null,
    items: [item],
  }
}

function isAudioLikeUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false
  // 明确排除封面、歌词、页面等非音频资源
  if (/\.(?:jpe?g|png|gif|webp|bmp|svg|html?|json|m3u8|ts)(?:[?#]|$)/i.test(value)) {
    return false
  }
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase()
    if (/^(?:imge|singerimg|lyric|krcs|mobilesv)\./.test(host)) return false
    if (/\.(?:mp3|flac|m4a|aac|ogg|opus|wav)(?:[?#]|$)/i.test(value)) return true
    // 酷狗音频 CDN 的签名 URL 有时没有扩展名
    if (/(?:^|\.)(?:trackercdn|trackercdnbj)\.kugou\.com$/.test(host)) return true
    if (/(?:^|\.)(?:webfs|fs)\.[\w-]*\.?kugou\.com$/.test(host)) return true
    if (/(?:^|\.)m\.kugou\.com$/.test(host) && /\/(?:app|i)\//.test(url.pathname)) return true
    return false
  } catch {
    return false
  }
}

function findAudioUrl(value: unknown, depth = 0): string | null {
  if (depth > 8 || value === null || value === undefined) return null
  if (typeof value === 'string') {
    return isAudioLikeUrl(value) ? value : null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findAudioUrl(item, depth + 1)
      if (found) return found
    }
    return null
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    for (const key of ['url', 'play_url', 'playUrl', 'backup_url', 'backupUrl', 'src']) {
      const found = findAudioUrl(obj[key], depth + 1)
      if (found) return found
    }
    for (const item of Object.values(obj)) {
      const found = findAudioUrl(item, depth + 1)
      if (found) return found
    }
  }
  return null
}

function pickHash(extra: Record<string, unknown>, quality: string): string | null {
  if (quality === 'flac') {
    return (extra.hashSq as string) || (extra.hash320 as string) || (extra.hash as string) || null
  }
  if (quality === '320') {
    return (extra.hash320 as string) || (extra.hash as string) || null
  }
  return (extra.hash as string) || (extra.hash320 as string) || null
}

export async function resolveKugouStream(
  env: Env,
  sourceExtra: Record<string, unknown>,
  quality: string,
  cookieOverride?: string | null,
): Promise<string> {
  if (!['128', '320', 'flac'].includes(quality)) quality = '320'
  // cookieOverride 为 undefined 时使用管理员 D1 账号（旧的导入播放）；
  // 访客模式必须显式传入 '' 或访客 Cookie，绝不能回退到管理员账号。
  const account = cookieOverride === undefined ? await getAccount(env, 'kugou') : null
  const cookie = cookieOverride === undefined ? account?.cookie || '' : cookieOverride || ''
  const map = cookieMap(cookie)
  const device = deviceFromCookie(cookie)
  const token = map.token || ''
  const userid = map.userid || '0'
  const hash = pickHash(sourceExtra, quality)?.toUpperCase()
  if (!hash) throw new Error('缺少酷狗歌曲 hash')

  const albumId = String(sourceExtra.albumId || 0)
  const albumAudioId = String(sourceExtra.albumAudioId || 0)
  const clienttime = Math.floor(Date.now() / 1000)

  const baseParams: Record<string, string | number> = {
    dfid: map.dfid || device.dfid,
    mid: map.mid || map.KUGOU_API_MID || device.mid,
    uuid: '-',
    appid: APPID,
    clientver: CLIENTVER,
    clienttime,
    album_id: albumId,
    area_code: 1,
    hash: hash.toLowerCase(),
    ssa_flag: 'is_fromtrack',
    version: 11436,
    page_id: 967177915,
    quality,
    album_audio_id: albumAudioId,
    behavior: 'play',
    pid: 411,
    cmd: 26,
    pidversion: 3001,
    IsFreePart: 0,
    ppage_id: '356753938,823673182,967485191',
    cdnBackup: 1,
    kcard: 0,
    module: '',
  }
  if (token) baseParams.token = token
  if (userid && userid !== '0') baseParams.userid = userid
  baseParams.key = md5(
    `${hash.toLowerCase()}${SIGN_KEY_SALT}${APPID}${baseParams.mid}${baseParams.userid || 0}`,
  )

  const headers: Record<string, string> = {
    'User-Agent': UA_ANDROID,
    dfid: String(baseParams.dfid),
    clienttime: String(clienttime),
    mid: String(baseParams.mid),
    'kg-rc': '1',
    'kg-thash': '5d816a5',
    'kg-rec': '1',
    'kg-rf': 'B9EDA08A64250DEFFBCADDEE00F8F25F',
    'x-router': 'trackercdn.kugou.com',
    ...(cookie ? { Cookie: cookie } : {}),
  }

  const attempts: Array<{ label: string; url: URL; headers: Record<string, string> }> = []

  // 参考实现：v5/url 不签名，仅带 key
  const v5NoSign = new URL('https://trackercdn.kugou.com/v5/url')
  for (const [key, value] of Object.entries(baseParams)) v5NoSign.searchParams.set(key, String(value))
  attempts.push({ label: 'v5-nosign', url: v5NoSign, headers })

  // 带签名的 v5
  const v5Signed = new URL(v5NoSign)
  v5Signed.searchParams.set('signature', signAndroid(baseParams))
  attempts.push({ label: 'v5-sign', url: v5Signed, headers })

  // 旧 trackercdn 接口
  const v2Key = md5(`${hash}kgcloudv2`)
  const v2 = new URL('https://trackercdn.kugou.com/i/v2/')
  v2.searchParams.set('appid', '1005')
  v2.searchParams.set('pid', '2')
  v2.searchParams.set('cmd', '25')
  v2.searchParams.set('behavior', 'play')
  v2.searchParams.set('hash', hash)
  v2.searchParams.set('key', v2Key)
  attempts.push({ label: 'tracker-v2', url: v2, headers })

  let lastError = ''
  for (const attempt of attempts) {
    try {
      const response = await fetchWithTimeout(attempt.url, {
        headers: attempt.headers,
        redirect: 'follow',
      })
      const text = await response.text()
      let data: unknown = text
      try {
        data = JSON.parse(text)
      } catch {
        // 可能直接返回了音频地址
      }
      if (typeof data === 'string' && isAudioLikeUrl(data)) {
        return data
      }
      const found = findAudioUrl(data)
      if (found) return found
      const remoteError =
        (data as any)?.error || (data as any)?.message || (data as any)?.msg || ''
      if (remoteError) lastError = String(remoteError)
      else if (!lastError) lastError = `HTTP ${response.status}`
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
    }
  }

  // Web play/getdata 兜底（部分账号 Cookie 有效时可用）
  if (cookie) {
    try {
      const url = new URL('https://www.kugou.com/yy/index.php')
      url.searchParams.set('r', 'play/getdata')
      url.searchParams.set('hash', hash)
      url.searchParams.set('album_id', albumId)
      url.searchParams.set('mid', String(baseParams.mid))
      url.searchParams.set('dfid', String(baseParams.dfid))
      url.searchParams.set('appid', '1014')
      url.searchParams.set('platid', '4')
      url.searchParams.set('_', String(Date.now()))
      const response = await fetchWithTimeout(url, {
        headers: {
          'User-Agent': UA_WEB,
          Referer: 'https://www.kugou.com/',
          Cookie: cookie,
        },
      })
      const data = await response.json()
      const found = findAudioUrl(data)
      if (found) return found
      lastError = (data as any)?.error || (data as any)?.msg || lastError
    } catch {
      // ignore
    }
  }

  // 高音质失败时自动降级重试（flac → 320 → 128）
  const fallbackQuality = quality === 'flac' ? '320' : quality === '320' ? '128' : null
  if (fallbackQuality) {
    try {
      return await resolveKugouStream(env, sourceExtra, fallbackQuality)
    } catch {
      // 继续抛出原始错误
    }
  }

  throw new Error(
    lastError
      ? `酷狗播放失败：${lastError}。请登录酷狗账号后重试（登录入口在「探索」页），或粘贴浏览器 Cookie。`
      : '酷狗播放失败，请先在「探索」页登录酷狗账号（或粘贴浏览器 Cookie）。',
  )
}

export async function kugouQrCreate(): Promise<{
  key: string
  qrContent: string
  qrImage?: string
  device: KgDevice
}> {
  const device = makeDevice()
  const params: Record<string, string | number> = {
    appid: 1014,
    type: 1,
    plat: 4,
    qrcode_txt: `https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=${APPID}&`,
    srcappid: 2919,
    dfid: device.dfid,
    mid: device.mid,
    uuid: '-',
    clientver: CLIENTVER,
    clienttime: Math.floor(Date.now() / 1000),
  }
  params.signature = signWeb(params)
  const url = new URL('https://login-user.kugou.com/v2/qrcode')
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))
  const response = await fetchWithTimeout(url, {
    headers: {
      'User-Agent': UA_WEB,
      Referer: 'https://www.kugou.com/',
      Cookie: deviceCookie(device),
    },
  })
  const data: any = await response.json()
  const key = data?.data?.qrcode
  if (!key) {
    throw new Error(data?.error || data?.msg || '酷狗二维码生成失败（接口可能需要验证）')
  }
  return {
    key: String(key),
    qrContent: `https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=${key}`,
    qrImage: typeof data?.data?.qrcode_img === 'string' ? data.data.qrcode_img : undefined,
    device,
  }
}

export function trimKugouCookie(cookie: string): string {
  const map = cookieMap(cookie)
  const keep = [
    'token',
    'userid',
    'dfid',
    'mid',
    'kg_mid',
    'kg_dfid',
    'KUGOU_API_MID',
    'KUGOU_API_DEV',
    'KUGOU_API_GUID',
  ]
  return keep
    .filter((key) => map[key])
    .map((key) => `${key}=${map[key]}`)
    .join('; ')
}

export async function kugouQrCheck(
  env: Env,
  key: string,
  deviceInput: Partial<KgDevice> | null,
  options: { persist?: boolean } = {},
): Promise<{
  status: 'waiting' | 'scanned' | 'success' | 'expired'
  message: string
  cookie?: string
  profile?: { nickname: string | null; vip: string | null }
}> {
  const device: KgDevice = {
    guid: deviceInput?.guid || crypto.randomUUID(),
    mid: deviceInput?.mid || kugouMidFromSeed(crypto.randomUUID()),
    dev: deviceInput?.dev || randomAlphanumeric(16),
    dfid: deviceInput?.dfid || randomAlphanumeric(24),
  }
  const cookie = deviceCookie(device)
  const params: Record<string, string | number> = {
    plat: 4,
    appid: APPID,
    srcappid: 2919,
    qrcode: key,
    dev: device.dev,
    mid: device.mid,
    dfid: device.dfid,
    uuid: '-',
    clientver: CLIENTVER,
    clienttime: Math.floor(Date.now() / 1000),
  }
  params.signature = signWeb(params)
  const url = new URL('https://login-user.kugou.com/v2/get_userinfo_qrcode')
  for (const [keyName, value] of Object.entries(params)) url.searchParams.set(keyName, String(value))
  const response = await fetchWithTimeout(url, {
    headers: {
      'User-Agent': UA_WEB,
      Referer: 'https://www.kugou.com/',
      Cookie: cookie,
    },
  })
  const data: any = await response.json()
  const status = Number(data?.data?.status ?? data?.status ?? -1)
  if (status === 0) return { status: 'expired', message: '二维码已过期，请刷新' }
  if (status === 1) return { status: 'waiting', message: '等待扫码' }
  if (status === 2) return { status: 'scanned', message: '已扫码，请在手机上确认' }
  if (status !== 4) {
    return { status: 'waiting', message: data?.error || data?.msg || '等待扫码' }
  }

  const token = String(data?.data?.token || '')
  const userid = String(data?.data?.userid || '')
  const merged = trimKugouCookie(
    mergeCookies(
      `${cookie}; token=${token}; userid=${userid}`,
      typeof response.headers.get('set-cookie') === 'string'
        ? [response.headers.get('set-cookie') as string]
        : [],
    ),
  )
  const profile = {
    nickname: data?.data?.nickname || data?.data?.username || null,
    vip: data?.data?.vip_type ? `VIP ${data.data.vip_type}` : null,
  }
  if (options.persist !== false) {
    await saveAccount(env, 'kugou', merged, profile)
  }
  return { status: 'success', message: '登录成功', cookie: merged, profile }
}

export async function kugouAccountStatus(env: Env): Promise<SourceAccountStatus> {
  const account = await getAccount(env, 'kugou')
  if (!account) {
    return { connected: false, nickname: null, vip: null, updatedAt: null }
  }
  const profile = account.profile || {}
  const map = cookieMap(account.cookie)
  const hasLoginToken = !!map.token || !!map.userid
  return {
    connected: true,
    nickname: typeof profile.nickname === 'string' ? profile.nickname : null,
    vip: typeof profile.vip === 'string' ? profile.vip : null,
    updatedAt: account.updatedAt,
    note: hasLoginToken ? undefined : 'Cookie 中没有 token/userid，可能只能播放试听',
  }
}

export async function kugouLogout(env: Env): Promise<void> {
  await deleteAccount(env, 'kugou')
}

export async function kugouLoginFromCookie(
  env: Env,
  rawCookie: string,
  options: { persist?: boolean } = {},
): Promise<{
  cookie: string
  profile: { nickname: string | null; vip: string | null }
}> {
  const cookie = trimKugouCookie(mergeCookies(rawCookie, []))
  if (!cookie.trim()) throw new Error('Cookie 不能为空')
  const profile = { nickname: null, vip: null }
  if (options.persist !== false) {
    await saveAccount(env, 'kugou', cookie, profile)
  }
  return { cookie, profile }
}

export async function kugouCookieFromBody(
  env: Env,
  rawCookie: string,
): Promise<SourceAccountStatus> {
  await kugouLoginFromCookie(env, rawCookie, { persist: true })
  return kugouAccountStatus(env)
}