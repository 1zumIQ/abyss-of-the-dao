---
feature: workshop-tavern-tauri-origin-admission
status: delivered
updated: 2026-08-30
branch: preview-cf
commits: a6070e9cd8165ed37100229879d10138c52fd0cf..6007da6e6682b6733664b9428e5e1e8e12c06ac5
---

# Workshop Tavern Tauri Origin Admission

## Report

**What was built** — Workshop Tavern iframe bridge 现在接纳来自当前 `window.parent` 的任意非空
browser-serialized origin，并继续在首个合法 offer 后固定 origin、复用既有 MessagePort 与 session
identity。Android Tauri 的 HTTP/HTTPS 映射、macOS `tauri://localhost` 和 opaque `null` 因而走同一
握手路径；只有已固定为 `null` 的 modal dismissal 使用 `targetOrigin='*'`。没有增加平台枚举、
allowlist、capability、协议字段、兼容层、第二状态机或通用 bridge 框架，生产实现反而删除了原有
HTTP(S) URL 分类 helper。既有已发布 HTTP(S) parent 的精确 target、Envelope v1 消息形状、source
discriminant、握手顺序与 session identity 均保持不变。

**Verification** — 修复前定向回归按预期为 1 passed / 3 failed；最终 bridge 文件 33/33 tests
通过，覆盖 Android HTTP/HTTPS、macOS custom scheme、opaque origin、空 origin、错误 source、
固定后 mismatch 与 dismissal target。两次 pre-commit 受影响套件均为 28/28 tasks 通过，最终
Workshop 为 524 files / 4080 tests，并包含 typecheck、lint、workflow、Cloudflare Worker 与
module-boundary 校验。`pnpm build:cloudflare` 为 5/5 build tasks 通过，覆盖 Workshop 与 Scripts。
独立 reviewer 对 `a6070e9c..6007da6e` 未发现可操作问题，并明确确认每个新增分支和测试边界必要、
没有同等可靠且更简单的方案。

**Journey log**

- Android 正常而 macOS 超时最终定位为同一 Tauri logical URL 的平台 origin 映射差异，而不是
  Controller、五秒 deadline、CSP 或 TauriTavern 2.1.1 版本本身。
- 用户明确接受 opaque `null` 较弱的来源区分能力，设计因此收敛为非空 browser serialization、
  当前 parent WindowProxy 与既有 session identity，不伪造额外“安全”能力。
- failing-first 测试证明 macOS custom 与 opaque offer 原先在 handshake 前被过滤；生产修复只删除
  HTTP(S) parser、对称更新两个 browser event 入口并增加一个 `null -> '*'` dismissal 转换。
- Workshop 已经发布后重新按历史兼容审计：新 frame 可继续连接既有 Scripts host，旧 HTTP(S)
  parent 的接纳和回传行为不变，共享 Tavern v1 codec 没有任何字段或版本变化。
- 本地实现与构建不代表已安装 macOS TauriTavern 已生效；真实宿主验收仍需另行授权发布 Preview
  Scripts/Workshop 后执行，本次没有 deploy、release 或 push。

## [S1] Problem

Tauri 对同一个应用资源 URL 采用平台相关的 WebView origin：Android/Windows 会把默认
custom protocol 映射为 `http(s)://tauri.localhost`，而 macOS WKWebView 保留
`tauri://localhost`。Workshop Tavern iframe 目前只接纳规范 HTTP(S) parent origin，因此 Android
能够进入 MessageChannel handshake，macOS 的同一 host offer 却在消息解码前被静默忽略，最终由
Scripts host 的五秒 connection deadline 投影为 `connection-timeout`。

当前 macOS TauriTavern 2.1.1 的顶层页面已确认是 `tauri://localhost/`；现有 Workshop 测试只覆盖
普通 HTTP(S) parent，并把 opaque `null` 明确视为不可信消息，没有覆盖 custom 或 opaque WebView
origin。

## [S2] Design

### [S2.1] Supported parent-origin contract

- Workshop Tavern bridge 信任浏览器产生的 `MessageEvent.origin` 序列化，不再把父窗口限定为 HTTP(S)：
  消息必须来自当前 `window.parent`，且 `event.origin` 必须非空。HTTP(S)、custom scheme 与规范的
  opaque 序列化 `null` 都进入同一套 offer 解码和会话校验。
- 该契约不维护 platform、scheme、host、UA、设备或 TauriTavern 版本 allowlist，也不解析本来已经由
  user agent 序列化的 origin。Android `http(s)://tauri.localhost`、macOS `tauri://localhost` 和
  WebKit 可能产生的 `null` 因而使用同一实现。
- 空 origin 继续拒绝。`null` 无法用字符串区分两个 opaque document，这是用户明确接受的安全取舍；
  bridge 仍只与当前 parent WindowProxy 建连，并以现有 transferred port 与 session identity 承载业务。

