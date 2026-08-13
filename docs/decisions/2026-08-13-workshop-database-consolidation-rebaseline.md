# ADR：Workshop 数据库去重、血缘归一化与可恢复 rebaseline

> 状态：Accepted（2026-08-13 完成设计审查；同日按审查意见补强七处，尚未实施）
>
> 日期：2026-08-13
>
> 实施边界：本文接受大范围代码与数据库重构，以及在精确冻结和重新核验后对
> Workshop Preview/Production 数据库执行 drop/recreate。本文本身不授权部署、
> 远端写入、数据库删除、Blob/R2/Redis 处置或 Workflow 终止；这些动作仍需在执行
> 前由用户单独明确授权。
>
> 数据平台事实源：
> [`workshop-content-platform.md`](../architecture/workshop-content-platform.md)；
> Schema 演进事实源：
> [`schema-evolution.md`](../architecture/schema-evolution.md)
>
> 前次基线 ADR：
> [`2026-07-27-workshop-prelaunch-database-rebaseline.md`](./2026-07-27-workshop-prelaunch-database-rebaseline.md)

## Context

Workshop 当前 Drizzle schema 有 46 张表、672 列。现行 15 条 migration
（baseline/integrity pair + 13 条 phased migration）最终形成 510 个约束、
210 个索引、86 个 hardened function 和 95 个 trigger。

2026-07-27 已经对数据库做过一次可丢数据的 rebaseline。因此当前复杂度并不主要来自
“迁移文件太旧”，而是近期 hardening 中主动形成的三类结构：

1. 同一不可变事实沿
   `ValidationSnapshot → ValidationRun → Submission → ReviewDecision →
   ReleasePublication → PublicationBuild → PackageRelease` 逐层复制；
2. 同一 payload 同时保存在 JSON envelope、扁平列和子表，再用复合
   FK、巨型 CHECK、读时互验和 deferred trigger 证明副本相等；
3. Neon 事务与 Workflow/Blob/R2 外部副作用之间采用请求内 best-effort dispatch，
   部分 committed work 缺少自动恢复入口。

问题不等于“表越多越差”。严格 1:1、字段相似或只有两列，都不能单独证明应该合表。
本 ADR 的目标是减少重复事实、伪多态和不必要的一致性证明，同时保留对并发、不可变事实、
外部副作用和不同写入热度有价值的表边界。

用户于 2026-08-13 接受：

- 可以进行大范围重构；
- 可以不保留 Preview/Production 中现有 Workshop 数据；
- 可以用一次不兼容的 stop-the-world cutover 切换到新 baseline；
- 设计优先现代、简洁、可维护，不以兼容无价值的数据库历史为目标。

该接受不意味着可以在当前文档任务中执行任何远端动作。

## Decision drivers

- 每类业务事实只有一个 canonical owner；其它表示是可删除的读投影。
- 关系模型优先直接父级 FK 和第三范式，不保存可由稳定不可变父行推导的整条血缘。
- 保留真正表达 cardinality、类型、所有权、租约、fence 和提交闭包的约束。
- 同一 PostgreSQL 内的业务变更必须原子提交；跨 PostgreSQL/Workflow/Blob 的流程必须
  可幂等重放和自动恢复，不能伪装成一个分布式 ACID 事务。
- JSON 边界由 Zod codec、当前版本 writer、canonical hash 和 fail-closed reader
  负责；数据库不重复实现整份 JSON Schema。
- 表数量、函数数量和 trigger 数量是结果指标，不是设计目标。
- drop/recreate 必须可停止、可核验，并对被保留的 R2/Blob 状态有明确处置。

## Scope and non-goals

本次包含：

- 删除已证明的死表和纯双写表；
- 归一化审核、校验、发布与 release 血缘；
- 为 publication plan、build result 和 package release 划定唯一事实源；
- 收缩仅服务于历史数据库行的兼容分支；
- 修复 Validation/Publication 从数据库提交到 Workflow 启动之间的 durable dispatch；
- 建立新的 baseline/integrity pair 和适用于“目标结构主动变化”的验证契约。

本次不包含：

- 把 `workshop_package_release_assets`、`workshop_release_publication_objects`
  与 Registry object ledger 合成一个多态 object 表；本次会删除前两者之间重复的
  physical descriptor，但保留各自表边界；
- 改变公开 URL、request/response schema、Auth/session、RBAC、`.dymod`、
  Registry Index、RegistrySnapshot 或 ReleaseDocument wire contract；第 9 节明确修正的
  post-commit dispatch 错误语义除外；
- 删除或改写现有公开 R2/Blob 对象；
- 把 rebaseline 变成周期性 migration squash 机制；
- 为追求更少表而创建通用 Entity-Attribute-Value、多态 FK 或单表状态机。

## Findings

### F1：四张表可以确定删除

#### `workshop_configurations`

- 生产代码没有数据库读写；
- `/workshop/api/configurations/**` 已是固定 retired response；
- 数据平台事实源明确其为待退役实现。

只删除数据库表和失效的 persistence fixture。退役路由继续保留，以保持既有 URL/API
行为。

#### `workshop_review_feedback`

`workshop_review_decisions.details_envelope` 已保存有界、按序的完整 feedback 数组。
当前写路径又逐条写入 `workshop_review_feedback`，读路径再验证两份数据完全相等。

决定保留 decision envelope 作为唯一事实源，删除 feedback 子表。`detailsHash` 覆盖完整
数组；写前和读后继续通过当前 Zod codec 验证，数据库保留 envelope 版本、outcome、
长度上限和总字节上限，不再逐字段重写同一 JSON Schema。

#### `workshop_validation_rules` 与 `workshop_validation_ruleset_rules`

校验规则由代码拥有，当前运行时只根据
`workshop_validation_rulesets.descriptor_envelope` 核对并执行 sealed ruleset。
descriptor 已包含按 ordinal 排序的 rule identity、version、definition hash、severity
和 target。两个成员表没有独立查询消费者，只是 descriptor 的第二份关系表示。

