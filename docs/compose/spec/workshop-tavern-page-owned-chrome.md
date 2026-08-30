---
feature: workshop-tavern-page-owned-chrome
status: delivered
updated: 2026-08-16
branch: preview-cf
commits: 703e9fee2c1d6a1f48295b11983c0a775a416786..4e597949884890554b88d116ba7db3b09733caa1
---

# Workshop Tavern 页面接管 Chrome 与 Envelope v1 重置

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

Tavern 成功会话的常驻 chrome 已由 Workshop 页面接管：desktop navbar 与 mobile top bar
复用同一个 route-independent 会话控件，独立 Workshop 页面不加载 Tavern 控件；Scripts
host 只在握手前或页面不可用时显示紧凑恢复卡，正常态继续拥有 dialog、iframe、焦点和最终
关闭裁决，但不再重复产品标题、连接状态或导航。

iframe/controller 的 session-scoped Envelope 已原子重置为单一新 v1，旧 v1-v4、flat 输入、
future version 和缺少 `pageOwnedChrome` capability 的消息全部失败关闭。关闭权限继续绑定
精确 origin、window、attempt、channel 与 session；ready iframe 内 Escape 与页面按钮复用
同一个受信 dismiss 请求。首个真实写入建立 host-level mutation latch，并跨角色 invalidation、
messageerror、业务 port 失效和 Controller hot reload 保持；reload、close、uninstall 与新会话替换
在匹配 action 终态前全部失败关闭，热重载 bridge 也延迟到旧 action 结算后才接管。

### Verification

- `pnpm --filter @daoyuan/scripts exec vitest run --config vitest.config.ts src/modules/workshop/tavern/runtime/host.test.ts`
  — PASS，12/12。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/local-preview/client/tavern-bridge.test.ts`
  — PASS，14/14。
- `pnpm check` — PASS，43/43 tasks；包括 Workshop unit 459 files / 3527 tests、workflow
  8/8、Workers 12/12，Scripts 44 files / 395 tests，以及 Wiki 1560 passed / 34 skipped。
- `pnpm validate:module-boundaries` — PASS，3361 production sources。
- `pnpm build:cloudflare` — PASS，5/5 tasks。
- `pnpm build:vercel` — PASS，5/5 tasks。
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 WORKSHOP_E2E_ORIGIN=http://127.0.0.1:3001 SCRIPTS_E2E_ORIGIN=http://127.0.0.1:3002 pnpm exec playwright test e2e/cross-zone/workshop-tavern.spec.ts`
  — PASS，3/3；覆盖 ready iframe Escape、页面关闭、reload、角色切换与 uninstall。
- 提交钩子 — PASS；在审查头再次完成 affected typecheck、lint、test 与 module boundaries。
- 独立最终审查 `703e9fee2c1d6a1f48295b11983c0a775a416786..4e597949884890554b88d116ba7db3b09733caa1`
  — PASS；spec compliance、correctness、codebase consistency 均通过，无阻断或可操作 finding。

### Journey log

1. 先把正常态 chrome 收敛到 Workshop 既有 desktop/mobile shell，并把跨 realm contract
   原子重置为直接的新 v1 最终态，没有保留 pre-launch 历史 reader 或 adapter。
2. 初次独立审查发现 unrelated cancel/failure 可提前解锁，且跨区 fixture 仍生产旧协议；修复为
   matching action 才能释放，并让真实浏览器 harness 走页面自有关闭控件。
3. 第二次审查继续发现 recovery/transport/hot-reload 可绕过 session 内锁，以及 ready iframe
   Escape 不会冒泡到 parent；因此把 latch 提升为 host 级单一不变量、延迟新 bridge 激活，并让
   iframe Escape 复用现有 dismiss envelope。
4. 首次本地跨区 E2E 暴露 Scripts 测试资产仍编译了默认 Workshop 3000 origin；以明确的 3001
   origin 重建 test assets 后，固定 3000/3001/3002 三 zone 用例 3/3 通过。