### [S2.2] Published v1 compatibility and existing session security remain authoritative

- 已发布的 Workshop 与 Scripts 可独立部署。本次只扩大新 Workshop frame 的 parent-origin
  admission；既有 Scripts host 发送的 HTTP(S) offer、精确 dismissal target、Envelope v1 codec、
  source discriminant、message shape 与握手顺序均不改变。新 frame 与旧 host 继续互通，旧
  HTTP(S) parent 行为保持原样。
- Origin admission 仍同时要求 `event.source === window.parent`。第一个成功解码的 published v1
  `ready` / `terminal-ready` offer 固定 `parentOrigin`；活动连接中来自不同 origin 的后续 parent
  消息继续关闭附带 port 并失败关闭。
- `actionId`、`channelId`、`sessionNonce`、单一 transferred MessagePort、handshake 顺序、controller
  ready、modal control 与业务动作的现有身份和状态机校验不变。
- 非 opaque parent 的 frame-to-parent window message 继续使用固定的精确 `parentOrigin`。固定值为
  `null` 时使用 `targetOrigin='*'`，因为浏览器不能把 opaque origin 作为精确 target；该 window
  message 只承载现有 modal dismissal 控制 Envelope，不携带角色正文、安装数据、凭据或业务结果。

### [S2.3] Ownership and complexity boundary

- 修复只属于 Workshop iframe client 的 parent-origin admission；Scripts host 已用精确 Workshop HTTPS
  origin 定向发送 offer，不修改其 registration、retry、deadline 或 Controller 行为。
- 保留已发布 Tavern Envelope v1 和所有 producer/consumer；本次没有 wire shape 变化，因此不升级
  schema，也不需要 migration、历史 reader、双写、host kind/capability、第二 token 或第二状态机。
  这是对 browser origin admission 的兼容性扩展，不是 pre-launch contract rebaseline。
- 直接以非空 serialized origin 与一个 `null -> '*'` target 转换表达契约。不抽取通用
  bridge/origin service，不建立 origin 集合、注册表、宿主声明或跨 package abstraction。

### [S2.4] Regression and verification boundary

- Workshop bridge 回归必须从可观察行为证明：已发布的普通 HTTPS 行为保持不变，Android Tauri
  HTTP(S) 映射、macOS
  `tauri://localhost` 与 `null` 都能完成同一 handshake；空 origin 和错误 parent source 仍不能接管
  port。
- 保留或补足首次 origin 固定后的 mismatch 失败关闭断言；同时证明 `null` session 的 dismissal 只对
  已固定的 parent WindowProxy 使用 `'*'`，其它 origin 仍使用精确 target。
- 验证覆盖定向 bridge 测试、Workshop typecheck/lint、模块边界与跨 Workshop/Scripts browser graph 的
  Cloudflare build。真实 macOS 安装包只有在 Preview Scripts/Workshop 另行发布后才能验收，不以本地
  构建冒充线上修复。

## [S3] Out of Scope

- 不修改 TauriTavern、Tauri/Wry 配置、Android WebView、macOS WKWebView 或 SillyTavern。
- 不增加 Tauri host capability、origin allowlist 或认证协议，不统一 External Auth 与 Tavern bridge，
  也不改变登录流程。
- 不改变五秒 connection deadline、错误码、UI 文案、iframe URL、CSP 或跨 realm payload。
- 不部署、不发布 Scripts/Workshop、不修改角色卡、应用数据或任何远端状态，不 push。

## Tasks

- [x] T1: 建立 WebView parent-origin 回归 — acceptance: 测试在修复前因 custom/opaque offer 无法完成 handshake 而失败，并明确证明 HTTPS、Android HTTP(S)、macOS `tauri://localhost` 与 `null` 均可连接，空 origin、错误 source 和固定后的 origin mismatch 继续失败关闭 (covers: S2.1, S2.2, S2.4)
- [x] T2: 收敛 Workshop bridge origin policy — acceptance: bridge 只依赖非空 browser-serialized origin、精确 parent source 与现有 session identity；已发布 Envelope v1 与旧 HTTP(S) host 行为保持不变，opaque dismissal 使用 `'*'`，其它 dismissal 使用固定的精确 origin，且不新增协议、宿主声明或通用框架 (covers: S2.1, S2.2, S2.3; depends: T1)
- [x] T3: 完成跨边界验证与复杂度审查 — acceptance: 定向测试、Workshop typecheck/lint、模块边界和 Cloudflare build 通过；独立 reviewer 分别确认规格符合性、正确性、代码库一致性，以及新增复杂度必要且不存在更简单的同等安全方案 (covers: S2.3, S2.4; depends: T2)
