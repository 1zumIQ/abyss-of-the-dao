# Workshop 质量收敛与整改规格

> 发布状态修订（2026-08-30）：Workshop 已发布。本文引用的 pre-launch rebaseline 仅为历史整改记录；后续兼容与 migration 以 [`schema-evolution.md`](./schema-evolution.md) 和 [`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md) 为准。

> 状态：已实施。原审查 P0/P1/P2 全部 Closed；本地全门禁、
> Preview/Production 验收阶段各单次部署、两环境 PostgreSQL 17 fresh rebuild、
> Registry history adoption、catalog parity 与 Production readiness 已完成。
> GitHub 自动 Quality 因共享 runner 成本与耗时按用户决定停用，继续由
> `pnpm verify:local` 和 Husky pre-push 执行完整本地门禁。当前 Cloudflare 分支归属为
> `dev-cf` → Preview、`main-cf` → Production；Preview Workers Builds projects 已连接，
> Production Workers Builds projects 与 `main-cf` triggers 尚未配置。历史 Vercel
> 线仍只允许 `dev` 自动 Preview，`main` 保持关闭以避免非计划 Vercel 成本
>
> 日期：2026-07-27；实施收口：2026-07-28
>
> 决策记录：
> [`2026-07-27-workshop-internal-module-boundaries.md`](../decisions/2026-07-27-workshop-internal-module-boundaries.md)、
> [`2026-07-27-workshop-prelaunch-database-rebaseline.md`](../decisions/2026-07-27-workshop-prelaunch-database-rebaseline.md)、
> [`2026-07-27-secretless-ci-quality-gate.md`](../decisions/2026-07-27-secretless-ci-quality-gate.md)
>
> 上位架构：
> [`project-structure.md`](./project-structure.md)、
> [`schema-evolution.md`](./schema-evolution.md)

## 1. 目标与非目标

### 1.1 目标

本规格收敛 Workshop 已确认的发布安全、性能、成本、使用体验、可访问性、
数据访问、发布可靠性、模块边界与验证门禁问题。完成状态必须由可重复的测试、
构建产物、查询与 bundle 指标证明，不能只以代码已修改或单元测试通过作为完成。

整改遵循以下原则：

- 先恢复发布与测试事实源，再优化运行时；
- 用小而内聚的重构消除问题根因，不堆叠局部补丁；
- 复用现有 domain、codec、组件、provider 和成熟依赖；
- 保持 app-local 逻辑 app-local，只有两个交付单元真实消费时才下沉
  `packages/*`；
- 对数据库、Blob、Workflow、浏览器 Worker 和跨进程协议设置可验证的时间、
  字节、并发和生命周期上限；
- 每个实施切片拥有明确回滚点，不把整个整改做成一次不可审查的大改。

### 1.2 非目标

除非后续决策明确改变，本次不：

- 改变既有 URL、API、Auth/session、RBAC、Redis、Registry wire、
  ReleaseDocument、Widget 或公开命令；
- 改变 package/release 的业务语义；
- 引入新的通用 DI、entitlement、event bus、repository framework 或设计系统；
- 为一次整改把 Workshop 内部实现提前抽成跨 workspace 平台；
- 通过扩大超时、静默吞错、伪造迁移数据或降低 schema 校验来换取绿灯；
- 让 build、启动、普通请求或未授权 CI 自动执行 migration、部署、release、
  Blob 写入或其它外部变更。

## 2. 事实源与所有权

本规格只拥有问题清单、目标状态、实施顺序和验收指标。稳定架构继续由以下文档
拥有：

- workspace、route、zone、部署与 module boundary：
  [`project-structure.md`](./project-structure.md)；
- persisted/cross-process schema：
  [`schema-evolution.md`](./schema-evolution.md)；
- Production 准入：
  [`workshop-production-access-gate.md`](./workshop-production-access-gate.md)；
- 客户端数据面：
  [`workshop-client-data-plane.md`](./workshop-client-data-plane.md)；
- 本地预览与 Registry：
  [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md)；
- 内容、发布与持久化：
  [`workshop-content-platform.md`](./workshop-content-platform.md)。

实现稳定后，长期事实回填对应上位规格；本文不复制完整协议。

## 3. 当前基线

基线提交为 `95e73f91`。

### 3.1 已通过

- Workshop typecheck 与 lint；
- 368 个 Vitest 文件、2,886 个测试；
- 7 个 Workflow integration tests；
- Next.js Production build；
- module-boundary validation；
- Rust resolver tests；
- `db:check`；
- 未登录公开页面的桌面与移动浏览器 smoke。

### 3.2 已失败或缺失

- Navigation Playwright 的 409 conflict 场景稳定失败：测试仍等待 native
  `page.dialog`，实现已改成 React `ConfirmDialog`，确认后的预期路由也已漂移；
- 常规 `check` 不包含 Production build、navigation Playwright、
  `db:check` 或 committed WASM rebuild/diff；
- 没有远程阻塞门禁；
- 20 个 Route Handler adapter 没有直接接线测试；
- readiness 生产组合、真实多连接竞争、关键移动无障碍行为缺少 owning tests。

### 3.3 性能基线

- `/workshop` 首载 JS：约 3.47 MiB raw / 1.02 MiB gzip；
- Workshop root layout：约 2.69 MiB raw / 784 KiB gzip；
- Local Preview Worker：约 1.06 MiB raw / 289 KiB gzip；
- resolver WASM：约 325 KiB raw / 119 KiB gzip，首次 solve 加载；
- 95 个 route functions 中 76 个 trace 超过 20 MiB；
- `healthz` trace 约 24.39 MiB，并包含 Sharp/libvips 与 Workflow。

这些数值是整改前基线，不是永久预算。预算在相关切片完成后根据拆包结果冻结。

### 3.4 凭据事件与外部操作门禁

2026-07-27 的审查工具转录曾暴露一组仅用于 Preview 的凭据。本文只登记受影响的
凭据类别：数据库池化与非池化连接凭据、public/private Blob 写 token、
maintenance 鉴权 secret，以及 deployment protection bypass secret。禁止在
仓库、issue、日志或后续证据中记录这些凭据的值、hash、prefix 或其它可用于
识别原值的派生信息；本记录也不据此推断 Production 凭据状态。

2026-07-28，用户明确取消本次事件的 Preview secret 轮换与旧值失效验证前置
条件，并接受仍有效凭据的剩余风险；该决定只解除本次 rebaseline 的轮换门禁，
不把凭据转为公开信息，也不允许在任何证据中记录其值或派生标识。随后用户
明确授权本任务所需的 GitHub、Vercel、Preview/Production 部署与两个精确
Workshop 数据库重建操作；该授权没有扩张到 Blob、Redis 或其它数据库删除。

GitHub Quality 的远端尝试先后暴露 Catalog timeout、Workshop lint/typecheck
heap OOM，以及限流后 source check 仍长时间占用共享 runner。用户于
2026-07-28 决定停用自动 GitHub CI；当前 workflow、CI-only scripts、heap、
单 worker 与 300 秒预算均已回退，改由根 `pnpm verify:local` 和 Husky
pre-push 使用常规本地并发执行完整门禁。精确 run/job、失败形状和停用事实
统一登记在 `E-CI-001`；PR #2 在本地全门禁通过后合并。

三 zone 的 Git 自动部署门禁在任何 rollout 前先由真实 minimatch owning test
证明：`"**": false` 覆盖含 `/` 分支，只有 `dev: true`，`main: false`。
旧 `"*"` 分支规则未覆盖含 `/` 的整改分支，曾产生一条早期 Preview build
`dpl_5pfngmuQu1AoXQtrqLsBd7Gvf75Q`；这是促成门禁修复的已知历史成本。
改为 `"**": false` 并显式拒绝整改分支后，后续 branch push 与 main merge
均没有产生实际 Vercel build。获准的验收 rollout 只新增一个 READY Preview
build 和一个 READY Production build；第一次
在项目暂停状态创建的 Production record 被 Vercel 标记为
`BLOCKED/buildSkipped/alwaysRefuseToBuild`，没有拉取源码或执行 build，保留为
零构建成本审计证据。没有重复 redeploy。

数据库严格按 writer freeze、fresh target/provider/version/journal/row preflight、
Preview rebuild + migration + parity + readiness、Production rebuild +
migration + parity + readiness 的顺序执行。Preview 与 Production 均为
PostgreSQL 17.10、当前 journal 15、catalog difference 0；两边既有空 Registry
Blob history 均在签名、environment、origin、metadata、body 与 exact journal
fence 下采用进 fresh DB，四张 Registry 表各 1 行，publication request 为
`succeeded`。Production 三项 `readyz` 均返回 204，custom-domain `healthz`
返回 204，运行时 error logs 为空。

验收时发现从 `apps/workshop` 直接运行 `vercel env run` 会先加载本地 Preview
`.env.local` 并覆盖 Production 的同名变量。Production Vercel env 本身经无
本地 env 的隔离链接确认正确，无需改动或轮换 secret。Workshop 现在使用
专用 isolated runner，只把 `.vercel/project.json` 复制到一次性临时目录，
以该目录注入远端 env，再从 Workshop root 执行指定 pnpm script，并在所有
退出路径清理；父进程环境只保留 CLI 运行所需白名单，本机应用/Provider
变量、`VERCEL_TOKEN` 与其它 token/key 不进入目标命令。runner 不输出、复制
或 hash 任何变量值。根级角色运维命令与远端 DB/Registry 操作统一复用该边界。

## 4. 整改矩阵

严重度表示整改优先级；同一根因只实现一次。实施期间状态使用 `Open`、
`In progress`、`Locally verified`、`External pending`、`Closed` 和
`Superseded`；2026-07-28 收口后本矩阵只保留 `Closed` 与 `Superseded`。
dirty worktree 中的实现和验证只能作为 candidate，必须由里程碑提交、本地
全门禁或精确远端验收重新绑定证据后才能标记 `Closed`。

### 4.1 发布与迁移

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REL-001 | P0 | `broken_sister_grimm` 对旧表直接增加无默认值 `NOT NULL` 列；pending + non-empty 数据库无法跨过 | 建立并本地验证当前关系 schema baseline pair；完整发布门禁通过后按 Preview → Production 重建并验收 | Closed | baseline + integrity pair、catalog verifier 与 PGlite fresh apply 已纳入 `verify:local`，PG17 逐 migration fresh apply 以 `db:verify:pg17` 手动验证；Preview/Production 已 fresh rebuild、15 migrations、catalog parity 0、Registry adoption 与 readiness 全绿 | 无 | E-DB-001～003、E-REMOTE-001～002 |
| REL-002 | P1 | 三个 zone 的 Production 自动部署会在整改尚未完成时扩大未验证变更 | Wiki、Workshop、Scripts 只允许 `dev` Preview；所有其它分支与 `main` 均禁止自动部署，恢复必须显式授权 | Closed | 三 zone 均为 `"**": false`、当前 PR branch `false`、`dev: true`、`main: false`；真实 minimatch owning tests 覆盖含 `/` 的分支；门禁修复后的 PR push/main merge 均未自动 build，获准验收 rollout 各环境仅一次实际 Workshop build | 无；`main` 自动部署继续关闭以控制成本 | E-REL-001、E-CI-001、E-REMOTE-001～002 |
| REL-003 | P1 | migration backlog 由 runner 放入单一长事务，含全表回填、普通索引与强锁 | 为未来在线迁移定义 expand/backfill/validate/contract、超时、互斥与 preflight | Closed | owned runner 实现严格 lineage/hash preflight、session mutex、PG17 timeout、逐 migration transaction 和 phase contract；两套远端 fresh apply 与 second apply current 已通过 | 无；普通 build/start/request 不调用 runner | E-REL-002、E-DB-003、E-REMOTE-001～002 |
| REL-004 | P1 | 409 navigation E2E 与当前自定义冲突对话框语义漂移 | 用真实 role/name 操作对话框，验证 cancel、reload、焦点与跨 reload server state | Closed | role/name、cancel、reload、跨 reload state 和 Escape focus 均已验证 | 无 | E-NAV-001、E-ALL-001 |

历史 Preview 旧库曾有 43 张 Workshop 表、38 行业务数据与 25 条 journal；
Production 旧库仅有四条 Registry adoption 行。两套旧库均在执行窗口内重新
fresh preflight 后，按精确数据库身份和零其它活动连接 guard 丢弃并重建。
当前远端事实为 46 张 Workshop 表、419 个 Workshop catalog objects、15 条
journal；除各环境四张 Registry 表各 1 行外，其它业务表为 0。仓库中的故障
migration 路径已经由当前关系 baseline pair 与后续 phased migrations 取代。

### 4.2 客户端性能

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WEB-001 | P1 | root layout 通过宽泛 `'use client'` barrels 拉入完整 editor/preview/shell 图 | Server layout 只依赖 server-safe leaf；client boundary 下推；建立 route bundle budget | Closed | root/client boundary 已下推；fresh secretless build 与 raw/gzip route budget 已纳入 `verify:local` | 无；由 pre-push 本地全门禁持续防回归 | E-WEB-001 |
| WEB-002 | P1 | 所有 consumer route 挂载即启动完整 Preview Worker 并加载 Registry | 长驻轻量 RegistrySession 负责验签、generation pinning 与公开读取；PreviewSession、Solver Worker、WASM、Tavern 和本地闭包只在首次真实预览操作时加载 | Closed | 公开页只启动轻量 RegistrySession；PreviewSession、nested resolver Worker、WASM、Tavern bridge 与 ReleaseDocument closure 均在首次真实预览动作后创建，lazy-boundary 与构造计数测试锁定该顺序 | 无；由 pre-push 本地全门禁持续防回归 | E-WEB-001、E-PRE-001 |
| WEB-003 | P2 | root CSS 无条件包含 dashboard 样式；图片 `sizes` 高估实际列宽 | route/layout 级 CSS ownership；图片候选与容器、列宽一致 | Closed | dashboard、Registry 与 local-preview CSS 由所属 layout 导入；`PackageCardMedia` 使用与容器一致的 responsive `sizes`；320/360 生产浏览器无横向溢出 | 无；由 pre-push 本地全门禁持续防回归 | E-WEB-001、E-A11Y-001 |
| WEB-004 | P2 | Preview context fanout 令所有卡片随完整 snapshot 重渲染并重复线性扫描 | 拆 stable actions/client 与 selection state；建立按 packageId 索引 | Closed | per-package external store 与稳定 client/actions 已替代整份 snapshot 广播；选择更新只重渲染对应 package consumer | 无；由 pre-push 本地全门禁持续防回归 | E-WEB-001 |
| WEB-005 | P2 | draft coordinator 广播整个 store，任一按键拖动无关重型 editor | per-section/primitive selector subscription；稳定 controller identity | Closed | coordinator 已提供稳定 snapshot/controller、per-section subscription 与 primitive selector；同 section flush 合并并在全局 revision FIFO 中串行 | 无；由 pre-push 本地全门禁持续防回归 | E-WEB-005 |

### 4.3 Server、Registry 与数据库成本

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DATA-001 | P1 | server root barrels 让 health/readiness 等轻路由携带 Sharp、Workflow 与完整 Registry | config、read、image、publication、workflow 使用显式 leaf runtime | Closed | 124 个 fresh Function traces 已量化；仅 2 个真实 heavy owner 超过 20 MiB，Sharp/Workflow 精确 owner 集合与分类大小预算已纳入 `verify:local` | 无；由 pre-push 本地全门禁持续防回归 | E-TRACE-001 |
| DATA-002 | P1 | 匿名 Registry 请求每次读取 pointer、验签并解析最多 16 MiB Index | 只缓存完成验签的 immutable snapshot；按 descriptor/hash singleflight | Closed | module LRU 只保存已完成验签的 immutable snapshot，按 descriptor/hash identity singleflight；条目/字节上限、失败清理与 readiness uncached bypass 均有 owning tests | 无；由 pre-push 本地全门禁持续防回归 | E-REG-001 |
| DATA-003 | P1 | 常用 actor read 使用 `FOR UPDATE` 并更新 profile/lastSeen | 纯读事务不写库；身份变化才更新；lastSeen 时间窗节流 | Closed | GET 身份路径改为无锁纯读；profile 变化与节流窗口内的 `lastSeen` CAS 分离，真实并发与查询形状测试禁止读路径写放大 | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001 |
| DATA-004 | P1 | review queue 最坏一页读取、hash、decode 约 800 MiB JSON | 列表读取有界 summary projection；详情才加载完整内容；匹配游标索引 | Closed | expand/backfill/validate/contract migration 写入有界 queue projection 与匹配游标索引；列表不再读取完整 Envelope，详情按需加载并受 payload budget 约束 | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001、E-DB-003 |
| DATA-005 | P1 | 保存少量关系扫描全站 release，超过 10,000 后非空关系失败 | 只查询目标 package IDs；本地先消解 card components | Closed | relation catalog 先在本地消解 card components，再以目标 package ID 集合做窄查询；超过 10,000 个无关 release 的回归仍可保存 | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001 |
| DATA-006 | P1 | 900ms autosave 读取、hash 并重写整份 JSONB | 合并高频更新；必要时按拥有边界分行，不破坏权威 snapshot | Closed | 整份 Draft Envelope 保留为 immutable base；当前值由 fixed/entry/style owning slices 物化，父行 CAS 与 slice 写入受同事务数据库 invariant 约束；reader 复验 slice 与完整 materialized hash/bytes | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-006 |
| DATA-007 | P2 | 每次 DB 操作创建 `Pool(max:1)` 并立即 `end()` | 按运行环境安全复用 module-instance pool，事务仍为请求级 | Closed | 数据库 runtime 复用 module-instance client/pool，fatal 后按 identity 清除并重建；事务保持请求级，泄漏与隔离测试通过 | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001 |
| DATA-008 | P2 | validation 可无限生成近 8 MiB snapshot/run，缺少 retention 与账户并发上限 | prepare 前 rate/concurrency gate；未冻结历史有数量/字节/时间上限 | Closed | 数据库级 account/global admission、snapshot/run 字节与数量上限、受控 retention invariant 及 HTTP 恢复语义已通过 migration/route/workflow tests | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001、E-DB-003 |
| DATA-009 | P2 | 40MP Sharp normalization 只有字节配额，无账户级和全局并发门 | Blob fetch 前限流；主图与 LQIP 共用有界计算预算与 deadline | Closed | Blob 读取前取得 DB-backed global=2/account=1 permit；主图与 LQIP 共享 45s deadline 并顺序执行，permit 在所有失败路径释放；40MP RSS/延迟自动预算通过 | 无；两套远端数据库已完成 fresh rebuild 与 catalog 验收 | E-DATA-001 |
| DATA-010 | P2 | validation queued/running 状态仍在用户请求内串行运行规则并反复建连 | 将长执行交给可靠有界 job，或至少复用 client 并按 lease 预算退出 | Closed | POST 只执行有界 admission/prepare 并启动 durable validation Workflow；执行按 aggregate deadline、attempt、lease/heartbeat 与 stale claimant fence 恢复 | 无；本地 Workflow runtime suite、Production build/trace 与运行时 readiness 已通过 | E-DATA-001、E-PUB-001、E-REMOTE-002 |

### 4.4 Publication 与维护

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PUB-001 | P1 | 最多 100 个资产在一个 retryable step 中顺序处理，晚失败会重放前序成本 | 单资产或小批稳定幂等 step；只读取未验证对象；受控并发 | Closed | 每个对象使用稳定 work identity 与独立 durable step，已验证对象直接跳过；bounded chunk 控制调度规模，100 资产尾部失败重放不再重做前 99 个对象 | 无；Workflow owning suite 与 Production build/trace 已通过 | E-PUB-001、E-REMOTE-002 |
| PUB-002 | P1 | cleanup 单批最坏 2,295s，route 预算 300s，5 分钟 lease 无 heartbeat | item 级 lease/heartbeat；按剩余时间 claim；安全提前退出 | Closed | item lease、heartbeat、fenced takeover 与 remaining-time claim 已替代 batch `updatedAt`；route 在 300s 前按预算退出并保留可恢复状态 | 无；maintenance/cleanup owning suite 与 Production runtime 已通过 | E-PUB-001、E-REMOTE-002 |
| PUB-003 | P1 | 非空 Registry 的 CardManifest drift 无迁移路径，并会续签旧目录 | 明确兼容重算/升级路径；drift 成为可观测阻断，禁止静默续旧 | Closed | 兼容重算在 publication owning module 执行；不可兼容 drift 成为显式 readiness/publication 阻断，续期不得重签旧 Index | 无；两环境 Registry adoption、catalog parity 与 readiness 已通过 | E-PUB-001、E-REG-001、E-REMOTE-001～002 |
| PUB-004 | P2 | Blob/fetch timeout 只覆盖响应头，body 可无限挂起 | 统一连接、body deadline 与 reader cancellation | Closed | Registry Index、ReleaseDocument 与 authenticated resource reader 均覆盖 headers+body 总 deadline，并在 timeout/failure/finally 取消 reader | 无；由 pre-push 本地全门禁持续防回归 | E-REG-001 |
| PUB-005 | P2 | readiness 不验证 public Blob token/store 绑定 | 对当前公开 Index 做认证只读 probe，校验 environment/store/origin | Closed | readiness 使用独立 uncached authenticated public probe，并把 Blob pointer/Index 与数据库 head、snapshot、verified Index object 的 environment、trust、generation、hash、bytes、URL、ETag 和行身份绑定 | 无；两环境受信 Provider probe 与 Production registry readiness 204 已通过 | E-REG-001、E-REMOTE-001～002 |
| PUB-006 | P2 | maintenance 成功处理恰好上限项后仍报 queue-limit，并阻塞续期 | 返回显式 `hasMore`；续期与 backlog 处理解耦 | Closed | V2 summary 显式返回 `hasMore`，V1 reader 受控迁移；bounded backlog 与 snapshot renewal 解耦，恰好命中 limit 不再误报失败 | 无；owning suite 与 Production runtime 已通过 | E-PUB-001、E-ARC-001、E-REMOTE-002 |

### 4.5 Local Preview

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PRE-001 | P1 | supersede 不能取消同步 WASM，过时 solve 阻塞最新动作 | 可中断 epoch 或安全重启 Worker；合并未开始的过时动作 | Closed | 同步 WASM 位于可终止的 nested resolver Worker；新 epoch 会合并未开始 intent、终止过期 solve 并重建 worker，最新动作延迟预算有行为测试 | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |
| PRE-002 | P1 | Tavern snapshot 在多次 structured clone 后才检查总大小 | 发送方先执行总预算；使用 canonical transferable bytes 单次 bounded decode | Closed | 当前 Tavern Envelope v5 在发送方编码 canonical bytes 并先执行 16 MiB 总预算，以 transferable 单次传输；apply success 将写后验证的 final snapshot 作为下一轮真实基线，接收方只做一次 bounded decode；角色池 replacement source/target carrier 非空，且不保留旧对象 wire reader | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |
| PRE-003 | P2 | 每次动作重新编译完整 10k release/100k relation catalog | 会话级 immutable compiled catalog；动作只叠加 overlay 与可达子图 | Closed | 会话只编译一次 immutable catalog，动作叠加 overlay 并遍历可达子图；compile-count 与大图预算防止退化 | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |
| PRE-004 | P2 | Registry 启动重复完整验真，hot guard 每次复制 bytes 并遍历冻结树 | acceptance port 返回不可构造的 verified capability；热路径不复制 | Closed | acceptance 返回 module-private verified capability；hot guard 为 O(1) identity check，不再复制 bytes 或重复遍历冻结树 | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |
| PRE-005 | P2 | ReleaseDocument closure 64 并发下载且跨边界多轮复制 | 4–6 有界并发/流式 transfer；按实时内存而非仅序列化总量限额 | Closed | closure 并发上限为 6，实时 reservation 与 canonical transferable 总预算为 32 MiB；ack 后释放，high-water 与取消路径有测试 | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |
| PRE-006 | P2 | 首次 transient failure 永久缓存 rejected Promise | 只缓存进行中与成功；rejection 以 identity check 清除 | Closed | Registry、Preview、Tavern 与 WASM 仅缓存进行中/成功 Promise，rejection 按 identity 清除并可原位重试 | 无；由 pre-push 本地全门禁持续防回归 | E-PRE-001 |

### 4.6 使用体验与可访问性

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UX-001 | P1 | review section 首次加载会卸载并清空未提交决定草稿 | 决定表单按 submissionId 常驻；正文局部加载 | Closed | 决定表单按 submissionId 常驻，正文 section 使用局部 loading/error state；section 切换与首次加载不会清空决定草稿 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-002 | P1 | reviewer 只见 diff 计数，看不到 before/after/deleted | 有界、按需的完整 diff 与可定位深链 | Closed | strict diff endpoint 按 section/深链返回有界 before/after/deleted payload；超限显式截断且不泄漏整份 Envelope | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-003 | P1 | command 成功后 SWR refresh 失败被误报为 command 失败 | 统一 command outcome/revalidation helper；幂等 ID 生命周期正确 | Closed | command outcome 与 projection refresh 分态；成功后 refresh 失败显示“操作已成功、视图待刷新”，幂等 ID 只在确认成功后轮换 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-004 | P1 | session revision 作为私有树 `key`，认证刷新卸载全部交互状态 | 只轮换数据 cache scope，不 remount 用户树 | Closed | 同 principal 的 session refresh 只轮换 cache scope，不再作为私有树 React key；principal/scope 变化才隔离状态 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-005 | P1 | 配置 error 强制 reload；package intent 失败无就地反馈 | error boundary 优先 reset；动作位置提供持久、可访问反馈 | Closed | error boundary 使用 `reset()`，package intent 在原位提供持久 status/retry；browser/behavior tests 通过 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001、E-A11Y-001 |
| UX-006 | P1 | 窄屏底栏链接无 accessible name；搜索/筛选/dialog 关闭后焦点落到 body | 保留 SR 名称；所有 overlay 有 opener、initial focus 与 close restore | Closed | 底栏保留可访问名称；搜索、筛选、账户、冲突与高风险 dialog 均保存 opener、设置 initial focus 并在关闭后恢复 | 无；由 pre-push 本地全门禁持续防回归 | E-A11Y-001 |
| UX-007 | P1 | 公开详情使用不存在的 `.c-btn*` class | 统一共享 Button primitive，并以测试保证 class/variant 契约 | Closed | `.c-btn*` 已全部替换为共享 `c-button` 契约，源码与渲染防回归测试通过 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-008 | P1 | streamed loading 让动态 notFound 返回 200 soft-404；redirect 退化为 meta refresh | existence/格式判断前不提交流；真实 404 与 HTTP redirect | Closed | root streamed loading 已删除；格式/existence 在响应提交前完成，生产服务器对缺失/非法路由返回真实 404，兼容路径返回 307 与准确 `Location`，无 meta refresh | 无；由 pre-push 本地全门禁持续防回归 | E-HTTP-001 |
| UX-009 | P1 | approve/reject/retry、自封禁/自撤权等高风险操作缺少目标化确认 | 统一高风险确认政策；显示目标、后果、不可撤销性，自操作额外告警 | Closed | HighRiskConfirmDialog policy 覆盖 approve/reject/retry、supersede、封禁与撤权，显示目标/后果/不可逆性；self-action 额外告警且需要目标化确认 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-010 | P2 | 管理数据 refresh 失败仍可对 stale data 执行危险操作；409 错误码混同 | 显式 stale 状态并暂停危险操作；按稳定 error code 分支 | Closed | stale `{data,error}` 保留只读展示但暂停危险操作；稳定 409 error code 分别展示冲突、最后管理员与版本过期语义 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001 |
| UX-011 | P2 | nested main、缺 skip link、伪 radio/tabs/listbox 键盘模型不完整 | 单一 main；使用原生语义或完整 APG 行为 | Closed | 单一 `main` 与 skip link 已锁定；复合控件实现 roving tabindex、方向键、Home/End、Escape 与 focus restore owning tests | 无；由 pre-push 本地全门禁持续防回归 | E-A11Y-001 |
| UX-012 | P2 | no-JS 移动筛选不可用；reduced-motion、forced-colors、对比和触控目标不足 | SSR 基础能力优先；统一无障碍 token 与行为测试 | Closed | SSR form 在 no-JS 移动端可筛选并真实导航；320/360 无横向溢出，forced-colors/reduced-motion 生效，关键触控目标 ≥44px，对比/token 有自动门禁 | 无；由 pre-push 本地全门禁持续防回归 | E-A11Y-001 |
| UX-013 | P2 | “查看更多”实际替换整页；README fragment 无 target；分页无焦点/live | 语义与行为一致；真实锚点；加载、焦点与状态公告完整 | Closed | 操作文案与实际 keyset navigation 一致；README 使用稳定 target，分页后焦点交接到列表标题并通过 live region 公告 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001、E-A11Y-001 |
| UX-014 | P2 | 无效图片元数据在 attach 前才失败；角色转 worldbook 丢字段无确认 | 在产生上传成本前共享 schema 校验；破坏性转换可确认/撤销 | Closed | client/server 共用图片 metadata schema，在 Blob/normalize 成本前拒绝；角色转 worldbook 通过目标化确认并保留可撤销原值 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001、E-DATA-001 |
| UX-015 | P2 | authoring/master-detail、关系添加、反馈移除等成功路径丢焦点 | 抽取小型 master-detail/overlay focus primitives，补正向行为测试 | Closed | 复用小型 focus-handoff/overlay primitive，authoring master-detail、关系添加、反馈移除成功路径均恢复到稳定相邻控件 | 无；由 pre-push 本地全门禁持续防回归 | E-UX-001、E-A11Y-001 |

### 4.7 模块、契约与验证

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ARC-001 | P2 | publication HTTP contract 多份定义；通用 SWR error 对未来版本 fail-open | transport/domain 单一 strict codec；writer/reader 共用；未来版本关闭失败 | Closed | publication transport/domain 拥有单一 strict codec，writer/reader 共用；受支持历史版本显式迁移，未知未来版本 fail closed | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| ARC-002 | P2 | 文件图无环，但业务模块聚合后形成 12-module SCC | publication 拥有 identity/status；review 单向消费；增加 module SCC gate | Closed | publication 拥有 identity/status，review 单向消费；module-level Tarjan SCC 永久门禁当前输出 `[]`，并与 file graph 同时阻塞 | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| ARC-003 | P2 | 权限、last-admin、Markdown 外链安全策略有重复生产实现 | 每项策略在 owning bounded context 内只有一个实现 | Closed | authorization、last-active-admin 与 Markdown 外链策略各收敛为 owning module 唯一生产实现；import 与 behavior tests 禁止复制 | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| ARC-004 | P2 | App Router adapter 承担 publication 业务编排 | `app/**` 只做 decode/auth/Response/runtime wiring；application service 回模块 | Closed | publication/review application services 已回所属模块；App Router 只保留 decode/auth/runtime wiring/Response，并有 route owning tests | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| ARC-005 | P2 | server barrel 混合公共 API 与有副作用 composition root | focused side-effect-free entry 与显式 `server/runtime` 分离 | Closed | App Router 已改用 focused leaf/runtime entry；架构测试要求混合 server root barrel 引用数严格为零 | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| ARC-006 | P2 | 多个 1,800–3,100 行单元混合状态机、I/O、projection 与生命周期 | 保留 facade，按纯 reducer、I/O coordinator、lifecycle 小步拆分 | Closed | facade 保持兼容；Preview runtime、publication persistence 与 Registry publication 分拆为纯状态/records/requests/snapshots/runtime coordinator，结构基线禁止重新聚合 | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001 |
| TEST-001 | P1 | Rust source 与 committed WASM 可“双绿但发布旧 artifact” | push 前阻塞执行 fmt/clippy/test 与 deterministic rebuild/diff | Closed | fmt/clippy/test/rebuild 与 tracked/untracked artifact drift verifier 已进入 `verify:local`，Husky pre-push 强制执行 | GitHub 自动 CI 按用户决定延期；当前本地 push gate 无剩余 | E-CI-001 |
| TEST-002 | P1 | 默认门禁不含 build、真实 Next browser、db check；没有远程阻塞任务 | 建立完整 push 前本地门禁；外部 provider canary 单独定成本与失败语义 | Closed | `verify:local` 覆盖 check、DB/PG17 lineage、WASM、navigation、build、bundle/trace、真实 HTTP 与 production browser，并由 pre-push 阻塞 | 无；GitHub 自动 CI 按用户决定保持停用，远端 rollout 已在本地门禁后完成 | E-CI-001、E-WEB-001、E-TRACE-001、E-HTTP-001、E-A11Y-001、E-REMOTE-001～002 |
| TEST-003 | P2 | 20 个 route adapter 与 readiness composition 未直接测试 | 自动 route inventory/contract test；readiness ports 可注入 | Closed | route inventory 要求每个 adapter 有 owning contract test；原缺失 adapter 与三个 readyz composition 已补齐，可注入 ports 覆盖成功/失败/无 I/O gate | 无；由 pre-push 本地全门禁持续防回归 | E-ARC-001、E-REG-001 |
| TEST-004 | P2 | PGlite/mock provider 不证明真实多会话与供应商语义 | 增加真实 PostgreSQL 竞争 suite；限额 Preview provider canary | Closed | 官方 PostgreSQL 17.10 fresh/current/combined lineage 与真实双连接竞争均通过，竞争结果为 1 winner/1 loser；两套 Neon 远端 PG17 fresh apply/catalog/readiness 通过 | 无 | E-DB-003、E-REMOTE-001～002 |
| TEST-005 | P2 | ARIA/交互测试大量依赖源码 substring | user-event/Playwright 验证键盘、焦点、announcement 与移动行为 | Closed | APG、pagination、master-detail、overlay、320/360、no-JS、forced-colors 与 reduced-motion 均由行为测试或真实生产浏览器验证 | 无；由 pre-push 本地全门禁持续防回归 | E-NAV-001、E-A11Y-001 |
| TEST-006 | P2 | 没有 bundle、Function trace、WASM、solver、query/step cost budget | 记录修改前后基线，为发布关键路径设置留有余量且可解释的自动预算；全局 coverage threshold 不在本项强制范围 | Closed | bundle/124-route trace、WASM drift、resolver、Draft WAL、image RSS/latency、review payload、Registry bytes、publication replay/query/step cost 均有 owning 自动预算 | 无；由 pre-push 本地全门禁持续防回归 | E-TRACE-001、E-WEB-001、E-DATA-001、E-DATA-006、E-PUB-001、E-CI-001 |

## 5. 目标模块与运行时边界

目标边界由配套 ADR 约束：

- `app/**` 是 delivery adapter，不拥有业务工作流；
- domain/transport codec 跟随所属业务模块；
- static、client、server API 与 runtime composition 使用显式入口；
- server-safe 组件不能通过 `'use client'` barrel 导出；
- application service 可以依赖 domain ports，低层 adapter 不反向导入
  composition root；
- module graph 必须单向；module-level SCC 与 file-level cycle 同时阻塞；
- 大文件拆分以现有 facade 为兼容边界，不借机重写整个系统。

## 6. 资源与失败预算

所有异步和外部资源路径都必须回答：

1. 谁拥有 deadline；
2. 谁拥有 cancellation；
3. 最大并发、最大字节和最大活跃内存是多少；
4. retry 是否会重做已经确认成功的工作；
5. lease 如何续期，进程被终止后如何恢复；
6. command 成功但 projection 刷新失败时用户看到什么；
7. transient failure 后是否可以在不刷新整个页面的情况下重试。

预算必须在 owning module 的 contract/test 中表达，不集中成通用“任务框架”。

## 7. 实施波次

### W0：恢复可信基线

- 修复 REL-004 navigation fixture；
- 为 REL-001 生成并验证一次性 baseline + integrity migration；
- 冻结整改前 bundle/function trace；
- 建立问题 ID 到测试的可追踪清单。

### W1：发布安全与确定性门禁

- 完成 REL-001 选定迁移路径；
- 对齐 REL-002 上位文档与已接受 ADR，并用真实 minimatch 架构测试锁定三 zone
  `"**": false`、当前 PR branch `false`、`dev: true`、`main: false`；
- 将 build、db check、navigation E2E、WASM verify 加入选定门禁；
- 不在此波处理性能重构。

### W2：边界瘦身与公开读路径

- WEB-001、WEB-002、DATA-001、DATA-002、ARC-001、ARC-005；
- 先拆显式 entry/composition，再引入已验证 snapshot cache；
- 保持 URL、cache safety、Registry wire 与准入行为。

### W3：数据库、资源与发布可靠性

- DATA-003 至 DATA-010；
- PUB-001 至 PUB-006；
- 先建立窄 projection/targeted query 和资源 gate，再调整 job/lease 形态；
- schema 改动遵循 expand/backfill/validate/contract。

### W4：Local Preview

- PRE-001 至 PRE-006；
- cancellation 与 Tavern ingress budget 优先；
- compiled catalog、verified capability 和 copy reduction 后续完成；
- 每个切片保持 generation pinning、revision fence 与隐私边界。

### W5：用户操作正确性

- UX-001 至 UX-015；
- 先修数据丢失、误报成功/失败、危险操作和 HTTP 状态；
- 再统一 overlay/master-detail focus、语义组件和视觉 token；
- 不为视觉统一引入第二套组件库。

### W6：模块收敛与长期门禁

- ARC-002 至 ARC-006、TEST-003 至 TEST-006；
- 在行为已由测试保护后拆巨型单元；
- 性能/coverage 预算先观察再阻塞，避免固化错误阈值。

依赖关系为：

```text
W0 -> W1 -> W2 -> W3
             \-> W4
W2 + W3 + W4 -> W5 -> W6
```

W3 与 W4 可在 W2 的显式边界稳定后并行。

## 8. 验证矩阵

### 8.1 接管证据账本

下表是本规格唯一的整改证据索引；数据库 catalog 的 hash/provenance 细节只由
数据库 rebaseline ADR 拥有。W2～W6 的最终全量门禁在同一收口工作树中执行，
并由本次本地里程碑提交固定；后续代码变化必须重新运行对应证据。性能项只有
同时具备修改前后数字和自动预算才可关闭；HTTP 项只有 fresh Next Production
server 的真实响应才可关闭。

2026-07-28 的依赖安全收口没有直接重录失败基线。锁文件 provenance 的差异来自
数据库 reference 提交之后的 minimatch、质量门禁与本轮安全依赖更新；
`@electric-sql/pglite@0.5.4`、`drizzle-orm@0.45.2` 和
`drizzle-kit@0.31.10` 均未变化，刷新锁文件 SHA 后
`db:verify-rebaseline`、current lineage 与 PostgreSQL 17 catalog parity
继续全绿。CSS baseline 的唯一语义差异来自后续删除的测试文件不再向 Tailwind
source scan 提供仅测试使用的 `@container` 与 `backdrop-filter` 类，fresh
产物净少 2 条规则和 3 条声明；生产 CSS/TSX source graph 未变化。完成上述归因
后才刷新 provenance 与 CSS baseline，并再次运行完整本地门禁。

| Evidence ID | 里程碑/工作树 | 精确命令或测量 | 观察结果 | 有效性 |
| --- | --- | --- | --- | --- |
| E-REL-001 | W0/W1 milestone | `pnpm --filter @daoyuan/verification exec vitest run --config vitest.config.ts tests/package-scripts.test.ts` | 真实 `minimatch@10.2.5` 证明三 zone 只允许 `dev`；`main`、当前含 `/` 的 PR branch、其它一级/多级分支均被阻止；pre-push 与 `verify:local` contract 通过 | locally reproducible；未用实际部署试验门禁 |
| E-REL-002 | W1 milestone | migration contract/runner/config Vitest + tooling ESLint + production/test typecheck | 3 files / 31 tests；旧/未来/hash lineage、mutex、timeout、rollback、resume、secret redaction 通过 | locally verified；无远端连接 |
| E-DB-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop db:check` | Drizzle schema/migration catalog 与 phase contract 一致 | locally verified |
| E-DB-002 | W0～W6 milestone | `pnpm --filter @daoyuan/workshop db:verify-rebaseline`；`db:verify-current-lineage` | current journal 15 migrations；second apply 0；catalog difference 0；510 constraints、210 indexes、86/86 hardened functions、95 triggers | locally verified |
| E-DB-003 | W0～W6 milestone | `pnpm --filter @daoyuan/workshop db:verify:pg17` | 官方 PostgreSQL 17.10；fresh/current/replica/combined apply、second apply 0、catalog parity 0；真实双连接竞争 1 winner/1 loser；Draft WAL 预算通过 | locally verified；不证明远端 Provider |
| E-NAV-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop test:e2e:navigation` | 5/5；409 cancel/reload、跨 reload state 与 Escape focus 通过 | locally verified |
| E-WEB-001 | W2～W8 milestone | fresh secretless Workshop/root `pnpm build`；`pnpm --filter @daoyuan/workshop verify:next-build-budgets`；CSS/image/provider owning tests | root 2,690,623 → 591,669 raw（-78.01%）、784,480 → 154,482 gzip（-80.31%）；最新 public high-water 3,016,045 → 1,623,123 raw（-46.18%）、885,273 → 466,771 gzip（-47.27%）；strict budget 通过 | locally verified；由 pre-push 本地全门禁持续验证 |
| E-WEB-005 | W3～W6 milestone | draft coordinator/provider、issues、entry、relations、release focused Vitest；Workshop production/test typecheck；focused ESLint；最终 `pnpm check` | 20 次输入下整 store consumer 20 次、dirty primitive consumer 1 次、无关 editor 0 次 render，controller identity 保持 1 个；同 section flush burst 合并且新输入继续串行保存 | locally verified |
| E-TRACE-001 | W2～W6 milestone | 同一 fresh build 的 124 个 `.nft.json` actual-file audit；exact Sharp/Workflow owner gate；分类 high-water/count budget | high-water 24.23 MiB；仅 step 与 normalize trace Sharp，仅 8 个声明 route trace Workflow；public、health、普通 review/application 均为零；`healthz` 24.39 → 1.77 MiB（约 -92.7%）；>20 MiB 2/124 | locally verified；声明 owner 缺失或非 owner 污染都会失败 |
| E-REG-001 | W2～W6 milestone | materialized reader、snapshot client、maintenance、readiness、authenticated resource、remote preflight/catalog 与 history-adoption focused suites | 已验签 snapshot LRU/singleflight、identity failure eviction、30s 总 deadline/cancel、uncached authenticated probe 均通过；readiness 精确绑定数据库 durable state 与 Blob pointer/Index；既有空 Index 可在 exact journal/provider fence、advisory lock、空 publication state 下 dry-run/幂等 adopt，2 files / 23 tests 覆盖篡改、竞态、部分状态与下一次 publication | locally reproducible；两环境远端 adoption/readiness 见 E-REMOTE-001～002 |
| E-DATA-001 | W3～W8 milestone | identity/review/relation/validation/assets persistence、migration、route 与 Workflow owning suites；image resource harness | pure actor read/lastSeen CAS、bounded review projection、targeted relation query、pool reuse、validation quota/retention/durable execution 与 image permits 均通过；40MP peak RSS 796 → 613 MiB（-23%），本轮 delta 496 MiB，latency 1,115ms，自动预算 704 MiB/15s | locally reproducible；两环境远端 DB 见 E-REMOTE-001～002 |
| E-DATA-006 | W3～W6 milestone | Draft slice domain/storage、authoring/read-model/validation/assets、PGlite migration/invariant focused Vitest；`db:check`；current-lineage；PostgreSQL 17.10 WAL verifier | 15 migrations first apply、second apply 0、catalog diff 0；8,000,261-byte Draft full rewrite WAL 17,013,904 bytes，split write 1,872 bytes（约 9,088× 减少）；split WAL/`pg_stat_wal`/relation growth 各 ≤512 KiB、slice column ≤2 KiB、减少率 ≥16×，immutable base 不变 | locally reproducible；两环境远端 schema parity 见 E-REMOTE-001～002 |
| E-PUB-001 | W3～W6 milestone | publication/maintenance/materialized/persistence/cleanup/Workflow owning suites | per-object durable step、bounded chunks、lease/heartbeat/takeover、remaining deadline、V2 `hasMore` 与 retry recovery 全部通过；100 资产尾部失败 replay 从约 1,600 MiB 降为 16 MiB | locally reproducible；Production build/trace/readiness 见 E-REMOTE-002 |
| E-PRE-001 | W4～W6 milestone | Preview/Tavern/Registry protocol、worker runtime、resolver worker、closure 与 SSR focused suites | nested resolver 可终止过期 solve；Tavern V4 canonical transferable ≤16 MiB；catalog compile-once；verified capability O(1)；closure concurrency 6/32 MiB；rejected Promise identity eviction 均通过 | locally verified |
| E-PRE-002 | W4～W6 milestone | rejected-Promise identity cleanup focused tests | Registry、Preview、Tavern、WASM transient failure 均可原位重试且旧 rejection 不删除新 identity | locally verified |
| E-UX-001 | W5/W6 milestone | review/admin/authoring/private-layout/high-risk/command-outcome/focus owning suites | 决定草稿常驻、有界完整 diff、command/refresh 分态、同账号 refresh 不 remount、stale gate、高风险确认、上传前校验与成功路径 focus handoff 均通过 | locally verified |
| E-UX-002 | W5/W6 milestone | configurations error、intent、SafeReadme、pagination、button contract focused tests | reset/retry、truthful no-JS status、stable README anchor、pagination focus/live 与共享 button 契约通过 | locally verified |
| E-A11Y-001 | W5/W6 milestone | APG/focus/token owning tests；`pnpm --filter @daoyuan/workshop test:e2e:public-production`；应用内浏览器生产构建复核 | Playwright 5 passed / 5 project skips（desktop、320、360、no-JS、forced-colors/reduced-motion）；320/360 无横向溢出，no-JS filter/HTTP navigation 可用，关键触控目标实测 44px，console 0，overlay 0 | locally verified；截图在仓库外 |
| E-HTTP-001 | W5/W6 milestone | `pnpm --filter @daoyuan/workshop verify:http-semantics` against fresh `next start` + signed loopback Registry | disabled=404 且零 Registry I/O；config/fixture publisher/release/package=200；非法/缺失 routes=404；compat redirect=307、准确 `Location`、无 meta refresh | locally verified |
| E-ARC-001 | W6/W8 milestone | `pnpm validate:module-boundaries`；verification 包 vitest suite；route/readiness inventory | 2,726 production sources；module graph SCC `[]`；side-effectful root barrel references 0；policy/publication/persistence/route ownership 与 readiness 全部通过（2026-08-05 精简后 baseline extraction 随 `@daoyuan/architecture` 一并移除） | locally verified |
| E-CI-001 | W1～W8 milestone | GitHub runs `30285317330` / `30291966237` / `30294023604` / `30295812085`；jobs `90041542180` / `90063617918` / `90070447021` / `90076385296`；local RSS/no-cache measurements；workflow removal 与 pre-push owning test | 前三次 run 分别暴露 Catalog timeout、Workshop lint heap OOM、Workshop typecheck heap OOM，均未抵达后续门禁；第四次在 source check 长时间运行后按用户指令强制取消，最终状态为 `completed/cancelled`。2026-07-28 按用户决定删除自动 Quality、`check:ci`/`build:ci`、heap wrappers、Catalog 单 worker 与 300 秒 timeout，改由常规本地并发的 `pnpm verify:local` + Husky pre-push 覆盖完整门禁。旧 `"*"` 规则曾为含 `/` 分支产生 `dpl_5pfngmuQu1AoXQtrqLsBd7Gvf75Q`；改用 `"**"` 且显式拒绝整改分支后，后续 branch/main Git 事件未自动产生实际 Vercel build，PR #2 在本地门禁后合并 | GitHub automatic CI disabled by accepted decision；rollout 见 E-REMOTE-001～002 |
| E-SEC-001 | 2026-07-28 dependency hardening | `pnpm audit:prod`；Sharp/CSS owning tests；fresh `pnpm build` | Next `16.2.12`、PostCSS `8.5.23`、Sharp `0.35.3`；PostCSS 显式 `map: false`；图片在任何 libvips 调用前只允许 JPEG/PNG/WebP signature，并双重 block GIF/TIFF/VIPS loader。Production audit 只剩 `minimatch@3/5/9` CLI/build 路径中的 `GHSA-mh99-v99m-4gvg`，因没有兼容旧 major 的 `brace-expansion` 修复而显式评审忽略；这些路径不接收产品用户 glob，依赖方兼容升级后必须删除例外 | locally verified；审计位于 `verify:local` 首步与 Husky pre-push，不新增 GitHub CI |
| E-ALL-001 | 2026-07-28 current local closure | 当前工作树 fresh 执行 `pnpm verify:local`；其内部覆盖 production audit、`pnpm check`、数据库/PG17、WASM、navigation、字面 `pnpm build`、bundle/trace、HTTP 与 production browser gates | 当前工作树全绿；Catalog 25 files passed / 1 skipped、270 tests passed / 1 skipped；Architecture 9 files / 85 tests；Workshop unit 419 files / 3,243 tests；DB/PGlite/PG17 parity 与 concurrency invariants 通过；Rust 7/7、Navigation 5/5、root build 4/4、HTTP semantics、production browser 5 passed / 5 project skips；40MP peak 602 MiB / 704 MiB | locally verified；本条只引用本轮 fresh 结果，未读取远端 Provider、不执行外部写入。2026-08-05 精简后 PG17 与 40MP 资源预算改为手动命令（`db:verify:pg17`、`verify:image-normalizer-resources`），不再属于 `verify:local` |
| E-EXT-001 | W7 external capability preflight | 可用 connector metadata；Vercel CLI 54.21.1 的 `env`、`blob`、`integration resource` 离线 help；Vercel 官方 secret rotation 文档 | connector/CLI 无 Neon/Blob rotate 操作；环境变量只作用于新 deployment，旧 deployment 保留旧值；maintenance secret 的旧值失效因此必需一次 Preview redeploy | historical blocker；未读取凭据值，未连接项目/Provider/数据库，后由 E-EXT-002 取代 |
| E-EXT-002 | W8 authorization checkpoint | 2026-07-28 用户明确确认及后续操作要求 | 取消 Preview secret 轮换/旧值失效前置条件并接受剩余风险；先允许本地门禁后 push，随后明确授权 GitHub、Workshop Preview/Production 部署与两个精确数据库 rebuild；自动 GitHub CI 保持停用 | authorization scoped；外部执行已按 E-REMOTE-001～002 完成 |
| E-ENV-001 | W9 operator boundary | isolated runner 9 tests；Workshop production/test typecheck；focused ESLint；`pnpm --filter @daoyuan/workshop env:run:production db:preflight:production` | runner 只复制 `.vercel/project.json` 到临时目录、以 `vercel env run --cwd` 注入远端变量、通过 `pnpm --dir` 执行并始终清理；父环境 allowlist 拒绝应用/Provider 变量、`VERCEL_TOKEN` 与其它 token/key；真实只读调用命中 Production provider `dawn-butterfly-89126363`、`neondb`、PG 17.10、journal 15、Registry 四表各 1 行，证明 app-local/exported Preview env 不再覆盖 | locally tested + trusted Production readback；未输出、复制或 hash credential |
| E-REMOTE-001 | W9 Preview rollout | PR branch deployment gate readback；deployment inspect；writer freeze + fresh provider/database/version/journal/row preflight；migration、remote catalog verifier、Registry adoption 与 runtime probes | 验收 rollout 新增的唯一 Preview build 为 `dpl_H6vafTHpHSGcFcWQ6WeWixZxi2g3`，READY，SHA `f6588dbad`；Neon provider `polished-frog-76125629` 的 `neondb` 在 PG 17.10 fresh rebuild 后应用 15 migrations，catalog difference 0；empty Registry generation 5 adoption 后 head/object/request/snapshot 各 1 行且 request succeeded；public/runtime probes 通过 | remotely verified；无 Blob/Redis 删除，无重复 Preview 验收 build |
| E-REMOTE-002 | W9 Production rollout | PR #2 merge；deployment inspect；project pause + temporary exact maintenance firewall；fresh provider/database/version/journal/row preflight；migration、remote catalog verifier、Registry adoption；health/readiness/logs；unpause + firewall cleanup/readback | merge `1c10584a3`；暂停状态产生的 `dpl_fsNRpiDvNfLbKvoR8c2yTZWuvAQx` 为 BLOCKED/buildSkipped、零 build；唯一实际 Production build `dpl_9wGKmdLR5jRYYRy4jpF7ehFhh8uU` READY 并绑定四个 alias。Neon provider `dawn-butterfly-89126363` 的 `neondb` 在 PG 17.10 fresh rebuild 后应用 15 migrations，catalog difference 0；Registry generation 1 adoption 后四表各 1 行且 request succeeded；authoring/downloads/registry readyz 均 204，custom-domain healthz 204，error logs 为空；临时 freeze rule 已删除并只剩原四条 firewall rule，project `paused=false` | remotely verified；无 Blob/Redis 删除，恰好一个实际 Production build |

### 8.2 必跑命令

每个切片先运行最窄测试，合并波次前至少执行：

```text
pnpm verify:local
pnpm --filter @daoyuan/workshop typecheck
pnpm --filter @daoyuan/workshop lint
pnpm --filter @daoyuan/workshop test:unit
pnpm --filter @daoyuan/workshop test:workflow
pnpm --filter @daoyuan/workshop test:e2e:navigation
pnpm --filter @daoyuan/workshop test:e2e:public-production
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-rebaseline
pnpm --filter @daoyuan/workshop db:verify-current-lineage
pnpm validate:module-boundaries
pnpm --filter @daoyuan/workshop verify:resolver-wasm
pnpm --filter @daoyuan/workshop build
pnpm --filter @daoyuan/workshop verify:next-build-budgets
pnpm --filter @daoyuan/workshop verify:http-semantics
pnpm check
pnpm build
```

REL-001 收口中的 rebaseline 子路径还可单独运行
`pnpm --filter @daoyuan/workshop db:verify-rebaseline:pg17`；需要官方
PostgreSQL 17 语义时手动运行覆盖 current lineage 与并发套件的
`db:verify:pg17`。PG17 verifier 固定 `--pull=never` 和无网络容器，只在操作者
已显式缓存 ADR 所列 image digest 后运行；`verify:local` 不隐式下载容器镜像。
`verify:image-normalizer-resources` 作为手动命令保留，不进入本地门禁。

涉及真实外部 provider 的验证必须使用独立命令、唯一前缀、成本上限和
`finally` cleanup；在相关决策确认前不进入普通本地 test。

## 9. 完成条件（已满足）

2026-07-28 的本地与远端证据已经同时满足以下条件，本文状态据此改为
“已实施”：

- REL-001 的新数据库创建与升级路径均通过测试；按已授权流程完成 Preview 与
  Production 重建验收，或记录精确且无法自行解除的外部阻断；
- 所有 P0/P1 问题关闭；
- 所有 P2 问题关闭或由更可靠、具有同等可复验证据的方案取代；
- 公开 404/redirect、审核草稿、command/revalidation、危险操作和移动键盘/焦点
  行为有真实浏览器或行为测试；
- route bundle、Worker、function trace、Registry/DB/Blob/Workflow 成本相对基线
  有测量结果；
- module graph 无不允许的 SCC，schema reader 对未知未来版本 fail closed；
- 完整验证矩阵通过；
- 文档只描述已验证事实，不把 Accepted ADR 写成已部署事实。

## 10. 决策登记

| ID | 问题 | 状态 | 推荐 |
| --- | --- | --- | --- |
| D-001 | Production 是否已经跨过故障 migration，相关历史表如何处置 | Accepted / executed | Preview 与 Production 均经 writer freeze、fresh identity/version/journal/row preflight 后丢弃并重建；当前 PG 17.10、journal 15、catalog parity 0 |
| D-011 | 是否采用一次 migration rebaseline | Accepted / implemented | 当前 baseline pair、本地全门禁与 Preview → Production 两环境 fresh apply/readiness 均已验证 |
| D-002 | 质量整改期间哪些项目允许 Git 自动部署 | Accepted / locked | Wiki、Workshop、Scripts 只允许 `dev`；`"**"`、当前 PR branch 与 `main` 均为 `false`。本次 Production 使用一次获准手动 deployment；`main` 自动部署继续关闭以控制成本 |
| D-003 | 是否增加远程阻塞 CI | Superseded / disabled | 用户于 2026-07-28 决定停用 GitHub 自动 Quality；workflow 与 CI-only 资源预算已删除，由 `pnpm verify:local` + Husky pre-push 替代，恢复 CI 必须另行设计 |
| D-004 | draft 高频写是否需要拆分持久化行 | Accepted / locally verified | 保留 immutable full Draft base，并按 fixed、entry、style owning boundary 写 slice；父行继续拥有全局 revision 与 materialized identity，数据库同事务 invariant 和完整物化复验阻止双事实源 |
| D-005 | Registry 已验证快照采用进程 LRU 还是 Runtime Cache | Accepted / locally verified | 采用有条目/字节上限的 module LRU + identity-safe singleflight；不引入跨实例 Runtime Cache，readiness 明确 bypass |
| D-006 | resolver cancellation 使用 Worker restart 还是 shared atomic epoch | Accepted / locally verified | 使用可终止的 nested resolver Worker + epoch/restart；无需依赖 SharedArrayBuffer/cross-origin isolation |
| D-007 | Tavern wire 是否升级为 transferable canonical bytes | Accepted / locally verified | 当前 Envelope v5 使用发送方 canonical bytes、16 MiB ingress 总预算、transferable 与接收方单次 bounded decode；apply success 传输 source identity 与写后验证的 final snapshot bytes；角色池 replacement source/target carrier 非空，旧对象 wire 不再读取 |
| D-008 | publication asset 重试粒度 | Accepted / locally verified | 单对象稳定幂等 durable step，bounded chunk 只负责调度，不重放已验证对象 |
| D-009 | 高风险 UI 操作确认范围 | Accepted / locally verified | 不可逆、supersede、自封禁/自撤权均使用目标/后果/不可逆性确认；self-action 额外告警 |
| D-010 | P2/P3 是否允许延期 | Accepted | 本任务内全部 P2 逐项验收，不接受延期；无关 P3 不扩入本次范围 |
| D-012 | 公开 Registry 与本地 Preview 是否共用一个 eager Worker | Accepted | 否；同一标签页使用 eager 轻量 RegistrySession 与 lazy PreviewSession，两者绑定同一已验签 generation；不预建第二个 Registry Worker |
| D-013 | 是否继续要求受影响 Preview secret 先轮换 | Accepted / risk waiver | 否；用户于 2026-07-28 明确取消轮换与旧值失效前置条件并接受剩余风险；凭据仍不得出现在日志、仓库或证据中 |
| D-014 | 自动 CI 停用后如何完成 rollout | Accepted / executed | `verify:local` 与 pre-push 通过后合并 PR #2；先单次 Preview build/rebuild/验收，再单次 Production build/rebuild/验收。门禁修复后的 PR/main Git 事件均未自动 build，未用部署试验门禁 |
| D-015 | Production 运维命令如何避免本地 Preview env 覆盖 | Accepted / implemented | 所有受信 Vercel env 命令使用 Workshop isolated runner；禁止从 app root 直接调用 `vercel env run`。runner 只临时复制 project link，不持久化或输出 env，并由 owning tests 与真实 Production preflight 证明 |
