# ADR：Workshop 数据库去重、血缘归一化与 rebaseline

> 状态：Implemented locally（2026-08-14；数据库 consolidation 与人工恢复 amendment
> 已收敛并通过本地门禁；未执行远端数据库 cutover）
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
3. Neon 事务与 Workflow/Blob/R2 外部副作用之间采用请求内 best-effort dispatch；
   启动失败后的 queued/pending work 会保留在数据库，等待有权限的管理员或审核员人工重置。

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
  保留可诊断、可人工重置的状态，不能伪装成一个分布式 ACID 事务。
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
- 固定 Validation/Publication 在数据库提交后的即时 Workflow dispatch，以及启动失败后
  保留状态、由管理员或审核员人工重置的运维语义；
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

### F5：两个 committed work 需要明确的失败处置

- Validation：`validation_runs` 先以 `queued` 提交，随后请求线程启动 Workflow；启动失败或
  进程在两步之间退出时，数据库保留 queued row。
- Publication：批准事务提交 decision、publication 和 initial attempt 后，请求线程才启动
  Workflow；启动失败时，数据库保留 pending attempt 和失败信息。

这不是 Neon 内部少用了 transaction，而是不可用长事务包住网络 I/O 的正常
transaction-to-message gap。2026-08-14 的修订决策接受这类启动失败不自动恢复：状态和
失败证据留在原 work row，由有权限的管理员或审核员人工重置。Validation 的 3 分钟
aggregate deadline 继续约束单次执行预算，不再作为自动恢复 SLA。

因此不新增 Workflow dispatch Cron，也不把 dispatch scan 塞入现有
`10 */2 * * *` 两小时 heavy maintenance。Better Stack 的数据库探测保持 30 分钟周期，
只负责监控，不承担业务 Workflow 启动。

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

### 9. 请求提交后即时 dispatch，失败由人工重置

不增加通用 `outbox_events` 表，也不运行定时 Workflow dispatch consumer。
`validation_runs` 的 queued row 和 `publication_attempts` 的 pending row 就是领域 work
记录；它们保存 Workflow 启动结果、稳定且脱敏的失败信息以及人工重置所需的 fence，
而不是等待后台自动重放的消息。

语义固定为：

1. 业务事务只提交 queued/pending work，不在数据库事务内调用 Workflow provider。
   事务提交后，请求线程立即针对该业务 ID 调用 dispatcher；成功时补记
   `workflowRunId` 和 acknowledgement，失败时保留已经提交的资源及失败信息。URL 与
   response schema 不变，也不把无法回滚的数据库成功伪装成整个 command 回滚。
2. dispatcher 只处理请求或人工操作明确指定的单个 Validation run / Publication
   attempt。短事务领取、网络外调用、lease 条件补记和 execution fence 继续分离，绝不
   跨 provider 网络调用持有数据库锁；并发请求只能有一个数据库 winner。
3. 不配置 workflow-dispatch Cron，不让现有 `10 */2 * * *` 两小时 heavy maintenance
   调用 dispatcher，也不使用 Better Stack Monitor 启动业务 work。Better Stack 的
   Neon-touching Monitor 保持 30 分钟周期，三个独立 heavy maintenance Cron 保持两小时。
4. 启动失败、请求在线程提交后退出、provider 返回不确定或 Workflow 未认领 work 时，
   系统不自动重试、reconcile 或改变业务结论。queued/pending/failed 状态、已有
   `workflowRunId`、attempt 数和脱敏 failure 继续保留，等待拥有相应管理或审核权限的
   操作者显式重置并重新启动。
5. 人工重置复用同一个按业务 ID 定位的 dispatcher 和既有数据库 fence；它不得改写已完成
   的 Validation 报告、批准决定或已成功发布的 release。Validation 的 3 分钟 aggregate
   deadline 只约束一次实际执行；过期或失败后再次执行属于新的人工操作，不构成恢复 SLA。
6. Cloudflare 继续使用由业务 ID 派生的 deterministic instance ID。Vercel 允许 provider
   层出现重复 run，但 Validation claim、Publication generation/attempt fence 仍只允许
   一个业务 winner 在任何 Blob/R2/Registry 副作用前继续执行。