决定保留 `workshop_validation_rulesets` 作为不可变 provenance ledger，删除两个成员表。

### F2：build 重复存在，但 canonical owner 需要重新划分

当前 `workshop_package_releases` 复制
`buildPlanEnvelope/buildPlanHash/buildEnvelope/buildHash/buildProfileHash`。
`workshop_publication_builds` 并不拥有 `buildPlanEnvelope`，所以不能笼统地说五列都已经
在 builds 表中。

目标所有权固定为：

| 事实 | Canonical owner |
|---|---|
| 批准后冻结的 publication/build plan | `workshop_release_publications.input_envelope` + `input_hash` |
| 某次 fenced execution 产生的 build result | `workshop_publication_builds.build_envelope` + `build_hash`，并保存 `buildPlanHash/buildProfileHash/objectInventoryHash` 绑定 |
| 对外发布后的 package release 身份、manifest、artifact 和 availability | `workshop_package_releases` |

`workshop_package_releases` 删除上述五列副本，通过
`releasePublicationId` 和 `buildId` 读取 canonical plan/result。

### F3：validated candidate 和物理对象也存在重复副本

- validation run 完成时已经冻结
  `submissionCandidateEnvelope/submissionContentHash/submissionPayloadBytes`，
  submission promotion 又把三者复制到 submission；
- verified publication object 已经拥有 Blob store/path/URL/ETag/hash/bytes/image
  metadata，package release artifact 和 release asset 又分别复制同一 physical
  descriptor。

这些副本都可以通过稳定、不可变的直接 FK 读取，不属于为了审计必须保留的独立快照。
Validation run 是 validated candidate 的 canonical owner；release publication object
是发布物理对象的 canonical owner。Blob cleanup item 例外：它必须在 source aggregate
被删除后独立完成补偿，所以复制的是 detached cleanup instruction，不是普通读投影。

### F4：真正的大头是传递性血缘

当前下游表重复存储上游可推导字段，并为此创建 9～14 列复合 FK/unique。目标不是设置
一个新的“全血缘 hub”，而是每层只引用直接父级；只有参与真实唯一性、索引、类型约束或
稳定公共路径的字段才允许作为关系投影保留。

### F5：两个 committed work 存在自动恢复缺口

- Validation：`validation_runs` 先以 `queued` 提交，随后请求线程启动 Workflow。
  进程在两步之间退出时，数据库保留 queued row，但现有 scheduled maintenance 不会重启它。
- Publication：批准事务提交 decision、publication 和 initial attempt 后，请求线程才启动
  Workflow；失败被收敛为人工 retry，现有 maintenance 同样不扫描未启动 attempt。

这不是 Neon 内部少用了 transaction，而是典型 transaction-to-message gap。Blob/R2 与
数据库之间已有 ledger、CAS、lease 和 reconciliation 的方向应保留，不能用长事务包住
网络 I/O。

现有 Cloudflare/Vercel maintenance schedule 是 `10 */2 * * *`，而 Validation aggregate
deadline 是 3 分钟。因此“把 dispatch scan 塞进现有两小时 maintenance”在时间上必然
无法恢复 Validation；它只能作为额外扫尾，不能承担唯一 liveness wakeup。

## Decision

### 1. 删除四张表，目标表数 46 → 42

只删除：

1. `workshop_configurations`；
2. `workshop_review_feedback`；
3. `workshop_validation_rules`；
4. `workshop_validation_ruleset_rules`。

42 是本次已决策的表数结果，不是继续合并的 KPI。实施时不得为了低于 42 而削弱关系约束。

### 2. 明确保留的分表

以下原合并提议被拒绝：

| 表边界 | 决策与原因 |
|---|---|
| `publisher_profiles` / `profile_usage` | 保持分离。profile 是低频身份与安全事实，usage 是 draft/blob mutation 的热计数和锁行；合并会让配额写与身份刷新、security revision 产生无关互斥和 WAL |
| `validation_admission_windows` | 保持独立。它是短周期限流窗口，不属于 profile identity，也不应和长期 usage 共享热点 |
| entry identities / asset identities | 保持两个类型表。`kind` 多态表会迫使所有引用侧携带 discriminator，并用 CHECK 模拟 PostgreSQL 无法表达的多态 FK，约束更弱、列更多 |
| security audit / package audit | 保持两个 audit stream。它们有不同 subject FK、级联策略、查询入口和访问语义；一个 nullable 多态表无法同时保留两类真实 FK。跨流查询需要时使用 `UNION ALL` 只读投影 |
| `package_releases` / release authoring snapshots | 保持 1:1 垂直分表。release 是公开目录、availability/yank 的常读行；authoring snapshot 是大体积、私有、只在创建下一版本时读取的不可变内容。合并会让公共列表读取冷 JSONB，并扩大每次 availability mutation 的 row/WAL |
| `registry_heads` / snapshots | 保留 head。head 是单行热 CAS pointer；snapshot 是不可变历史。把 revision 移到 snapshot 会把一次原子 pointer update 变成两行状态切换 |
| `blob_cleanup_sources` / batches | 保持规范化关系。sources 表表达 batch 与多个 publication source 的成员闭包，并被 items/runs 以真实 FK 引用；JSONB 数组 + trigger 会倒退为手写参照完整性 |

相似 insert/select 的代码复用应通过领域 helper、明确 query projection 或小型 repository
primitive 完成，不通过破坏数据语义的多态表完成。

### 3. 血缘只保留直接父级和必要投影

目标列集合如下；“删除”表示从该表删除，仍可通过 JOIN 读取，不表示丢失业务事实。

