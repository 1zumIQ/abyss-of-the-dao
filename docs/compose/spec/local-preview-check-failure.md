---
feature: local-preview-check-failure
status: delivered
updated: 2026-08-13
branch: dev-cf
commits: d31bf745dcb317d45318ba9042f61a879e8dbfcb..46ff3a30fb18076fc40508f2b62e1552bb00b9f0
---

# 本地预览检查失败修复

## Report

**What was built** — Preview Worker 的创建现在由平台 provider adapter 拥有：
Cloudflare 使用 Vite Worker 入口产出同源根路径，Vercel 保留 Next 可静态分析的
Worker asset 入口；Cloudflare artifact gate 从 Provider 可达 chunk 验证 Worker
引用、实际 asset 与同源 HTTP(S) 契约，并拒绝 `file:`、`blob:`、跨源、带
`file://` base 的 `new URL` 以及缺失 asset。Preview bootstrap 将 session module、
session create、Worker construction、Registry load 与 Worker bootstrap 分成五个固定
stage；UI 继续使用既有用户文案，但只暴露固定 `code + stage + retryable`，不传播
原始异常、URL 或内容数据。

Tavern 连接已收敛为 attempt-scoped 状态机：iframe `load` 只进入 offer，host 以新的
`actionId + channelId + sessionNonce + MessageChannel + Controller` 有界重试，只有同一
attempt 的 handshake 与 Controller ready 闭环完成后才显示“已连接”；deadline、
`messageerror`、未来协议、reload 与异步 Controller 失败都确定清理 iframe、ports、
Controller 和订阅。Workshop embed document 提前安装唯一 bridge lease，ready 前不开放
业务 action。协议 writer 固定 v4、reader 显式接受并迁移 v1-v4；重复 bootstrap 只更新
bridge/generation，已加载 Controller 的 release identity 与 trust root 保持不可变。

真实产物门禁会 fresh build `apps/workshop/dist`，用本地 Wrangler 启动生成的 Worker，
以同一进程链生成的签名 Registry fixture 驱动浏览器完成 bootstrap；测试观察到同源
`http:` Preview Worker、分析进入“请选择角色卡”、无 alert 与 console/page error。
Tavern 时序测试覆盖 listener 早于/晚于首个 offer、丢失 offer 重试、ACK 前不宣告连接、
deadline 失败和资源释放。未部署、未发布脚本、未 push。

**Verification** —

- `pnpm check` — PASS，43/43 tasks。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` — PASS，各 5/5 tasks；fresh
  Cloudflare chunk 为直接同源 Worker path，Vercel 生成静态 media Worker asset。
- `pnpm --filter @daoyuan/workshop test:e2e:cloudflare-preview` — PASS，1/1，实际运行
  fresh `apps/workshop/dist`。
- Preview bootstrap、Tavern host/bridge 与 v1-v4 codec 定向测试、三个相关 workspace
  typecheck/lint、`git diff --check` — PASS；Scripts 全量 44 files / 390 tests PASS。
- 两次实现提交的 pre-commit affected gate — PASS，各 42/42 tasks，并通过 3,315 个
  production sources 的 module-boundary 校验。
- Vercel public-production 的 `desktop-config` 隔离端口验证 — PASS。完整既有
  public-production 套件为 3 passed / 5 skipped / 2 failed；两项失败均是本 diff 未触及的
  移动端“收起”按钮既有 touch target（28 < 44），因此未在本任务扩张 UI 范围。
- 独立审查先发现重复 bootstrap 会把旧 Controller 冒充为新 release；修正并回归后，
  对固定范围
  `d31bf745dcb317d45318ba9042f61a879e8dbfcb..46ff3a30fb18076fc40508f2b62e1552bb00b9f0`
  最终判定
  `REVIEW VERDICT: PASS`。

**Journey log**

1. Tavern 并非 Preview 检查失败的根因；Cloudflare 产物实际把 Worker 解析成
   `file:///workshop-static/...`，浏览器在 Worker 构造阶段同步抛 `SecurityError`。
2. 该同步异常在 Registry 请求前发生，又被 UI 统一归一化为 `check-incomplete`，所以
   页面与控制台都缺少可定位阶段；固定安全 stage 同时解决了可诊断性与隐私边界。
3. Tavern 的 iframe `load` 只能证明文档加载，不能证明 child listener 或 Controller
   已就绪；ACK、fresh-attempt retry 与总 deadline 必须由同一状态机拥有。
4. 独立审查证明 bootstrap 热更新不等于 Controller bundle 热替换；保留实际已加载
   release identity 才能让跨独立发布的兼容检查失败关闭，而不是静默伪装成功。