7. 持久化 failure 只能包含稳定 code/classification，禁止保存 token、完整 provider
   response 或任意原始 exception 文本。故意等待人工处理的 queued/pending work 不纳入
   readiness stale gate，否则运维策略本身会被误报为服务不可用。

必须有行为测试覆盖：

- 正常请求在数据库提交后立即启动 Workflow；
- 即时启动失败保留 queued/pending work 和脱敏失败信息；
- 管理员或审核员人工重置后可以重新启动；
- 两个并发人工操作只有一个数据库 winner；
- provider 结果不确定或重复 run 不能产生重复业务副作用；
- stale Workflow 不能越过 generation/attempt fence；
- scheduled maintenance、Better Stack Monitor 和 readiness 不会自动启动遗留 work。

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
   Workflow 启动失败留存与人工重置、Registry adoption 通过行为测试。明确被本 ADR
   改变的内部 schema 不要求与旧实现行为相同。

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
- Validation/Publication 正常请求只在事务提交后即时启动 Workflow，启动失败保留状态；
- 管理员/审核员人工重置、并发 winner 和 stale Workflow fence 行为通过；
- 不存在 Workflow dispatch Cron、heavy maintenance 附带 dispatch 或 dispatch backlog
  readiness gate。

## External cutover

### 1. Fresh preflight 和 go/no-go

每个环境在动作紧邻之前独立记录：

- Neon project/branch/database/role、PostgreSQL major、`current_schema()`、
  session search path、旧 journal identity 和逐表行数；
- 所有可能写库的 deployment、Cron、maintenance、validation/publication/image/
  registry Workflow 均已冻结，且不存在仍可写旧数据库的 active instance；
- 新 artifact 不包含 Workflow dispatch Cron，现有三个 heavy maintenance Cron 仍为
  `10 */2 * * *`；Better Stack 的 Neon-touching Monitor 已确认保持 30 分钟周期；
- Validation 与 Publication 的管理员/审核员人工重置入口、权限和审计已在目标环境验证；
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
含业务 package/release 的 Index 还原成 publisher ownership、authoring snapshot、artifact
ledger 和后续 generation 所需的全部关系事实。若 fresh preflight 发现业务非空 Registry，
本 ADR 默认 no-go；不得把现有 adoption 工具扩大解释为备份。只有两条可接受路径：

1. 在删除旧数据库前另行设计并验证 old→new canonical export/transform/import，逐项证明
   ownership、签名来源、对象引用和新 schema 约束；或
2. 取得对公开 Registry 与相关对象执行破坏性 reset 的单独明确授权。

两者都需要独立决策和授权。2026-08-14 的 Preview preflight 证明 Index 的 packages 为空、
没有业务 work/ledger，且 public/private bucket 都是该环境专用资源；本任务随后明确授权精确
Preview R2 reset，因此使用第 2 条路径。该授权不适用于 Production，也不能把“空 Registry
可重建”放宽为任意非空业务 Registry 可删除。

### 2. 每个环境的执行顺序

1. 部署/入口/Workflow/maintenance 保持冻结，锁定新 artifact；
2. 执行 fresh preflight 并作出 go 决定，取得环境唯一 advisory lock，创建持久化 control
   record，并把数据库默认事务设为只读；新的连接也必须实测为只读；
3. 等待已签发 upload grant 到期，紧邻重验没有 active Workflow、非空闲连接、打开事务或
   非终态 work，并完整分页固定两只环境专用 bucket 的精确对象清单；
4. 先删除清单中的精确 R2 对象并回读两只 bucket 均为空；对象删除失败时保留数据库及其
   ledger，不得开始数据库 reset；
5. 在数据库只读 fence 内删除 Workshop catalog 和 migration journal，应用新 2-entry
   journal，并验证 target catalog、安全策略、PostgreSQL 17 和 second apply 0；
6. 要求线上 100% traffic 的 Worker version 带有由 raw target catalog 派生的精确
   compatibility tag；不兼容时停在可恢复的 database-baseline checkpoint，由操作者部署
   同一 artifact 后重跑同一 `--apply`，不得绕过检查；
7. 临时打开受限 Registry write window：除现有 Registry publisher 所需表外，所有 Workshop
   表同时安装 statement-level DML/TRUNCATE guard；复用唯一 Registry publisher 生成并认证
   空 Registry，然后立即恢复数据库默认只读；
