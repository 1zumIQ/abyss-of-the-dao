---
feature: workshop-review-publication-flow-convergence
status: delivered
updated: 2026-08-25
branch: preview-cf
commits: f98c5e1096dc355f7341388353aa3ed9fdb31a77..7cf0448cb8562234510bf713421ed43380eb958a
---

# Workshop Review and Publication Flow Convergence

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — 作者提交入口现在只接受与当前草稿 revision 一致、已经完成且服务端
`canSubmit` 的完整校验；其他状态只显示下一步动作，不再发起必然失败的提交。审核侧完整删除了不参与
权限或决定并发的 advisory claim，包括数据库表/约束、持久化、HTTP、codec、缓存、UI 和测试闭包；
决定权限、immutable snapshot、mutation token 与事务 CAS 继续作为唯一权威边界。本次完整实现范围为
68 个文件、950 行新增、2080 行删除，净减少 1130 行，没有兼容 reader、alias、双写或替代 claim
状态机。

publication 现在由一个共享投影统一解释作者、审核任务列表和审核详情的 aggregate/latest-attempt、
execution/Registry/dispatch lease 与安全 failure。已确认的 provider 启动失败直接结束现有 attempt 并显示
稳定安全错误；活动 dispatch lease 同时约束 UI 与锁内 manual retry。Provider port 返回值从 `unknown`
通过唯一权威 run-ID Schema 解码，非法对象、缺失 identity、非规范 Unicode 或抛错属性都进入现有
不可重试 contract failure。实现继续采用显式人工恢复，没有新增 Queue、Cron、outbox、scanner、后台
reconciler 或第二套发布状态。

**Verification** — 聚焦 publication contract/request/persistence 测试最终 39/39，通过 dispatcher 与
publication 集成测试 34/34；Workshop 全量 unit 为 513/513 文件、3968/3968 测试。Workshop typecheck、
完整 ESLint、3458 个 production source 模块边界、数据库 `db:check`、本地 current rebaseline 校验
（44 tables / 570 columns / 102 triggers）、Cloudflare build 与 `git diff --check` 全部通过。最终实现
提交钩子为 26/26 tasks，affected suite 为 194 files / 1403 tests，另含 Workflow 8/8 与 Cloudflare
provider 18/18。全新独立终审逐项检查 spec compliance、correctness 和 codebase consistency，结论为
无 actionable finding、无未解决 critical，且确认没有过度测试或过度设计。

全程没有启动真实 publication、点击真实审核或重试、修改 Preview/Production Neon、R2、Registry、
Queue 或 Workflow，也没有部署或 push。由于 claim table 已从 current-only schema 删除，Preview 数据库
rebaseline 与匹配 Worker 发布仍是需要单独授权的后续运维操作，不属于本地代码交付。

**Journey log**

1. 最初的提交按钮失败回归明确了现有产品是“先完成完整校验，再显式提交审核”的两阶段流程；修复因此
   只收紧可见入口，未增加 persisted submit intent 或第二个提交状态机。
2. claim 删除必须同时收敛 Drizzle schema、两段 consolidated migration、snapshots、数据库 reference 与
   deployment compatibility fingerprints；采用 current-only 原子删除，没有历史兼容路径。
3. 第一轮全量 unit 暴露 current database catalog fingerprint 仍指向旧 claim schema；更新当前基线后
   全量重跑通过，没有隐藏旧表或跳过校验。
4. 首次独立审查发现不可重试 provider-contract failure 会被旧 browser retry invariant 拒绝；失败回归先
   复现 list `data_integrity` 和 detail codec 抛错，再让 list/detail 共同绑定 failure retryability 与 lease。
5. 第二次独立审查发现 dispatcher 静态信任 provider result 且维护较弱手写 run-ID 校验；`null`、非 NFC
   与抛错 getter 的红灯证明后，接口改为 `unknown` 并复用唯一权威 Schema。最终新鲜终审无发现。

## [S1] Problem

Workshop 的创作、审核和发布路径存在四个相互放大的契约缺口：作者页虽然已经计算“当前完整校验可用于提交”，却没有用它约束“提交审核”按钮，因此未校验、校验失败或报告过期时仍会发起一轮提交时校验；审核领取不参与权限、决定写入或并发控制，却维护了独立的租约、审计、HTTP、缓存和 UI 状态机；发布 Workflow 启动失败只写入内部 dispatch 字段，作者与审核者消费的 publication 投影看不到失败；人工重试又没有把正在进行的 dispatch lease 视为并发栅栏，可能在 provider 启动尚未返回时提前废弃当前 attempt。

