-- music.ohtoai.top · 初始表结构
-- 本地：npm run db:init:local
-- 线上：npm run db:init:remote

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS songs (
  id                  TEXT PRIMARY KEY,
  title               TEXT NOT NULL,
  artist              TEXT NOT NULL DEFAULT '',
  album               TEXT NOT NULL DEFAULT '',
  album_artist        TEXT NOT NULL DEFAULT '',
  track_no            INTEGER,
  disc_no             INTEGER,
  year                INTEGER,
  genre               TEXT NOT NULL DEFAULT '',
  duration_ms         INTEGER NOT NULL DEFAULT 0,

  source              TEXT NOT NULL DEFAULT 'r2'
                      CHECK (source IN ('r2', 'netease', 'kugou')),
  source_id           TEXT,
  -- 网易云存 albumId/picUrl 等，酷狗存 hash/album_id/album_audio_id 及多档 hash
  source_extra        TEXT,

  audio_key           TEXT,
  file_name           TEXT,
  file_size           INTEGER,

  -- 原始封面：本地上传的嵌入图存入 R2；导入歌曲则下载到 R2，失败时保留远程 URL
  cover_original_key  TEXT,
  cover_original_url  TEXT,
  -- 管理端自定义封面（版本化 key，替换时换新 key 以避免 CDN 旧缓存）
  cover_custom_key    TEXT,
  cover_mode          TEXT NOT NULL DEFAULT 'original'
                      CHECK (cover_mode IN ('original', 'custom', 'none')),

  lrc                 TEXT,
  lrc_translation     TEXT,

  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_songs_album  ON songs (album);
CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs (artist);
CREATE INDEX IF NOT EXISTS idx_songs_created ON songs (created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_songs_source
  ON songs (source, source_id)
  WHERE source <> 'r2' AND source_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS playlists (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_key   TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_songs (
  playlist_id TEXT NOT NULL REFERENCES playlists (id) ON DELETE CASCADE,
  song_id     TEXT NOT NULL REFERENCES songs (id) ON DELETE CASCADE,
  position    INTEGER NOT NULL,
  PRIMARY KEY (playlist_id, song_id)
);

CREATE INDEX IF NOT EXISTS idx_playlist_songs_order
  ON playlist_songs (playlist_id, position);

CREATE TABLE IF NOT EXISTS accounts (
  source      TEXT PRIMARY KEY CHECK (source IN ('netease', 'kugou')),
  -- AES-GCM 加密后的 Cookie（SOURCE_COOKIE_KEY 派生密钥），永远不下发给前端
  cookie_enc  TEXT,
  -- JSON：昵称、VIP、头像等公开状态
  profile     TEXT,
  updated_at  INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO settings (key, value) VALUES
  ('netease_quality', 'exhigh'),
  ('kugou_quality', '320');

-- 登录失败限流（只写失败记录）
CREATE TABLE IF NOT EXISTS login_attempts (
  ip TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts (ip, ts);