8. 重新核验 database/Registry/R2 ledger、health、环境契约规定的 readiness、公开 pointer 与
   Registry API；全部通过后删除 control/guard 并释放数据库只读 fence；
9. 运行正常验收与日志观察后恢复入口。需要认证的业务集成烟测不是 destructive operator
   释放 fence 的隐含前提；若某次交付另行要求，作为 fence 释放后的独立验收执行。

Preview 全部完成并留下独立证据后，Production 才可开始；不得把两个环境描述为一个不可
停止的“原子窗口”。

### 3. Rollback 与不可逆边界

- **首个 R2 delete 前**：只有 control/fence 发生持久化变化；同一 operator 可以校验身份后
  恢复，或在尚未删除数据时由操作者安全解除 fence。
- **首个 R2 delete 后、数据库 reset 前**：不能声称无损 rollback；数据库 ledger 仍保留，
  必须保持环境停止并完成或从明确验证的对象备份恢复。operator 不会自动删除数据库。
- **数据库 reset 后、恢复 writer 前**：只能从显式验证的同环境备份恢复旧数据库和对象，
  或继续完成固定 target；不得借用另一环境、另一个数据库或 Production 数据补救。
- **恢复 writer 后**：新 schema 已可能产生新数据，不存在无损自动 rollback；默认只做
  forward fix。若必须回退，需要再次明确授权 destructive rebuild，并接受切换后数据丢失。
- R2/Redis 从未由数据库 transaction 或 rollback 自动回滚，始终依赖各自 ledger、CAS 和
  reconciliation。没有经过验证的备份时，R2 purge 与 database reset 都视为不可逆。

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
3. **Post-commit Workflow start and manual reset**
   - 两类 work row 保留启动、failure、acknowledgement 与并发 fence metadata；
   - request fast path 在业务事务提交后只 dispatch 当前 work；
   - 删除 Workflow dispatch Cron、maintenance 自动扫描和 backlog readiness gate；
   - 保留 Cloudflare deterministic instance 与 Vercel first-step winner；
   - 提供管理员/审核员人工重置，并完成失败留存、人工重启和并发 winner 测试。
4. **Baseline/integrity**
   - 生成新 pair；
   - 从最终目标重导出最小 integrity，而不是机械复制旧 SQL；
   - runner 对旧 lineage fail closed。
5. **Verification tooling**
   - 保留旧 prelaunch reference；
   - 新增 source/target reference 和 reviewed diff manifest；
   - 完成 PGlite、PG17、fresh/current/second-apply 和行为门禁。
6. **External execution**
   - Preview 与 Production 各有固定身份的 root/workspace 命令；默认只读，只有精确
     `--apply` 才进入破坏性路径；
   - 两者复用同一 operator，但不能用 target 参数或环境变量动态切换；
   - 只在单独授权后按 Preview → Production 执行，并把证据追加到本文 Completion
     evidence。本次仅执行 Preview，Production 保持未执行。

## Consequences

### Positive

- 确定删除四张真实冗余表，目标为 42 tables；
- 不再为了复合 FK 在六层流程复制同一组 lineage；
- feedback、ruleset、validated candidate、publication plan、build result、physical
  publication object 和 release 各有唯一 owner；
- Registry current pointer 只有 head 一个事实源，published snapshot 成为真正不可变历史；
- 同库事务语义不降级，跨系统启动失败保留为可诊断、可人工重置的明确状态；
- trigger 从“证明副本相等”回归 transaction closure、immutability 和 fencing；
- rebaseline verifier 能区分预期结构变化与意外 catalog drift。

### Costs and risks

- 这是跨 review/validation/publication/registry/identity/assets/monitoring 的大范围重构；
- JOIN 增加，需要以真实 query plan 验证关键列表和管理读路径；只有测量后才添加投影索引；
- Validation/Publication 启动失败不会自动恢复，处置时延取决于管理员或审核员；
- 人工重置必须继续服从既有 identity、attempt/generation fence 和审计边界；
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

拒绝。Validation run 和 publication attempt 已经是 durable work identity，且本决策不运行
后台自动 consumer。再复制一张 outbox 只会引入双写与对账；启动与失败状态应由 work row
自身拥有。