| 表 | 保留的血缘/身份 | 删除或改为 JOIN 的传递字段 |
|---|---|---|
| `workshop_validation_runs` | `snapshotId`、`rulesetVersion`、report 和 validated candidate envelope/hash/bytes；execution/actor/time 与 dispatch metadata 属于自身 | `packageRecordId/workItemId/draftId/revision/snapshotHash/rulesetManifestHash`；reusable unique 改为 `(snapshotId, rulesetVersion)` 且 status 为 queued/running/completed 的 partial unique |
| `workshop_submissions` | `validationRunId`、`packageRecordId/workItemId`、`packageId/version`、绑定 candidate 的 `contentHash` 和有界 queue summary projection | `contentEnvelope/payloadBytes` 以及 `draftId/revision/snapshotId/snapshotHash/rulesetVersion/rulesetManifestHash/reportHash`；用窄 `(validationRunId, contentHash)` FK 绑定 run candidate |
| `workshop_review_decisions` | `submissionId`、为 package audit/index 保留的 `packageRecordId`、outcome/reviewer/details/audit/time | `workItemId/snapshotId/snapshotHash/validationRunId/rulesetVersion/rulesetManifestHash/reportHash/contentHash/packageId/version` |
| `workshop_submission_review_claims` | `submissionId` 和 claim/lease 自有字段 | 其余 package/work-item/snapshot/package-version 投影全部删除 |
| `workshop_release_publications` | `approvalDecisionId`、作为批准来源和窄 FK 投影的 `submissionId`、`packageRecordId/version`、`plannedReleaseId`、object plan seal 三列（`objectPlanCount/objectPlanHash/objectPlanSealedAt`，plan 在 publication 侧的封存记录）、input/state/lease | `workItemId/snapshotId/snapshotHash/validationRunId/rulesetVersion/rulesetManifestHash/reportHash/contentHash/packageId` |
| `workshop_package_releases` | `releasePublicationId/buildId`、`packageRecordId/version`、作为公共 release 内容身份的 `contentHash`、summary/manifest、`artifactObjectId`、availability | approval/submission/work-item/validation-snapshot/validation/ruleset/report/packageId 全部传递字段、`authoringSnapshotHash`、五个 plan/build 副本，以及可由 artifact object JOIN 的 store/path/URL/ETag/hash/bytes/content-type |
| `workshop_package_release_authoring_snapshots` | `releaseId`、`sourceSubmissionId/sourceContentHash`、snapshot envelope/hash；用 `(sourceSubmissionId, sourceContentHash)` 绑定 immutable submission candidate | `packageRecordId`；release 与 package identity 通过 `releaseId` JOIN |
| `workshop_release_publication_objects` | `releasePublicationId`、pathname/unique 需要的 `packageRecordId/version`（经 `(releasePublicationId, packageRecordId, version)` 3 列 FK 绑定到 publications 收窄后的同名 unique，替代现 4 列 FK）、对象与 attempt fence | `packageId` |
| `workshop_package_release_assets` | `releaseId/packageRecordId/assetId/objectId` 与 release manifest 自有的 `label/virtualPath` | blob/hash/normalizer/mime/dimensions/bytes/blur/store/path/URL/ETag physical descriptor |
| 三张私有图片引用表 | draft refs 现状已是窄 FK，原样保留；snapshot sources 保留 typed identity FK 与 `(packageRecordId, privateObjectId, blobId)` 对象内容绑定（列入 allowlist）；submission refs 保留 `submissionId` 直接父级与对象绑定 | submission refs 的 `packageRecordId/snapshotId` 传递列及指向 snapshot sources 的 5 列 FK；submission 与 snapshot 的图片集合相等改由 promotion 提交时的 deferred constraint trigger 证明（两表插入后均不可变） |

约束规则：

- 普通血缘 FK 只指向直接父行，优先 1～3 列；
- `release_publication_objects → publication_attempts` 的
  `(releasePublicationId, attemptId, workflowRunId, generation)` 是执行 fence，
  不是传递性血缘，原样保留；
- typed asset/object identity 等确有语义的复合 FK 可保留，但必须在 schema 中逐项列入
  allowlist；
- retained projection 不能只依赖 writer 自觉保持一致：优先用 2～3 列 composite FK 绑定
  immutable parent；只有跨两层 immutable chain 且复制更多列反而更差时，才保留一个
  commit-time deferred constraint trigger；
- `ON DELETE CASCADE` 只用于共享 aggregate lifecycle 的 root-owned child；promotion、
  provenance、audit 和 published object 边界默认 `NO ACTION/RESTRICT`，不得因缩窄 FK
  意外允许独立删除 canonical parent；
- 删除只为支撑下游巨型血缘 FK 而存在的巨型 unique；窄化后的每个 FK 被引用侧必须有
  精确匹配的 unique 约束，允许并需要新增少量 2 列窄 unique（如
  `validation_runs(validationRunId, submissionContentHash)`、
  `submissions(submissionId, contentHash)`），不视为违反本条；
- 重复 JOIN 出现在三个以上消费者时，提供一个非物化只读 projection 或一个集中、
  带明确返回类型的 Drizzle query builder；不得重新落地一份 lineage 表。

`packageRecordId`、`workItemId`、`packageId` 和 `version` 在 submission 等边界中属于
业务身份或真实唯一性投影，不以“能 JOIN”作为机械删列理由。每个保留投影都必须在实现
diff 中注明其索引、unique、FK 或稳定路径消费者；没有消费者的投影删除。

`workshop_submissions.reviewQueueSummaryEnvelope` 是明确登记的有界读投影，不是第二份
canonical submission content。它只服务 review queue keyset/list，写入时从 validated
candidate 生成并绑定 `contentHash`；其它消费者读取完整内容时必须 JOIN validation run。

Validation run 进入 completed/failed 后，其 report、candidate、count 和完成时间字段全部
不可变；dispatch/claim 字段只能在 queued/running 状态按 fence 更新，不能借“重试”改写
已经用于 submission 的 candidate。Authoring snapshot 同样在插入后全行不可变。

Review approved/rejected audit event 不再复制 decision 的 reason/feedback
`detailsEnvelope`。decision 是审核内容的 canonical owner；对应 package audit event
只保存 event 自有的最小元数据，audit read 通过唯一 `auditEventId` JOIN decision。
没有其它领域事实 owner 的 claim、moderation 等 audit event 继续拥有自己的
`detailsEnvelope`。这不会把 security/package audit 合成多态表。