5. 真实 dist E2E 同时锁住 bundler 产物、Wrangler runtime、签名 Registry 与浏览器
   Worker 行为，避免只凭源码或 mock 再次错误推断生产 URL。

## [S1] Problem

本地配置预览页面在 dev（127.0.0.1:3001）与 preview 均稳定失败，alert 显示"检查没有完成，部分内容加载失败，请重试"。三个相互独立的根因叠加：

1. **Registry 条件请求依赖浏览器 HTTP 缓存**：`snapshot-client` 在存在 LKG 时对 `current.json` 发送调用方 `If-None-Match` + `cache: 'no-cache'`。服务端对匹配 ETag 返回 304，其 body 只能由浏览器 HTTP 缓存补全；WebKit 与部分 Chromium 在该场景直接拒绝 fetch（console "Fetch failed loading"），导致 Registry 会话加载失败。该协议正确性依赖浏览器缓存状态，跨引擎不可移植。
2. **dev 下 Worker 构造跨源**：`create-workshop-preview-session.ts` 被动态 import，vinext dev 在动态 chunk 中把 `import.meta.url` 解析为 `file://` 路径，`new Worker(new URL('../../worker/…', import.meta.url))` 因此跨源抛错，`start()` 在创建 Worker 前失败。
3. **dev 下 Worker 缺少 trust root**：`getWorkshopRegistryBuildTrustRoot()` 读取 `process.env.NEXT_PUBLIC_…`，主线程由 Next 客户端 shim 提供，Worker 脚本没有该 shim，Worker 侧 Registry 验签失败（`REGISTRY_INVALID`）。

此前交付只修复了 dev 的 Worker URL，并假设生产 bundler 会把
`new URL(worker, import.meta.url)` 完整改写成可加载资源。Cloudflare/Vinext
实际产物却把资源 pathname 与 `file:///ROOT/...` base 组合为 `file://` Worker；
普通 Preview 与 Tavern embed 均在 Worker 构造阶段同步失败。该异常又被 Preview
统一映射为 `check-incomplete`，浏览器控制台没有可诊断信号。

Tavern 连接另有独立架构缺陷：宿主把 iframe `load` 当作连接成功，只发送一次
offer；Workshop hydration 后才安装 listener。offer 先到时永久丢失，连接没有 ACK、
重试或 deadline，外层可显示“已连接”而 iframe 永久停在“连接中”。

## [S2] Design

- **Registry 快照无条件拉取 + 内容寻址复用**：`fetchCurrentSnapshot` 不再发送 `If-None-Match`，始终无条件 `GET`（`cache: 'no-cache'`）；验签后若 `descriptorSha256` 与 LKG 指针一致，直接复用已验证快照并跳过 Index 二次请求。LKG 指针 schema 移除冗余 `currentEtag`（zod 剥离未知字段，旧缓存读取自动兼容）。服务端 ETag/304 与 CDN 缓存策略保持不变。
- **Worker 工厂由静态 Provider 提供**：保留
  `createBrowserWorkshopPreviewSession` 的 Worker 工厂参数注入，但工厂实现改由
  platform provider 静态选择；不再在共享 Provider 内用 `NODE_ENV` 分支拼接不同 URL。
- **trust root 共享计算 + transform 内联**：`readRegistryBuildTrustRoot()` 提取到 `registry-build-trust-root.mjs`，next.config 与 vite.config 共用。Vite transform 插件把两个 `process.env.NEXT_PUBLIC_…` 表达式替换为构建期字面量，主线程与 Worker 脚本一致生效；Next 生产构建通过 `compiler.define` 注入同一值。
- **部署产物拥有 Worker URL 契约**：Worker factory 不再把运行时正确性委托给
  `import.meta.url` 的跨 bundler 假设。Cloudflare 与 Vercel 各自通过显式 provider
  adapter 生成其 bundler 支持的 Worker 入口，公共 factory 只接受可构造 Worker 的
  窄端口。Cloudflare 构建完成后，deployment artifact gate 必须确认目标 chunk 与
  Worker asset 同属 `dist/client`，且浏览器实际构造出的 URL 使用当前页面同源
  `http:`/`https:`；`file:`、`blob:`、跨源 URL 或缺失 asset 均失败关闭。
- **Preview bootstrap 使用隐私安全的结构化失败**：动态 session 模块加载、session
  创建、Worker 构造、Registry 加载与 Worker bootstrap 分别包装为固定枚举 stage，
  对外 error 只包含安全的 `code + stage + retryable`，不携带 URL、角色卡内容、宿主
  异常文本或 decoder 明细。已知 Registry/Worker action 领域错误仍沿用现有精确文案；
  未知错误不再丢失发生阶段，也不因诊断而写入服务端或持久化。
