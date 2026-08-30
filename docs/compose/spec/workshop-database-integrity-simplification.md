---
feature: workshop-database-integrity-simplification
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: 57c3eba83308d057f5dc56a050e08a7e06d57832..4dabb018f6dfa16c835309f9035ad8c4126f5b92, e37e36a66ce449ef245d74fda3fa70bf885f0277..e717aa62b2e9e2d91f4637f915f8c44c509125e3
---

# Workshop Database Integrity Simplification

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Workshop 的 current JSON 领域语义已经收回现有 TypeScript/Zod/canonical owner。
ValidationSnapshot 的 production reader 统一验证原始 canonical hash/bytes、current schema 与关系 lineage；
ValidationRun 的数据库职责只保留 dispatch/claim lease、CAS、状态迁移与 terminal 关系形状，应用 persistence/read
边界负责 Report 的完整 lineage、severity counts、`workflow_start_failed`/`started_at` 生命周期一致性，以及
SubmissionCandidate 必须是当前 Snapshot + passing Report 的唯一确定性投影。

Publication/Release SQL 不再逐字段重演 BuildPlan、ReleaseDocument 或 manifest 的完整领域文档，只保留单 Build、
对象 cardinality/hash/signature identity、跨表 lineage 与成功 publication fence。PublicationObject、SnapshotSource
和 Cleanup 的重复 per-child deferred full scan 已收敛到 parent transition；Cleanup 只有真正改变 parent
`deleted_item_count` 的 terminal item transition 需要同事务 parent write，中间 item 状态仍由既有 immediate guard
拥有，不新增无意义 touch。FK cascade/SET NULL guard 改用 parent disappearance/prune 事实，`pg_trigger_depth()`
从 23 处降至 2 处，仅保护 trigger-maintained private-image reference counters 与 `unreferenced_at`。

最终 catalog 保持 43 tables、539 columns、196 indexes；constraints 从 465 降至 460，functions 从 81 降至 80，
triggers 从 99 降至 95。两个隔离的 reviewed ranges 合计触及 33 个唯一文件，原始 diff 为 +1,447/-1,274；
其中 database/generated contract 净删 625 行，新增主要是现有应用 owner 的持久边界校验、负向回归与本规格，
没有新增持久列、状态、revision/token/touch、role/RLS/ACL、兼容 reader、双路径、dirty queue 或完整性框架。

**Verification**

- `pnpm --filter @daoyuan/workshop typecheck`：PASS。
- `pnpm --filter @daoyuan/workshop lint`：PASS。
- 聚焦 unit：submission-content、runner、cleanup-service 共 41 tests，PASS。
- 聚焦 integration：Validation 最终 20/20、Publication 26/26、Authoring/Cleanup 42/42，PASS；组合目标集
  6 files / 51 tests，PASS。
- `pnpm --filter @daoyuan/workshop db:check`、`db:verify-rebaseline`、`db:verify-current-lineage`：PASS。
- `pnpm --filter @daoyuan/workshop db:verify:pg17`：PASS；PostgreSQL 17.10，current/replica/PGlite catalog
  hash 一致，second apply 为 0，容器无 published host port。
- `pnpm validate:module-boundaries`：PASS，3,531 production sources。
- 原实现冻结点 `4dabb018f` 的 `pnpm check`：PASS，53/53 tasks；并发 merge 后最终修复的 pre-commit
  affected gate 为 28/28 tasks、Workshop 524 files / 4,065 tests、Workflow 8/8、Cloudflare Workers 34/34。
- 原实现冻结点 `4dabb018f` 的 `pnpm build:cloudflare`：PASS，5/5 tasks。构建产生的 20 个 Catalog
  `generatedAt` 纯时间戳差异经逐文件
  核对后恢复，未夹带生成噪音。
- `git diff --check`：实现范围与最终文档均 PASS。
- 独立 reviewer 最终结论：Critical 0、High 0、Medium 0、Low 0；spec compliance、correctness、security/data
  integrity、codebase consistency、test gaps 与 complexity/overengineering 全部通过。
- 本轮没有连接或写入 Preview/Production，没有执行远端 rebaseline、deploy、release、push，也没有修改数据库权限。

**Journey log**

1. 表、函数和 trigger 数量只是定位信号；真正可删除的是数据库对 current JSON 协议的第二套解释，以及 fan-out
   child 对同一 parent closure 的重复扫描。数量下降是结果，不是设计目标。