5. 最终独立审查对完整实现区间重新核对协议、host/controller/bridge、UI 与测试，未发现新的
   阻断或可操作问题。

剩余证据边界：本地 Playwright 使用 JS-Slash-Runner fixture 和 Pixel 5 mobile viewport；尚未在
真实第三方 SillyTavern 安装、正式 CDN 资产、已部署 Preview/Production 或桌面视觉矩阵中验收，
也未在浏览器里对真实写入同时注入 messageerror/hot reload。依照本规格范围，本次没有发布
Scripts CDN、部署、push 或生产写入。

## [S1] Problem

Tavern host modal 当前在 Workshop iframe 之外常驻一条包含
`DaoYuan Workshop`、连接状态、重新加载和关闭动作的 header；Workshop 页面自身又有
桌面 navbar、连接状态 badge 和移动端 shell top bar。成功连接后，两层 chrome 同时占据
垂直空间并重复表达产品标题和连接状态，移动端尤为明显。

关闭能力当前只属于 host。若直接删除 host header，Workshop 页面没有经过可信
frame/controller 边界请求关闭 modal 的能力，也无法同步既有“首个 Tavern 写入开始后暂禁
关闭”的安全状态；连接失败、角色会话失效或脚本热重载时，iframe 还可能已经无法提供任何
恢复操作。

当前跨 realm 协议还保留 Envelope v1-v4 schema、历史 reader、migration 和兼容类型。Workshop
尚未上线，本次又会同时改变 `apps/workshop` 页面、`apps/scripts` host 与二者共享的
`@daoyuan/catalog` codec；继续把旧 session 消息带入新页面 chrome 契约，只会承担没有真实
用户价值的历史状态机与测试成本。

## [S2] Design

### 正常态由 Workshop 页面拥有 chrome

- host modal 继续拥有遮罩、dialog、iframe 生命周期、Escape/backdrop 和焦点恢复，但不在
  成功页面上方渲染常驻 header 或重复标题。dialog 使用固定无障碍名称，不依赖可见的重复
  标题。
- host 在 handshake-confirmed 前保持 iframe 不可见且不可聚焦，只显示紧凑的加载卡与关闭
  动作；只有匹配 attempt 的 handshake 和 Controller `ready` 闭环后才揭示 iframe，并隐藏
  全部 host chrome。
- Workshop 继续使用既有 `useWorkshopEmbedMode` 与 document-lifetime bridge lease 判定
  Tavern surface；独立顶层页面不加载 Tavern 控件、不显示连接状态，也不改变既有导航。
- 一个 route-independent subscriber 读取同一 bridge 状态，并把同一会话控件投影到两个
  现有页面外壳：桌面 navbar 显示文字连接 badge 与关闭按钮；移动 shell top bar 显示带
  可见状态标记的紧凑关闭按钮。两处共享状态文案、禁用语义和关闭行为，不复制环境判断或
  bridge 生命周期。
- 为让单一 subscriber 复用现有 `MobileShellTopBarActions` portal，Workshop desktop header
  与 main content 统一放在同一个 `WorkshopMobileShell` provider 下；桌面和移动端的现有
  可见布局、页面标题、tab、menu、search 与 page-owned leading actions 保持不变。

### 跨 realm Envelope 原子重置为新 v1

- 按 Workshop pre-launch versioning，把 Tavern iframe/controller 的 session-scoped
  `postMessage` Envelope 完整 rebaseline 为一个新的 v1 最终态。producer 与 consumer 在同一
  仓库变更中原子切换；writer 只写新 v1，reader 只接受新 v1，不保留旧 v1-v4 schema、
  migration、旧状态机或兼容类型导出。
- 根治理规则同步增加一个严格例外：尚未上线且完全由 Workshop Tavern 拥有的 session-scoped
  跨 realm 契约，可以由 `apps/workshop` 与 `apps/scripts` 连同共享 codec 一起重置。该例外不
  扩张到 Wiki、已上线产品、公开/持久化契约、Tavern ownership/ledger durable Envelope，或
  其他跨 delivery-unit API 与消息。