### 4. 发布物理对象只有一个事实源

`workshop_release_publication_objects` 继续拥有 planned → written → verified lifecycle、
provider identity 和 attempt fence。PackageRelease 与 PackageReleaseAsset 只保存对
verified object 的窄引用及各自领域字段：

- artifact：release 保存唯一 `artifactObjectId`；
- asset：release asset 保存 `objectId + label + virtualPath`；
- store、pathname、URL/download URL、ETag、SHA-256、byte length、content type、
  normalizer、dimensions 和 blur 只从 object ledger 读取；
- finalization transaction 必须以 FK/constraint trigger 证明被引用 object 属于同一
  release publication、类型正确且状态为 verified；
- package release 成功后，对其引用的 object row 启用 immutable guard。

Registry object 是另一套签名 snapshot/object lineage，不与 publication object 合表。
Blob cleanup item 保留完整 destination/identity 副本，因为 source package 级联删除后它仍
必须独立可执行。

`manifestEnvelope`、ReleaseDocument 和 Registry Index 仍会嵌入其公开 wire contract
要求的 hash、length、pathname 或 locator；它们是签名/内容寻址的不可变发布快照，不是
第二个可写 object ledger。finalization 时必须从 verified object 生成并一次性核对，后续
operational query 不得反向把公开 envelope 当作 object mutation 的事实源。

### 5. Registry head 是唯一 current pointer

保留 `workshop_registry_heads`，并消除 head 与 snapshot status 对“谁是 current”的
双重所有权：

- head 收缩为 `trustDomain + snapshotId + revision + updatedAt`；`snapshotId +
  revision` 是唯一 current pointer 和数据库 CAS 状态；
- 删除 head 中从 snapshot 复制的 environment/generation/indexPathname/indexSha256/
  descriptorHash/currentEtag，并把 8 列 snapshot FK 收缩为
  `(trustDomain, snapshotId)`；
- snapshot 的 `current/superseded` 收敛为不可变的 `published` 历史状态；
- 成功发布事务只把新 `ready` snapshot 标记为 `published` 并原子更新 head；
- 旧 published snapshot 不再因新一代发布而更新，不保存 `supersededAt`；
- “是否当前”一律通过 head JOIN 判断，删除 snapshots 上
  `status = 'current'` partial unique；
- snapshot 的 `currentEtag` 重命名为 `publishedPointerEtag`；
  `pointerSwitchedAt` 与同一 SQL statement 写入的 `publishedAt` 合并为一个
  `publishedAt`。它们是外部 pointer CAS 的不可变历史证据，不拥有 currentness；
- 下一次 CAS 所需的 expected pointer ETag 从 head JOIN published snapshot 读取，
  并与 head revision 一起校验。

这保留单行 CAS、避免双行 current 切换，并让 published snapshot 在成功后真正不可变。

### 6. Envelope 保留最小关系绑定，不做无约束 JSON

`source_envelope` 和 `input_envelope` 是冻结的执行/event payload，而不是可以删除的缓存。
决定：

- envelope 是内容唯一事实源；
- 扁平列只保留队列、FK、unique、检索和 CAS 所需字段；
- 删除逐字段复制整条 lineage 的巨型相等 CHECK；
- 仍保留最小 identity binding：
  - envelope 的 schemaVersion、kind；
  - row 自身 ID；
  - 直接父级 ID；
  - idempotency identity/planned release identity；
- 完整结构、每个 union 分支、canonical hash 与未知未来版本由领域 Zod codec 在写前和
  读后 fail closed 验证；
- 所有 envelope 都有与 codec 一致的持久化字节上限。

因此不会从“过度双写”退化成“数据库关系列和 JSON 内容可以互相矛盾”。

### 7. 只删除数据库内部、已无数据的兼容层

数据库 drop/recreate 后，新的 writer 只产生当前版本：

| 层 | 决策 |
|---|---|
| publication execution | 删除 `executionSchemaVersion` 常量列；`inputEnvelope` v2 的 schema 本身表达版本，删除只服务于旧数据库行的 v1/`legacy_unconfigured` 路径 |
| registry publication source | 新数据库只接受/write `sourceEnvelope` v3；可删除仅服务于旧 `registry_publication_requests` 行的 v1/v2 migration |
| image upload retention | 删除 `retentionPolicyVersion` 常量列；`expiresAt` 已冻结每个 intent 的真实截止时间，CHECK 直接约束当前 6 小时策略 |
| draft base-only storage | 保留；这是当前新建草稿和 slice 物化的真实存储路径，不是历史 reader |

删除内部 source reader 前必须用 usage audit 证明它没有同时承担公开或外部持久化 wire
兼容。特别是 Registry Index v1/v2 reader、signed RegistrySnapshot、
ReleaseDocument、`.dymod` 和保留在 R2/Blob 中的对象格式不在本次兼容删除范围内。

### 8. PostgreSQL 内部事务保持原子

重构不得拆散现有同库事务。至少以下结果必须继续“全部提交或全部回滚”：

- 首次 profile 创建、`profile_usage` 初始化与触发它的业务 mutation；
- draft CAS、slice 写入、配额变化和 private image reference；
- validation snapshot/run 准备与 admission window；
- submission promotion、workflow 状态变化与 immutable submission；
- review decision、package audit、claim 删除、workflow 状态和初始
  release publication/attempt；
- package release、artifact/object closure、package/work-item 发布状态；
- RBAC/security revision 与 security audit。

事务内通过同一个 `WorkshopDatabaseTransaction` 传递。禁止 repository 内部悄悄开启第二个
顶层事务；需要局部回退时只使用同一 transaction 的 savepoint。

事务还必须保持有界：