### 定时自动恢复 Workflow 启动失败

拒绝。用户接受 Validation 与 Publication 启动失败后保留状态，由管理员或审核员人工重置。
分钟级或 30 分钟 Workflow dispatch Cron 会持续唤醒 Neon，却不再满足必要的产品语义；
Better Stack 30 分钟 Monitor 只负责监控，三个两小时 heavy maintenance Cron 不承担 dispatch。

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
| D-009 | Workflow 提交后处置 | 事务提交后请求内即时 dispatch；失败保留在现有 work row，由管理员/审核员人工重置，不自动恢复 |
| D-010 | rebaseline catalog 验证 | source→target reviewed diff；target 跨引擎 parity 0 diff |
| D-011 | Registry current pointer | head 为唯一 CAS owner，snapshot 只保存 immutable published history |
| D-012 | provider dispatch 幂等 | Cloudflare 用 deterministic instance；Vercel 允许重复 run，但只有首步 fenced winner 可产生副作用 |
| D-013 | 非空 Registry 的重建 | 当前方案 no-go；现有 empty-history adoption 不是非空业务数据备份 |
| D-014 | dispatch recovery cadence | 不配置 Workflow dispatch Cron；Better Stack Monitor 保持 30 分钟，三个 heavy maintenance Cron 保持两小时且不 dispatch Workflow |
| D-015 | Validation deadline | 3 分钟只约束单次执行预算，不是自动恢复 SLA；失败后等待人工重置 |

## Completion evidence

### Local artifact identity

- 完成日期：2026-08-14。
- 本地分支：`preview-cf`；数据库 consolidation 基础提交为
  `74b3d179319e103d1fd6102c0906bb4770691eb6`。人工恢复 amendment、稳定 spec 与本 ADR
  作为同一个最终 implementation commit 收敛；包含本文件的 commit 无法在自身内容中
  预先硬编码其 SHA，最终 identity 以提交后的 Git 记录和交付证据为准。
- 固定 source provenance：migration tree OID
  `b3f75dc87705e07ddcd6ed1f80bedeb02d1df9fd`；旧 15-entry journal SHA-256
  `b45c17e00aebf3b1979ceea3854c98a833fa9822e8a0f7e2f7879d06471995c5`；
  waterline `20260727123247_contract_authoring_draft_slices.sql` SHA-256
  `7251e29c6d4df1fc03914e5a2a9cd8c6c663644148a36a397662b987365affdb`。
- 新 journal 只有 baseline/integrity 两条；journal SHA-256
  `7019988bf6cad58264c2f3647f82a3f7193d6f0f34847a3a656e339e7c831753`：
  - `20260813170247_workshop_database_baseline.sql`：
    `0418f8a8ef76bb94c6f36ae6e49eb70f70776209a2b59178d018e67eeaf83bae`；
  - `20260813170249_workshop_database_integrity.sql`：
    `ed30e901b4439a1726a24dfb6031586e454890e54c97b6efacba92481698d781`。
- 旧 lineage 被 migration contract 明确拒绝为
  `legacy-lineage-rebuild-required`，未实现原地升级。

### Target catalog and reviewed consolidation

PGlite 与 PostgreSQL 17.10 实测 target catalog 完全一致；总 manifest SHA-256 为
`01da66d04d6e157207cb21e39d67ba2ad36707b80881b603f395a1b83c49194c`：

| Catalog section | Count | SHA-256 |
|---|---:|---|
| namespace | 1 | `5bfa6b69933831c3d1ae692dceaf55b1e5adaf5906cc6b5ca810a960093c7b0f` |
| enums | 100 | `9fd041f63d72dca0e59892929738aa0e8456b4431a787d5de1713819e905e8bd` |
| sequences | 2 | `6c159aff17d194d7cac698c5eefa5811f9c25c49f1440283dbdf178e7fea7862` |
| tables | 42 | `da29320c0716f9d7c44e259be8f4175198df4f8b3a2d5f1a92eee5bdb6d7a3f6` |
| columns | 563 | `b0345af0127433a2cf3f041b8244f5df0dd2de8efcb6d2276caad67faee65b63` |
| constraints | 455 | `94d5b7e656c7c56a824067857d15f137502e28adc7027397de6b8bbfd86a02d7` |
| indexes | 198 | `e96c0ee2d29868898d064973e7cc33be8d2547d744e240cb33ddd4b3678c6d2c` |
| functions | 87 | `5a8768acee77629c95d7691fad76179e5a87f2407d25f9aef825e177325df71a` |
| triggers | 89 | `7bf7849896991dfd269fdc533bcdce051d9933fe0aec559095c30df6173a03e5` |
| default privileges | 0 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

