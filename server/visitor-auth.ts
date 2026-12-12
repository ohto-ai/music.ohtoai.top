import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import type { SourceAccountStatus } from '../shared/types'
import type { AppEnv } from './env'
import { decryptSecret, encryptSecret } from './accounts'

export type VisitorSource = 'netease' | 'kugou'

export interface VisitorAuth {
  cookie: string
  profile: Record<string, unknown> | null
  updatedAt: number
}

const COOKIE_NAMES: Record<VisitorSource, string> = {
  netease: 'music_ne_auth',
  kugou: 'music_kg_auth',
}

const MAX_AGE_SECONDS = 30 * 24 * 60 * 60
const MAX_COOKIE_LENGTH = 3900

function toBase64Url(value: string): string {
  return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  return normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
}

export async function saveVisitorAuth(
  c: Context<AppEnv>,
  source: VisitorSource,
  auth: VisitorAuth,
): Promise<void> {
  const encrypted = await encryptSecret(c.env, JSON.stringify(auth))
  const encoded = toBase64Url(encrypted)
  if (encoded.length > MAX_COOKIE_LENGTH) {
    throw new Error(
      '登录信息过大，无法保存在浏览器 Cookie 中。请只粘贴 MUSIC_U / token 等必要字段，或改用扫码登录。',
    )
  }
  setCookie(c, COOKIE_NAMES[source], encoded, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  })
}

export async function readVisitorAuth(
  c: Context<AppEnv>,
  source: VisitorSource,
): Promise<VisitorAuth | null> {
  const raw = getCookie(c, COOKIE_NAMES[source])
  if (!raw) return null
  try {
    const decrypted = await decryptSecret(c.env, fromBase64Url(raw))
    if (!decrypted) return null
    const parsed = JSON.parse(decrypted) as Partial<VisitorAuth>
    if (typeof parsed.cookie !== 'string' || !parsed.cookie) return null
    return {
      cookie: parsed.cookie,
      profile:
        parsed.profile && typeof parsed.profile === 'object' ? parsed.profile : null,
      updatedAt: Number(parsed.updatedAt) || 0,
    }
  } catch {
    return null
  }
}

export function clearVisitorAuth(c: Context<AppEnv>, source: VisitorSource): void {
  deleteCookie(c, COOKIE_NAMES[source], { path: '/' })
}

export async function visitorStatus(
  c: Context<AppEnv>,
  source: VisitorSource,
): Promise<SourceAccountStatus> {
  const auth = await readVisitorAuth(c, source)
  if (!auth) {
    return { connected: false, nickname: null, vip: null, updatedAt: null }
  }
  const profile = auth.profile || {}
  return {
    connected: true,
    nickname: typeof profile.nickname === 'string' ? profile.nickname : null,
    vip: typeof profile.vip === 'string' ? profile.vip : null,
    updatedAt: auth.updatedAt,
    note: '仅保存在当前浏览器',
  }
}

export async function getVisitorProviderCookie(
  c: Context<AppEnv>,
  source: VisitorSource,
): Promise<string | null> {
  return (await readVisitorAuth(c, source))?.cookie ?? null
}