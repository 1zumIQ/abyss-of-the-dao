# TODO：Tauri 外部浏览器嵌入认证接力

- 状态：已随 Wiki 图鉴网站 V5.2-0726 发布上线并生效；仅剩真实 macOS/iOS TauriTavern 设备验收（见 `docs/archive/ios-tauritavern.md`）
- 记录日期：2026-07-21
- 目标 worktree：`daoyuan-ios-tauri-auth`
- 目标分支：`codex/ios-tauri-webview-auth`
- 约束：只修改 DaoYuan；不修改、构建或发布 TauriTavern

## 1. 问题与目标

DaoYuan 的人物 embed 当前强制使用带尺寸参数的 OAuth popup，并依靠 opener、同源
`BroadcastChannel` 或已经获准的 Storage Access 把登录结果交回 iframe。该流程在普通
iOS Safari 中可用，但不满足 TauriTavern 的宿主行为：

- macOS 宿主把带尺寸的 `window.open()` 判定为应用内 popup；当前宿主在 WebKit 创建
  新页面时会崩溃。
- iOS 宿主只在顶层同源窗口安装外部链接 opener；跨 origin 的 DaoYuan iframe 直接
  调用 `window.open()` 时不会经过该 opener，用户看到点击无效。
- 即使改为系统浏览器，外部浏览器也不会保留原 iframe 的 opener、同源
  `BroadcastChannel` 或 Cookie 分区，因此现有一次性 grant 没有安全的返回通道。
- “Safari 未授予嵌入存储访问”只描述了现有退化路径，不是 Tauri 场景的解决方案。

本次目标是在不修改 TauriTavern 的前提下，让以下两个 DaoYuan 交付物共用同一条外部
浏览器认证接力：

1. 独立 `daoyuan-applause` Web Component 的 `/embed/applause` surface。
2. term-widget 的 `dao-modal-frame` 打开的人物 embed 中的点赞登录。

登录仍由第二次明确点击触发；登录成功不重放先前丢弃的点赞。

## 2. 已确认的产品边界

- 普通 Safari、HTTP(S) SillyTavern 与主站登录行为保持现状；只有官方 Scripts runtime
  确认顶层宿主为 TauriTavern 时才启用 external 模式。
- external 模式打开系统浏览器，不在 TauriTavern 内创建带尺寸的 WebView popup，也不
  导航宿主顶层页面。
- 允许新增最长 5 分钟的一次性服务端 OAuth 结果接力。它不是长期会话存储，不延长
  30 天会话期限。
- 本次只完成 embed Cookie。Workshop 不接入 UI，也不提前暴露
  `primary | embed` Cookie 目标参数。
- Workshop 复用通过共享 Auth 契约和一个宿主导航端口实现；未来需要 primary session
  时，由 Wiki Auth 增加独立、显式验证的完成适配器，Workshop 不复制 OAuth 或 Redis
  状态机。
- 不新增 localStorage bearer、URL grant、JS 可读 session token、自定义 URL scheme、
  深链回调或宽泛 CORS 作为退化方案。

## 3. 所有权与模块边界

### 3.1 `packages/auth`

通过现有 `@daoyuan/auth/contracts` export 提供纯 browser-safe 契约：

- external attempt HTTP request/response codec；
- 宿主能力与打开请求的 versioned postMessage codec；
- `ExternalAuthNavigator` 这一单方法端口的结构类型。

共享包不依赖 React、Next、Redis、Catalog、Tauri 全局对象或 Cookie writer。它不签发
OAuth state，也不决定 primary/embed 会话来源。

### 3.2 `apps/wiki`

Wiki 继续独占 Discord OAuth、callback、会话 token、Cookie lifecycle 与 Redis 接力：

- app-local external attempt service 与 Redis repository；
- 创建 attempt 与轮询结果的 Route Handlers；
- `/api/auth/discord/start` 的 external mode；
- callback 写入一次性结果；
- `AuthProvider` 的 external attempt orchestration。

正常 popup grant 与 Storage Access fallback 保留，不与 external attempt 合并成一个含
大量可选字段的通用状态机。

### 3.3 `apps/scripts`

Scripts 增加一个小型、宿主无关的 external-auth host adapter，由两个现有 runtime 复用：

- applause surface runtime 在 `/embed/applause` iframe ready 后注册；
- term-widget 的 `dao-modal-frame` 在可信人物 iframe ready 后注册。

适配器只负责能力握手、严格消息校验和调用顶层 `window.open()`。它不接触 attempt
secret、OAuth 结果、Cookie 或账户资料。