- 不在数据库事务中调用 Workflow、Blob/R2、HTTP 或其它网络能力；
- 认证 mutation 先由最外层 identity boundary 锁定 actor profile；进入业务闭包后，凡同一
  transaction 同时涉及这些 row class，统一按
  `package root → profile_usage（profileId 排序）→ work item →
  draft/submission/release publication → attempt/object/其它 child` 加锁；
- maintenance 没有 actor profile 锁，直接从 package root 开始；identity/RBAC-only
  mutation 使用独立的 profile/role/audit 顺序，不得在锁定业务 child 后反向进入 package
  或 usage helper；一次涉及多个同类 ID 时按 canonical ID 排序；
- command idempotency unique、状态重读、CAS update 和对应 audit insert 在同一事务中完成；
- transaction retry 只重放无外部副作用的数据库闭包。

### 9. 用现有 work row 实现 transactional outbox 语义

不增加通用 `outbox_events` 表。`validation_runs` 的 queued row 和
`publication_attempts` 的 pending row 已经是领域 work item，应直接拥有 dispatch 状态：

- `dispatchAttemptCount`；
- `nextDispatchAt`；
- `dispatchLeaseToken/dispatchLeaseExpiresAt`；
- 有界、脱敏的 `dispatchFailureEnvelope/dispatchFailureHash`；
- `dispatchAcknowledgedAt`；
- `dispatchUpdatedAt`。

这些列只描述“把已提交 work 交给 Workflow provider”，不得复用 validation execution 的
`attemptCount/claimGeneration`，也不得复用 publication execution 的
`failureEnvelope/generation`。provider 已确认或 Workflow 首步已经认领后，清空 lease、
`nextDispatchAt` 和 transient failure；历史 dispatch 次数保留用于诊断。

Validation 的 queued shape 必须允许“provider 已确认 `workflowRunId`、但首步尚未 claim”
这一中间状态；running 仍要求同一 run ID 与 execution claim/generation/lease 一起闭合。
`dispatchAcknowledgedAt` 记录第一次成功交付时间，并在后续 reconciliation 中保持不变，
不能只复用会不断变化的 `updatedAt` 计算 acknowledged-unclaimed age。

两张 work table 都具备 `workflowRunId IS NOT NULL` 的 partial unique
（attempts 保留现有，runs 新增），并各增加两类
partial index：一类按 `nextDispatchAt/createdAt/businessId` 支撑未确认 work 的 bounded
claim（同时覆盖 lease expiry 判断），另一类按
`dispatchAcknowledgedAt/businessId` 支撑已确认但未认领的 reconciliation。不得让分钟级
worker 对完整历史 run/attempt 做顺序扫描。

语义固定为：

1. 业务事务将 queued/pending work 与 `nextDispatchAt = statement_timestamp()` 一起提交。
   请求线程可以立即调用同一 dispatcher，但它不是唯一唤醒者；post-commit dispatch
   失败时返回已经提交的 queued/pending resource，而不是把无法回滚的数据库成功伪装成
   整个 command 失败。URL 与 response schema 不变，这是一项明确的错误语义修正。
2. dispatcher 先在短事务中以 `FOR UPDATE SKIP LOCKED`、固定
   `(nextDispatchAt, createdAt, businessId)` 顺序领取到期 row，写入随机 lease token 和
   有界 expiry 后提交；随后才调用 provider。provider 返回后以 lease token 条件更新，
   绝不跨网络持有数据库锁。request fast path 与 maintenance 复用该 claim/settle primitive。
3. 新增独立、bounded 的 workflow-dispatch maintenance surface。启用 Workshop 的运行环境
   必须至少每 60 秒唤醒一次；Cloudflare scheduled handler 按 cron identity 区分分钟级
   dispatch 与现有两小时 heavy maintenance，Vercel 若作为可写运行环境也必须配置等价的
   独立 internal route/cron。两小时 pass 可以额外调用它，但不能是唯一唤醒者。该 pass
   只处理仍为 queued/pending、没有已确认 `workflowRunId`、未被 Workflow 首步认领且
   dispatch lease 可领取的 row。过期 lease 可被下一 worker 接管；两个 worker 不能同时
   拥有同一有效 lease。
4. Cloudflare adapter 用 `validationRunId` 或 `attemptId` 派生 provider instance ID；
   `create` 结果不确定时通过同一 ID `get/status` 恢复，外部创建成功但数据库尚未补记的
   crash window 不会生成第二个 provider instance。
5. Vercel WDK 的 `start()` 返回 provider 分配的 run ID，不能假设支持 caller-owned
   idempotency key。结果不确定后的 at-least-once retry 可能启动多个 provider run，但它们
   必须携带同一个 validationRunId/attemptId；首个数据库 conditional claim 获得
   workflowRunId/generation fence，其余 run 在任何 Blob/R2/Registry 副作用前返回 terminal。
   这允许重复 provider execution，不允许重复业务 attempt 或重复副作用。
6. dispatcher 成功拿到 run ID 后尝试补记；若 Workflow 首步已先注册另一个 winner，
   以数据库 fence 为准并将本次 run 视为无害 loser，不能把已启动 execution 反记为
   start failure。已补记但迟迟未首步认领的 run 走 provider status reconciliation，不能
   直接再创建一个业务 attempt。
7. 网络、provider 暂时故障只更新 dispatch metadata，并使用集中定义、有上限且带 jitter
   的退避继续保留 queued/pending；不得把批准改成驳回，也不得要求作者重新提交。
   Validation 只重试到既有 aggregate `deadlineAt`，到期由现有安全失败路径结算；
   Publication 对 retryable provider 故障持续以最大间隔恢复，直到成功或被确定为
   不可重试。
8. 只有 envelope 损坏、不支持的未来 schema、identity/fence 不一致或确定的 provider
   配置错误等不可重试原因才进入 terminal failure；人工 retry 只处理真正 terminal 的
   execution，不负责弥补消息丢失。持久化 failure 只能包含稳定 code/classification，
   禁止保存 token、完整 provider response 或任意原始 exception 文本。