2. 删除 SQL 深层 JSON 语义前，必须先枚举所有 production raw reader；Snapshot 的 JSON-path shortcut 只有在
   canonical decoder 与 relational lineage owner 接管后才能安全删除。
3. 首轮独立审查在初始减法后发现 Cleanup UPDATE、Candidate 精确投影、BuildPlan 完整 lineage 与 Report
   lineage/count 四个 owner handoff 缺口；修复均落在既有 transaction/codec/view owner，没有补第二套框架。
4. 第二轮审查继续发现 `workflow_start_failed` 会掩盖真实 `started_at`；最终用现有 finalize、persisted decoder
   和 read model 的局部等价断言关闭，并由真实写/读数据库边界回归证明。
5. 仓库没有独立 least-privilege application writer 的 DDL/ACL 证据，因此不能用假设权限替代 private-image
   trigger-owned ledger guard；两处 `pg_trigger_depth()` 是有证据保留的必要复杂度。

## [S1] Problem and objective

Workshop 当前 baseline/integrity 包含 43 张表、81 个函数和 99 个 trigger。数量本身不是问题；真正的复杂度
来自同一 current-only 领域协议同时由 TypeScript/Zod/canonical codec 与 PL/pgSQL 解释，以及同一事务闭包被
每个子行重复执行。最明显的重复包括：数据库重新物化 ValidationSnapshot、遍历 findings 并推导 report/gate、
解释 SubmissionCandidate、逐字段重演 ReleaseDocument/manifest 投影，以及 PublicationObject 等 fan-out 对象的
per-child deferred 校验。

本轮做一次 current-only 原子收敛：应用层成为 Draft、ValidationSnapshot、ValidationReport、
SubmissionCandidate、Publication Build/ReleaseDocument/manifest JSON 语义的唯一 owner；数据库只保留关系谱系、
不可变历史、wire 外层格式、配额/资源账本、lease/CAS/state transition 与真正需要 commit 时观察完整事务的关系闭包。
目标是删除重复语义和重复触发，不以函数或 trigger 数量为 KPI，也不为了降低数量新增 revision、touch、role、
兼容 reader、第二套摘要协议或通用完整性框架。

## [S2] JSON protocol ownership

- 所有 current JSON producer 在写入前必须通过现有严格 Zod schema 与 canonical encoder；所有 production consumer
  必须在使用前通过现有 decoder 校验原始持久 JSON 的 canonical hash、UTF-8 byte count、current schema 和领域
  约束。删除 SQL 语义解析前，先枚举 Snapshot、Report、Candidate、Build、ReleaseDocument/manifest 的直接 reader；
  任何绕过 owner codec 的 reader 必须收回到现有 owner，不创建平行 decoder 或 facade。
- 数据库可以检查 `jsonb` 是对象、current `schemaVersion`、必需 envelope 是否存在，以及持久 hash/byte scalar 的
  基本格式；数据库不再验证 Draft slice、trusted catalog、findings/gate、candidate entries/assets、manifest leaf、
  display field 或其他 Zod 已拥有的领域字段，也不尝试在 PL/pgSQL 重算 JCS/hash/bytes。
- 数据库只有在关闭 JSON 与关系投影的同一事务时，才可从 envelope 提取最小稳定身份集合或数量；这种 closure
  必须只比较已持久关系事实，不重新验证完整文档。能由 scalar、FK、unique/check 或现有关系摘要表达的 closure
  不得继续遍历 JSON。
- 原始数据库 DML 不是受支持的领域写 API。满足外层格式但破坏内部 JSON 语义的行必须在任何应用读取/推进时由
  owner decoder 失败关闭；数据库仍独立阻止跨 package/work item 谱系、历史改写、陈旧 CAS、超额配额和不完整的
  terminal transaction。

## [S3] Validation ownership and lifecycle

- `ValidationSnapshot` insert guard 只保留当前 Draft/workflow/package 的 scalar lineage、revision/source hash、状态与
  锁定前提；删除 SQL 对 Draft slices 的重物化、Snapshot 文档相等性、trusted catalog 与 asset-source 领域结构解析。
  Snapshot hash/byte evidence、immutable history、retention quota、FK/unique 与 prune 边界继续保留。
- `SnapshotSource` 行级 guard 只验证 snapshot/package/draft/private-object 的关系身份、对象可用性和不可变性。Snapshot
  本身没有额外状态机，因此来源集合只在创建首个 parent `ValidationRun` 时由一次 deferred admission closure 读取最小
  对象身份集合并与关系行比较；删除 per-source completeness 绑定，不逐个 source 重跑相同集合校验。