现有 Catalog applause protocol 与通用 embed protocol 不加入 Auth 特例；Auth bridge
使用独立消息 source，避免同时升级两套无关协议。

### 3.4 `apps/workshop`

本次不修改 Workshop。未来 Workshop 可以消费相同的 HTTP codec 与
`ExternalAuthNavigator`，但仍调用 Wiki 拥有的 `/api/auth/**`。Workshop 不新增 Discord
OAuth route，不接受 embed Cookie 作为 RBAC principal，也不导入 Wiki app source。

## 4. 端到端流程

1. Scripts runtime 被提升到包含 `#chat` 的可访问顶层窗口。
2. runtime 只在检测到稳定的 TauriTavern host ABI 时，向已验证的 DaoYuan iframe 发送
   external-auth capability；普通浏览器不发送。
3. iframe 内的 `AuthProvider` 收到 capability 后，第二次登录点击不调用 Storage Access，
   也不直接调用 iframe 自身的 `window.open()`。
4. iframe 同源 `POST` 创建 external attempt，获得公开 `attemptId`、仅留在内存中的
   `pollSecret`、固定过期时间和服务端生成的 `startUrl`。
5. iframe 通过 Auth bridge 请求顶层 runtime 打开 `startUrl`。消息不包含 `pollSecret`、
   grant、session token 或账户字段。
6. runtime 严格校验 source、origin、bridge ID 与 URL 后执行
   `surfaceWindow.open(startUrl, '_blank')`，不传 popup 名称、尺寸、位置或其它 features。
7. TauriTavern 现有桌面策略或移动端 opener 把 URL 交给系统浏览器。DaoYuan
   `/api/auth/discord/start` 原子认领 attempt，再进入现有 Discord PKCE 流程。
8. callback 生成正常的加密 DaoYuan session token；external 模式把成功、取消或失败
   结果写回同一个短期 attempt。系统浏览器中的主会话 Cookie 仍按现有规则签发。
9. 原 iframe 对结果接口做有界指数退避。成功时服务端原子消费 attempt，并在该原始
   顶层分区写入现有 `HttpOnly; Secure; SameSite=None; Partitioned` embed Cookie。
10. iframe 重新读取 `/api/auth/session`，关闭登录 Dialog 并显示“Discord 已连接”；原
    点赞不重放。

term-widget 的隐藏预热只允许完成无身份信息的 capability 握手；创建 attempt、打开系统
浏览器和轮询仍只能来自 iframe 内第二次明确的登录点击。

## 5. Auth bridge 协议

新协议使用独立 source 与 schema version 1，至少包含：

```ts
type ExternalAuthHostCapability = {
  source: 'daoyuan-auth-host';
  type: 'external-auth-capability';
  bridgeId: string;
};

type ExternalAuthOpenRequest = {
  source: 'daoyuan-auth-frame';
  type: 'open-external-auth';
  bridgeId: string;
  href: string;
};
```

wire value 必须使用版本化 envelope；所有接收方先把 `event.data` 当作 `unknown`，再用
Zod codec 解码。未知未来版本失败关闭。

宿主侧规则：

- capability 只发送到已知 iframe window，并使用精确 DaoYuan app origin。
- open request 必须来自同一个 iframe window，且 `event.origin` 等于该 frame 的可信
  app origin，`bridgeId` 与本次 frame registration 一致。
- `href` 必须重新解析并满足：origin 等于 runtime 的 app origin、pathname 精确为
  `/api/auth/discord/start`、无 hash、参数只有 external embed 模式允许的集合、
  `attemptId` 格式合法、`returnTo` 是 DaoYuan 内部 `/embed/**` 相对路径。
- 只有通过全部校验后才调用顶层 `window.open()`；拒绝任意外链和 open redirect。

iframe 侧只接受 `event.source === window.parent` 的 capability。回复时优先使用 capability
事件的精确 parent origin；仅当 WebKit 把自定义/opaque 宿主序列化为 `null` 时允许
`targetOrigin='*'`。这一窄化例外只承载公开 start URL；宿主仍执行精确 source、frame
origin、bridge ID 和 URL policy 校验。任何 secret 或结果不得经过该消息。

官方 Scripts runtime 对 TauriTavern 的识别只读取稳定 host ABI，不调用
`__TAURI__` 私有 API。没有 capability 时，Wiki 必须保持当前 popup + Storage Access
路径。

## 6. External attempt HTTP 契约

### 6.1 创建

```text
POST /api/auth/embed/external/attempt
```

- 只接受版本化 JSON `{ returnTo }`；`returnTo` 必须是当前 DaoYuan origin 下的
  `/embed/**` 路径。
