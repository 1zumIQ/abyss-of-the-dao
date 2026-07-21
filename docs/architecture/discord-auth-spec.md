# Discord 账户认证规格

状态：2026-07-21 当前源码实现契约。Tauri external relay 尚未部署或发布 Scripts 资产。本文是 DaoYuan 网站 Discord OAuth2、浏览器会话、嵌入式认证与账户隐私的权威来源。人物点赞额度的计数语义见 [`docs/architecture/applause-counter-spec.md`](./applause-counter-spec.md)。

## 1. 目标与边界

- Discord 账户替代浏览器指纹，成为人物点赞自然日额度的唯一用户身份。
- 未登录用户仍可浏览 Gallery、人物、Lore 与公开榜单；只有人物点赞写入和额度读取要求登录。
- OAuth2 固定申请 `identify guilds`。当前只读取 `identify` 返回的基础资料，不请求、不保存、不记录服务器列表。
- `guilds` 只为未来“仅指定 Discord 服务器成员可点赞”保留。启用该能力必须重新认证并建立新的授权契约；本版本不做服务器成员限制。
- 不提供邮箱、账号年龄、MFA 或其他 Discord 账户门槛。
- 不保存单次点赞事件、时间戳或长期个人点赞历史，不公开点赞者身份，不新增用户事件表或行为日志。额度系统只临时保存到北京时间零点失效的账户总量与按角色聚合量。
- 退出只清除 DaoYuan 会话，不撤销 Discord 授权。

## 2. 用户界面

### 2.1 Gallery 设置入口

Gallery 右上角 Action Drawer 增加“设置”按钮。它打开不改变 URL、history 或路由状态的设置 Dialog。

设置 Dialog 是未来站点设置的容器，当前只有“账户”一个分区：

- 桌面端使用左侧分区导航；移动端使用顶部选择器。
- 不渲染尚未实现的占位分区。
- 已连接时显示 Discord 头像、展示名、连接状态、`赞数`、剩余额度数字、辅助说明“每天 0 点（北京时间）刷新”和退出按钮。
- 未连接时显示权限说明与“使用 Discord 登录”。
- 权限说明必须明确：只使用 Discord 的基础资料确认账户；不读取或保存服务器列表；不记录单次点赞事件或长期个人点赞历史。
- 打开设置时才懒加载会话；只有已登录时才懒加载当日额度。同一 page session 的额度读取继续去重。
- 从设置发起的 OAuth 被取消或失败时关闭设置 Dialog，并分别显示 info toast“已取消 Discord 登录”或 error toast“没能连接 Discord，请再试一次”；不自动重试。

### 2.2 点赞触发的轻量登录 Dialog

Gallery 人物卡片、站内人物 Modal、独立人物页和人物 embed 共用轻量登录 Dialog：

- 只在未确认会话的用户实际点击点赞后出现，不在首屏或页面挂载时主动索要登录。
- 第一次点击先进行会话检查，按钮进入忙碌状态；检查期间不乐观增加计数。
- 未登录时丢弃这次点赞意图并显示说明、关闭按钮和“使用 Discord 登录”。
- OAuth 必须由用户第二次明确点击启动。登录成功后不重放原点赞。
- 成功时自动关闭轻量 Dialog，并显示 toast“Discord 已连接”。
- 会话过期导致写入返回 `401` 时，撤回未确认增量、清空待写批次并显示“登录已过期”；不自动重试。
- OAuth 取消或失败后回到来源页面，在原 Dialog 内显示错误；不自动重试、不显示失败 toast。

设置 Dialog 与轻量登录 Dialog 是两个独立组件。人物 embed 不提供设置或退出入口；Lore embed 没有点赞入口。

## 3. OAuth2 流程

### 3.1 授权请求

授权端点使用 Discord Authorization Code Grant，固定参数：

```text
response_type=code
scope=identify guilds
state=<一次性随机值>
code_challenge=<PKCE S256 challenge>
code_challenge_method=S256
```

- `state` 必须使用密码学安全随机值，并与最多 10 分钟有效的一次性、加密、HttpOnly OAuth 状态 Cookie 严格绑定。
- 状态保存 PKCE verifier、发起界面、相对 `returnTo` 和创建时间；不得接受绝对外部回跳 URL。
- callback 必须先校验 `state` 和状态 Cookie，再交换 code。状态 Cookie 无论成功或失败都立即删除。
- token 交换成功后只调用一次 Discord `/users/@me`。不调用 guilds API，不保存 access token、refresh token 或 guild 数据。
- Discord token 与原始响应不得进入应用日志。

