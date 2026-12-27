export interface Env {
  DB: D1Database
  BUCKET: R2Bucket
  ASSETS: Fetcher
  /** Workers AI 绑定，供 AI 推荐歌单简介使用；未绑定时对应接口返回 503。 */
  AI?: Ai
  MEDIA_BASE: string
  SITE_NAME: string
  DEFAULT_NETEASE_QUALITY: string
  DEFAULT_KUGOU_QUALITY: string
  SESSION_SECRET?: string
  SOURCE_COOKIE_KEY?: string

  /** ohtoai SSO 管理端登录。 */
  SSO_ISSUER?: string
  SSO_CLIENT_ID?: string
  SSO_CLIENT_SECRET?: string
  SSO_REDIRECT_URI?: string
  SSO_INTERNAL_SECRET?: string
  SSO_STATE_SECRET?: string
  SSO_ALLOWED_RETURN_ORIGINS?: string
  SSO_ALLOW_PUBLIC_FALLBACK?: string
  SSO_AUTH?: Fetcher
}

export type AppEnv = {
  Bindings: Env
  Variables: {
    admin: boolean
  }
}