- 固定 source catalog manifest SHA-256：
  `e85429dd33137e8a095a6d2fa233a58416abb6b46752cb3f35203d7d8a9a2d1d`。
- reviewed source→target diff 共 613 个对象；manifest SHA-256：
  `7dc5b8f4f449e779b13a1c77b69d0ad101c6ab4837c6039bed28dd976c3cca3f`。
- 版本控制内的 consolidation reference 文件 SHA-256：
  `73abfd3a501623f59f238250ec6b72ad5b9450e2a3f68968bd5412191d3ca880`；
  其中固定 563 个 target column 和 89 个 retained trigger 的逐对象 manifest、
  function 调用关系与 owning invariant。
- fresh apply 为 2 条、second apply 为 0；PGlite、PG17 current、PG17 replica
  三者 catalog diff 均为 0。87 个函数全部为 invoker 且固定精确 `search_path`，
  455 个约束全部 validated，198 个索引全部 valid/ready，89 个 trigger 全部 enabled；
  owner、ACL 与 default privileges 已纳入 catalog 核验。

### Dispatch amendment implementation

- Validation 与 Publication 的创建事务提交后，请求服务只对本次新建的单个业务 ID 调用
  dispatcher；幂等 replay 不会被当成隐式恢复入口。启动失败由 dispatcher 在既有 work row
  上记录稳定且脱敏的 failure，并保留 queued/pending/failed 状态、attempt 和运行 identity。
- 自动扫描、退避、provider reconciliation、backlog readiness gate 和专用 maintenance route
  已删除；Cloudflare 与 Vercel 配置均无 workflow-dispatch Cron。Cloudflare scheduled handler
  以及三个两小时 maintenance 只组合 assets、publication cleanup 与 Registry maintenance，
  不调用 dispatcher。
- Publication 继续通过既有
  `POST /workshop/api/review/publications/:releasePublicationId/attempts` 由有审核权限的
  moderator/admin 显式重试。Validation 新增
  `POST /workshop/api/review/validations/:validationRunId/attempts`：事务内重验 actor/RBAC、锁定
  source run、保留并脱敏旧 failure、写入版本化 audit，并为同一冻结 snapshot/ruleset 创建
  新的 queued successor；事务提交后立即通过同一 dispatcher 启动。重复的 client request
  只返回已审计结果，不重复 dispatch；running、active lease、completed 或已被后继消费的状态
  fail closed。
- Validation 的每个 successor 获得独立的 3 分钟 aggregate deadline；deadline 只约束该次执行，
  不触发后台恢复。旧 run/report 保持历史不可变，完成报告和成功 Publication 不可被人工重置
  改写。
- Cloudflare deterministic instance ID、Vercel first-step winner、Validation claim、Publication
  attempt/generation fence 均保留。Provider 启动或结果不确定时，只有数据库 winner 能越过
  Workflow 首步并产生 Blob/R2/Registry 副作用。
- amendment 未改变 schema、migration 或 catalog evidence。现有 dispatch 字段继续承载
  claim/acknowledgement/failure 与兼容解码；它们不再代表后台扫描或自动恢复契约。被删除的
  分钟级自动恢复实现及其测试不属于当前 artifact，也不能作为当前完成证据。

### Local verification

以下结果均在 consolidation 与人工恢复 amendment 同时存在的最终本地 artifact 上于
2026-08-14 重新产生；未以旧的自动恢复证据替代：

- `pnpm --filter @daoyuan/workshop db:check`：2-entry migration contract 通过；
- `pnpm --filter @daoyuan/workshop db:verify-rebaseline`：固定 source provenance、613 项
  reviewed diff、target manifest、fresh/second apply 通过；