- **Tavern 连接由单一状态机拥有**：每次 modal session 拥有不可复用的内部
  attempt identity（wire 复用 `ready.actionId`）以及
  `channelId + sessionNonce + MessageChannel`，按
  `frame-loading → offer-sent → handshake-confirmed | failed` 单向演进。host 仅在
  收到同一 attempt 的 handshake 后显示“已连接”；offer 在有界 deadline 内以新
  MessageChannel 重试，最终失败时销毁 iframe、controller、ports 与订阅并显示显式
  reload 动作。Workshop bridge 在嵌入文档激活时立即安装 listener，校验 parent、
  exact HTTP(S) origin、attempt/channel/session 后发送 handshake ACK；连接 deadline、
  `messageerror`、协议拒绝和 reload 都进入固定失败状态，业务 action 只允许在
  `handshake-confirmed` 后执行。
- **跨独立发布的握手兼容显式化**：Tavern 协议 writer 继续只写当前 Envelope，reader
  显式迁移已登记的历史版本；offer、handshake 与 ready 通过同一个 `actionId` 关联，未知未来
  Envelope 或缺少 capability 在 bounded deadline 后归一化为安全的
  `controller-incompatible`，提示完整 reload，不形成无限 connecting。协议事实文档与
  codec 同步登记当前 v4 writer、v1-v4 reader；本次不引入历史 writer、双写或任意 RPC。
- **真实产物和时序成为门禁**：在 Cloudflare build 后实际用 Wrangler 运行
  `apps/workshop/dist`，浏览器访问 `/workshop/configurations`，验收 Worker 使用页面同源
  HTTP(S) asset、Registry bootstrap 完成且页面无 alert。Tavern fixture 分别覆盖 listener
  先于和晚于首个 offer 的顺序，并验证最终 handshake-confirmed、超时失败与宿主文案；
  不重复已有领域 action 测试。

## [S3] Out of Scope

- 不改变服务端 ETag/304 与 CDN `s-maxage` 缓存语义；其他消费者仍可使用条件请求。
- 不修改 Registry 签名验证、freshness 或 LKG 失效策略。
- 不处理 vinext 对 `define` 注入的框架级缺陷（以 transform 插件规避，不改框架）。
- 不修改 Registry 签名、snapshot freshness、Tavern capture/prepare/apply 的领域语义，
  也不新增远程日志、遥测或持久化诊断。
- 不承诺旧 Controller 读取新 writer；无法互操作的独立发布组合必须显式失败并要求
  完整 reload，不以降级 writer 或猜测协议绕过。

## Tasks

- [x] T5: 以 provider adapter 重建 Worker factory 并强化 Cloudflare artifact gate — acceptance: dev、Cloudflare/Vinext 与 Vercel build 均产出可创建的 Worker；Cloudflare gate 拒绝 `file:`/`blob:`/跨源或缺失 Worker asset (covers: S2)
- [x] T6: 为 Preview bootstrap 建立安全的阶段化错误模型并贯通 UI — acceptance: session module、session create、worker construction、registry load、worker bootstrap 各有固定 stage；UI 保留既有用户文案且测试证明不泄露原始异常文本 (covers: S2; depends: T5)
- [x] T7: 将 Scripts host 与 Workshop bridge 重构为 attempt-scoped 连接状态机 — acceptance: host 只在匹配 handshake 后宣告连接；offer 丢失可重试；deadline、messageerror、协议不兼容及 reload 都确定进入 failed/invalidated 并释放 iframe、ports、controller 与订阅 (covers: S2)
- [x] T8: 更新 Tavern Envelope handshake contract 与协议登记 — acceptance: codec writer 只写当前 v4、reader 迁移 v1-v4、actionId 在 offer/handshake/ready 闭环中匹配；未来版本失败关闭且文档登记与代码一致 (covers: S2; depends: T7)
- [x] T9: 增加真实 Cloudflare dist Worker bootstrap E2E — acceptance: Wrangler 运行 fresh `apps/workshop/dist` 后，浏览器观察同源 HTTP(S) Worker、Registry bootstrap 完成、分析进入待角色卡状态且无 alert/console error (covers: S2; depends: T5, T6)
- [x] T10: 增加 Tavern ready-before-listener、重试与 deadline 时序测试 — acceptance: listener 在首个 offer 前后注册都最终 handshake-confirmed；无 ACK 与不兼容 Envelope 在 deadline 后显式失败，外层从不提前显示“已连接” (covers: S2; depends: T7, T8)