- `ValidationRun` 继续由数据库拥有 queued/running/completed/failed 状态机、dispatch/ack lease、claim generation/token、
  takeover/CAS、attempt/active-run quota、terminal immutability 与结果字段的全空/全有关系形状。SQL 不再遍历 findings、
  重算 severity counts/gate，或解释 report/failure/candidate 的内部字段；timestamp 约束不得依赖 failure JSON code。
- Submission 继续通过 `(validation_run_id, content_hash)`、Snapshot/Draft/workflow lineage、冻结状态、私有对象关系与
  commit-time promotion closure 防止陈旧或跨行提交。`workshop_validate_submission_commit` 不再遍历
  SubmissionCandidate JSON；candidate 到 Submission projection 的完整语义由锁定事务中的现有 application owner 写入，
  数据库只验证每个实际关系行的合法来源及最终关系状态。

## [S4] Publication and release closure

- Publication build seal 只在 parent `release_publication` 的 `object_plan_sealed_at` transition 上由现有 state guard 执行一次。
  删除 PublicationObject insert 与 Build insert 上重复的同一 deferred binding；保留对象行的 immediate identity/state/
  immutability guard。
- seal closure 保留：publication 只有一份 Build、对象 ordinal/cardinality 与计划 count/hash 一致、Build/对象/发布属于
  同一 attempt/package/release、artifact/signature/content hash 身份一致。它不再用 Build envelope 的领域数组重新拥有
  asset/object 规划语义。
- 成功 Publication fence 继续在 parent terminal transition 上一次性验证 workflow/attempt 成功、唯一 PackageRelease、
  Registry/ReleaseDocument/public-object 与私有 owner handoff 等关系终态。Release 写入操作继续锁定上下文并统一写入
  投影；`workshop_validate_package_release_commit` 不再逐字段对照 ReleaseDocument/manifest JSON，而只验证 FK、kind、
  count、hash/signature、对象状态和跨表身份能够表达的关系闭合。
- Publication execution input、authoring snapshot、Build 与 ReleaseDocument/manifest 的深层文档格式归各自现有 codec；
  SQL table check 只保留 current envelope 外层、标量格式和关系 presence，不保留一套较弱的 leaf schema。

## [S5] Deferred fan-out and cascade guards

- `PublicationObject` 与 `SnapshotSource` 按 S3/S4 收敛为一次 parent closure。Cleanup 的完整 batch scan 也只允许由现有
  parent Batch transition 执行一次；会改变 parent counter/terminal projection 的 item/source/run child 写入只证明 parent
  在同一事务完成 transition，随后立即返回，不再逐 child 重扫 batch。不会改变 parent projection 的中间 item 状态由既有
  immediate state guard 独立拥有，不得为它们新增 parent touch、revision、通用 dirty queue 或另一套状态机。聚焦测试必须
  证明 terminal child-only 漂移仍失败、既有计数与 terminal closure 仍有效。
- 当前 integrity SQL 的 23 处 `pg_trigger_depth()` 必须按语义处理，而非全删或全留：不可达的 DELETE 分支直接删除；
  FK `CASCADE`/`SET NULL` 例外在真实 PostgreSQL/PGlite 行为证明后改为“对应 parent 已不存在”或既有 prune predicate，
  使 guard 表达关系事实而不是 incidental nesting depth。直接 child delete/update 且 parent 仍存在必须继续失败。
- 私有图片 `reference_count`、`mutable_reference_count` 与 `unreferenced_at` 是 trigger-maintained ledger；其内部同步写保护
  仍需区分直接写与同步 trigger 写。本轮保留这组 `pg_trigger_depth()`，不以新增数据库 role/ACL 或重建计数模型替代。
  仓库和当前 catalog policy 没有独立 least-privilege application writer，故不得把未部署的权限模型当作删除 guard 的证据。

## [S6] Current-only delivery and verification

- Workshop 未发布；本次直接修改现有 baseline/integrity、Drizzle schema、snapshot、journal-derived catalog reference、
  retained-trigger manifest 与 compatibility hash/tag 的当前终态，不追加兼容 migration，不保留旧 function/trigger alias，
  不写历史 reader 或双路径。
- 测试必须先证明被迁移的 owner 边界：application codec 对持久 JSON/hash/bytes/identity 漂移失败关闭；数据库继续拒绝
  lineage、immutability、state/CAS、quota、terminal closure 违规；parent cascade/SET NULL 成功而直接 child mutation 失败；
  Publication/Snapshot parent closure 每个事务只执行一次且拒绝不完整关系投影；Cleanup child-only 漂移仍被拒绝。
