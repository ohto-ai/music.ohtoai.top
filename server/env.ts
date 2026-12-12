export interface Env {
  DB: D1Database
  BUCKET: R2Bucket
  ASSETS: Fetcher
  MEDIA_BASE: string
  SITE_NAME: string
  DEFAULT_NETEASE_QUALITY: string
  DEFAULT_KUGOU_QUALITY: string
  ADMIN_PASSWORD?: string
  SESSION_SECRET?: string
  SOURCE_COOKIE_KEY?: string
}

export type AppEnv = {
  Bindings: Env
  Variables: {
    admin: boolean
  }
}