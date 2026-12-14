import type { Env } from './env'
import {
  base64UrlDecode,
  base64UrlEncode,
  constantTimeEqual,
  now,
} from './util'

export const SESSION_COOKIE = 'music_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

interface SessionPayload {
  exp: number
  /** SSO 登录时记录授权服务器返回的邮箱；密码登录为空。 */
  ssoEmail?: string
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

async function createSessionTokenWith(
  env: Env,
  ssoEmail?: string,
): Promise<string | null> {
  const payload: SessionPayload = { exp: now() + SESSION_TTL_MS }
  if (ssoEmail) payload.ssoEmail = ssoEmail
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payload)))
  const signature = await sign(env, body)
  if (!signature) return null
  return `${body}.${signature}`
}

export async function createSessionToken(env: Env): Promise<string | null> {
  return createSessionTokenWith(env)
}

export async function createSsoSessionToken(
  env: Env,
  email: string,
): Promise<string | null> {
  return createSessionTokenWith(env, email)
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
    if (typeof payload.exp !== 'number' || payload.exp <= now()) return null
    if (payload.ssoEmail !== undefined && typeof payload.ssoEmail !== 'string') {
      return null
    }
    return payload
  } catch {
    return null
  }
}

export async function verifySessionToken(env: Env, token: string | null | undefined): Promise<boolean> {
  if (!token) return false
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return false
  const body = token.slice(0, dot)
  const signature = token.slice(dot + 1)
  const expected = await sign(env, body)
  if (!expected || !constantTimeEqual(expected, signature)) return false
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body))) as SessionPayload
    return typeof payload.exp === 'number' && payload.exp > now()
  } catch {
    return false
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
  return verifySessionToken(env, readCookie(request, SESSION_COOKIE))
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

export const SESSION_MAX_AGE_SECONDS = SESSION_TTL_MS / 1000