- `pnpm --filter @daoyuan/workshop db:verify-current-lineage`：PGlite current lineage 通过；
- `pnpm --filter @daoyuan/workshop db:verify:pg17`：官方 PostgreSQL 17.10、PGlite/PG17
  parity、replica second apply、security policy、WAL 与并发 suite 全部通过；
- `pnpm --filter @daoyuan/workshop test`：455 个 unit test files / 3488 tests、8 个
  Workflow files / 8 tests、5 个 Worker files / 12 tests，以及 7 个 Rust resolver tests
  全部通过；
- `pnpm check`：43/43 workspace tasks 通过，包括 3355 个 production source 的 module
  boundary validation；
- `pnpm build:cloudflare`：5/5 build tasks 通过；
- `pnpm build:vercel`：5/5 build tasks 通过；
- `git diff --check`：通过。

### External execution status

2026-08-14 已在单独授权下完成 Cloudflare Preview 的 R2 purge、database rebaseline、兼容
Worker 部署、空 Registry 重建、远端核验和正常验收，实时身份与结果记录在下文。未执行
Production rebaseline/deployment，也未修改 Vercel、Redis、WAF、CORS、DNS，未执行 release、
push 或 PR。Preview 完成不构成任何 Production 操作授权。

### Rebaseline operator contract（2026-08-14）

Cloudflare Preview/Production 的 rebaseline 由两个固定身份的仓库根命令统一编排：

```sh
# 默认：只读采证和 go/no-go
pnpm workshop:db:rebaseline:preview
pnpm workshop:db:rebaseline:production

# 仅在该环境获得明确授权后执行；任一 gate 不满足即以非零状态停止
pnpm workshop:db:rebaseline:preview --apply
pnpm workshop:db:rebaseline:production --apply
```

根命令只精确转发到 `apps/workshop` 的 operator，并通过隔离的 Vercel environment 注入对应
环境的 unpooled Neon 配置。两个薄入口分别在代码中固定 Preview 或 Production 的 Neon、
Worker、Hyperdrive、Workflow 和 R2 身份；它们不接受 `--force`、动态 target、bucket glob
或任意资源名，也不能互相切换。默认 dry-run 不写 Neon、R2、Worker、Workflow 或
deployment；输出中不得包含数据库 URL、口令、API token、签名密钥或完整对象 pathname
清单。

实现上，`rebaseline-preview.ts` 与 `rebaseline-production.ts` 只拥有环境固定值；证据采集、
门禁、错误投影和步骤编排复用环境无关的内部模块。内部复用不增加通用 destructive CLI。
Production 即使已有固定入口，也必须在 Preview 完整验收后重新只读核验真实资源身份、source
fingerprint，并取得 Production 单独操作授权；禁止用 `--target`、另一环境命令或环境变量
动态切换。

每次 dry-run 都重新读取并交叉核对以下证据，而不是复用本文快照：

- 隔离 Preview environment 中固定的 Neon project `polished-frog-76125629`、unpooled
  connection 的 endpoint/database/role、数据库会话 `current_database()`/`current_user`，以及
  Cloudflare Preview Hyperdrive 回读的同一组连接身份；不额外要求 Neon 管理 API key；
- 远端完整 migration journal、按 `id/hash/createdAt` 的 SHA-256、entry count 与 waterline，
  并与固定旧 commit 的 15-entry source 或当前 2-entry target 做逐行匹配；未知、future 或
  混合 lineage 一律关闭；
- 远端完整规范化 catalog manifest、Workshop table/object 数量，以及仓库 target commit、
  migration tree OID、2-entry journal SHA 和 42-table manifest；旧 source 由精确 15-entry
  journal、46-table/419-object 数量和已固定的 Preview source catalog fingerprint 共同识别，
  current target 仍要求精确 target manifest，已是 current target 时只做 idempotent verify；
- non-idle connection、open transaction，各类 Validation、
  Publication、Registry、image、cleanup 与 package Workflow 的非终态行，以及 Cloudflare
  两个 Workflow 的 active instance 汇总；任一不为零即 no-go；
- 每张 Workshop 表行数和每个 `pathname`/`*_pathname` 外部对象账本的行数、已知字节、
  environment/store identity、去重 pathname count 与 fingerprint；Production ledger 或同一
  pathname 被分到两个 bucket 时失败；账本用于操作证据和删除前留存，不把 Preview 专用
  bucket 中缺少账本的对象误判成 Production；