- 必须通过现有同源浏览器 attestation、请求体大小、Content-Type 与 Content-Encoding
  检查。
- 返回 `201`、`private, no-store` 与版本化 JSON：

```ts
type ExternalAuthAttempt = {
  attemptId: string;
  pollSecret: string;
  expiresAt: string;
  startUrl: string;
};
```

- `attemptId` 至少 192 bit；`pollSecret` 至少 256 bit。两者由服务端 CSPRNG 生成。
- `startUrl` 只包含公开 `attemptId`，不得包含 `pollSecret`、grant、session token 或
  Discord code/state。

### 6.2 认领并开始 OAuth

现有路由扩展为显式 `mode=external`：

```text
GET /api/auth/discord/start?surface=embed&mode=external&returnTo=...&attemptId=...
```

- external 只允许 `surface=embed`，必须携带 `attemptId`，不得同时携带 popup
  `requestId`。
- start 必须把 `created` attempt 原子转换为 `started`，重复、过期或错误状态均失败
  关闭。
- OAuth state 当前 writer 升级 schema；reader 显式迁移现有 v2/legacy state。external
  state 记录 attempt ID，但不记录 poll secret。

### 6.3 轮询并建立 iframe 会话

```text
POST /api/auth/embed/external/attempt/result
```

- 只接受版本化 JSON `{ attemptId, pollSecret }`，执行与其它 embed 会话写入相同的同源
  浏览器 attestation。
- 合法但尚未完成时返回版本化 `{ status: 'pending' }`。
- Discord 取消或 callback 失败时原子消费并返回
  `{ status: 'cancelled' | 'failed' }`。
- 成功时原子消费、验证加密 session token、设置 embed Cookie，并返回
  `{ status: 'succeeded' }`；响应体不含 session 或 profile。
- 缺失、过期、错误 secret、重复消费与 Redis 故障全部失败关闭。
- 所有响应都是 `private, no-store`，不启用 CORS。

## 7. Redis 状态机

每个 attempt 只使用一个按环境隔离的 key：

```text
daoyuan:auth:<environment>:external-embed-attempt:v1:<attemptId>
```

value 是严格的当前版本 envelope：

```ts
type ExternalEmbedAttemptState =
  | { status: 'created'; secretDigest: string }
  | { status: 'started'; secretDigest: string }
  | {
      status: 'completed';
      secretDigest: string;
      result:
        | { ok: true; sessionToken: string }
        | { ok: false; error: 'cancelled' | 'failed' };
    };
```

- Redis 只保存 `SHA-256(pollSecret)`，不保存原始 secret。
- `sessionToken` 是现有已加密 JWE；value 不保存明文 Discord ID、guild 或 OAuth token。
- TTL 从创建时起最长 5 分钟，状态转换使用 compare-and-set 并保留原 TTL，绝不续期。
- 只允许 `created -> started -> completed -> delete`；callback 只能完成 `started`
  attempt，第一份结果获胜。
- result route 在 Node 中解码当前 envelope，并使用 constant-time 比较验证 secret digest；
  只有验证通过的 completed value 才执行原子 `GETDEL`。返回值再次严格解码后才能写
  Cookie。
- collision、非法/未来 schema、错误状态、CAS 失败或超限 token 均失败关闭。

取消本地 Dialog、iframe 卸载或开始新 attempt 只停止客户端轮询，不新增取消写路由；旧
attempt 自然过期。这样避免为非敏感短期状态增加额外生命周期分支。

## 8. 客户端状态与 UX

- 同一 `AuthProvider` 最多存在一个本地 OAuth attempt；新 attempt 会取消旧轮询。
- external capability 存在时，embed 登录跳过 `requestStorageAccess()`，不显示 Safari
  Storage Access 提示，也不调用 iframe 的 popup helper。
- host open request 发出后显示：
  “已在系统浏览器打开 Discord。完成后返回 TauriTavern，本页面会自动继续。”
- 轮询沿用 0.5 秒起步、最大 2 秒的有界指数退避，并以服务端 `expiresAt` 为绝对截止
  时间；不在页面常驻、跨标签页或无用户 attempt 时轮询。
- `cancelled` 显示“已取消 Discord 登录”；`failed`、服务不可用和超时分别保持可重试
  的内联错误，不自动重新打开浏览器。
- 若 capability 消失、消息被拒绝或创建 attempt 失败，不导航宿主页面；用户可再次明确
  点击。不得静默切换为带尺寸 Tauri popup。
- popup、redirect、BroadcastChannel、Storage Access 与 grant 的现有非 Tauri 路径保持
  原行为。

