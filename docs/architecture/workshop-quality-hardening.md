# Workshop 质量收敛与整改规格

> 状态：本地实现与 Registry adoption 后的最终全量门禁已收口；前三次 GitHub
> Quality 分别暴露 Catalog timeout、Workshop lint heap OOM 与 Workshop
> typecheck heap OOM。三项稳定化已在本地通过；仅允许 push 当前整改分支
> 复验，Vercel 部署与远端数据库重建仍暂停
>
> 日期：2026-07-27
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
不把凭据转为公开信息，也不允许在任何证据中记录其值或派生标识。用户曾授权
本任务所需的 GitHub 操作以及 Preview、Production 部署，随后把当前操作边界
收紧为只允许 push 当前整改分支，禁止任何 Vercel 部署或重新部署。

前三次 GitHub Quality 分别在 Catalog 重测试 timeout、Workshop lint heap OOM
与 Workshop typecheck heap OOM 上失败，后续数据库、WASM、Playwright、
Production build 与预算步骤均未执行；资源竞争只作为与第一次失败形状一致的
推定根因，不写成已证明因果。第二、三次 push 都没有创建任何 Vercel
check/deployment。当前只允许 push 当前整改分支触发下一次 Quality；禁止
Vercel 部署，远端数据库重建继续等待完整 Quality 通过。
精确 run/job、失败形状和本地稳定化测量统一登记在 `E-CI-001`。

Preview 与 Production 两个精确 Workshop 数据库的数据处置已决定为丢弃并重建，
不再需要重复请求删除授权；该授权不扩张到 Blob、Redis 或其它数据库。数据库
rebaseline 仍必须先冻结 writer、Cron、Workflow、maintenance 与 deployment，
执行逐环境 fresh identity/version/journal/row preflight，并严格按 Preview
验收通过后再处理 Production。任一目标身份不符立即停止。

