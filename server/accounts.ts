import type { Env } from './env'
import { base64Decode, base64Encode, now, safeJson } from './util'

export type AccountSource = 'netease' | 'kugou'

export interface AccountData {
  source: AccountSource
  cookie: string
  profile: Record<string, unknown> | null
  updatedAt: number | null
}

interface AccountRow {
  source: string
  cookie_enc: string | null
  profile: string | null
  updated_at: number | null
}

async function getAesKey(env: Env): Promise<CryptoKey> {
  if (!env.SOURCE_COOKIE_KEY) {
    throw new Error('SOURCE_COOKIE_KEY 未配置，无法读写音乐平台账号')
  }
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(env.SOURCE_COOKIE_KEY),
  )
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
}

export async function encryptSecret(env: Env, plaintext: string): Promise<string> {
  const key = await getAesKey(env)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext),
  )
  const out = new Uint8Array(iv.length + cipher.byteLength)
  out.set(iv)
  out.set(new Uint8Array(cipher), iv.length)
  return base64Encode(out)
}

export async function decryptSecret(env: Env, encoded: string): Promise<string | null> {
  try {
    const key = await getAesKey(env)
    const data = base64Decode(encoded)
    const iv = data.slice(0, 12)
    const cipher = data.slice(12)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher)
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}

export async function getAccount(env: Env, source: AccountSource): Promise<AccountData | null> {
  const row = await env.DB.prepare(
    'SELECT source, cookie_enc, profile, updated_at FROM music_accounts WHERE source = ?',
  )
    .bind(source)
    .first<AccountRow>()
  if (!row || !row.cookie_enc) return null
  const cookie = await decryptSecret(env, row.cookie_enc)
  if (!cookie) return null
  return {
    source,
    cookie,
    profile: safeJson<Record<string, unknown>>(row.profile),
    updatedAt: row.updated_at,
  }
}

export async function getAccountCookie(env: Env, source: AccountSource): Promise<string | null> {
  const account = await getAccount(env, source)
  return account?.cookie ?? null
}

export async function saveAccount(
  env: Env,
  source: AccountSource,
  cookie: string,
  profile: Record<string, unknown> | null,
): Promise<void> {
  const encrypted = await encryptSecret(env, cookie)
  await env.DB.prepare(
    `INSERT INTO music_accounts (source, cookie_enc, profile, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (source) DO UPDATE SET
       cookie_enc = excluded.cookie_enc,
       profile = excluded.profile,
       updated_at = excluded.updated_at`,
  )
    .bind(source, encrypted, profile ? JSON.stringify(profile) : null, now())
    .run()
}

export async function deleteAccount(env: Env, source: AccountSource): Promise<void> {
  await env.DB.prepare('DELETE FROM music_accounts WHERE source = ?').bind(source).run()
}

export async function getSetting(env: Env, key: string, fallback = ''): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM music_settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>()
  return row?.value ?? fallback
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO music_settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
  )
    .bind(key, value)
    .run()
}