系统浏览器 callback 使用独立 copy：成功时提示“Discord 已连接，请返回
TauriTavern；当前页面可以关闭”，取消或失败时提示返回原应用重试。external callback
不尝试依赖 opener、BroadcastChannel 或 `window.close()` 完成接力。

## 9. 安全与隐私不变量

- `pollSecret` 只存在于创建响应、原 iframe 内存与 result POST body；不进入 URL、
  postMessage、BroadcastChannel、Web Storage、Analytics 或日志。
- `attemptId` 虽非 secret，仍不得进入业务日志、Analytics 或错误正文；禁止记录完整
  auth URL。
- callback 页面和 result response 都不包含 session token、grant、Discord ID、profile、
  guild 或 OAuth token。
- 所有 HTTP、Redis 与 postMessage 边界先按 `unknown` 解码；writer 只写当前版本，未知
  未来版本失败关闭。
- external flow 复用现有 PKCE、OAuth state Cookie、Discord DTO 校验、session JWE、
  browser attestation 与 embed Cookie writer，不降低任何现有校验。
- 宿主只能请求打开服务端生成且重新验证的 DaoYuan external start URL，不能把 Auth
  bridge 变成通用外链 opener。

## 10. 兼容、迁移与发布顺序

- 新 Wiki + 旧 Scripts：收不到 capability，继续使用现有 popup 路径。
- 旧 Wiki + 新 Scripts：旧 iframe 忽略独立 capability，继续使用现有 popup 路径。
- 普通 Safari/HTTP(S) 宿主：Scripts 不宣告 Tauri capability，行为不变。
- OAuth state reader 必须在部署跨版本期间接受已签发的旧 state；external attempt 是新
  短期数据，不需要历史迁移。
- 先部署 Wiki 路由与 iframe client，再显式发布 applause 与 term-widget 两个 Scripts
  资产；未发布 CDN 资产前不能声称 Tauri 修复已经覆盖用户。
- 本任务不执行 push、Vercel deploy 或 `release:script:*`。外部发布需用户另行授权。

实现完成后，把本文件的稳定契约合并到：