9. Maintenance 暴露 claimed/dispatched/reconciled/retried/failed/hasMore、
   oldest-due-age 和 oldest-acknowledged-unclaimed-age。已补记 run 的 bounded provider
   status reconciliation 与未 dispatch row 扫描是两个明确阶段，不能因存在
   `workflowRunId` 就永久退出维护面。operational readiness 在任一 age 超过测试固定的
   `WORKSHOP_WORKFLOW_DISPATCH_STALE_SECONDS` 时返回 non-ready；普通用户请求不因
   backlog gate 直接返回 503。

分钟级 wakeup、dispatch lease、最大退避和 provider call timeout 由一个共享 policy
模块拥有，并满足：Validation deadline 内除 request fast path 外，仍至少有两次独立恢复
机会。配置/测试必须证明该时间预算；不得分别在 route、maintenance 和 provider adapter
中散落互相矛盾的 magic number。

必须有 crash-window 测试覆盖：

- DB commit 后、请求内 dispatch 前退出；
- provider create 成功后、DB 记录 started 前退出；
- 两个 maintenance worker 同时扫描；
- dispatch lease owner 在 provider call 中退出，lease 到期后被接管；
- Vercel 两个 provider run 竞争同一 work identity，只有一个通过首步 fence；
- provider 已确认 run、但首步长期未认领时进入 status reconciliation/readiness；
- transient provider failure 后自动恢复；
- stale Workflow 通过 generation/attempt fence 无法写入。

### 10. Trigger 与约束采用最小充分原则

保留：

- PK/unique/FK/check 能直接表达的关系不变量；
- immutable row guard；
- lease/generation/workflow fence；
- draft slice、submission、release、cleanup 等必须在 transaction commit 时闭合的
  cross-row invariant；
- Drizzle 无法表达的 deferred FK/constraint trigger。

删除：

- 只验证已经由直接父 FK 推导出的远端 lineage 副本；
- 只证明 envelope 与第二份相同 payload 相等的 trigger；
- 已删除表、列和兼容版本对应的 function/trigger；
- 可由普通 FK、unique 或 CHECK 表达却手写成 trigger 的逻辑。

实现完成后按最终 catalog 实测并审查 function/trigger 数量，不预设一个会诱导删错约束的
数字目标。每个保留的自定义 function/trigger 必须在 manifest 中标注 owning invariant
和调用关系；每个不同的 retained invariant 至少由一个最窄层行为测试证明，不按 helper
function 数量重复测试同一行为，也不写 source-text assertion。

## Rebaseline contract

### 1. 交付形态

这是一次 compatibility-breaking、stop-the-world cutover，不称为跨系统“原子发布”：

- 代码可以按上述决策拆成可审查 commit；
- 最终代码、Drizzle schema、baseline/integrity、tests 和 tooling 是一个不可拆分的
  cutover artifact；
- 旧应用不支持新 schema，新应用也不支持旧 15-migration schema；
- migration runner 遇到旧 lineage 必须返回
  `legacy-lineage-rebuild-required`，不能尝试原地升级；
- Preview 和 Production 是两个独立、可停止的 cutover，严格 Preview 在前。

### 2. 新 migration ownership

新 journal 由两条 migration 组成：

1. baseline：Drizzle 能忠实表达的 enum/table/column/key/check/index/FK；
2. integrity：最终版本的 hardened function、trigger、deferred invariant 和少数
   Drizzle 无法表达的结构。

新 pair 之后恢复 forward-only；后续有数据的变更继续走
`expand → backfill → validate → contract`。

### 3. Catalog 验证不是旧新 0 diff

目标 schema 主动删除和修改对象，因此“旧 15 migrations 与新 pair catalog parity 0
diff”在逻辑上不可能成立。验证拆成四层：

1. **Source provenance**：固定实施基线 commit、migration tree OID、15-entry journal
   hash 和 waterline；不得引用移动的 `main-cf` 名称。
2. **Reviewed source→target diff**：旧 15-migration catalog 与新 pair 产生确定性 diff；
   删除/修改必须逐对象落入版本控制的 consolidation diff manifest，任何未登记对象变化
   都失败。
3. **Target parity**：新 pair 在 PGlite 与官方 PostgreSQL 17 上得到相同规范化 target
   catalog；Drizzle snapshot、TS schema、baseline 与 integrity ownership一致，second
   apply 为 0。
4. **Behavior parity**：URL/API/Auth、领域结果、并发 winner/fence、事务 rollback、
   Workflow crash recovery 和 Registry adoption 通过行为测试。明确被本 ADR 改变的内部
   schema 不要求与旧实现行为相同。

`workshopPrelaunchCatalogReference` 是 2026-07-27 ADR 的历史证据，不覆盖、不改写。
本次新增独立的 consolidation source reference 和 target reference；refresh 只能在
source provenance 不变、reviewed diff manifest 已匹配时更新 target hash，不能把未知
差异自动“刷新成通过”。

### 4. 本地验收

至少运行：

```sh
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-rebaseline
pnpm --filter @daoyuan/workshop db:verify-current-lineage
pnpm --filter @daoyuan/workshop db:verify:pg17
pnpm --filter @daoyuan/workshop test
pnpm check
pnpm build:cloudflare
pnpm build:vercel
```

验收还必须证明：

- target 为 42 tables；列、约束、索引、函数和 trigger 使用实测 catalog hash 固定；
- old lineage 被明确拒绝为 rebuild-required；
- fresh apply 成功、second apply 0；
- PGlite/PG17 target parity 0 diff；
- source→target 只有 reviewed manifest 中的预期差异；
- 没有 disabled trigger、unvalidated constraint、invalid index、
  `SECURITY DEFINER` 或未固定 search_path 的函数；对象 owner、ACL 与 default
  privileges 按现状盘点核验，不得因 integrity 重导出静默改变函数 EXECUTE 授权面；
