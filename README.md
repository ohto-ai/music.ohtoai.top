> **管理端认证已更新：现在只支持 ohtoai SSO，管理密码入口已移除。** 本文中涉及 ADMIN_PASSWORD / 管理密码的旧段落仅作历史说明。

# music.ohtoai.top

一个跑在 **Cloudflare 免费计划**上的个人音乐网站：

- 管理端把本地音乐上传到 R2，维护曲库和公开歌单
- 访客可以匿名搜索网易云 / 酷狗，直接播放免费歌曲
- 需要高音质或酷狗播放时，访客使用**自己的账号**登录；凭证只加密保存在他自己的浏览器
- 不需要自维护服务器：Cloudflare Workers + Static Assets + R2 + D1
- 访客听歌不需要密码，只有 `/admin` 管理端需要密码

## 架构概览

```text
浏览器
 ├─ 页面 / JS / CSS ──▶ Worker Static Assets（免费）
 ├─ 搜索 / 登录 / 解析播放地址 ──▶ Worker API
 │                                 ├─ D1：本地曲库 / 公开歌单 / 管理端账号（旧功能）
 │                                 ├─ R2：本地上传的音频 / 封面
 │                                 └─ 网易云 / 酷狗 / LRCLIB
 └─ 音频字节 ──▶ 平台 CDN 或 media.ohtoai.top（R2 自定义域名）
```

- **音频不经过 Worker**：Worker 解析出签名 URL 后，浏览器直接从平台 CDN 或 R2 媒体域名拉流；只有 CDN 防盗链导致失败时才回退到 Worker 代理。
- **访客登录凭证不写 D1**：Worker 用 `SOURCE_COOKIE_KEY` 加密后写入访客浏览器的 **HttpOnly Cookie**，JS 读不到，30 天有效。
- **搜索有缓存和限流**：公开搜索默认缓存 5 分钟，并限制单 IP 频率，避免刷爆 Workers 免费额度。

## 功能

**访客：探索在线音乐 `/explore`**

- 匿名搜索网易云 / 酷狗
- 网易云免费歌曲直接播放
- 访客自己扫码（新版 `type=3` 通道）或粘贴 Cookie 登录
- 登录凭证加密后保存在当前浏览器，管理端看不到，也不写数据库
- 外部歌曲可以加入本地收藏、自建歌单、播放队列
- 支持网易云 / 酷狗 / LRCLIB 歌词
- 刷新后收藏、歌单、队列仍然保留

**播放与本地曲库**

- 歌曲、专辑、歌手、本地搜索
- 播放队列、随机、列表循环 / 单曲循环、进度、音量、键盘快捷键
- 全屏「正在播放」：大封面、动态背景、逐行歌词、队列
- Media Session 锁屏 / 耳机控制
- 本地收藏和自建歌单（浏览器 `localStorage`）

**管理端 `/admin`**

- 网页上传本地音乐：自动解析 ID3 标签、时长、内嵌封面；同名 `.lrc` 自动匹配
- 编辑歌曲信息：标题、歌手、专辑、专辑歌手、音轨号、碟号、年份、流派
- 封面：上传自定义、**还原原始封面**、移除
- 歌词：网易云 / LRCLIB 搜索、上传 `.lrc`、手动编辑
- 公开歌单：新建、编辑、排序歌曲；编辑弹窗里的「AI 生成」会让 Cloudflare Workers AI 根据歌单名称和歌曲生成一句中文简介（只填进输入框，保存后生效）
- 管理端只负责**本地上传 + 曲库 + 公开歌单**；旧的外部导入页仍保留在 `/admin/import`，但已从导航隐藏

## 技术栈