- 新 v1 的 host `ready` 与 frame `handshake` 都必须声明
  `pageOwnedChrome: true` capability。这个行为能力同时充当原子切换的 fail-closed 标记：新
  v1 同时使用新的 Tavern-specific source discriminant，使每一类旧 v1-v4 消息都无法混入；
  旧 reader 也不能把新 v1 误认成旧 v1。双方不会协商、猜测或降级到旧 host header 契约。
- 当前 v1 仍使用标准 `{ schemaVersion, data }`、共享 Zod codec 和既有
  `actionId + channelId + sessionNonce` attempt identity，从 `unknown` 严格解码。flat 输入、旧
  Envelope、未知未来版本、缺少 capability 或身份不匹配均立即失败关闭，不新增独立
  `protocolVersion`。

### 关闭与不可关闭状态沿用 Tavern 生命周期

- 新 v1 增加两个窄生命周期消息：frame 的 modal dismiss 请求，以及 host 的 modal
  dismissibility 状态；capture、prepare、apply、snapshot 和业务 failure 的语义不变。
- 生命周期消息通过已验证 parent/frame window 通道传递：双方必须同时核对精确 HTTP(S)
  origin、当前 `contentWindow`/parent、active attempt、channel 和 session。业务 capture、
  prepare、apply 与 transferable bytes 仍只走现有 `MessagePort`，不扩张 iframe 的 Tavern
  capability。
- Workshop 只在可信连接已建立后保留 modal control identity；页面关闭按钮发送 dismiss
  请求，host 才是最终执行者。host 在 `dismissible: false` 时拒绝请求，且 Escape、backdrop
  同步不可用；Workshop document 还把 ready iframe 内未被消费的 Escape 复用为同一可信
  dismiss 请求，host 仍是唯一裁决者。页面控件同步显示禁用态和可访问说明，不把“关闭”
  表达成取消或后台继续 apply。
- 首个 `mutating` 状态在 host 建立绑定 active session 与 action identity 的单一 mutation latch。
  latch 属于 host，而不属于可替换的 iframe、port 或 bootstrap generation；只有同一 session、
  同一 action 的 `result`/`failure` 终态可以释放，其他 action 的 failure、cancel、timeout 或
  modal 状态都不能解锁。
- latch 存续期间 close、Escape、backdrop、reload、重新 open 与 uninstall 都失败关闭；角色
  invalidation、port/messageerror 或 Controller hot reload 只会隔离页面并进入无可用动作的 host
  恢复态。host 保留原 Controller 以观察正在进行的本地写入和核验；hot reload 的新 bridge
  延迟到原 action 终态后接管。若业务 transport 已断，Controller 的本地终态仍能结算 latch，
  但不会把旧业务 capability 复活到页面。
- bridge 业务通道失效但 iframe 仍可见时，modal control identity 与最新 dismissibility 可以
  保留到 document/pagehide，用于安全关闭；它不能复活 capture/apply capability、pending
  action、snapshot 或 preview。

### Host 只在页面不可用时恢复

- 用户确认采用“仅故障时回退”：连接 deadline、iframe error、协议失败、角色会话失效和
  Controller 热重载都会移除或隔离不可继续使用的 iframe，并显示 host 自有的不透明恢复卡。
- 恢复卡只承担安全状态、重新加载/加载当前角色和关闭；它不重复页面导航、产品说明或正常
  连接 badge。没有 mutation latch 时，重新加载创建全新 iframe、attempt、MessageChannel 和
  Controller session；latch 存续时恢复动作保持禁用，直到匹配终态完成，再允许显式新建会话。
- 正常关闭继续销毁 iframe、ports、Controller、角色订阅与 session-scoped 资源，并把焦点
  恢复到打开 Workshop 的按钮。host 外部卸载、页面卸载与崩溃行为保持既有约束。

### 验证边界

