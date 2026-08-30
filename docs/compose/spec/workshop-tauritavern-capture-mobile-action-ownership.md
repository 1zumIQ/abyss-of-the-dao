---
feature: workshop-tauritavern-capture-mobile-action-ownership
status: delivered
updated: 2026-08-28
branch: dev-cf
commits: 502e9e9f29f7ab30f0500ac204d9f1ce443758af..9480b7348b7ba6349f4b2501cf08760f0208914d
---

# Workshop TauriTavern 角色读取与移动端动作所有权

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

- Outcome: Workshop 的 Tavern owner bridge 现在只从 `POST /api/settings/get` 的同一持久化
  snapshot 解码角色附加世界书绑定与 `world_names` 索引，具体世界书正文继续由
  `POST /api/worldinfo/get` 读取。运行时代码、单元夹具与浏览器夹具均已删除
  `/api/worldinfo/list`，没有宿主探测、fallback、alias、双读、缓存或历史 reader。
- Mobile chrome: 配置页与创作中心通过共享 `c-page-head--mobile-hidden` primitive 把移动端
  page-head 所有权交给 mobile shell；组合选择器稳定压过基础 `.c-page-head`，两套局部隐藏规则
  已删除。移动 Tavern iframe 只保留一个可见「读取当前角色」动作和一个可见配置一级标题，
  desktop 配置页继续显示页内动作。
- Data boundary: 第三方 settings 响应继续从 `unknown` 经过 Zod 解码；空名称、缺失字段、重复、
  控制字符、超长或超量的 `world_names` 失败关闭。既有世界书目标存在性检查、CAS、mutation
  conflict、写后事件与 durable readback 未被绕过或放宽。TauriTavern 的 settings aggregate
  与缓存签名均正式包含世界书目录，因此该当前契约具有真实 owner 依据。
- Verification:
  - RED: 在 `/api/settings/get` 提供 `settings + world_names`、未知路由失败时，旧实现因请求
    `/api/worldinfo/list` 产生 1 个失败、28 个通过；GREEN 后 Scripts owner bridge/adapter 共
    2 个文件、55 个测试通过，相关 Workshop 组件共 3 个文件、37 个测试通过。
  - `pnpm check` 最终以 50/50 tasks 通过；其中 Workshop 为 515 个测试文件、3917 个测试通过。
  - `pnpm build:cloudflare` 与 `pnpm build:vercel` 均以 5/5 tasks、退出码 0 完成。
  - Workshop public-production Playwright 覆盖 desktop、320px、360px 与 a11y media，结果为
    5 passed / 5 conditional skipped；Pixel 5 JS-Slash-Runner Tavern lifecycle 为 1 passed。
  - 两个实现提交的 pre-commit affected checks 分别以 33/33 与 30/30 tasks 通过。
- Verification journey: 首次 mobile production fixture 发现 shell 一级标题的完整可访问名称为
  「道渊工坊 配置」，据此把断言改为名称包含「配置」且恰好一个；首次 split-zone 启动则暴露普通
  `next start` 缺少签名 Registry 测试依赖，改由仓库现有 public-production owner 提供。随后真正的
  Tavern capture 前置失败又定位出 cross-zone fixture 仍保留旧 list endpoint；夹具已原子切换为
  `settings.world_names` 并让未知路由失败，最终真实构建上的 Pixel 5 路径通过。
- Independent review: fresh reviewer 对冻结范围
  `502e9e9f29f7ab30f0500ac204d9f1ce443758af..9480b7348b7ba6349f4b2501cf08760f0208914d`
  给出 PASS；无 critical、major、minor 或 actionable finding。规格符合性、正确性、安全性、数据
  完整性、代码库所有权与 current-only 生命周期均通过。复杂度评估认为新增内容仅为一个无状态
  settings reader 与一个共享 CSS modifier，同时删除旧 reader/schema/request 和两套局部 CSS，
  生产复杂度整体下降，没有过度设计或可删除的新增抽象。
- Residual boundary: 尚未在真实 TauriTavern 设备和真实用户数据上点击「读取当前角色」完成一次
  设备验收；当前证据由 TauriTavern owner 源码、持久化边界回归、真实 Workshop/Scripts 构建与
  Pixel 5 iframe 生命周期共同组成。未执行 push、deploy、Scripts release 或任何远端写入。

## [S1] Problem

TauriTavern 中打开 Workshop 的本地配置页后，读取当前角色会在全局 ownership 扫描的
「世界书索引」阶段失败。Scripts owner bridge 为获取持久化世界书名称单独调用
`POST /api/worldinfo/list`；该路由属于当前 SillyTavern server，但 TauriTavern 的本地 API
注册表没有实现它，因此 capture 在读取任何具体世界书之前就失败关闭。与此同时，两个宿主都已
实现 `POST /api/settings/get`，且其响应中的 `world_names` 来自同一持久化世界书目录；owner bridge
也已通过该响应的 `settings` 字段读取角色附加世界书绑定。当前实现因此为同一持久化状态建立了
两个 reader，其中只有一个跨两种受支持宿主成立。

移动端 Tavern surface 还同时显示页内「读取当前角色」按钮与 mobile shell 顶栏动作。
`LocalPreviewWorkspace` 已正确把同一操作分别投影到 desktop page head 与 mobile shell，但页内
page head 的隐藏规则由局部 CSS Module 以单类选择器表达；全局 `.c-page-head` 也是单类选择器。
Next/Vinext/WebView 的样式分块或较晚注入顺序可让全局 `display: flex` 覆盖局部
`display: none`，使原本互斥的两个响应式投影同时可见。

