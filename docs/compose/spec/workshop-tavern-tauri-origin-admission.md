---
feature: workshop-tavern-tauri-origin-admission
status: in-progress
updated: 2026-08-30
branch: preview-cf
commits:
---

# Workshop Tavern Tauri Origin Admission

## Report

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

### [S2.2] Existing session security remains authoritative

- Origin admission 仍同时要求 `event.source === window.parent`。第一个成功解码的 current-only v1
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
- 保留现有 Tavern Envelope v1 和所有 producer/consumer；不升级 schema、不增加 host kind/capability、
  compatibility reader、双路径、第二 token 或第二状态机。
- 直接以非空 serialized origin 与一个 `null -> '*'` target 转换表达契约。不抽取通用
  bridge/origin service，不建立 origin 集合、注册表、宿主声明或跨 package abstraction。

### [S2.4] Regression and verification boundary

- Workshop bridge 回归必须从可观察行为证明：普通 HTTPS、Android Tauri HTTP(S) 映射、macOS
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

- [ ] T1: 建立 WebView parent-origin 回归 — acceptance: 测试在修复前因 custom/opaque offer 无法完成 handshake 而失败，并明确证明 HTTPS、Android HTTP(S)、macOS `tauri://localhost` 与 `null` 均可连接，空 origin、错误 source 和固定后的 origin mismatch 继续失败关闭 (covers: S2.1, S2.2, S2.4)
- [ ] T2: 收敛 Workshop bridge origin policy — acceptance: bridge 只依赖非空 browser-serialized origin、精确 parent source 与现有 session identity；opaque dismissal 使用 `'*'`，其它 dismissal 使用固定的精确 origin，且不新增协议、宿主声明或通用框架 (covers: S2.1, S2.2, S2.3; depends: T1)
- [ ] T3: 完成跨边界验证与复杂度审查 — acceptance: 定向测试、Workshop typecheck/lint、模块边界和 Cloudflare build 通过；独立 reviewer 分别确认规格符合性、正确性、代码库一致性，以及新增复杂度必要且不存在更简单的同等安全方案 (covers: S2.3, S2.4; depends: T2)