Discord 官方 OAuth2 文档：<https://docs.discord.com/developers/topics/oauth2>

### 3.2 主站窗口策略

用户点击“使用 Discord 登录”后：

1. 桌面浏览器在该次用户激活内同步创建授权弹窗，再导航到授权端点。
2. 弹窗无法创建时自动退化为当前标签页跳转。
3. 移动端、WebView 与内置浏览器直接使用当前标签页。
4. 弹窗 callback 只向创建它的同源 opener 发送结果，并关闭自身。
5. 当前标签页 callback 把一次性结果写入同源 `sessionStorage`，再用 `location.replace()` 回到原相对页面；OAuth 参数不得留在业务 URL。

从完整设置发起的登录成功后保持设置 Dialog 打开；取消或失败时关闭设置 Dialog，并显示对应 toast。从轻量 Dialog 发起时，成功后自动关闭并显示成功 toast，取消或失败则返回原 Dialog 内联显示错误。

### 3.3 嵌入窗口策略

人物 embed 运行在 SillyTavern 等任意 HTTP(S) 顶层站点时：

- OAuth 始终从第二次明确点击打开独立授权窗口或外部浏览器，不尝试导航 SillyTavern 顶层页面。
- 弹窗被拦截或外部窗口无法建立时，保留一个可再次点击的登录链接；不得把宿主页面导航离开。`window.open()` 返回空引用不单独视为失败，因为部分宿主仍会创建窗口但不返回可用引用。
- 普通 HTTP(S) 宿主的 callback 优先通过同源 `postMessage` 回传，并延迟关闭窗口以给 Safari 留出派发消息的时间；如果 OAuth 跨源跳转让 `window.opener` 丢失，则尝试同源 `BroadcastChannel`。两条窗口通道都不可用时，embed callback 仍在短延迟后关闭独立窗口，iframe 检测到窗口结束后依靠已获授权的 Storage Access 读取主会话，并对现有 `/api/auth/session` 做有界指数退避检查。
- `postMessage` 必须同时校验 `event.origin === location.origin` 和预期 `event.source`，发送时使用精确 DaoYuan origin，禁止 `*`。
- `file:`、opaque/null origin 或不支持同源 BroadcastChannel 的环境只能使用外部登录与后续 Storage Access 重试，属于 best-effort；不得放宽消息来源校验。

官方 Scripts runtime 只有在顶层窗口提供稳定的 TauriTavern host ABI 时，才向已验证的 DaoYuan iframe 宣告 external capability。此时 iframe 内第二次明确的登录点击使用独立接力：同源创建最长 5 分钟的 attempt，把不含 secret 的服务端 `startUrl` 交给父 runtime，并由顶层执行无 features 的 `window.open(startUrl, '_blank')`。该路径不调用 iframe `window.open()`、Storage Access，也不导航宿主页面；创建或消息失败时保留内联重试，不静默退回 Tauri WebView popup。

external callback 把成功、取消或失败写入一次性 attempt，并只显示返回 TauriTavern 的静态说明，不依赖 opener、BroadcastChannel、Web Storage 或 `window.close()`。原 iframe 用内存中的 `pollSecret` 有界轮询；成功结果只读一次，并在原顶层分区写入现有 HttpOnly `Partitioned` embed Cookie。宿主消息只携带公开 start URL；仅当 WebKit 把父 origin 序列化为 `null` 时，iframe 可以用 `targetOrigin='*'` 回复，父侧仍严格验证 frame window、DaoYuan frame origin、bridge ID 与 URL policy。

## 4. 会话模型

### 4.1 会话内容

会话是服务端加密且认证的固定 30 天 JWE，至少包含：

```ts
type DiscordSession = {
  version: 1;
  discordUserId: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
  sessionKey: string;
  issuedAt: number;
  expiresAt: number;
};
```

- `discordUserId` 只允许存在于加密会话内部和当前服务端请求内。
- `sessionKey` 是每次登录生成的随机、非账户标识值，用于把当前标签页额度缓存绑定到当前会话；不得从 Discord ID 派生。
- 会话不滚动续期。访问、点赞、Storage Access 与跨标签页同步都不得延长 30 天到期时间。
- Discord 资料快照只在新登录时更新。本版本不后台调用 Discord API；Discord 侧撤销授权也不即时终止已经签发的 DaoYuan 会话。
- 同一浏览器允许退出后切换 Discord 账户；每个账户拥有独立额度。

### 4.2 Cookie

Production 与 Preview 的主会话 Cookie：

```text
__Host-daoyuan-session
HttpOnly; Secure; SameSite=None; Path=/; Max-Age=2592000
```

嵌入回退会话 Cookie：