这些问题让同一事实出现多套解释：作者页直接解释 aggregate publication 状态，审核页解释 aggregate 与 latest attempt 的组合，dispatch 层另外保存不可见失败，claim 又提供看似互斥但实际不互斥的协作状态。修复必须收敛 owner 和数据流，不能再增加补丁状态、兼容别名、第二个 outbox 或后台恢复器。

## [S2] Validated submission boundary

- “提交审核”只在当前 draft revision 的完整校验已经 `completed`、报告仍匹配当前草稿、gate 为 `passed` 且服务端投影 `canSubmit` 时可用。未校验、排队、执行中、服务故障、报告过期或 gate 未通过时，客户端不发送提交请求；服务端现有权威校验保持不变。
- 作者页为每一种不可提交状态给出可操作说明：先运行校验、等待当前校验、重新校验、修复错误后重新校验，或已经可以提交。校验按钮仍允许作者主动重新验证当前草稿；活动校验、冻结草稿和进行中的 mutation 继续锁定冲突操作。
- 提交仍冻结经过提交时证据绑定的当前 revision。客户端禁用只是减少必然失败和重复工作，不替代 revision CAS、快照绑定或服务端 gate。

## [S3] Review concurrency and claim removal

- 删除 advisory review claim 的完整产品与代码闭包：领取表、数据库 guard/index/FK、持久化查询与 mutation、审计 envelope/event、领域与浏览器 codec、HTTP route/handler/error、SWR invalidation、UI control、展示逻辑及专属测试。
- 审核队列和详情不再携带 `advisoryClaim`。审核者直接阅读并提交决定；权限校验、不可变 submission snapshot、浏览器 mutation token 与决定事务中的 snapshot/decision CAS 是唯一并发与授权边界。
- Workshop 尚未发布，review contracts、数据库 schema、当前两段 consolidated migration 与所有 producer/consumer 同一 closure 更新。旧 claim bytes 和表不提供 reader、迁移、alias、双写或 grandfathering；远端数据库仍需另行获得授权后按既有 rebaseline 流程清理，本功能不执行远端写入。

## [S4] One visible publication projection

- publication 模块拥有唯一的用户可见状态投影。它组合 aggregate、latest attempt、执行 lease、Registry lease、dispatch lease 和最新活动时间，输出 `pending | running | failed | succeeded`、是否允许人工重试、最早可重试时间及更新时间。
- 审核发布列表、审核发布详情和作者 editor read model 全部消费该投影，不再各自从 aggregate status 推断展示状态。aggregate 与 latest attempt 在 post-commit dispatch、首次启动失败和人工重试登记之间允许存在的短暂合法差异只在 publication owner 中解释。
- 作者投影只暴露作者需要的安全字段和持久化 publication failure，不暴露 reviewer capability、内部 dispatch failure、provider 原始异常、stack、Workflow payload、租约 token 或运行身份。

## [S5] Explicit manual recovery after dispatch failure

- 显式地址的 Workflow dispatcher 返回结构化、已确认的 dispatch outcome。provider 未启动、返回非法 run identity、Development 禁止 publication 或目标已被并发处理都作为普通结果表达；只有数据库读取/写入等无法确认持久状态的异常才抛出。
- publication provider 启动失败会在 dispatch claim 仍有效时结束当前 attempt，并写入现有 browser-safe publication failure。瞬时不可用投影为可人工重试的 `PUBLICATION_WORKFLOW_START_FAILED`；terminal environment/contract failure 保留各自当前分类和 retryability。若 Workflow 已经并发取得执行权而失败写入丢失栅栏，dispatcher 不伪造失败，后续权威读会显示真实 running/terminal 状态。
- 审核批准和 publication retry 调用方不再 blanket catch 后假定 dispatcher 已安全落库。批准决定依旧先提交，随后等待结构化 dispatch；人工 retry 随后读取权威 publication 状态。持久化异常按 mutation outcome unknown 路径对外失败，不把未证实状态包装成成功。
- 用户选择显式人工恢复：本功能不扫描、自动重试或 reconcile durable work，不新增 Queue、Cron、outbox、定时器或后台消费者。

## [S6] Dispatch lease is a retry fence

