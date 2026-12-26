# 部署指南

目标：把站点部署到

- 页面 / API：`https://music.ohtoai.top`（Cloudflare Worker）
- 音频 / 封面：`https://media.ohtoai.top`（R2 自定义域名）

全程使用 Cloudflare 免费额度，不需要服务器。

---

## 0. 前置条件

- **Cloudflare 账号**，且 `ohtoai.top` 的 DNS 托管在同一账号下（NS 指向 Cloudflare）
- **Node.js 22.18+**（当前项目锁定了 `wrangler@4.100.0`，它支持 22.18；如果升级 wrangler，可能需要 Node 22.19+）
- npm
- 已登录 Wrangler：

```bash
npx wrangler login
```

> `wrangler.toml` 里的 `compatibility_date = "2026-06-18"` 是 `wrangler@4.100.0` 内置 workerd 支持的上限。升级 wrangler 后可以再调高。

---

## 1. 本地开发

### 1.1 安装依赖

```bash
npm install
```

### 1.2 配置本地密钥

```bash
cp .dev.vars.example .dev.vars
```

编辑 `.dev.vars`：

```ini
ADMIN_PASSWORD=dev-password
SESSION_SECRET=<至少 32 个随机字符>
SOURCE_COOKIE_KEY=<32 字节的 base64>
MEDIA_BASE=
SITE_NAME=OhtoAi Music
```

生成随机值：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`MEDIA_BASE` 本地必须留空，这样音频 / 封面会走 Worker 的 `/api/media/` 代理；本地 R2 没有公网域名。

> `.dev.vars` 已被 `.gitignore` 忽略，不会提交。

### 1.3 初始化本地数据库

```bash
npm run db:migrate:local
```

本地数据保存在 `.wrangler/state/`。如果本地 D1 / R2 数据被测试内容弄乱，可以删除 `.wrangler/state` 后重新执行上面的命令（R2 本地文件也会一起清空）。

### 1.4 启动

先构建一次前端，Worker 才能提供静态资源：

```bash
npm run build
```

终端 A（Worker + 本地 D1 / R2）：

```bash
npm run dev:worker
```

终端 B（Vite HMR）：

```bash
npm run dev
```

打开：

- 站点：http://localhost:5173
- 管理端：http://localhost:5173/admin
- 仅预览构建产物：http://127.0.0.1:8787

Vite 会把 `/api` 代理到 `127.0.0.1:8787`。

---

## 2. 创建线上资源

### 2.1 D1 数据库

```bash
npx wrangler d1 create ohtoai-apps-db
```

把输出里的 `database_id` 填进 `wrangler.toml`：

```toml
[[d1_databases]]
binding = "DB"
database_name = "ohtoai-apps-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

执行线上迁移：

```bash
npm run db:migrate:remote
```

### 2.2 R2 桶

```bash
npx wrangler r2 bucket create music-ohtoai --location apac
```

- `--location apac` 让存储位置更靠近亚洲；建完不能改。
- 桶名与 `wrangler.toml` 里的 `bucket_name` 一致。

### 2.3 Worker Secrets

```bash
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
npx wrangler secret put SOURCE_COOKIE_KEY
```

建议：

- `ADMIN_PASSWORD`：独立强密码，不要复用
- `SESSION_SECRET`：32 字节随机 hex
- `SOURCE_COOKIE_KEY`：32 字节随机 base64。它同时用于：
  - 加密旧版管理端保存在 D1 的平台 Cookie
  - 加密访客浏览器里的 HttpOnly 登录凭证

`SESSION_SECRET` 如果更换，旧的管理端会话会失效；`SOURCE_COOKIE_KEY` 如果更换，访客需要重新登录网易云 / 酷狗，旧版管理端账号也需要重新连接。

### 2.4 检查 `wrangler.toml`

```toml
name = "music-ohtoai"
main = "server/worker.ts"
compatibility_date = "2026-06-18"

assets = { directory = "./dist", binding = "ASSETS", not_found_handling = "single-page-application" }

[vars]
MEDIA_BASE = "https://media.ohtoai.top"
SITE_NAME = "OhtoAi Music"
DEFAULT_NETEASE_QUALITY = "exhigh"
DEFAULT_KUGOU_QUALITY = "320"

[[routes]]
pattern = "music.ohtoai.top"
custom_domain = true
```

如果 `music.ohtoai.top` 已经被其他 Worker / Pages 项目占用，先删除旧绑定，或者在部署时注释掉 `[[routes]]`，之后在 Dashboard 里给 Worker 添加自定义域名：

> Workers & Pages → `music` → Settings → Domains & Routes → Add → Custom domain

---

## 3. 配置 R2 媒体域名

### 3.1 绑定自定义域名

推荐用 Dashboard：

> R2 → `music-ohtoai` → Settings → Custom Domains → Connect Domain → 输入 `media.ohtoai.top` → 确认

Cloudflare 会自动创建 DNS 记录并签发证书。等状态变成 **Active** 后，`MEDIA_BASE` 才能正常访问。

> **重要：先清理同名 DNS 记录。**
> 如果 `media.ohtoai.top` 之前已经指向别的站点（例如 GitHub Pages），直接绑定 R2 会出现 Cloudflare **1014 / CNAME Cross-User Banned**。先到
> `ohtoai.top` → DNS → Records 删除 `media` 的旧记录，再到 R2 → Custom Domains 移除并重新添加 `media.ohtoai.top`，让它创建正确的记录。

也可以用 CLI（需要 zone id）：

```bash
npx wrangler r2 bucket domain add music-ohtoai \
  --domain media.ohtoai.top \
  --zone-id <你的 ohtoai.top zone id> \
  --min-tls 1.2 -y