```text
__Host-daoyuan-embed-session
HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=2592000
```

- `Partitioned` Cookie 按顶层站点隔离，同一个 Discord 账户在不同 SillyTavern origin 中需要各自建立嵌入会话上下文。
- 本地 `http://127.0.0.1:3000` 与 `http://localhost:3000` 使用非 `__Host-`、非 Secure 的 development Cookie 名称；不得把该降级带到 Preview 或 Production。
- 客户端 JavaScript不能读取任何会话 Cookie。

### 4.3 对外会话 DTO

`GET /api/auth/session` 固定 `private, no-store`，只返回 UI 所需字段：

```ts
type AuthSessionResponse =
  | { authenticated: false }
  | {
      authenticated: true;
      profile: {
        username: string;
        displayName: string;
        avatarUrl: "/api/auth/discord/avatar" | null;
      };
      sessionKey: string;
      expiresAt: string;
    };
```

响应、BroadcastChannel 与浏览器存储都不得包含 Discord ID、guild、HMAC identifier 或 access token。头像通过需要有效会话的同源代理路由返回，浏览器不直接获得包含 Discord ID 的 CDN URL。

## 5. Storage Access API 与 CHIPS

普通 applause embed 按以下顺序复用登录：

1. 如果已有 partitioned embed Cookie，直接确认会话。
2. 如果浏览器报告当前页面已有 Storage Access，通过同源服务端操作验证主会话，并把同一个加密 token 同步到当前顶层站点的 partitioned embed Cookie；读取时主会话仍优先。
3. 只有在 iframe 自身处理用户点击时，才调用 `document.requestStorageAccess()`；宿主通过 `postMessage` 转发的点赞手势不能传递浏览器 user activation，因此由 iframe 内的登录按钮承担授权动作。
4. 授权成功后执行同样的主会话验证与同步，再重新读取会话。同步操作只接受有效主会话，绝不把 embed fallback 提升为主会话；主会话缺失或损坏时必须清除当前分区的陈旧 fallback，避免账户串用。
5. WebKit 的 Storage Access 是 per-page 状态，顶层页面刷新后活动访问权会重置，即使授权决定仍被浏览器记住。partitioned fallback 必须在授权生效期间完成同步，以便刷新后的第三方页面仍可被动恢复同一会话。
6. 没有主会话或 Storage Access 被拒绝时，显示轻量登录 Dialog，不重放点赞。
7. 明确点击嵌入登录后，OAuth callback 生成短期、一次性 opaque grant。已有 Storage Access 时 iframe 验证 callback 写入的主会话并同步 fallback；未获得 Storage Access 时才通过同源接口原子兑换 grant，在当前顶层分区设置 embed Cookie。grant 不得包含在 URL、日志或跨 origin 消息之外的长期存储中。

收到已验证 Tauri external capability 时，第 7 步改用 external attempt，不申请 Storage Access，也不生成或传递 popup grant。两条路径最终都只写同一个 embed Cookie，并且登录成功都不重放已丢弃的点赞。

官方 widget 创建 iframe 时必须包含：

```text
allow-scripts
allow-same-origin
allow-forms
allow-popups
allow-popups-to-escape-sandbox
allow-storage-access-by-user-activation
```

同时，iframe 的 `allow` 属性必须显式包含 `storage-access`。前者解除 sandbox 对 Storage Access API 的限制，后者向嵌入文档授予对应的 Permissions Policy；两者缺一时，SillyTavern 等第三方宿主可能无法在用户点击时读取主站会话。

Storage Access API 需要用户激活且受浏览器策略约束；CHIPS 是隔离的兼容回退，不保证旧 WebView 可用。相关平台契约：

- <https://developer.mozilla.org/en-US/docs/Web/API/Storage_Access_API>
- <https://developer.mozilla.org/en-US/docs/Web/Privacy/Guides/Third-party_cookies/Partitioned_cookies>

## 6. 路由契约

| 方法与路径 | 身份 | 作用 |
| --- | --- | --- |
| `GET /api/auth/session` | 可选 | 懒加载当前会话快照 |
| `GET /api/auth/discord/start` | 可选 | 创建 OAuth 状态并跳转 Discord |
| `GET /api/auth/discord/callback` | OAuth state | 交换 code、签发会话、返回来源界面 |
| `GET /api/auth/discord/avatar` | 必须 | 代理当前会话头像 |
| `POST /api/auth/embed/external/attempt` | 同源浏览器 | 创建最长 5 分钟的 external attempt，返回公开 ID、内存 poll secret 与服务端 start URL |
| `POST /api/auth/embed/external/attempt/result` | attempt secret | 查询并原子消费结果；成功时在当前顶层分区写入 embed Cookie |
| `POST /api/auth/embed/bootstrap` | 一次性 grant | 原子兑换 grant，并在当前顶层分区写入 embed Cookie |
| `PUT /api/auth/embed/fallback` | 有效主会话 | 验证主会话并把同一 token 同步到当前顶层分区的 embed Cookie；无有效主会话时清除陈旧 fallback |
| `DELETE /api/auth/embed/fallback` | 可选 | 显式清退当前顶层分区的 embed Cookie |
| `POST /api/auth/logout` | 可选 | 清除主会话与当前分区 embed 会话 |