- 前端：Vue 3 + Vite + TypeScript + Pinia + Vue Router，手写深色 CSS
- 后端：Hono，跑在 Cloudflare Workers
- 存储：R2（本地音频 / 封面）、D1（曲库 / 公开歌单 / 旧管理端账号）
- 静态资源：Workers Static Assets，SPA 路由回退
- 元数据：`music-metadata`（浏览器端解析）
- 二维码：`qrcode` + 平台返回的二维码图片
- 歌词：网易云 + [LRCLIB](https://lrclib.net)

## 快速开始

完整部署见 [SETUP.md](./SETUP.md)。

```bash
npm install
cp .dev.vars.example .dev.vars     # 修改 ADMIN_PASSWORD / 生成两个随机密钥
npm run db:migrate:local
npm run build
npm run dev:worker                 # 终端 A：Worker + 本地 D1/R2，端口 8787
npm run dev                        # 终端 B：Vite，端口 5173
```

打开 http://localhost:5173 。管理端 `/admin`，本地默认密码在 `.dev.vars`。

## 目录结构

```text
.
├── server/
│   ├── worker.ts           # Worker 入口：/api/* 交给 Hono，其余交给静态资源
│   ├── app.ts              # 全部路由（含公开探索 API）
│   ├── db.ts               # D1 查询与本地曲库聚合
│   ├── auth.ts             # 管理端会话（HMAC Cookie）
│   ├── accounts.ts         # 平台 Cookie AES-GCM 加解密
│   ├── visitor-auth.ts     # 访客凭证：加密 HttpOnly Cookie
│   ├── ratelimit.ts        # 单 isolate 轻量限流
│   ├── netease.ts          # 网易云搜索 / 歌词 / 播放 / 扫码
│   ├── kugou.ts            # 酷狗搜索 / 歌词 / 播放 / 扫码
│   ├── lyrics.ts           # 网易云 + LRCLIB 歌词搜索
│   ├── ai.ts               # Workers AI：AI 推荐歌单简介
│   └── import.ts           # 旧版导入（后台保留）
├── shared/types.ts
├── src/
│   ├── views/              # 页面（ExploreView / NowPlayingView / admin/）
│   ├── components/         # 播放器、歌词、SongList、ProviderLoginModal 等
│   ├── stores/             # Pinia：曲库、播放器、偏好、管理端
│   ├── utils/              # LRC、时间、封面取色
│   └── styles/main.css
├── migrations/0001_init.sql
├── wrangler.toml
├── r2-cors.json
└── SETUP.md
```

## 使用说明

### 管理端：上传本地音乐

1. `/admin/upload` 选择或拖入音频（可多选），同名 `.lrc` 会一起匹配
2. 修改标题 / 歌手 / 专辑，点击「开始上传」
3. 在 `/admin/playlists` 创建公开歌单并排序

单个文件上限 **95MB**（Workers 免费版请求体硬上限 100MB）。

### 访客：探索在线音乐

1. 打开 `/explore`
2. 选择网易云或酷狗，输入关键词搜索
3. 直接点击歌曲播放：
   - 网易云免费歌曲：不需要登录
   - 网易云 VIP / 无损、酷狗歌曲：需要登录
4. 点「登录网易云 / 登录酷狗」：
   - **扫码**：优先使用新版 `interface.music.163.com` + `type=3`
   - **Cookie**：扫码被风控时使用；在浏览器登录平台后，复制任意请求的 Cookie 粘贴进来

### 网易云 8821 风控

如果扫码后页面提示：

> 请切换其他登录方式或升级新版本再试

这是网易云的 **8821 风控**（不是手机问题）。第三方网页扫码经常被拦截，直接改用：

1. 浏览器登录 `https://music.163.com`
2. F12 → Network → 刷新 → 任选一个请求 → 复制请求头里的 `Cookie`
3. 回到 `/explore` → 登录网易云 → 粘贴 Cookie → 保存

至少需要包含 `MUSIC_U`。凭证会加密后只保存在当前浏览器。

### 访客收藏与歌单

- 外部歌曲可以点爱心收藏，或通过「…」→ 添加到歌单
- 收藏、歌单、外部歌曲快照都存在浏览器 `localStorage`
- 换浏览器 / 清缓存后不会同步；这是有意设计，没有访客账号体系

### 歌词

- 播放页自动读取歌词
- 本地歌曲：管理端编辑歌曲 →「搜索歌词」会查询网易云与 LRCLIB
- 外部歌曲：播放时由 Worker 实时获取网易云 / LRCLIB 歌词

### 封面

- 本地上传：自动提取内嵌封面，管理端可自定义 / 还原 / 移除
- 外部歌曲：直接使用平台封面 URL


## ohtoai SSO 管理登录

管理端只支持 `https://sso.ohtoai.top` 单点登录（管理密码入口已移除）：

- 生产客户端：`music`
- 生产回调：`https://music.ohtoai.top/api/auth/sso/callback`
- `wrangler.toml` 已配置 `SSO_AUTH` Service Binding 和 `SSO_ISSUER` / `SSO_CLIENT_ID` / `SSO_REDIRECT_URI`。
- 部署前设置 Secret：

```bash
npx wrangler secret put SSO_CLIENT_SECRET
npx wrangler secret put SSO_INTERNAL_SECRET   # 与 sso-auth 相同
npx wrangler secret put SSO_STATE_SECRET
```

SSO 成功后签发本站的 `music_session` Cookie，到期时间与 SSO 会话一致；只接受 SSO 会话。当前工作区的 `.dev.vars` 已配置生产 issuer 和 `127.0.0.1:8787` 回调；新克隆按 `.dev.vars.example` 填写，构建后运行：

```bash
npm run build
npm run dev:worker
# 打开 http://127.0.0.1:8787/admin
```

注意 8787 不能同时被旧的 dev server 占用。退出管理端只清除本站会话，全局 SSO 仍保留。

## 免费计划与限制

以 Cloudflare 当前额度为准，大致为：

| 资源 | 免费额度 | 对本站的影响 |
| --- | --- | --- |
| Workers | 100,000 请求/天 | 搜索、登录、解析播放地址各计 1 次；静态页面免费 |
| Static Assets | 免费、不限量 | 页面 / JS / CSS |
| R2 | 10 GB 存储 | 只存管理端上传的本地歌曲；外部歌曲不占 R2 |
| R2 操作 | 100 万 A / 1000 万 B 每月 | 上传和读取；建议给媒体域名加缓存规则 |
| D1 | 5 GB、500 万读 / 10 万写每天 | 曲库、公开歌单、旧管理端账号；**不存访客凭证** |
| Workers AI | 10,000 Neurons/天 | 仅管理端「AI 生成歌单简介」按需调用，单次约几个 Neurons；同一账号下所有 Worker 共用额度，Free 计划超额返回 429 |

> AI 简介通过 `wrangler.toml` 的 `[ai] binding = "AI"` 绑定，部署时自动生效；没绑定只会让 `POST /api/admin/playlists/suggest-description` 返回 503，其余功能不受影响。本地 `wrangler dev` 调用 AI 也走真实账户、消耗 Neurons。

其他限制：

- 单次上传请求上限 95MB
- 外部播放地址由平台签发，会过期；每次播放自动重新解析
- 网易云扫码可能 8821；Cookie 登录更稳
- 酷狗有设备验证，站内播放不保证；登录 / Cookie 能提高成功率
- 公开搜索有限流；搜索缓存 5 分钟
- 收藏、歌单、访客登录状态都只存在浏览器

## 安全与隐私

- 访客的平台 Cookie：Worker 用 `SOURCE_COOKIE_KEY` 加密，写入 **HttpOnly Cookie**，不写 D1，JS 无法读取
- 管理端：HMAC 签名 HttpOnly Cookie，30 天有效；连续失败限流
- 管理端写操作校验同源 `Origin`
- 旧版管理端平台账号：AES-GCM 加密后存 D1（仅保留给 `/admin/import` 旧功能）
- 公开 API 有单 isolate 轻限流 + 搜索缓存，仍建议不要公开宣传给大规模流量

## 版权说明

这是一个个人音乐工具。外部搜索只保存链接与元数据，不下载、不转存音频；访客使用自己的账号解析播放地址。请只搜索和使用你有权访问的内容，并遵守网易云、酷狗的服务条款；公开部署时请自行承担相应责任。

## License

未指定。使用前请自行确认第三方接口与内容的授权范围。