- 验证至少包括聚焦 contract/persistence/database integration、migration/catalog/current-lineage/rebaseline、PostgreSQL 17、
  Workshop typecheck/lint/module boundaries、根级 `pnpm check`、Cloudflare build 与 `git diff --check`。所有重型验证退出后
  才冻结范围交给 fresh reviewer。
- reviewer 必须分别给出 spec compliance、correctness/security/data integrity、codebase consistency/test gaps、
  complexity/overengineering 结论；特别核实删除的是重复 owner，而非 lease、不可变历史、relation closure 或对象 liveness，
  且实现没有用新 abstraction/state/column/framework 抵消所删复杂度。
- 本轮只做本地代码、测试、生成物、文档与 commit；不连接或写入 Preview/Production，不 rebaseline、deploy、release、
  push 或更改外部数据库权限。

## [S7] Out of scope

- 不合并、拆表或重命名业务领域，不重写 Validation、Submission、Publication、Cleanup workflow，也不改变公开 API/URL。
- 不删除 canonical hash/byte evidence、Snapshot/Report/Candidate 持久记录、关系投影、lease/CAS、quota/GC ledger、
  immutable audit history、成功发布 fence 或现有数据库 transaction closure。
- 不追求预设的 table/function/trigger 目标数；保留复杂度只需有明确并发、关系或生命周期 owner，不因本轮减法而被视为失败。
- 不设计未来发布后的 migration 策略，不增加 role/RLS/ACL 架构，不处理远端历史数据或操作远端基础设施。

## Tasks

- [x] T1: 冻结所有 JSON producer/reader 与关系 closure 的 owner matrix，并建立边界回归 — acceptance: production direct
  reader 全部经过现有 current codec；新增/迁移测试可分别证明 codec 失败关闭与数据库关系约束，且初始失败原因正是待删
  SQL owner/fan-out 行为（covers: S2, S3, S4, S6）
- [x] T2: 收敛 ValidationSnapshot、SnapshotSource、ValidationRun 与 SubmissionCandidate 边界 — acceptance: Snapshot 不再由
  SQL 重物化 Draft 或解释 trusted catalog，Run 不再扫描 findings/report/candidate，Submission commit 不再遍历 candidate；
  SnapshotSource 只在 ValidationRun admission 执行一次 parent completeness closure，同时 lineage、immutability、quota、lease/CAS 和提交 fence 回归通过
  （covers: S2, S3, S5; depends: T1）
- [x] T3: 收敛 Publication Build、PublicationObject 与 PackageRelease closure — acceptance: build seal 只由 parent transition
  触发一次，Release commit 不再重演文档 leaf；单 Build、对象 count/hash/identity、成功 publication fence、public object
  与 private-owner handoff 回归通过（covers: S2, S4, S5; depends: T1）
- [x] T4: 用关系事实替代可移除的 trigger-depth 例外并审计 Cleanup — acceptance: 不可达分支删除，FK cascade/SET NULL 与直接
  child mutation 的真实数据库矩阵通过；最终仅 trigger-owned private-image ledger 保留必要 depth guard；Cleanup 只在 parent
  transition 做完整 closure，child 仅证明该 transition，且未新增 touch/revision/framework（covers: S5; depends: T1）
- [x] T5: 原子重建 current-only 数据库生成契约 — acceptance: baseline/integrity、Drizzle schema、snapshots、retained manifest、
  catalog reference/hash/tag 相互一致，无旧 function/trigger alias、追加 migration、compat reader 或孤儿函数（covers: S2-S6;
  depends: T2, T3, T4）
- [x] T6: 完成本地全量验证并冻结实现范围 — acceptance: S6 所列聚焦、数据库、PG17、全库与构建门禁均有新鲜终态结果，
  已有用户 `AGENTS.md` 修改未被改写或暂存，且没有远端写入（covers: S6; depends: T5）
- [x] T7: 完成 fresh 独立正确性与复杂度审查 — acceptance: reviewer 五类结论齐全且没有未解决 critical finding；任何有效
  修复均已重新运行受影响验证并复审，不以新增架构掩盖缺口（covers: S1-S7; depends: T6）
- [x] T8: 完成交付记录 — acceptance: 本规格状态、Report、Journey log 与 reviewed commit range 准确，doc-only finalization
  单独提交，不 push、不部署、不执行远端 rebaseline（covers: S6, S7; depends: T7）
