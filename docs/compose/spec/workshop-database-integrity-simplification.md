---
feature: workshop-database-integrity-simplification
status: in-progress
updated: 2026-08-29
branch: dev-cf
commits: 5ef703f3ced10453614866ec843d62cd8e385b35..5ef703f3ced10453614866ec843d62cd8e385b35
---

# Workshop Database Integrity Simplification

## Report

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
  parent Batch transition 执行一次；item/source/run 的 deferred trigger 只证明 parent 在同一事务中完成 transition，随后
  立即返回，不再逐 child 重扫 batch。不得为此新增 parent touch、revision、通用 dirty queue 或另一套状态机，并以聚焦
  测试证明 child-only 漂移仍失败、既有计数与 terminal closure 仍有效。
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

- [ ] T1: 冻结所有 JSON producer/reader 与关系 closure 的 owner matrix，并建立边界回归 — acceptance: production direct
  reader 全部经过现有 current codec；新增/迁移测试可分别证明 codec 失败关闭与数据库关系约束，且初始失败原因正是待删
  SQL owner/fan-out 行为（covers: S2, S3, S4, S6）
- [ ] T2: 收敛 ValidationSnapshot、SnapshotSource、ValidationRun 与 SubmissionCandidate 边界 — acceptance: Snapshot 不再由
  SQL 重物化 Draft 或解释 trusted catalog，Run 不再扫描 findings/report/candidate，Submission commit 不再遍历 candidate；
  SnapshotSource 只在 ValidationRun admission 执行一次 parent completeness closure，同时 lineage、immutability、quota、lease/CAS 和提交 fence 回归通过
  （covers: S2, S3, S5; depends: T1）
- [ ] T3: 收敛 Publication Build、PublicationObject 与 PackageRelease closure — acceptance: build seal 只由 parent transition
  触发一次，Release commit 不再重演文档 leaf；单 Build、对象 count/hash/identity、成功 publication fence、public object
  与 private-owner handoff 回归通过（covers: S2, S4, S5; depends: T1）
- [ ] T4: 用关系事实替代可移除的 trigger-depth 例外并审计 Cleanup — acceptance: 不可达分支删除，FK cascade/SET NULL 与直接
  child mutation 的真实数据库矩阵通过；最终仅 trigger-owned private-image ledger 保留必要 depth guard；Cleanup 只在 parent
  transition 做完整 closure，child 仅证明该 transition，且未新增 touch/revision/framework（covers: S5; depends: T1）
- [ ] T5: 原子重建 current-only 数据库生成契约 — acceptance: baseline/integrity、Drizzle schema、snapshots、retained manifest、
  catalog reference/hash/tag 相互一致，无旧 function/trigger alias、追加 migration、compat reader 或孤儿函数（covers: S2-S6;
  depends: T2, T3, T4）
- [ ] T6: 完成本地全量验证并冻结实现范围 — acceptance: S6 所列聚焦、数据库、PG17、全库与构建门禁均有新鲜终态结果，
  已有用户 `AGENTS.md` 修改未被改写或暂存，且没有远端写入（covers: S6; depends: T5）
- [ ] T7: 完成 fresh 独立正确性与复杂度审查 — acceptance: reviewer 五类结论齐全且没有未解决 critical finding；任何有效
  修复均已重新运行受影响验证并复审，不以新增架构掩盖缺口（covers: S1-S7; depends: T6）
- [ ] T8: 完成交付记录 — acceptance: 本规格状态、Report、Journey log 与 reviewed commit range 准确，doc-only finalization
  单独提交，不 push、不部署、不执行远端 rebaseline（covers: S6, S7; depends: T7）