- [`docs/architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md)
- [`docs/architecture/applause-iframe-widget-spec.md`](../architecture/applause-iframe-widget-spec.md)
- [`docs/guides/daoyuan-applause.md`](../guides/daoyuan-applause.md)
- [`docs/guides/tavern-term-widget.md`](../guides/tavern-term-widget.md)
- [`docs/architecture/project-structure.md`](../architecture/project-structure.md)

在实现和验证完成前，这些当前实现文档不得把 external relay 描述为已发布能力。

## 11. 验证矩阵

### 11.1 Contracts 与服务端

- Auth bridge 与 HTTP envelope 的当前版本 round-trip、错误方向、畸形值和未来版本失败
  关闭。
- attempt entropy、创建 collision、一次性 start claim、callback 第一结果获胜、原 TTL
  保持、错误 secret、过期与重复消费。
- Redis provider 覆盖 CAS、`KEEPTTL` 和 `GETDEL`，不只依赖内存 mock。
- external OAuth state 当前 writer、旧 v2/legacy reader、参数互斥、错误 attempt 与重复
  start。
- callback 成功、Discord cancel、exchange failure、attempt 过期和 Redis unavailable。
- result route 的 browser attestation、body 上限、no-store、pending/error/success、真实
  `Set-Cookie` 与后续 `Cookie` 会话读取。

### 11.2 Wiki client

- 无 capability 时保持 popup + Storage Access；普通 iOS Safari 回归不变。
- 有 capability 时不调用 iframe `window.open()` 或 Storage Access，只发送无 secret 的
  host request。
- pending、success、cancel、failure、timeout、dismiss/unmount 与重复点击均停止在正确
  状态；成功后不重放点赞。
- 独立 applause embed 与 term-widget 人物 embed 都使用同一 AuthProvider external flow。

### 11.3 Scripts host

- 只有稳定 TauriTavern host ABI 宣告 capability；普通浏览器不宣告。
- applause 与 term-widget 都校验精确 frame window、app origin、bridge ID 与 start URL。
- spoofed source、错误 origin、错误 bridge、任意 URL、额外参数和错误 mode 全部拒绝。
- 合法请求只调用 `window.open(startUrl, '_blank')`，features 参数必须缺失。
- term-widget 预热只握手，不创建 attempt 或打开浏览器。

### 11.4 浏览器与真实宿主

- 项目 fixture/E2E 模拟 Tauri host ABI，覆盖两个 widget 的完整 create -> open -> poll ->
  session 流程与非 Tauri 回归。
- Playwright WebKit 只能验证浏览器脚本与 HTTP 行为，不能替代 Tauri WKWebView 或真实
  iOS 的系统浏览器 opener/CHIPS 分区验证。
- macOS 需要在安装版 TauriTavern 验证点击不崩溃、系统浏览器打开、返回后 iframe
  登录成功。
- iOS 需要真实设备或用户验证点击能打开系统浏览器、返回后自动完成登录、刷新后同一
  顶层分区仍能恢复会话。
- 如果目标 WKWebView 不支持该顶层分区下的 `Partitioned` Cookie，必须如实报告平台
  限制；不得退化为 JS bearer 或放宽 HttpOnly/session 边界。

## 12. 完成条件

- 本 spec 经用户确认后才开始实现。
- 只包含 DaoYuan-owned 文件；nested TauriTavern repository 保持 clean。
- Wiki、Auth package、Catalog protocol、Scripts 的聚焦测试与 typecheck 通过。
- root 模块边界、lint 和受影响 build 通过；构建产生的无关时间戳噪音不进入变更。
- 当前实现文档更新为真实行为，TODO 标记实施结果；未执行的真实设备验证明确列出。
- 不 push、不部署、不发布 Scripts，除非用户另行明确授权。

## 13. 实施结果（2026-07-21）

已完成：

- `@daoyuan/auth/contracts` 新增严格 schema v1 的 attempt HTTP codec、独立 Auth bridge codec
  与 `ExternalAuthNavigator` 端口；未来版本和附加字段失败关闭。
- Wiki 新增 external attempt service、环境隔离 Redis repository、`created -> started ->
  completed -> delete` Lua CAS、创建/result Route Handlers，以及 OAuth state v3 的 external
  分支；reader 保留 v2 与 legacy 迁移。
- callback 的 external 成功、取消和失败只写短期 relay，并返回无脚本静态页面；result 成功
  原子消费 JWE，在原顶层分区写现有 HttpOnly `Partitioned` embed Cookie，响应不返回 token。
- `AuthProvider` 只在验证过的父 capability 存在时启用 external flow；它跳过 Storage Access
  和 iframe popup，绝对截止时间会中止挂起 fetch，关闭 Dialog、卸载和新 attempt 会停止
  旧轮询，失败不会降级为 Tauri WebView popup。
- Scripts 的 applause surface 与 term-widget `dao-modal-frame` 共用一个 host adapter。adapter
  只识别稳定 TauriTavern ABI，严格验证 frame window、origin、bridge ID 与服务端 start URL，
  合法请求只执行两参数 `window.open(startUrl, '_blank')`；隐藏预热只做 capability 握手。
- 当前实现文档与两份接入指南已同步；Workshop 未修改，nested TauriTavern repository 保持
  clean。

本地验证：

- `pnpm check` 的实现基线 31/31 Turbo tasks 通过；最终回归中的 Wiki 1,182 tests、Scripts
  299 tests、Auth 16 tests、Architecture 106 tests 与 2,275 个 production sources 模块边界
  均通过。最终全量重跑仅有未修改的 Workshop PGlite `beforeEach` 在并行负载下超过 10 秒；
  该文件隔离重跑 21/21 tests 通过。
- external 聚焦回归：Wiki 64 tests、Scripts 82 tests；其中
  `AuthClientComposition` 27 tests 覆盖 external 成功、失败、取消、关闭与绝对截止。
- `pnpm --filter @daoyuan/wiki build`、`pnpm --filter @daoyuan/scripts build` 与
  `pnpm --filter @daoyuan/scripts build:script` 通过。
- Chromium mobile Playwright 使用真实 applause bundle、term-widget runtime、
  `/embed/applause` 与人物 embed，模拟 Tauri ABI 分别完成 create -> host open -> poll ->
  session UI 接力；顶层 opener 只有 URL 与 `_blank` 两个参数，term-widget 读取真实
  Development 周榜后仍走同一 AuthProvider external flow。

尚未执行：

- 真实 Upstash provider test 会写入外部 Redis，本次未获得外部写入授权；测试已加入现有
  `test:redis:provider` runner，待明确授权后执行。
- Playwright WebKit、安装版 macOS TauriTavern、真实 iOS 设备和目标 WKWebView CHIPS 分区
  行为尚未验收。Chromium fixture 不能替代这些平台验证。
- 未 push、未部署 Wiki、未运行 `release:script:*`，也未发布 applause/term-widget CDN
  资产；生产用户尚未获得本修复。