- 协议测试证明新 v1 全部消息与生命周期消息往返；旧 v1-v4 fixture、flat 输入、缺少
  `pageOwnedChrome` capability 和 future-version 全部失败关闭，且 codec 中不存在历史
  schema/migration 路径。
- host 测试观察：ready 前只显示 host 加载卡；ready 后页面 iframe 可见且 host chrome 隐藏；
  页面 dismiss 能关闭并恢复 opener 焦点；不可关闭阶段拒绝页面、Escape、backdrop、reload、
  uninstall 与热重载替换；角色 invalidation、messageerror 与热重载均保持原 action latch，匹配
  终态后才开放恢复动作。
- Workshop bridge/UI 测试观察：只有 embed surface 激活一次共享 lease；桌面 navbar 与移动
  top bar 都展示同一连接状态和关闭语义；dismissibility 驱动禁用态；独立页面无 Tavern
  控件；既有 page-owned mobile actions 仍可用；ready iframe 内 Escape 发送同一个可信 dismiss，
  locked 状态不发送。

## [S3] Out of Scope

- 不改变 `/workshop/configurations?tavernSurface=1`、Workshop/Wiki URL、认证、Cookie、RBAC、
  Registry、snapshot、preview、resolver、prepare/apply 或 Tavern mutation 语义。
- 不把页面导航、重新加载 Controller、角色切换恢复或业务错误处理迁入共享 mobile shell；
  host 故障卡继续拥有这些 modal-lifecycle 恢复动作。
- 不创建 Tavern 专用精简站点，不隐藏非 admin Workshop 功能，不改变 admin 新顶层打开契约。
- 不修改 Tavern ownership relation、ledger、Registry 或其它 durable Envelope 的历史读取与
  演进规则；本次 rebaseline 只覆盖 iframe/controller session-scoped 跨 realm 消息。
- 不发布 Scripts CDN 资产、不部署 Workshop、不 push。旧 Controller/页面与新 v1 明确不兼容；
  真正发布时必须让 Workshop 页面和 Scripts latest controller 完成同一切换，混合版本只允许
  失败关闭到 host 恢复卡，不提供临时 adapter 或双写。
- 不以 viewport/device/UA 分支替代现有响应式 shell，也不新增通用 event bus、modal framework
  或第二套设计系统。

## Tasks

- [x] T1: 重置 Tavern 跨 realm contract 与 bridge state — acceptance: 治理规则仅为 Workshop
  Tavern session 消息收窄例外；共享 codec 只有新 v1 schema/writer/reader，无历史 migration；
  ready/handshake 强制 `pageOwnedChrome` capability，旧 v1-v4 与 future Envelope 失败关闭；可信
  连接保留 control identity，页面按钮与 ready iframe Escape 复用同一 dismiss，host
  dismissibility 使用既有 attempt identity，业务通道失效不会复活任何业务 capability
  (covers: S2)
- [x] T2: 将 Scripts host 收敛为 frame-or-fallback 单一表面 — acceptance: ready 前 iframe
  隔离且 host 加载卡可关闭，ready 后只显示 Workshop 页面；页面 dismiss、Escape 与 backdrop
  共同服从 dismissibility；mutation latch 只由匹配 action 终态释放，且跨 invalidation、
  messageerror 与热重载保持；无 latch 的失败恢复可重试/关闭，有 latch 的恢复动作先禁用并在
  结算后开放 (covers: S2; depends: T1)
- [x] T3: 让 Workshop desktop navbar 与 mobile top bar 接管会话控件 — acceptance: embed 页面
  只激活一个 route-independent subscriber，桌面显示文字状态与关闭，移动显示状态标记与
  关闭；独立页面无控件，页面 title/menu/search/leading actions 与导航行为不回归
  (covers: S2; depends: T1)
- [x] T4: 同步架构登记并完成跨交付单元回归 — acceptance: Schema/Tavern 事实文档登记新 v1、
  无历史 reader 与 page-owned chrome，协议、host、bridge、shell 的可观察测试和相关 workspace
  检查全部有新鲜结果 (covers: S2; depends: T1, T2, T3)