- Cloudflare account、Worker `daoyuan-workshop-preview`、Hyperdrive、两个 Workflow、cron、
  最新 deployment 和 live binding readback；Preview 与 Production 的 Worker、Hyperdrive、
  Workflow 和 bucket identity 必须完全分离；
- 对 `daoyuan-workshop-preview-public` 与 `daoyuan-workshop-preview-private` 使用 cursor 逐页
  完整枚举，分别记录对象数、总字节和 inventory fingerprint；quarantine 是 private bucket
  中精确的 `quarantine/` logical namespace，不是假设存在第三个物理 bucket；
- Registry 固定 private pointer
  `workshop-static/registry/v1/current.json`、public Index prefix
  `workshop-static/registry/v1/indexes/`、durable head/descriptor/snapshot/release-state/object
  ledger 与状态。两个 bucket 是环境隔离后的 Workshop Cloudflare Preview 专用资源，因此
  完整分页得到的 bucket inventory 本身就是精确 purge scope；禁止改成 Production 名称、
  模糊前缀或 glob。

Preview 与 Production 的 database、Worker、Hyperdrive、Workflow 和 R2 bucket 已分别配置。
`--apply` 使用数据库内的版本化 control record、环境唯一 session advisory lock、database
default read-only 和 fresh-connection readback 建立可跨进程恢复的 fence；不依赖操作者一直
保持某个 CLI 进程存活。operator 在破坏性边界前紧邻检查 active Workflow、non-idle
connection、open transaction 和数据库非终态工作均为 0；对当前 role 的 read-only override
一律 fail closed。

当且仅当固定环境身份、lineage、quiescence、完整 bucket inventory 和空 Registry rebuild
gate 同时通过时，apply 顺序固定如下，不能跳步或重排：

1. 动作紧邻地重跑只读 preflight；
2. 取得唯一 operator lock，创建或验证 control record，并建立持久化数据库只读 fence；
3. 等待 upload grant 到期，再次确认 Workflow、non-idle connection、事务与非终态 work 归零；
4. 完整分页生成两个固定 bucket 的精确对象清单，并保留数据库账本证据；
5. 先删除精确外部对象；
6. 回读确认对应环境的两个 bucket 已空；
7. 才允许执行该环境 database 的 destructive rebaseline；
8. fresh apply baseline/integrity 并验证安全策略；
9. 验证 journal、second apply 0 与 target catalog；
10. 检查 100% traffic 的 Worker version 带有匹配 catalog 的 compatibility tag；不满足时
    保留 fence 并停止，由显式 deployment 命令完成同一 artifact 的部署；
11. 重跑 `--apply`，从 control checkpoint 恢复且不重复 purge/reset；
12. 在受限 Registry write window 中重建经过认证的空 Registry；
13. 再验数据库、Registry pointer/descriptor/Index 与 R2；
14. 执行 health/readiness/Registry 探测；
15. 全部通过后删除临时 control/guards，恢复数据库默认可写。

第 5 步必须先于第 7 步，以便在对象清理完成前保留数据库 ledger 作为核对和故障定位证据。
对象 purge 中途失败时数据库保持不动；database rebaseline、catalog、Registry rebuild 或
deployment 在首个破坏性动作后失败时保持 Preview 停机，并禁止借用 Production 或其它数据库
补救。对象删除和
database rebaseline 在没有单独验证的备份时视为不可逆；恢复只允许使用明确验证的同一
环境备份。Preview 的本次 apply 和部署已由本任务单独授权并完成；任何 Production apply/
部署、push、PR 或 release 仍需新的明确授权。

失败统一投影为稳定且脱敏的 `code; stage=...; causes=...`，provider/HTTP/schema 错误通过
显式阶段包装保留原始 `cause`；operation 与 rollback、unlock、connection release、pool end、
temporary-directory cleanup 同时失败时使用 `AggregateError` 保留全部原因。CLI 只输出安全
code/stage/cause code，不打印凭据或 provider 原始响应，也不以空 `catch` 或无条件 fallback
吞掉失败。

### Cloudflare Preview completion evidence（2026-08-14）

