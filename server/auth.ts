import type { Env } from './env'
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  now,
} from './util'
import { adminPermission, checkSsoUserPermission } from './sso'

export const SESSION_COOKIE = 'music_session'

interface SessionPayload {
  v: 2
  exp: number
  /** 只接受由 ohtoai SSO 回调签发的会话。 */
  ssoEmail: string
  /** SSO 账户 ID，用于实时复核管理权限。 */
  ssoSub: string
}

function secret(env: Env): string | null {
  return env.SESSION_SECRET && env.SESSION_SECRET.length >= 16 ? env.SESSION_SECRET : null
}

async function sign(env: Env, value: string): Promise<string | null> {
  const keySecret = secret(env)
  if (!keySecret) return null
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(keySecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value))
  return base64UrlEncode(signature)
}

export async function createSsoSessionToken(
  env: Env,
  user: { sub: string; email?: string },
  sessionExpiresAt: number,
): Promise<string | null> {
  const email = user.email?.trim() || user.sub
  const payload: SessionPayload = {
    v: 2,
    exp: sessionExpiresAt * 1000,
    ssoEmail: email,
    ssoSub: user.sub,
  }
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)))
  const signature = await sign(env, body)
  if (!signature) return null
  return `${body}.${signature}`
}

export async function readAdminSession(
  request: Request,
  env: Env,
): Promise<SessionPayload | null> {
  const token = readCookie(request, SESSION_COOKIE)
  if (!token) return null
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null
  const body = token.slice(0, dot)
  const signature = token.slice(dot + 1)
  const expected = await sign(env, body)
  if (!expected || !constantTimeEqual(expected, signature)) return null
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body))) as SessionPayload
    if (payload.v !== 2) return null
    if (typeof payload.exp !== 'number' || payload.exp <= now()) return null
    if (typeof payload.ssoEmail !== 'string' || !payload.ssoEmail) return null
    if (typeof payload.ssoSub !== 'string' || !payload.ssoSub) return null
    if (!(await checkSsoUserPermission(env, payload.ssoSub, adminPermission(env)))) {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return null
}

export async function isAdmin(request: Request, env: Env): Promise<boolean> {
  return (await readAdminSession(request, env)) !== null
}

export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin')
  if (!origin) return true // curl 等非浏览器请求
  try {
    if (new URL(origin).origin === new URL(request.url).origin) return true
    // 本地开发：Vite 5173 代理到 wrangler 8787，允许 localhost / 127.0.0.1 之间跨端口
    const originUrl = new URL(origin)
    const requestUrl = new URL(request.url)
    const localHosts = new Set(['localhost', '127.0.0.1'])
    return localHosts.has(originUrl.hostname) && localHosts.has(requestUrl.hostname)
  } catch {
    return false
  }
}