```

检查：

```bash
npx wrangler r2 bucket domain list music-ohtoai
```

### 3.2 CORS

封面动态取色需要在 `<canvas>` 里读取 R2 图片，播放栏的节奏律动也需要用 Web Audio 分析音频波形，两者都要求媒体域名允许站点来源跨域：

```bash
npx wrangler r2 bucket cors set music-ohtoai --file=r2-cors.json
npx wrangler r2 bucket cors list music-ohtoai
```

`r2-cors.json` 已包含：

- `https://music.ohtoai.top`
- 本地开发用的 `localhost:5173` / `127.0.0.1:5173` / `8787`

注意：播放器给音频元素设置了 `crossOrigin="anonymous"` 以便分析频谱。如果 R2 媒体域名没有配置 CORS，跨域音频会直接加载失败。不要跳过这一步；本地开发走 `/api/media/` 同源代理，不受影响。

### 3.3 边缘缓存（强烈建议）

R2 自定义域名默认不会自动缓存。音频和封面都是不可变对象，缓存后能显著减少 R2 读操作。

Dashboard → `ohtoai.top` zone → Rules → Cache Rules → Create rule：

- **Rule name**：R2 media cache
- **When incoming requests match**：
  - `Hostname` `equals` `media.ohtoai.top`
- **Then**：
  - ✅ Cache eligibility: Eligible for cache
  - Edge TTL: Override origin, **1 month**（或更长）
  - Browser TTL: Override origin, **1 year**（或更长）
- 保存

> 自定义封面与音频都使用版本化 / 不可变 key；替换封面会生成新 key，不会出现「换了图还是旧图」的问题。

---

## 4. 部署

```bash
npm run deploy
```

这条命令会：

1. `vue-tsc -b && vite build` 构建前端
2. `wrangler deploy` 上传 Worker、静态资源与绑定
3. 根据 `[[routes]]` 把 `music.ohtoai.top` 指到 Worker

验证：

```bash
curl https://music.ohtoai.top/api/health
# {"ok":true,...}

curl -I https://media.ohtoai.top/does-not-exist
# 404 说明域名已生效（对象不存在是正常的）
```

打开 `https://music.ohtoai.top/admin`，用 `ADMIN_PASSWORD` 登录。

---

## 5. 第一次使用

1. 登录 `/admin`，在「上传音乐」上传一首本地歌曲
2. 在 `/admin/playlists` 维护公开歌单（可选）
3. 打开 `/explore`，测试访客搜索：
   - 匿名搜索网易云 / 酷狗
   - 点一首网易云免费歌曲直接播放
4. 点「登录网易云 / 登录酷狗」测试访客登录：
   - 扫码，或使用 Cookie
   - 登录后凭证只保存在当前浏览器
5. 确认封面、歌词、收藏、自建歌单都正常

> 旧版管理端「导入音乐」和「音源与设置」页面仍然存在（`/admin/import`、`/admin/settings`），但已从导航隐藏。正常访客流程请使用 `/explore`。

---

## 6. 访客探索与外部音源

访客在 `/explore` 搜索时：

- Worker 代理网易云 / 酷狗搜索请求（浏览器直连会被 CORS 和风控拦截）
- 搜索响应缓存 5 分钟，并限制单 IP 频率
- 播放时 Worker 解析签名 URL，音频字节直接走平台 CDN
- 访客登录凭证由 Worker 用 `SOURCE_COOKIE_KEY` 加密，写入访客浏览器的 HttpOnly Cookie
- **不写 D1、不返回给前端 JS、不同访客之间不共享**
- 外部歌曲的收藏与歌单快照存在访客浏览器的 `localStorage`

### 网易云

- 搜索、歌词、扫码、Cookie 登录都已接入
- 扫码优先使用新版 `interface.music.163.com` + `type=3`
- 如果返回 `8821 / 请切换其他登录方式或升级新版本再试`：
  - 这是网易云对第三方网页扫码的风控，不是手机或站点故障
  - 让访客改用「粘贴 Cookie」登录（浏览器登录 music.163.com 后复制 Cookie，至少包含 `MUSIC_U`）
- 高音质（无损 / Hi-Res）取决于访客自己的账号会员
- 播放地址会过期；每次播放 / 出错回退时都会重新解析

### 酷狗

- 搜索、歌词、扫码、Cookie 登录都已接入
- 有较强的设备验证（常见错误：`本次请求需要验证` / `20028`）
- 站内播放不保证 100% 成功，建议访客：
  1. 在 `/explore` 扫码登录
  2. 扫码不稳定时，粘贴 `www.kugou.com` 登录后的完整 Cookie
  3. 代码会按 `flac → 320 → 128` 自动降级