- narrowed lineage 的所有公开 read model 与 HTTP contract 不变；
- dispatch schedule/lease/backoff/provider timeout 的最坏情况预算满足 3 分钟 Validation
  deadline，并至少保留两次独立 recovery wakeup；
- durable dispatch crash-window suite 全绿。

## External cutover

### 1. Fresh preflight 和 go/no-go

每个环境在动作紧邻之前独立记录：

- Neon project/branch/database/role、PostgreSQL major、`current_schema()`、
  session search path、旧 journal identity 和逐表行数；
- 所有可能写库的 deployment、Cron、maintenance、validation/publication/image/
  registry Workflow 均已冻结，且不存在仍可写旧数据库的 active instance；
- 目标平台的分钟级 dispatch 调度能力已验证（Cloudflare cron 支持每分钟；Vercel
  须确认 plan 支持分钟级 cron，否则不得作为可写运行环境），且新 artifact 的
  dispatch schedule 配置已包含在 cutover artifact 中；
- 当前 Registry pointer、descriptor、Index 和被引用 object 的 ETag/hash/length
  已从公开存储重新验签、验 hash，并可被 history adoption 重建到新数据库；
- private/quarantine/publication-in-flight object 的数据库引用清单及处置结果；
- 旧 cutover artifact、新 cutover artifact、旧 baseline 和新 baseline 的精确 commit/hash；
- rollback 命令和操作者均已就绪。

以下任一成立即停止：

- 无法证明 writer/workflow 已冻结；
- public Registry 不是空状态且没有经过验证的 adoption/reconstruction 路径；
- 删除数据库会让 private/quarantine/publication object 失去唯一 cleanup ledger，而
  尚未获得对应 Blob/R2 处置授权；
- 目标身份、journal、role、catalog 或凭据边界与计划不一致。

数据库数据可丢弃不等于允许制造不可发现的 Blob orphan。公开 Registry 对象默认保留并
adopt；其它外部对象要么先通过现有 cleanup 完成，要么另行授权并记录处置，不能静默遗留。

现有 `registry:adopt-current:*` 只证明“经过认证的空 Registry history”可以恢复，不能把
非空 Index 还原成 publisher ownership、package/release、authoring snapshot、artifact
ledger 和后续 generation 所需的全部关系事实。若 fresh preflight 发现非空 Registry，
本 ADR 默认 no-go；不得把现有 adoption 工具扩大解释为备份。后续只有两条可接受路径：

1. 在删除旧数据库前另行设计并验证 old→new canonical export/transform/import，逐项证明
   ownership、签名来源、对象引用和新 schema 约束；或
2. 取得对公开 Registry 与相关对象执行破坏性 reset 的单独明确授权。

两者都属于新的决策和授权，不在本文已接受的外部执行路径内。

### 2. 每个环境的执行顺序

1. 部署/入口/Workflow/maintenance 保持冻结，锁定新 artifact；
2. 执行 fresh preflight 并作出 go 决定；
3. drop/recreate 精确数据库；
4. 应用新 2-entry journal，验证 target catalog 和 second apply 0；
5. 对保留的 Registry pointer/object 执行验签后的 history adoption；
6. 在入口仍冻结时部署匹配的新应用 artifact；
7. 验证 health/readiness、authoring、validation dispatch、review、
   publication dispatch、registry、private artifact/download 等关键路径；
8. 运行至少一次 bounded maintenance，确认没有 stale queued/pending work；
9. 恢复入口并观察 backlog/error 指标。

Preview 全部完成并留下独立证据后，Production 才可开始；不得把两个环境描述为一个不可
停止的“原子窗口”。

### 3. Rollback boundary

- **恢复 writer 前**：可以重新 drop/recreate，应用固定的旧 15-migration lineage、
  重新 adoption 保留的 Registry 状态，并部署旧 artifact。
- **恢复 writer 后**：新 schema 已可能产生新数据，不存在无损自动 rollback；默认只做
  forward fix。若必须回退，需要再次明确授权 destructive rebuild，并接受切换后数据丢失。
- Blob/R2/Redis 从未由数据库 rollback 自动回滚，始终依赖各自 ledger、CAS 和
  reconciliation。

## Implementation work packages

这些 work package 可以拆 commit 和独立审查，但不能产生可上线的中间 schema：

1. **Schema canonicalization**
   - 删除四张表；
   - 实施窄 lineage、validated candidate/object/build ownership、
     Registry head/snapshot 状态和兼容列收口；
   - 输出 column-level target manifest 和 retained-trigger manifest。
2. **Persistence/read projection**
   - 所有 writer 只写 canonical facts；
   - 重复 lineage read 统一为 JOIN/query projection；
   - HTTP/domain read model 保持不变。
3. **Durable workflow dispatch**
   - 两类 work row 加 dispatch lease、retry、failure 与 acknowledgement metadata；
   - request best-effort 与 scheduled maintenance 复用同一个 dispatcher；
   - 新增分钟级 dispatch schedule，现有两小时 heavy maintenance 只作补充；
   - Cloudflare deterministic instance 与 Vercel first-step winner 使用不同 provider adapter；
   - 完成 crash/retry/reconciliation/concurrency tests。
4. **Baseline/integrity**
   - 生成新 pair；
   - 从最终目标重导出最小 integrity，而不是机械复制旧 SQL；
   - runner 对旧 lineage fail closed。
5. **Verification tooling**
   - 保留旧 prelaunch reference；
   - 新增 source/target reference 和 reviewed diff manifest；
   - 完成 PGlite、PG17、fresh/current/second-apply 和行为门禁。
6. **External execution**
   - 不属于默认实现；
   - 只在单独授权后按 Preview → Production 执行，并把证据追加到本文
     Completion evidence。

## Consequences

### Positive

- 确定删除四张真实冗余表，目标为 42 tables；
- 不再为了复合 FK 在六层流程复制同一组 lineage；
- feedback、ruleset、validated candidate、publication plan、build result、physical
  publication object 和 release 各有唯一 owner；