本地收口后的外部能力复核把阻断进一步缩小为 deployment 授权，而不是实现缺口。
Vercel 的环境变量更新只作用于新 deployment，旧 deployment 继续持有原值；
官方凭据轮换流程也要求在替换环境变量后重新部署，再撤销旧凭据。maintenance
secret 由 Workshop runtime 环境变量读取，因此在 W7 当时明确禁止 deploy 的
授权边界内，无法让既有 Preview deployment 停止接受旧 secret，也无法证明全部
旧值已经失效。当前 Vercel connector 没有 Neon/Blob 凭据轮换操作，本机 Vercel
CLI 的 Blob 与 Marketplace resource 命令也没有 rotate 子命令；相关 Provider
轮换需要使用经过身份验证的 Dashboard/Provider 控制面。为避免产生新旧凭据
混用的半完成状态，W7 没有发起任何项目、Provider 或数据库远端调用。该历史
阻断已由 2026-07-28 的显式风险接受与部署授权取代，不再阻塞 fresh preflight；
Vercel 对旧 deployment 与环境变量的语义见
[Rotating environment variables](https://vercel.com/docs/environment-variables/rotating-secrets)。

## 4. 整改矩阵

严重度表示整改优先级；同一根因只实现一次。状态只使用 `Open`、
`In progress`、`Locally verified`、`External pending`、`Closed` 和
`Superseded`。dirty worktree 中的实现和验证只能作为 candidate，必须在里程碑
提交后重新绑定证据，不能据此标记 `Closed`。

### 4.1 发布与迁移

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REL-001 | P0 | `broken_sister_grimm` 对旧表直接增加无默认值 `NOT NULL` 列；pending + non-empty 数据库无法跨过 | 建立并本地验证当前关系 schema baseline pair；本地全门禁与 GitHub Quality 完整通过后按 Preview → Production 重建并验收 | External pending | baseline + integrity pair、catalog verifier 与 PG17 逐 migration fresh apply已本地验证；轮换前置条件已由显式风险接受取代 | Quality 全绿后执行 freeze、fresh preflight、Preview/Production 重建与验收 | E-DB-001～003、E-CI-001、E-EXT-001～002 |
| REL-002 | P1 | 三个 zone 的 Production 自动部署会在整改尚未完成时扩大未验证变更 | Wiki、Workshop、Scripts 只允许 `dev` Preview；所有其它分支与 `main` 均禁止自动部署，恢复必须显式授权 | External pending | 三 zone 均为 `"**": false`、当前 PR branch `false`、`dev: true`、`main: false`；真实 minimatch owning tests 覆盖含 `/` 的分支与未匹配默认允许语义；最近两次 run 均未创建 Vercel check/deployment | 允许 push 当前整改分支复验；继续禁止 Vercel 部署，Quality 与 Preview/数据库验收通过后才决定是否恢复 `main` Production | E-REL-001、E-CI-001、E-EXT-002 |
| REL-003 | P1 | migration backlog 由 runner 放入单一长事务，含全表回填、普通索引与强锁 | 为未来在线迁移定义 expand/backfill/validate/contract、超时、互斥与 preflight | Locally verified | owned runner 已实现严格 lineage/hash preflight、session mutex、PG17 timeout、逐 migration transaction 和 phase contract | 远端执行只随 REL-001 授权流程进行；普通 build/start/request 不调用 runner | E-REL-002、E-DB-003 |
| REL-004 | P1 | 409 navigation E2E 与当前自定义冲突对话框语义漂移 | 用真实 role/name 操作对话框，验证 cancel、reload、焦点与跨 reload server state | Locally verified | role/name、cancel、reload、跨 reload state 和 Escape focus 均已验证 | 无本地剩余；已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-NAV-001 |

2026-07-27 09:41:06 UTC 的只读 Preview 观察显示
43 张 Workshop 表合计已有 38 行、其中 19 张非空，旧 journal 为 25 条且
waterline 为 2026-07-26T03:10:29.698Z；Production 的 server major、journal
与行数仍未核验。上述行数不再阻止获准的数据丢弃，但只是易失观察，不能代替
执行前 preflight。本地实现与 Registry adoption 后的最终全量门禁已经在当前
HEAD 上通过，凭据轮换门禁已由显式风险接受取代。writer、Cron、Workflow、
maintenance 与 deployment 的冻结属于远端执行
窗口前置条件，尚未开始。仓库中的故障迁移路径
已由一次当前关系 baseline pair 与后续 phased migrations 取代；普通“追加一个
更晚 migration”仍不能修复未来从旧基线升级且尚未跨过故障 migration 的非空
数据库。

### 4.2 客户端性能

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WEB-001 | P1 | root layout 通过宽泛 `'use client'` barrels 拉入完整 editor/preview/shell 图 | Server layout 只依赖 server-safe leaf；client boundary 下推；建立 route bundle budget | Locally verified | root/client boundary 已下推；fresh secretless build 与 raw/gzip route budget 已进入 Quality | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-WEB-001 |
| WEB-002 | P1 | 所有 consumer route 挂载即启动完整 Preview Worker 并加载 Registry | 长驻轻量 RegistrySession 负责验签、generation pinning 与公开读取；PreviewSession、Solver Worker、WASM、Tavern 和本地闭包只在首次真实预览操作时加载 | Locally verified | 公开页只启动轻量 RegistrySession；PreviewSession、nested resolver Worker、WASM、Tavern bridge 与 ReleaseDocument closure 均在首次真实预览动作后创建，lazy-boundary 与构造计数测试锁定该顺序 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-WEB-001、E-PRE-001 |
| WEB-003 | P2 | root CSS 无条件包含 dashboard 样式；图片 `sizes` 高估实际列宽 | route/layout 级 CSS ownership；图片候选与容器、列宽一致 | Locally verified | dashboard、Registry 与 local-preview CSS 由所属 layout 导入；`PackageCardMedia` 使用与容器一致的 responsive `sizes`；320/360 生产浏览器无横向溢出 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-WEB-001、E-A11Y-001 |
| WEB-004 | P2 | Preview context fanout 令所有卡片随完整 snapshot 重渲染并重复线性扫描 | 拆 stable actions/client 与 selection state；建立按 packageId 索引 | Locally verified | per-package external store 与稳定 client/actions 已替代整份 snapshot 广播；选择更新只重渲染对应 package consumer | 无本地剩余；已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-WEB-001 |
| WEB-005 | P2 | draft coordinator 广播整个 store，任一按键拖动无关重型 editor | per-section/primitive selector subscription；稳定 controller identity | Locally verified | coordinator 已提供稳定 snapshot/controller、per-section subscription 与 primitive selector；同 section flush 合并并在全局 revision FIFO 中串行 | 无本地剩余；已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-WEB-005 |

### 4.3 Server、Registry 与数据库成本

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DATA-001 | P1 | server root barrels 让 health/readiness 等轻路由携带 Sharp、Workflow 与完整 Registry | config、read、image、publication、workflow 使用显式 leaf runtime | Locally verified | 124 个 fresh Function traces 已量化；仅 2 个真实 heavy owner 超过 20 MiB，Sharp/Workflow 精确 owner 集合与分类大小预算已进入 Quality | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-TRACE-001 |
| DATA-002 | P1 | 匿名 Registry 请求每次读取 pointer、验签并解析最多 16 MiB Index | 只缓存完成验签的 immutable snapshot；按 descriptor/hash singleflight | Locally verified | module LRU 只保存已完成验签的 immutable snapshot，按 descriptor/hash identity singleflight；条目/字节上限、失败清理与 readiness uncached bypass 均有 owning tests | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-REG-001 |
| DATA-003 | P1 | 常用 actor read 使用 `FOR UPDATE` 并更新 profile/lastSeen | 纯读事务不写库；身份变化才更新；lastSeen 时间窗节流 | Locally verified | GET 身份路径改为无锁纯读；profile 变化与节流窗口内的 `lastSeen` CAS 分离，真实并发与查询形状测试禁止读路径写放大 | 远端数据库只随 REL-001 执行 | E-DATA-001 |
| DATA-004 | P1 | review queue 最坏一页读取、hash、decode 约 800 MiB JSON | 列表读取有界 summary projection；详情才加载完整内容；匹配游标索引 | Locally verified | expand/backfill/validate/contract migration 写入有界 queue projection 与匹配游标索引；列表不再读取完整 Envelope，详情按需加载并受 payload budget 约束 | 远端数据库只随 REL-001 执行 | E-DATA-001、E-DB-003 |
| DATA-005 | P1 | 保存少量关系扫描全站 release，超过 10,000 后非空关系失败 | 只查询目标 package IDs；本地先消解 card components | Locally verified | relation catalog 先在本地消解 card components，再以目标 package ID 集合做窄查询；超过 10,000 个无关 release 的回归仍可保存 | 远端数据库只随 REL-001 执行 | E-DATA-001 |
| DATA-006 | P1 | 900ms autosave 读取、hash 并重写整份 JSONB | 合并高频更新；必要时按拥有边界分行，不破坏权威 snapshot | Locally verified | 整份 Draft Envelope 保留为 immutable base；当前值由 fixed/entry/style owning slices 物化，父行 CAS 与 slice 写入受同事务数据库 invariant 约束；reader 复验 slice 与完整 materialized hash/bytes | 无本地剩余；远端数据库只随 REL-001 的 Quality、freeze、fresh preflight 与 Preview → Production 重建流程执行 | E-DATA-006 |
| DATA-007 | P2 | 每次 DB 操作创建 `Pool(max:1)` 并立即 `end()` | 按运行环境安全复用 module-instance pool，事务仍为请求级 | Locally verified | 数据库 runtime 复用 module-instance client/pool，fatal 后按 identity 清除并重建；事务保持请求级，泄漏与隔离测试通过 | 远端数据库只随 REL-001 执行 | E-DATA-001 |
| DATA-008 | P2 | validation 可无限生成近 8 MiB snapshot/run，缺少 retention 与账户并发上限 | prepare 前 rate/concurrency gate；未冻结历史有数量/字节/时间上限 | Locally verified | 数据库级 account/global admission、snapshot/run 字节与数量上限、受控 retention invariant 及 HTTP 恢复语义已通过 migration/route/workflow tests | 远端数据库只随 REL-001 执行 | E-DATA-001、E-DB-003 |
| DATA-009 | P2 | 40MP Sharp normalization 只有字节配额，无账户级和全局并发门 | Blob fetch 前限流；主图与 LQIP 共用有界计算预算与 deadline | Locally verified | Blob 读取前取得 DB-backed global=2/account=1 permit；主图与 LQIP 共享 45s deadline 并顺序执行，permit 在所有失败路径释放；40MP RSS/延迟自动预算通过 | 远端数据库只随 REL-001 执行 | E-DATA-001 |
| DATA-010 | P2 | validation queued/running 状态仍在用户请求内串行运行规则并反复建连 | 将长执行交给可靠有界 job，或至少复用 client 并按 lease 预算退出 | Locally verified | POST 只执行有界 admission/prepare 并启动 durable validation Workflow；执行按 aggregate deadline、attempt、lease/heartbeat 与 stale claimant fence 恢复 | 远端 Workflow 验收随获准部署；本地 runtime suite 已通过 | E-DATA-001、E-PUB-001 |

### 4.4 Publication 与维护

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PUB-001 | P1 | 最多 100 个资产在一个 retryable step 中顺序处理，晚失败会重放前序成本 | 单资产或小批稳定幂等 step；只读取未验证对象；受控并发 | Locally verified | 每个对象使用稳定 work identity 与独立 durable step，已验证对象直接跳过；bounded chunk 控制调度规模，100 资产尾部失败重放不再重做前 99 个对象 | 远端 Workflow 验收随获准部署 | E-PUB-001 |
| PUB-002 | P1 | cleanup 单批最坏 2,295s，route 预算 300s，5 分钟 lease 无 heartbeat | item 级 lease/heartbeat；按剩余时间 claim；安全提前退出 | Locally verified | item lease、heartbeat、fenced takeover 与 remaining-time claim 已替代 batch `updatedAt`；route 在 300s 前按预算退出并保留可恢复状态 | 远端 Workflow/maintenance 验收随获准部署 | E-PUB-001 |
| PUB-003 | P1 | 非空 Registry 的 CardManifest drift 无迁移路径，并会续签旧目录 | 明确兼容重算/升级路径；drift 成为可观测阻断，禁止静默续旧 | Locally verified | 兼容重算在 publication owning module 执行；不可兼容 drift 成为显式 readiness/publication 阻断，续期不得重签旧 Index | 远端 Registry 验收随获准部署 | E-PUB-001、E-REG-001 |
| PUB-004 | P2 | Blob/fetch timeout 只覆盖响应头，body 可无限挂起 | 统一连接、body deadline 与 reader cancellation | Locally verified | Registry Index、ReleaseDocument 与 authenticated resource reader 均覆盖 headers+body 总 deadline，并在 timeout/failure/finally 取消 reader | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-REG-001 |
| PUB-005 | P2 | readiness 不验证 public Blob token/store 绑定 | 对当前公开 Index 做认证只读 probe，校验 environment/store/origin | Locally verified | readiness 使用独立 uncached authenticated public probe，并把 Blob pointer/Index 与数据库 head、snapshot、verified Index object 的 environment、trust、generation、hash、bytes、URL、ETag 和行身份绑定 | 只在受信手动/保护上下文执行远端 Provider probe；当前禁止 Vercel 部署，远端数据库操作等待完整 Quality | E-REG-001 |
| PUB-006 | P2 | maintenance 成功处理恰好上限项后仍报 queue-limit，并阻塞续期 | 返回显式 `hasMore`；续期与 backlog 处理解耦 | Locally verified | V2 summary 显式返回 `hasMore`，V1 reader 受控迁移；bounded backlog 与 snapshot renewal 解耦，恰好命中 limit 不再误报失败 | 远端 maintenance 验收随获准部署 | E-PUB-001、E-ARC-001 |

### 4.5 Local Preview

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PRE-001 | P1 | supersede 不能取消同步 WASM，过时 solve 阻塞最新动作 | 可中断 epoch 或安全重启 Worker；合并未开始的过时动作 | Locally verified | 同步 WASM 位于可终止的 nested resolver Worker；新 epoch 会合并未开始 intent、终止过期 solve 并重建 worker，最新动作延迟预算有行为测试 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |
| PRE-002 | P1 | Tavern snapshot 在多次 structured clone 后才检查总大小 | 发送方先执行总预算；使用 canonical transferable bytes 单次 bounded decode | Locally verified | Tavern V4 在发送方编码 canonical bytes 并先执行 16 MiB 总预算，以 transferable 单次传输，接收方只做一次 bounded decode | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |
| PRE-003 | P2 | 每次动作重新编译完整 10k release/100k relation catalog | 会话级 immutable compiled catalog；动作只叠加 overlay 与可达子图 | Locally verified | 会话只编译一次 immutable catalog，动作叠加 overlay 并遍历可达子图；compile-count 与大图预算防止退化 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |
| PRE-004 | P2 | Registry 启动重复完整验真，hot guard 每次复制 bytes 并遍历冻结树 | acceptance port 返回不可构造的 verified capability；热路径不复制 | Locally verified | acceptance 返回 module-private verified capability；hot guard 为 O(1) identity check，不再复制 bytes 或重复遍历冻结树 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |
| PRE-005 | P2 | ReleaseDocument closure 64 并发下载且跨边界多轮复制 | 4–6 有界并发/流式 transfer；按实时内存而非仅序列化总量限额 | Locally verified | closure 并发上限为 6，实时 reservation 与 canonical transferable 总预算为 32 MiB；ack 后释放，high-water 与取消路径有测试 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |
| PRE-006 | P2 | 首次 transient failure 永久缓存 rejected Promise | 只缓存进行中与成功；rejection 以 identity check 清除 | Locally verified | Registry、Preview、Tavern 与 WASM 仅缓存进行中/成功 Promise，rejection 按 identity 清除并可原位重试 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-PRE-001 |

### 4.6 使用体验与可访问性

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UX-001 | P1 | review section 首次加载会卸载并清空未提交决定草稿 | 决定表单按 submissionId 常驻；正文局部加载 | Locally verified | 决定表单按 submissionId 常驻，正文 section 使用局部 loading/error state；section 切换与首次加载不会清空决定草稿 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-002 | P1 | reviewer 只见 diff 计数，看不到 before/after/deleted | 有界、按需的完整 diff 与可定位深链 | Locally verified | strict diff endpoint 按 section/深链返回有界 before/after/deleted payload；超限显式截断且不泄漏整份 Envelope | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-003 | P1 | command 成功后 SWR refresh 失败被误报为 command 失败 | 统一 command outcome/revalidation helper；幂等 ID 生命周期正确 | Locally verified | command outcome 与 projection refresh 分态；成功后 refresh 失败显示“操作已成功、视图待刷新”，幂等 ID 只在确认成功后轮换 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-004 | P1 | session revision 作为私有树 `key`，认证刷新卸载全部交互状态 | 只轮换数据 cache scope，不 remount 用户树 | Locally verified | 同 principal 的 session refresh 只轮换 cache scope，不再作为私有树 React key；principal/scope 变化才隔离状态 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-005 | P1 | 配置 error 强制 reload；package intent 失败无就地反馈 | error boundary 优先 reset；动作位置提供持久、可访问反馈 | Locally verified | error boundary 使用 `reset()`，package intent 在原位提供持久 status/retry；browser/behavior tests 通过 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001、E-A11Y-001 |
| UX-006 | P1 | 窄屏底栏链接无 accessible name；搜索/筛选/dialog 关闭后焦点落到 body | 保留 SR 名称；所有 overlay 有 opener、initial focus 与 close restore | Locally verified | 底栏保留可访问名称；搜索、筛选、账户、冲突与高风险 dialog 均保存 opener、设置 initial focus 并在关闭后恢复 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-A11Y-001 |
| UX-007 | P1 | 公开详情使用不存在的 `.c-btn*` class | 统一共享 Button primitive，并以测试保证 class/variant 契约 | Locally verified | `.c-btn*` 已全部替换为共享 `c-button` 契约，源码与渲染防回归测试通过 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-008 | P1 | streamed loading 让动态 notFound 返回 200 soft-404；redirect 退化为 meta refresh | existence/格式判断前不提交流；真实 404 与 HTTP redirect | Locally verified | root streamed loading 已删除；格式/existence 在响应提交前完成，生产服务器对缺失/非法路由返回真实 404，兼容路径返回 307 与准确 `Location`，无 meta refresh | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-HTTP-001 |
| UX-009 | P1 | approve/reject/retry、自封禁/自撤权等高风险操作缺少目标化确认 | 统一高风险确认政策；显示目标、后果、不可撤销性，自操作额外告警 | Locally verified | HighRiskConfirmDialog policy 覆盖 approve/reject/retry、supersede、封禁与撤权，显示目标/后果/不可逆性；self-action 额外告警且需要目标化确认 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-010 | P2 | 管理数据 refresh 失败仍可对 stale data 执行危险操作；409 错误码混同 | 显式 stale 状态并暂停危险操作；按稳定 error code 分支 | Locally verified | stale `{data,error}` 保留只读展示但暂停危险操作；稳定 409 error code 分别展示冲突、最后管理员与版本过期语义 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001 |
| UX-011 | P2 | nested main、缺 skip link、伪 radio/tabs/listbox 键盘模型不完整 | 单一 main；使用原生语义或完整 APG 行为 | Locally verified | 单一 `main` 与 skip link 已锁定；复合控件实现 roving tabindex、方向键、Home/End、Escape 与 focus restore owning tests | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-A11Y-001 |
| UX-012 | P2 | no-JS 移动筛选不可用；reduced-motion、forced-colors、对比和触控目标不足 | SSR 基础能力优先；统一无障碍 token 与行为测试 | Locally verified | SSR form 在 no-JS 移动端可筛选并真实导航；320/360 无横向溢出，forced-colors/reduced-motion 生效，关键触控目标 ≥44px，对比/token 有自动门禁 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-A11Y-001 |
| UX-013 | P2 | “查看更多”实际替换整页；README fragment 无 target；分页无焦点/live | 语义与行为一致；真实锚点；加载、焦点与状态公告完整 | Locally verified | 操作文案与实际 keyset navigation 一致；README 使用稳定 target，分页后焦点交接到列表标题并通过 live region 公告 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001、E-A11Y-001 |
| UX-014 | P2 | 无效图片元数据在 attach 前才失败；角色转 worldbook 丢字段无确认 | 在产生上传成本前共享 schema 校验；破坏性转换可确认/撤销 | Locally verified | client/server 共用图片 metadata schema，在 Blob/normalize 成本前拒绝；角色转 worldbook 通过目标化确认并保留可撤销原值 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001、E-DATA-001 |
| UX-015 | P2 | authoring/master-detail、关系添加、反馈移除等成功路径丢焦点 | 抽取小型 master-detail/overlay focus primitives，补正向行为测试 | Locally verified | 复用小型 focus-handoff/overlay primitive，authoring master-detail、关系添加、反馈移除成功路径均恢复到稳定相邻控件 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-UX-001、E-A11Y-001 |

### 4.7 模块、契约与验证

| ID | 级别 | 问题 | 目标 | 状态 | 当前实现 | 剩余工作 | 证据 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ARC-001 | P2 | publication HTTP contract 多份定义；通用 SWR error 对未来版本 fail-open | transport/domain 单一 strict codec；writer/reader 共用；未来版本关闭失败 | Locally verified | publication transport/domain 拥有单一 strict codec，writer/reader 共用；受支持历史版本显式迁移，未知未来版本 fail closed | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| ARC-002 | P2 | 文件图无环，但业务模块聚合后形成 12-module SCC | publication 拥有 identity/status；review 单向消费；增加 module SCC gate | Locally verified | publication 拥有 identity/status，review 单向消费；module-level Tarjan SCC 永久门禁当前输出 `[]`，并与 file graph 同时阻塞 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| ARC-003 | P2 | 权限、last-admin、Markdown 外链安全策略有重复生产实现 | 每项策略在 owning bounded context 内只有一个实现 | Locally verified | authorization、last-active-admin 与 Markdown 外链策略各收敛为 owning module 唯一生产实现；import 与 behavior tests 禁止复制 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| ARC-004 | P2 | App Router adapter 承担 publication 业务编排 | `app/**` 只做 decode/auth/Response/runtime wiring；application service 回模块 | Locally verified | publication/review application services 已回所属模块；App Router 只保留 decode/auth/runtime wiring/Response，并有 route owning tests | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| ARC-005 | P2 | server barrel 混合公共 API 与有副作用 composition root | focused side-effect-free entry 与显式 `server/runtime` 分离 | Locally verified | App Router 已改用 focused leaf/runtime entry；架构测试要求混合 server root barrel 引用数严格为零 | 无本地剩余；已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| ARC-006 | P2 | 多个 1,800–3,100 行单元混合状态机、I/O、projection 与生命周期 | 保留 facade，按纯 reducer、I/O coordinator、lifecycle 小步拆分 | Locally verified | facade 保持兼容；Preview runtime、publication persistence 与 Registry publication 分拆为纯状态/records/requests/snapshots/runtime coordinator，结构基线禁止重新聚合 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001 |
| TEST-001 | P1 | Rust source 与 committed WASM 可“双绿但发布旧 artifact” | 远程阻塞执行 fmt/clippy/test 与 deterministic rebuild/diff | External pending | fmt/clippy/test/rebuild 与 tracked/untracked artifact drift verifier 已本地通过并进入 Quality workflow；前三次远端 run 均在抵达该步骤前失败 | 当前只允许 push 当前整改分支；下一次 run 必须完成远端整条 Quality，required check 仍待首次成功后设置 | E-CI-001 |
| TEST-002 | P1 | 默认门禁不含 build、真实 Next browser、db check；没有远程阻塞任务 | 建立最小确定性远程门禁；外部 provider canary 单独定成本与失败语义 | External pending | secretless Quality 已覆盖 check、db lineage、WASM、navigation、build、bundle/trace、真实 HTTP 与生产浏览器；前三次 run 分别因 Catalog timeout、Workshop lint OOM 与 Workshop typecheck OOM 失败，三项稳定化已本地收敛 | 当前只允许 push 当前整改分支；下一次 run 必须让全部后续 Quality steps 实际通过，Vercel 部署仍禁止 | E-CI-001、E-WEB-001、E-TRACE-001、E-HTTP-001、E-A11Y-001 |
| TEST-003 | P2 | 20 个 route adapter 与 readiness composition 未直接测试 | 自动 route inventory/contract test；readiness ports 可注入 | Locally verified | route inventory 要求每个 adapter 有 owning contract test；原缺失 adapter 与三个 readyz composition 已补齐，可注入 ports 覆盖成功/失败/无 I/O gate | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-ARC-001、E-REG-001 |
| TEST-004 | P2 | PGlite/mock provider 不证明真实多会话与供应商语义 | 增加真实 PostgreSQL 竞争 suite；限额 Preview provider canary | External pending | 官方 PostgreSQL 17.10 fresh/current/combined lineage 与真实双连接竞争均通过，竞争结果为 1 winner/1 loser | Provider canary 仅在受信手动/保护上下文执行；当前禁止 Vercel 部署，远端数据库操作等待完整 Quality | E-DB-003 |
| TEST-005 | P2 | ARIA/交互测试大量依赖源码 substring | user-event/Playwright 验证键盘、焦点、announcement 与移动行为 | Locally verified | APG、pagination、master-detail、overlay、320/360、no-JS、forced-colors 与 reduced-motion 均由行为测试或真实生产浏览器验证 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-NAV-001、E-A11Y-001 |
| TEST-006 | P2 | 没有 bundle、Function trace、WASM、solver、query/step cost budget | 记录修改前后基线，为发布关键路径设置留有余量且可解释的自动预算；全局 coverage threshold 不在本项强制范围 | Locally verified | bundle/124-route trace、WASM drift、resolver、Draft WAL、image RSS/latency、review payload、Registry bytes、publication replay/query/step cost 均有 owning 自动预算 | 已完成的远端 Quality 均未抵达该步骤；待下一次完整复验 | E-TRACE-001、E-WEB-001、E-DATA-001、E-DATA-006、E-PUB-001、E-CI-001 |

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

| Evidence ID | 里程碑/工作树 | 精确命令或测量 | 观察结果 | 有效性 |
| --- | --- | --- | --- | --- |
| E-REL-001 | W0/W1 milestone | `pnpm --filter @daoyuan/architecture exec vitest run --config vitest.config.ts tests/package-scripts.test.ts tests/quality-workflow.test.ts` | 真实 `minimatch@10.2.5` 证明三 zone 只允许 `dev`；`main`、当前含 `/` 的 PR branch、其它一级/多级分支均被阻止；Quality/package scripts contract 通过 | locally reproducible；未用实际部署试验门禁 |
| E-REL-002 | W1 milestone | migration contract/runner/config Vitest + tooling ESLint + production/test typecheck | 3 files / 31 tests；旧/未来/hash lineage、mutex、timeout、rollback、resume、secret redaction 通过 | locally verified；无远端连接 |
| E-DB-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop db:check` | Drizzle schema/migration catalog 与 phase contract 一致 | locally verified |
| E-DB-002 | W0～W6 milestone | `pnpm --filter @daoyuan/workshop db:verify-rebaseline`；`db:verify-current-lineage` | current journal 15 migrations；second apply 0；catalog difference 0；510 constraints、210 indexes、86/86 hardened functions、95 triggers | locally verified |
| E-DB-003 | W0～W6 milestone | `pnpm --filter @daoyuan/workshop db:verify:pg17` | 官方 PostgreSQL 17.10；fresh/current/replica/combined apply、second apply 0、catalog parity 0；真实双连接竞争 1 winner/1 loser；Draft WAL 预算通过 | locally verified；不证明远端 Provider |
| E-NAV-001 | W0/W1 milestone | `pnpm --filter @daoyuan/workshop test:e2e:navigation` | 5/5；409 cancel/reload、跨 reload state 与 Escape focus 通过 | locally verified |
| E-WEB-001 | W2～W6 milestone | fresh secretless Workshop/root `pnpm build`；`pnpm --filter @daoyuan/workshop verify:next-build-budgets`；CSS/image/provider owning tests | root 2,690,623 → 591,669 raw（-78.01%）、784,480 → 154,482 gzip（-80.31%）；public high-water 3,016,045 → 1,622,877 raw（-46.19%）、885,273 → 466,600 gzip（-47.29%）；strict budget 通过 | locally verified；远端 Quality 后续步骤待执行 |
| E-WEB-005 | W3～W6 milestone | draft coordinator/provider、issues、entry、relations、release focused Vitest；Workshop production/test typecheck；focused ESLint；最终 `pnpm check` | 20 次输入下整 store consumer 20 次、dirty primitive consumer 1 次、无关 editor 0 次 render，controller identity 保持 1 个；同 section flush burst 合并且新输入继续串行保存 | locally verified |
| E-TRACE-001 | W2～W6 milestone | 同一 fresh build 的 124 个 `.nft.json` actual-file audit；exact Sharp/Workflow owner gate；分类 high-water/count budget | high-water 24.23 MiB；仅 step 与 normalize trace Sharp，仅 8 个声明 route trace Workflow；public、health、普通 review/application 均为零；`healthz` 24.39 → 1.77 MiB（约 -92.7%）；>20 MiB 2/124 | locally verified；声明 owner 缺失或非 owner 污染都会失败 |
| E-REG-001 | W2～W6 milestone | materialized reader、snapshot client、maintenance、readiness、authenticated resource、remote preflight/catalog 与 history-adoption focused suites | 已验签 snapshot LRU/singleflight、identity failure eviction、30s 总 deadline/cancel、uncached authenticated probe 均通过；readiness 精确绑定数据库 durable state 与 Blob pointer/Index；既有空 Index 可在 exact journal/provider fence、advisory lock、空 publication state 下 dry-run/幂等 adopt，2 files / 23 tests 覆盖篡改、竞态、部分状态与下一次 publication | locally verified；远端只读/采用命令未执行 |
| E-DATA-001 | W3～W6 milestone | identity/review/relation/validation/assets persistence、migration、route 与 Workflow owning suites；image resource harness | pure actor read/lastSeen CAS、bounded review projection、targeted relation query、pool reuse、validation quota/retention/durable execution 与 image permits 均通过；40MP peak RSS 796 → 613 MiB（-23%），delta 720 → 497 MiB（-31%），最新 latency 967 → 1,173ms（+21.3%），自动预算 704 MiB/15s | locally verified；远端数据库归 REL-001 |
| E-DATA-006 | W3～W6 milestone | Draft slice domain/storage、authoring/read-model/validation/assets、PGlite migration/invariant focused Vitest；`db:check`；current-lineage；PostgreSQL 17.10 WAL verifier | 15 migrations first apply、second apply 0、catalog diff 0；8,000,261-byte Draft full rewrite WAL 17,013,904 bytes，split write 1,872 bytes（约 9,088× 减少）；split WAL/`pg_stat_wal`/relation growth 各 ≤512 KiB、slice column ≤2 KiB、减少率 ≥16×，immutable base 不变 | locally verified；远端执行归 REL-001 |
| E-PUB-001 | W3～W6 milestone | publication/maintenance/materialized/persistence/cleanup/Workflow owning suites | per-object durable step、bounded chunks、lease/heartbeat/takeover、remaining deadline、V2 `hasMore` 与 retry recovery 全部通过；100 资产尾部失败 replay 从约 1,600 MiB 降为 16 MiB | locally verified；远端 Workflow 验收待当前部署暂停解除 |
| E-PRE-001 | W4～W6 milestone | Preview/Tavern/Registry protocol、worker runtime、resolver worker、closure 与 SSR focused suites | nested resolver 可终止过期 solve；Tavern V4 canonical transferable ≤16 MiB；catalog compile-once；verified capability O(1)；closure concurrency 6/32 MiB；rejected Promise identity eviction 均通过 | locally verified |
| E-PRE-002 | W4～W6 milestone | rejected-Promise identity cleanup focused tests | Registry、Preview、Tavern、WASM transient failure 均可原位重试且旧 rejection 不删除新 identity | locally verified |
| E-UX-001 | W5/W6 milestone | review/admin/authoring/private-layout/high-risk/command-outcome/focus owning suites | 决定草稿常驻、有界完整 diff、command/refresh 分态、同账号 refresh 不 remount、stale gate、高风险确认、上传前校验与成功路径 focus handoff 均通过 | locally verified |
| E-UX-002 | W5/W6 milestone | configurations error、intent、SafeReadme、pagination、button contract focused tests | reset/retry、truthful no-JS status、stable README anchor、pagination focus/live 与共享 button 契约通过 | locally verified |
| E-A11Y-001 | W5/W6 milestone | APG/focus/token owning tests；`pnpm --filter @daoyuan/workshop test:e2e:public-production`；应用内浏览器生产构建复核 | Playwright 5 passed / 5 project skips（desktop、320、360、no-JS、forced-colors/reduced-motion）；320/360 无横向溢出，no-JS filter/HTTP navigation 可用，关键触控目标实测 44px，console 0，overlay 0 | locally verified；截图在仓库外 |
| E-HTTP-001 | W5/W6 milestone | `pnpm --filter @daoyuan/workshop verify:http-semantics` against fresh `next start` + signed loopback Registry | disabled=404 且零 Registry I/O；config/fixture publisher/release/package=200；非法/缺失 routes=404；compat redirect=307、准确 `Location`、无 meta refresh | locally verified |
| E-ARC-001 | W6 milestone | `pnpm validate:module-boundaries`；full architecture suite；fresh baseline extraction；route/readiness inventory | 2,727 production sources；module graph SCC `[]`；side-effectful root barrel references 0；Architecture 19 files / 142 tests；baseline、policy/publication/persistence/route ownership 与 readiness 全部通过 | locally verified |
| E-CI-001 | W1～W6 milestone | GitHub runs `30285317330` / `30291966237` / `30294023604`；jobs `90041542180` / `90063617918` / `90070447021`；`TURBO_FORCE=true pnpm check:ci`；Catalog serialized repeats；targeted lint/typecheck RSS measurements；architecture owning tests | 首次 run 只出现 4 个 Catalog timeout，不是业务断言或 drift；第二次 run 的 Workshop type-aware ESLint 在约 1.99 GiB V8 heap 上限 exit 134；第三次 run 已让该 lint 在约 85s 内通过，非 Workshop lint 11/11，但 Workshop `tsc` 在约 2.04 GiB heap 上限 exit 134，typecheck 为 11/12。第二、三次 run 都没有创建 Vercel check/deployment，且三次后续门禁均未执行。Catalog 单 worker、关闭 file parallelism，仅四个重测试调用点使用 300,000ms，5 分钟预算相对最慢本地并发观察至少保留 68× 余量。Workshop lint 与 typecheck 分别隔离并仅为这些进程设置 3,072 MiB old-space；其余 lint/typecheck/test 分阶段以 Turbo 并发 2 执行。定向 typecheck 本地 production 1.39s / 841,891,840 bytes、test 1.54s / 955,121,664 bytes、组合脚本 2.90s / 954,433,536 bytes max RSS。最终 no-cache `check:ci` 为非 Workshop lint 11/11、非 Workshop typecheck 11/11、实际 test tasks 9/9，另有隔离 Workshop lint/typecheck 均通过，module boundaries 2,727，wall time 171.49s；其中 Workshop unit/integration 437 files / 3,310 tests、Workflow 8/8、Architecture 19 files / 142 tests | local stabilization verified；仅允许 push 当前整改分支复验，Vercel 部署与数据库重建继续暂停至完整 Quality 通过 |
| E-ALL-001 | W6 local closure | 当前 HEAD 上执行 `pnpm check`、无 `.env.local` 且移除 Vercel token 子进程环境的 no-cache `pnpm build:ci`、字面 `pnpm build`；复跑数据库、PG17、WASM、image、navigation、bundle/trace、HTTP 与 production browser gates | `check` 34/34 tasks；Workshop unit/integration 437 files / 3,310 tests，Workflow 8/8；fresh root build 4/4；DB/PGlite/PG17 parity、WASM、image 613/704 MiB、Navigation 5/5、最终预算、HTTP 与 desktop/320/360/no-JS/forced-colors/reduced-motion 浏览器矩阵全绿 | locally verified after Registry adoption；本地 env 文件已恢复，未读取或输出应用凭据，未执行 Provider 写入 |
| E-EXT-001 | W7 external capability preflight | 可用 connector metadata；Vercel CLI 54.21.1 的 `env`、`blob`、`integration resource` 离线 help；Vercel 官方 secret rotation 文档 | connector/CLI 无 Neon/Blob rotate 操作；环境变量只作用于新 deployment，旧 deployment 保留旧值；maintenance secret 的旧值失效因此必需一次 Preview redeploy | historical blocker；未读取凭据值，未连接项目/Provider/数据库，后由 E-EXT-002 取代 |
| E-EXT-002 | W8 authorization checkpoint | 2026-07-28 用户明确确认及两次 Quality 后的操作要求 | 取消 Preview secret 轮换/旧值失效前置条件并接受剩余风险；当前允许 GitHub push 复验，但明确禁止 Vercel 部署；Quality 未完整通过前不重建两库 | authorization scoped；仍须完整 Quality、fresh target preflight、freeze 与 Preview → Production 顺序 |

### 8.2 必跑命令

每个切片先运行最窄测试，合并波次前至少执行：

```text
pnpm --filter @daoyuan/workshop typecheck
pnpm --filter @daoyuan/workshop lint
pnpm --filter @daoyuan/workshop test:unit
pnpm --filter @daoyuan/workshop test:workflow
pnpm --filter @daoyuan/workshop test:e2e:navigation
pnpm --filter @daoyuan/workshop test:e2e:public-production
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-rebaseline
pnpm --filter @daoyuan/workshop db:verify-current-lineage
pnpm --filter @daoyuan/workshop db:verify:pg17
pnpm validate:module-boundaries
pnpm validate:architecture-baselines
pnpm --filter @daoyuan/workshop verify:resolver-wasm
pnpm --filter @daoyuan/workshop verify:image-normalizer-resources
pnpm --filter @daoyuan/workshop build
pnpm --filter @daoyuan/workshop verify:next-build-budgets
pnpm --filter @daoyuan/workshop verify:http-semantics
pnpm check
pnpm build
```

REL-001 收口中的 rebaseline 子路径还可单独运行
`pnpm --filter @daoyuan/workshop db:verify-rebaseline:pg17`；最终门禁使用上表
覆盖 current lineage 与并发套件的 `db:verify:pg17`。PG17 verifier 固定
`--pull=never` 和无网络容器，只在操作者已显式缓存 ADR 所列 image digest
后运行；普通 Quality job 不隐式下载容器镜像。

涉及真实外部 provider 的验证必须使用独立命令、唯一前缀、成本上限和
`finally` cleanup；在相关决策确认前不进入普通本地 test。

## 9. 完成条件

只有同时满足以下条件，本文状态才能改为“已实施”：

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
| D-001 | Production 是否已经跨过故障 migration，相关历史表如何处置 | Accepted / preflight pending | Preview 与 Production 的 Workshop 数据已获准丢弃；writer freeze 后仍须分环境即时重验身份、版本、journal 与行数 |
| D-011 | 是否采用一次 migration rebaseline | Accepted / external execution authorized | 当前 baseline pair 与本地全门禁均已验证；轮换门禁由 D-013 取代，仍须 writer freeze 与 fresh preflight 后按 Preview → Production 执行 |
| D-002 | 质量整改期间哪些项目允许 Git 自动部署 | Accepted / locked | Wiki、Workshop、Scripts 只允许 `dev`；`"**"`、当前 PR branch 与 `main` 均为 `false`。Preview 与数据库验收通过后仍须用户显式决定是否恢复 `main` Production |
| D-003 | 是否增加远程阻塞 CI | Accepted / rerun authorized | 主 Quality job 零业务 env、零应用 secrets；前三次 run 的 Catalog timeout、Workshop lint/typecheck heap OOM 均已通过定向 300 秒/3,072 MiB 预算与分阶段限流修复；仅允许 push 当前整改分支触发完整复验 |
| D-004 | draft 高频写是否需要拆分持久化行 | Accepted / locally verified | 保留 immutable full Draft base，并按 fixed、entry、style owning boundary 写 slice；父行继续拥有全局 revision 与 materialized identity，数据库同事务 invariant 和完整物化复验阻止双事实源 |
| D-005 | Registry 已验证快照采用进程 LRU 还是 Runtime Cache | Accepted / locally verified | 采用有条目/字节上限的 module LRU + identity-safe singleflight；不引入跨实例 Runtime Cache，readiness 明确 bypass |
| D-006 | resolver cancellation 使用 Worker restart 还是 shared atomic epoch | Accepted / locally verified | 使用可终止的 nested resolver Worker + epoch/restart；无需依赖 SharedArrayBuffer/cross-origin isolation |
| D-007 | Tavern wire 是否升级为 transferable canonical bytes | Accepted / locally verified | V4 使用发送方 canonical bytes、16 MiB ingress 总预算、transferable 与接收方单次 bounded decode |
| D-008 | publication asset 重试粒度 | Accepted / locally verified | 单对象稳定幂等 durable step，bounded chunk 只负责调度，不重放已验证对象 |
| D-009 | 高风险 UI 操作确认范围 | Accepted / locally verified | 不可逆、supersede、自封禁/自撤权均使用目标/后果/不可逆性确认；self-action 额外告警 |
| D-010 | P2/P3 是否允许延期 | Accepted | 本任务内全部 P2 逐项验收，不接受延期；无关 P3 不扩入本次范围 |
| D-012 | 公开 Registry 与本地 Preview 是否共用一个 eager Worker | Accepted | 否；同一标签页使用 eager 轻量 RegistrySession 与 lazy PreviewSession，两者绑定同一已验签 generation；不预建第二个 Registry Worker |
| D-013 | 是否继续要求受影响 Preview secret 先轮换 | Accepted / risk waiver | 否；用户于 2026-07-28 明确取消轮换与旧值失效前置条件并接受剩余风险；凭据仍不得出现在日志、仓库或证据中 |
| D-014 | Quality 未完整通过后是否继续 push、部署或数据库重建 | Accepted / scoped | 仅允许 push 当前整改分支以复验 GitHub Quality；三 zone 当前分支由 `deploymentEnabled` 显式拒绝且最近两次 run 均未创建 Vercel checks。禁止 Vercel 部署或以部署试验门禁；Quality 全绿前不 drop/rebuild Preview 或 Production |