- pending attempt 的活动 dispatch lease 与 running publication 的执行/Registry lease 一样阻止人工重试。publication 可见投影在数据库时钟证明 lease 过期前返回 `canRetry: false` 和准确的 `retryAvailableAt`。
- `registerManualRetry` 在同一 publication lock 下再次检查活动 dispatch lease；陈旧页面、并发请求或绕过 UI 的调用在 lease 到期前都得到 state conflict，不能 supersede 正在启动的 attempt。
- lease 到期且没有执行/Registry blocker 后，审核者可登记一个新的 immutable manual attempt；已有 attempt identity、Workflow first-step fence 和 release/Registry CAS 语义保持不变。

## [S7] User-facing recovery semantics

- 作者页在可见 publication failure 时明确说明审核决定仍有效，并由有权限的审核者在“发布任务”中重试；不再对作者使用“稍后可以重试”这种权限主体不明的文案。
- 审核发布列表和详情继续复用现有 failure notice、status presentation 与 retry 组件。dispatch 失败必须以稳定 failure code、安全消息和正确 retry availability 出现在这些既有表面，不增加并行告警组件。
- 当前 UI 继续通过可访问名称、`role="status"` / `role="alert"`、disabled state 和链接表达行为；测试不绑定私有 DOM、CSS 数值或完整易变文案。

## [S8] Verification and operational boundary

- bug fix 先建立失败回归：未通过当前校验时按钮仍可点击、provider 启动失败不可见、活动 dispatch lease 允许 retry、作者错误解释 publication 状态。随后实现修复并证明相同测试通过。
- 聚焦验证覆盖 authoring controls/read model、review transport/request/API/UI、publication visible projection/persistence、workflow dispatch service 和 current migrations；再顺序运行 Workshop unit/typecheck/lint、数据库 contract/本地 rebaseline 校验、模块边界及必要的 Cloudflare build。
- 不启动本地或远端 publication、不点击真实审核/重试、不修改 Preview/Production Neon、R2、Registry、Queue 或 Workflow，不部署、不 push。Preview 数据库 rebaseline 与匹配 Worker 发布是本地代码交付后的独立授权操作。

## [S9] Out of Scope

- 不重新设计审核权限、moderator/admin 的 package-type capability、决定 mutation token、submission snapshot CAS 或审核反馈模型。
- 不增加实时多人 presence、锁、WebSocket、协作光标或替代 claim 的新状态机。
- 不实现自动 dispatch/retry/reconciliation，也不删除 validation 所需的 dispatch 机制。
- 不改变 publication Workflow 内部执行 lease、Registry CAS、artifact build/publish、清理和成功终态语义。
- 不执行数据库 rebaseline、远端失败 lineage 恢复、真实发布验收、部署或 push。

## Tasks

- [x] T1: 收紧作者提交边界并穷尽不可提交反馈 — acceptance: 只有当前完整校验通过且 `canSubmit` 时“提交审核”可用；其余状态不会发送提交请求并显示下一步动作；服务端 gate/CAS 保持权威 (covers: S2, S7, S8)
- [x] T2: 删除 advisory review claim 的 current-only 完整闭包 — acceptance: review queue/detail、HTTP、service、persistence、schema、consolidated migrations、UI 和缓存中不存在 claim producer/consumer；决定权限与 snapshot token/CAS 回归继续通过 (covers: S3, S8; depends: T1)
- [x] T3: 统一 publication 用户可见投影并接入作者读模型 — acceptance: author、review list/detail 对 aggregate/latest-attempt 合法差异得到同一状态；失败只读取经过 hash/codec 校验的安全 failure (covers: S4, S7, S8)
- [x] T4: 将 publication dispatch 启动失败落为可见人工恢复状态 — acceptance: transient provider start failure 结束当前 attempt 为可重试失败；expected dispatch outcome 不依赖异常；调用方不 blanket catch；持久化异常不被报告为成功 (covers: S5, S7, S8; depends: T3)
- [x] T5: 将活动 dispatch lease 纳入 retry fence — acceptance: list/detail 在 lease 到期前 `canRetry: false` 且提供可重试时间；持久化 registration 对陈旧/并发请求同样返回 conflict；到期后仍可登记一次新 attempt (covers: S6, S8; depends: T3, T4)
- [x] T6: 更新当前架构说明并完成顺序验证与独立评审 — acceptance: 相关聚焦测试、Workshop unit/typecheck/lint、数据库 contract/本地 rebaseline、模块边界和必要 build 通过；独立 reviewer 分别检查 spec compliance、correctness、codebase consistency 且无未解决 critical finding (covers: S3, S8, S9; depends: T1, T2, T3, T4, T5)