- Registry current pointer 只有 head 一个事实源，published snapshot 成为真正不可变历史；
- 同库事务语义不降级，跨系统消息丢失由自动、幂等 maintenance 恢复；
- trigger 从“证明副本相等”回归 transaction closure、immutability 和 fencing；
- rebaseline verifier 能区分预期结构变化与意外 catalog drift。

### Costs and risks

- 这是跨 review/validation/publication/registry/identity/assets/monitoring 的大范围重构；
- JOIN 增加，需要以真实 query plan 验证关键列表和管理读路径；只有测量后才添加投影索引；
- 新 durable dispatcher 增加 maintenance backlog 与退避状态，需要观测和并发测试；
- 启用写入的运行环境新增分钟级轻量 wakeup；必须保持 bounded，不能每分钟运行 Blob/Registry
  heavy maintenance；
- integrity SQL 必须逐个重新归属，不能复用旧计数代替审查；
- Preview/Production cutover 有停机，且 writer 恢复后不存在无损回滚；
- 如果 fresh preflight 发现仍有外部对象或运行中 Workflow，本计划会阻止重建，直到处置
  明确。

## Rejected alternatives

### 追求最少表数

拒绝。它导致 hot/cold row 合并、多态 FK、nullable subject、JSONB 关系和双行 CAS，
复杂度转移到 CHECK/trigger/application。

### 把所有生命周期合并成一张状态表

拒绝。Snapshot、run、submission、decision、attempt、build 和 release 有不同写入者、
可变性、重试 cardinality 与删除规则；合并会形成大量 nullable 列和非法状态组合。

### 增加通用 outbox 表

拒绝。Validation run 和 publication attempt 已经是 durable work identity。再复制一张
outbox 会重新引入双写与对账；dispatch metadata 应由 work row 自身拥有。

### 只依赖应用校验，删除数据库完整性

拒绝。PK/FK/unique、租约、generation fence、不可变事实和 transaction commit closure
仍应由 PostgreSQL 强制；只删除重复或可以用更简单关系约束表达的部分。

### 保留旧 15 migrations 并原地 contract

拒绝。用户允许丢弃数据，旧、新应用不存在滚动兼容目标；为无保留价值的数据设计
expand/backfill/contract 会增加一次性代码和锁风险。重建之后恢复常规 forward-only。

## Decision log

| ID | 决策 | 结果 |
|---|---|---|
| D-001 | 是否允许大范围重构 | Accepted |
| D-002 | 是否允许数据库数据丢弃 | Accepted as design；外部动作仍需单独授权和 fresh preflight |
| D-003 | 是否以表数最少为目标 | Rejected；以 canonical facts 和约束质量为目标 |
| D-004 | 删除哪些表 | 只确定删除 configurations、review_feedback、validation_rules、validation_ruleset_rules |
| D-005 | profile counters、typed identities、audit、head、cleanup sources 是否合并 | Rejected |
| D-006 | 血缘策略 | 直接父级窄 FK + 必要关系投影 + 非物化读 projection |
| D-007 | build 事实源 | plan 属于 release_publications，result 属于 publication_builds，release 属于 package_releases |
| D-008 | candidate 与 physical object 事实源 | candidate 属于 validation_runs；physical descriptor 属于 release_publication_objects；submission/release/assets 只保留窄引用与自身字段 |
| D-009 | Workflow 提交后恢复 | 现有 work row 承担 transactional outbox 语义，由 scheduled maintenance at-least-once dispatch |
| D-010 | rebaseline catalog 验证 | source→target reviewed diff；target 跨引擎 parity 0 diff |
| D-011 | Registry current pointer | head 为唯一 CAS owner，snapshot 只保存 immutable published history |
| D-012 | provider dispatch 幂等 | Cloudflare 用 deterministic instance；Vercel 允许重复 run，但只有首步 fenced winner 可产生副作用 |
| D-013 | 非空 Registry 的重建 | 当前方案 no-go；现有 empty-history adoption 不是非空业务数据备份 |
| D-014 | dispatch recovery cadence | 独立分钟级 bounded wakeup；现有两小时 maintenance 仅作补充 |

## Completion evidence

尚未实施。实施后只在此处登记：

- 精确 base/head commit 与 migration hashes；
- target catalog counts/hashes；
- source→target reviewed diff manifest；
- 本地验证命令和结果；
- Preview/Production fresh preflight、cutover、Registry adoption、readiness 和
  rollback-boundary 证据。

不得在实施完成前填入推测性“已通过”结果；全部本地交付完成后状态改为
`Implemented locally`，远端执行只有在实际完成并留下 fresh evidence 后才单独登记。

## Key files

- Schema：`apps/workshop/src/platform/database/schema/{authoring,audit,blobs,configurations,
  packages,profiles,publication,registry,review,validation}.ts`
- 当前 journal：`apps/workshop/drizzle/meta/_journal.json`
- Review persistence：`apps/workshop/src/modules/review/server/drizzle-persistence.ts`
- Validation persistence/dispatch：
  `apps/workshop/src/modules/validation/server/{drizzle-persistence,request-service}.ts`
- Publication persistence/dispatch：
  `apps/workshop/src/modules/publication/server/drizzle-persistence/*`、
  `apps/workshop/src/modules/publication/workflow/dispatcher-core.ts`
- Provider dispatch：
  `apps/workshop/src/platform/providers/{cloudflare,vercel}/*workflow*.ts`
- Scheduled maintenance：
  `apps/workshop/src/app/workshop/api/internal/maintenance/_lib/scheduled-maintenance.ts`、
  `apps/workshop/{wrangler.jsonc,vercel.json}`
- Registry persistence：
  `apps/workshop/src/modules/registry/server/publication/*`
- Registry empty-history adoption：
  `apps/workshop/tooling/registry/adopt-current-history.ts`、
  `apps/workshop/src/modules/registry/server/drizzle-history-adoption.ts`
- Migration tooling：
  `apps/workshop/tooling/database/*`、
  `apps/workshop/tooling/testing/database-catalog-reference.ts`