- 搜索本身通常不受影响

### 歌词

- 访客播放外部歌曲时，Worker 实时查询网易云 / [LRCLIB](https://lrclib.net)
- 管理端「搜索歌词」仍可用于本地歌曲
- LRCLIB 免费、无 API Key；找不到时可以手动粘贴或上传 `.lrc`

---

## 7. 备份

### D1

```bash
npx wrangler d1 export ohtoai-apps-db --remote --output backup.sql
```

### R2

- Dashboard 可以手动下载对象
- 或使用任意 S3 兼容工具（rclone / AWS CLI）配置 R2 S3 endpoint
- 音频 key 都在 `audio/`，封面在 `covers/`

建议定期备份 D1 的 `songs` / `playlists` 表（`accounts` 仅旧版管理端导入使用）；R2 音频通常可以从本地文件重新上传。访客登录凭证不在 D1 中，无需、也无法从服务端备份。

---

## 8. 更新

```bash
npm run deploy
```

如果新增了 `migrations/*.sql`：

```bash
npx wrangler d1 execute ohtoai-apps-db --remote --file=migrations/0002_xxx.sql
```

---

## 9. 故障排查

| 现象 | 原因 / 处理 |
| --- | --- |
| `This Worker requires compatibility date ...` | wrangler 内置 workerd 比 `compatibility_date` 旧。降低 `compatibility_date`，或升级 wrangler / Node |
| 管理端返回 503 | `ADMIN_PASSWORD` / `SESSION_SECRET` 没设置，或 Worker 没重启 |
| `no such table: music_songs` | 没执行 D1 迁移：`npm run db:migrate:remote` |
| 页面能开但音频 404 | `MEDIA_BASE` 写错，或 R2 自定义域名未 Active |
| `media.ohtoai.top` 返回 1014 / 仍是 GitHub Pages | 该主机名已有旧的 DNS 记录。删除旧记录后，移除并重新添加 R2 Custom Domain |
| 封面不显示 / 取色无效 | R2 CORS 未配置；执行 `r2 bucket cors set`，确认 `music.ohtoai.top` 在允许来源里 |
| 封面取色有效但控制台报 CORS | 同上；`<img>` 能显示，`canvas` 读取需要 CORS |
| 网易云播放报 `-110` / 需要会员 | 该曲目需要会员或已下架；在「探索」页登录有会员的账号 |
| 网易云扫码提示 `8821 / 请切换其他登录方式或升级新版本再试` | 网易云对第三方网页扫码的风控。改用 Cookie 登录；新版 `type=3` 通道仍可能被拦 |
| 访客显示已登录但播放失败 | 平台 Cookie 可能已过期；退出后重新扫码 / 粘贴 Cookie |
| 公开搜索返回 429 | 单 IP 搜索频率限制；等待一分钟，或扩容限流策略 |
| 保存 Cookie 提示登录信息过大 | 只粘贴必要字段：网易云 `MUSIC_U`，酷狗 `token/userid/dfid` 等 |
| 酷狗播放报 `本次请求需要验证` | 酷狗风控；重新扫码 / 粘贴 Cookie，或改用 320 / 128 |
| 外部歌曲播放一段时间后停止 | 平台签名 URL 过期；重新点播放会重新解析，前端也会自动回退到代理 |
| 上传 413 / 失败 | 单个文件超过 95MB；Workers 免费版请求体上限 100MB |
| 管理端登录被限流 | 10 分钟内失败 8 次；等待后重试 |
| 静态页面 404 | 确认 `npm run build` 生成了 `dist`，且 `assets.directory` 指向 `./dist` |
| 媒体域名很慢 / R2 读操作高 | 配置 Cache Rule（第 3.3 节） |

---

## 10. 可选：额外的管理端保护

应用本身已经有密码 + HttpOnly 会话。如果想再加一层：

- Cloudflare Access 可以保护 `/admin` 路径；但 `/api/admin/*` 也需要一并保护，否则 API 仍暴露在密码层。
- 更简单的做法是保持强密码 + 定期轮换 `ADMIN_PASSWORD`。

---

## 11. 免费额度提示

Cloudflare 的免费额度会调整，请以官方 Pricing 页面为准。大致：

- Workers：100,000 请求 / 天。访客每次搜索、每次解析播放地址各计 1 次；静态页面免费
- Static Assets：免费、不限量
- R2：10 GB 存储（只存管理端上传的本地音乐），100 万 Class A / 1000 万 Class B 每月，出网免费
- D1：5 GB，500 万行读 / 天，10 万行写 / 天

一个个人音乐站在日常使用下很难触及这些上限。真正的瓶颈通常是 **R2 的 10GB 存储**：按 320Kbps MP3 算约 1000～2500 首。

---

## 12. 版权

外部搜索只保存第三方平台的链接和元数据，不下载音频；访客使用自己的账号解析播放地址。请只搜索和使用你有权访问的内容，遵守平台服务条款；公开分享时请自行承担相应责任。