Workshop 尚未上线。本次必须直接形成一套当前契约与一个可见性 owner，不保留
`/api/worldinfo/list` reader、宿主检测、fallback、alias、双读、迁移或历史测试夹具。

## [S2] Design

### [S2.1] 一个持久化 Tavern settings snapshot

- owner bridge 把 `POST /api/settings/get` 的未知响应一次解码为当前必需形状：有界
  `settings` JSON 字符串与有界、非空、无控制字符、唯一的 `world_names`。该第三方 HTTP
  边界继续由 Zod 失败关闭；settings bytes 继续服从既有 16 MiB 上限，其内部角色绑定继续使用
  既有有界 schema。
- 一个窄的 persisted Tavern settings reader 返回角色 `charLore` 与世界书名称两个投影。
  `getWorldbookNames` 与角色附加世界书持久化回读复用该 reader；具体世界书正文仍通过既有
  `POST /api/worldinfo/get` 读取。每次业务读取都取得新 snapshot，不增加缓存、in-flight
  协调器或第二状态机。
- 删除 `/api/worldinfo/list` schema、request 与测试夹具。保留全局 ownership 扫描、目标存在性
  判断、CAS、写后事件和精确 readback；不能以跳过扫描或改用 JS-Slash-Runner 内存缓存换取成功。
- `world_names` 缺失、损坏、越界或重复时直接判定宿主持久化响应不兼容；不猜测、不截断，且不
  回退到已删除的 list endpoint。

### [S2.2] 共享 page-head 响应式可见性 owner

- 在 Workshop 已有全局 page-head primitive 中增加语义修饰符
  `c-page-head--mobile-hidden`。移动断点使用组合选择器表达，使“此页头由 mobile shell 替代”
  的语义比基础 `.c-page-head` 稳定优先，不依赖样式表注入顺序，也不使用 `!important`、
  JavaScript `matchMedia`、UA/宿主判断或条件挂载状态。
- 配置页的 desktop page head 使用该修饰符并删除局部重复隐藏规则。移动端只保留
  `MobileShellChrome` 的读取/文件动作；桌面端只保留页内动作组。
- 已有创作中心也在 mobile shell 中以顶栏动作替代 page head，迁移到同一修饰符并删除其专用
  高特异性隐藏规则。这是同一 primitive 的有限复用，不改变其它 dashboard 布局或响应式行为。
- 不改变 picker 的单一业务 action、Tavern bridge 生命周期、按钮文案、配置页结构或 shell
  portal；本次只收敛 CSS 可见性责任。

### [S2.3] Regression and verification boundary

- Scripts 回归以真实 TauriTavern/SillyTavern 共同响应形状提供 `settings + world_names`，明确让
  `/api/worldinfo/list` 不可用，并从公开 bridge 证明世界书索引与具体正文仍可读取；缺失、重复、
  越界名称继续失败关闭。
- 真实浏览器在 mobile Tavern iframe 中按可访问角色断言只有一个可见「读取当前角色」动作与
  一个可见「配置」一级标题；desktop 构建路径继续证明页内操作可见。测试观察用户可见行为，
  不以 CSS 文本、生成类名或精确像素作为成功条件。
- 最终验证覆盖相关 Scripts/Workshop tests、两个 workspace 的 typecheck/lint、根 affected/check、
  生产 CSS 构建与 Tavern mobile browser fixture。独立 reviewer 需分别结论规格符合性、正确性与
  数据完整性、代码库一致性，以及新增复杂度是否必要；通过测试本身不能替代复杂度审查。

## [S3] Out of Scope

- 不修改、fork 或发布 `third-party/TauriTavern`，不为它新增 `/api/worldinfo/list` 路由。
- 不改变 Workshop Tavern Envelope、ownership/ledger、capture/apply 计划、世界书写入或
  JS-Slash-Runner 第三方 API。
- 不引入宿主能力协商、UA 检测、旧 endpoint fallback、缓存层、通用数据访问框架或新响应式
  状态机。
- 不部署、不发布 Scripts CDN、不 push，不写 Preview/Production、Tavern、Registry、R2 或数据库。
- 不处理与本次两个 owner 无关的目录生成物、changelog 或其它 UI 重构。

## Tasks

- [x] T1: 建立 Tauri 持久化读取红色回归 — acceptance: `/api/settings/get` 提供有效
  `settings + world_names` 且 `/api/worldinfo/list` 不可用时，旧实现测试失败；重复、损坏或越界
  `world_names` 被拒绝 (covers: S2.1, S2.3)
- [x] T2: 收敛 persisted Tavern settings owner — acceptance: 世界书索引与角色附加绑定复用一个
  当前 Zod reader，代码和夹具不存在 `/api/worldinfo/list`，具体世界书读取、CAS 与 durable
  readback 语义保持 (covers: S2.1; depends: T1)
- [x] T3: 收敛 mobile page-head 可见性 — acceptance: 配置页与创作中心复用全局
  `c-page-head--mobile-hidden`，删除两份局部隐藏实现，mobile Tavern 只显示顶栏读取动作，desktop
  只显示页内动作 (covers: S2.2, S2.3)
- [x] T4: 完成生产边界验证与独立审查 — acceptance: 定向测试、workspace 检查、根检查/构建与
  Tavern mobile browser fixture 有新鲜通过结果；fresh reviewer 对规格、正确性/数据完整性、
  一致性与复杂度均无 critical 或 major finding (covers: S2.3; depends: T2, T3)