所有认证响应使用 `Cache-Control: private, no-store` 和 `Vercel-CDN-Cache-Control: no-store`。会话变更用的 POST/PUT/DELETE 路由必须执行同源浏览器来源校验；embed grant 兑换、fallback 同步与清退只接受 DaoYuan iframe 发出的同源请求。认证路由不得启用宽泛 CORS。

## 7. Embed 短期接力

### 7.1 Popup grant

- grant 使用至少 128 bit 随机值，Redis key 按部署环境隔离，TTL 最多 5 分钟。
- Redis value 只保存已经加密的会话 token，不保存明文 Discord ID、guild 或 OAuth token。
- 兑换使用原子 `GETDEL`；任何 grant 最多成功一次。
- grant 缺失、过期、重复兑换或存储故障都 fail closed，不自动重试。
- grant 优先通过同源 popup `postMessage` 或同源 `BroadcastChannel` 交付 iframe；通道不可用但已有 Storage Access 时，iframe 在 popup 关闭后验证主会话并同步 embed fallback，未交付的 grant 自然过期。不写 `localStorage`，不通过 URL query 返回 grant。

### 7.2 Tauri external attempt

- `attemptId` 与 `pollSecret` 分别由服务端生成至少 192 bit 和 256 bit 随机值；Redis 只保存 secret 的 SHA-256 digest，TTL 从创建起固定为 5 分钟。
- 状态只能按 `created -> started -> completed -> delete` 转换。OAuth start 原子认领，callback 只完成 started attempt 且第一份结果获胜，所有转换保留原 TTL。
- 成功结果只保存现有加密 session JWE，不保存 Discord ID、profile、guild 或 OAuth token；result route 验证 secret、原子 `GETDEL`、验证 JWE 后才写 embed Cookie，响应体不返回 token 或资料。
- `pollSecret` 只存在于创建响应、原 iframe 内存和 result POST body，不进入 URL、postMessage、BroadcastChannel、Web Storage、Analytics 或日志。错误 secret、过期、重复消费、未来 schema 与 Redis 故障全部 fail closed。
- HTTP 与 Auth bridge 都使用严格的 schema v1 envelope。`@daoyuan/auth/contracts` 只提供 browser-safe codec 和单方法宿主导航端口；OAuth、Redis 与 Cookie 签发仍由 Wiki 独占。

## 8. 跨标签页同步

- 使用版本化、同源 `BroadcastChannel` 发送“认证状态已变化”和非识别性额度快照；额度消息可以包含账户总剩余量，以及已触达角色的 `characterId`、剩余量和 reset，但不包含点击事件或完整角色清单。跨标签页不轮询。普通 embed OAuth 的无 opener 兜底可在 Storage Access 已授权且独立窗口结束后，对 `/api/auth/session` 做有界指数退避；Tauri external attempt 只在当前 iframe 的用户发起流程内轮询专用 result route，并以服务端过期时间为绝对截止。
- 登录或退出消息不得包含 profile、Discord ID 或 session token。接收标签页重新请求 `/api/auth/session`。
- 切换账户时，客户端以新的随机 `sessionKey` 绑定额度缓存；不匹配的 `sessionStorage` 快照与 pending 写入立即丢弃。
- 通道不可用时静默退化为各标签页独立懒检查。

## 9. 安全与隐私

- 会话 JWE、OAuth state、PKCE verifier 和 HMAC 密钥均只存在于服务端或 HttpOnly Cookie。
- 额度 Redis key 使用共享 `APPLAUSE_IP_HMAC_SECRET` 对 Discord ID 做版本化 HMAC；来源限流也使用该密钥，但只对归一化 IP 计算。
- 原始 Discord ID 不进入 quota key、quota 响应、日志、Analytics、客户端存储或 BroadcastChannel。`characterId` 只作为当日角色子额度的非身份维度进入 Redis 临时聚合、当前会话的已触达角色缓存和同源 quota hint。
- `APPLAUSE_IP_HMAC_SECRET` 同时保护账户额度 identifier 与 HMAC IP 来源滑动限流。JA4 只留在 Vercel WAF 层，不再构成应用账户额度身份。
- OAuth `state`、相对 return URL、消息 origin/source、session schema 与 Discord User DTO 必须严格校验；异常 fail closed。
- 不记录成功登录、退出、点赞人物或 OAuth 事件。服务错误日志只使用固定分类，不附带 token、code、state、Cookie、Discord ID、profile、characterId、grant 或完整 URL。