- Fresh preflight 精确解析 Neon project `polished-frog-76125629`、endpoint
  `ep-long-resonance-azzgl69w`、database `neondb`、role `neondb_owner` 和 PostgreSQL
  `17.10`；Cloudflare account、Worker、Hyperdrive、Workflow 和两只 Preview bucket 回读
  一致，且未与 Production 身份碰撞。active Workflow、non-idle connection、open transaction
  与数据库非终态 work 均为 `0`。
- 初始数据库是精确 15-entry source lineage、46 tables/419 normalized objects；初始 public
  R2 为 1 个对象、641890 bytes，inventory SHA-256
  `7922ab3e3481a236916d76ea0e56870163489bb18025081543c0c9d2e5eff9d2`；private R2 为
  5 个对象、1093507 bytes，inventory SHA-256
  `22a78459d83c4fdbfd681bca1353286504e274ec301fc60fb1a545e647b3916d`。
- 操作 ID `938019e5-bcd4-4eb3-894e-f58f7d77671c` 完成精确 R2 purge、数据库 reset、2-entry
  target fresh apply 与 second apply 0。仓库/PGlite/PG17 raw catalog SHA-256 为
  `01da66d04d6e157207cb21e39d67ba2ad36707b80881b603f395a1b83c49194c`；远端结构归一化
  后排除 provider-local owner/ACL 的 runtime SHA-256 为
  `59a25f7edaf1f327cec158d52892db583a92d70c69c16673a26dc45bbc6273af`。owner/ACL 另行
  通过安全策略核验，不能用 runtime normalization 隐藏权限漂移。
- 首次运行按设计停在兼容 Worker 检查点。随后部署 `daoyuan-workshop-preview` deployment
  `e8b20381-5598-457c-8f65-a7125da1077f`、version
  `d48f354c-e6d1-4abf-8b6a-aa59470e48aa`，100% traffic，精确 tag
  `workshop-db-01da66d04d6e157207cb21e39d67ba2a`。重跑同一 `--apply` 从 database-baselined
  checkpoint 恢复，未再次删除 R2、reset 数据库或应用 migration。
- 唯一 Registry publisher 产生合法空 Registry：Neon 中 head/snapshot/descriptor/index
  object/publication request 各 1，request 为 succeeded、object 为 verified、snapshot 为
  published；public R2 仅 1 个 641890-byte Index，private R2 仅 1 个 593-byte
  `workshop-static/registry/v1/current.json`，没有 missing ledger 或 unledgered object。
- operator 探测结果：health `204`、Preview readiness 契约值 `404`、公开 current pointer
  `200`、Registry packages API `200`。对同一 version 的实时 Cloudflare tail 同时捕获 health、
  pointer、Registry 与页面请求，invocation outcome 全部为 `ok`，`exceptions=[]`、`logs=[]`。
- fence 释放后自动 dry-run 得到 `state=complete`、`disposition=idempotent-verify-only`、
  `blockers=[]`；control schema、临时 guard function/triggers 均不存在，database default
  read-only 为 `off`。Production project/Worker/Hyperdrive/R2/database 未被读取以外的操作修改。
- 按本次验收范围，不执行需要 Discord 身份的 create/upload/publish 集成烟测；正常验收由
  本地完整测试/构建、远端数据库与 catalog 核验、Cloudflare deployment check、公开运行时
  探测和实时日志共同组成。

## Key files

- Schema：`apps/workshop/src/platform/database/schema/{authoring,audit,blobs,configurations,
  packages,profiles,publication,registry,review,validation}.ts`
- 当前 journal：`apps/workshop/drizzle/meta/_journal.json`
- Review persistence：`apps/workshop/src/modules/review/server/drizzle-persistence.ts`
- Validation persistence/dispatch：
  `apps/workshop/src/modules/validation/server/{drizzle-persistence,request-service,
  manual-restart-persistence,manual-restart-request-service}.ts`、
  `apps/workshop/src/app/workshop/api/review/validations/*`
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
  `apps/workshop/tooling/database/{rebaseline*.ts,pinned-consolidation-source.ts}`、
  `apps/workshop/tooling/database/*`、
  `apps/workshop/tooling/testing/database-catalog-reference.ts`