## 10. 环境配置

三个运行环境的 Redis 命名空间、共享 HMAC 和会话加密必须隔离；Discord OAuth Application 按 Production 与非生产两组隔离。

```text
DAOYUAN_AUTH_ORIGIN=<当前环境唯一公开 origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client id>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
DAOYUAN_AUTH_SESSION_SECRET=<标准 Base64，解码后恰好 32 字节>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 字节；账户额度与来源限流共用>
KV_REST_API_URL=<Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

- Production 使用独立 Discord Application，callback 自动由 `DAOYUAN_AUTH_ORIGIN` 补全为 `https://daoyuan.mayuworld.com/api/auth/discord/callback`。
- Preview 与 Development 共用另一个非生产 Discord Application。两者的 callback 都由各自的 `DAOYUAN_AUTH_ORIGIN` 补全且不带查询参数；Preview 测试者必须先通过 Deployment Protection。Vercel automation bypass token 不得进入浏览器可见的 OAuth URL。
- 认证运行时不读取 `VERCEL_AUTOMATION_BYPASS_SECRET`；Preview 环境不得保留该历史配置。
- `DAOYUAN_AUTH_ORIGIN` 是 callback 与消息 target origin 的唯一权威值。不得从不可信 Host 或 forwarded header 拼接 OAuth redirect URI。
- 环境缺失或密钥非法时，仅认证、额度与点赞写入 fail closed；公开页面与榜单继续可读。

## 11. 验收

至少覆盖：

- OAuth state 错配、过期、重复 callback、PKCE、Discord error 和 token/User DTO 损坏。
- 30 天固定到期、不滚动续期、退出与账户切换。
- 主站桌面 popup、popup blocked fallback、移动端 current-tab、设置失败关闭与 toast、轻量登录 Dialog 恢复和错误内联。
- embed 已有 partitioned Cookie、已有 Storage Access、用户手势授权、拒绝、无主会话、popup 无 opener、`window.open()` 空引用、grant 单次兑换和旧 WebView 退化。
- 官方 Tauri host capability 的精确 source/origin/bridge/URL 校验、applause 与 term-widget 共用 adapter、external attempt 单次认领/完成/消费，以及 external 失败不退回 WebView popup。
- Safari 第三方页面无 embed 会话但主站已登录时，可以在 Storage Access 授权后同步并使用主会话完成 applause；顶层页面刷新、活动 Storage Access 重置后，仍能通过同一顶层分区的 fallback 恢复会话。
- popup 消息的精确 origin/source 校验，拒绝 `*`、null origin 与错误 source。
- 未登录 POST/quota 为 `401`，公开榜单保持匿名可读。
- 首次会话检查前不乐观点赞；Storage Access 找到既有登录时只自动执行一次原点击；OAuth 成功后不重放。
- 会话过期 `401` 回滚 pending、打开轻量 Dialog、不重试。
- profile、quota、BroadcastChannel、日志与 Redis key 均不泄露 Discord ID、guild、token 或事件级/跨日个人点赞历史；角色子额度只保留当日聚合。
- Production 与非生产不复用 OAuth Application；Production、Preview、Development 的会话密钥、Cookie 上下文、Redis key 与 HMAC 结果互不复用。

## 12. 明确接受的限制

- 旧 Vercel Deployment URL 如果仍运行匿名写入代码且仍持有 Redis 凭证，可以绕过新账户认证和额度；本版本不新增 deployment protection、Redis 写入栅栏或旧部署清理。
- Storage Access、第三方 Cookie、弹窗与外部浏览器行为由宿主和浏览器策略控制。官方 widget 在现代浏览器尽可能兼容，旧 WebView 只 best-effort。
- Tauri external relay 当前只在源码中实现；仍需部署 Wiki、显式发布两个 Scripts 资产，并在安装版 macOS TauriTavern 与真实 iOS 设备验证系统浏览器 opener 和目标 WKWebView 的 CHIPS 分区行为。
- 当前不即时感知 Discord 授权撤销、封禁、退出其他设备或 guild 成员关系变化；固定会话可持续到 30 天到期或用户在本浏览器退出。
