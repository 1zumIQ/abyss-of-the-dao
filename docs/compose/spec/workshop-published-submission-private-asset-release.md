---
feature: workshop-published-submission-private-asset-release
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: bc7d4d8970cb8817ba9a4f9b5589d846c94a7c4c..5a8f60deaf89893889ad76bc6e0a8ea593404a52
---

# Workshop Published Submission Private Asset Release

> 2026-08-29 lineage supersession：本规格的成功发布 private-owner release、GC handoff 与永久 guard
> 继续有效；第四份追加 migration 的旧数据 backfill 已由
> [`workshop-database-single-baseline.md`](./workshop-database-single-baseline.md) 吸收到最终
> baseline/integrity 后删除。下文 4-migration/旧 hash 验证保留为当时证据，不代表当前 lineage。

## Report

### What built

成功发布的图片现在只保留一份可信正式物理副本。Publication finalization 在 Registry pointer CAS 后的同一
数据库事务中，先核对 immutable Submission、PackageRelease、verified public object、ReleaseDocument 和
Registry ledger 的完整闭包，再删除该 Submission 的 private image references。引用计数仍由原有数据库
trigger 维护；只有真实归零的 private object 才进入既有 `pending_delete` 与 `asset_gc` Outbox。Publication
不直接删除 R2 对象，也不直接释放配额，作者的 private usage 仍只会在 Asset GC 完成 `DELETE + HEAD(null)`
后结算。

待审、驳回和发布失败 Submission 的 private owner 与原有审核/修订能力保持不变。成功发布后的审核历史和
已发布冻结 Draft 则统一读取同一 PackageRelease 的正式 asset。Publication 新增一个具体的可信 release asset
identity 叶子，逐项验证 succeeded Publication、planned release、Submission lineage、build plan、环境、public
store、canonical pathname、URL/download URL/ETag，以及完整规范化元数据；Review 只做薄映射，Authoring 直接
复用该叶子。任何 ledger 或 metadata 漂移都 fail closed，不回退到可能尚未被 GC 的 private pathname。

current-only migration 会对已有成功 Publication 执行相同证据核对，再释放 owner、投影零引用对象并创建既有
GC handoff。迁移事务首先锁住 Publication 与 Submission reference writer，新的 INSERT guard 禁止成功
Submission 重新获得 private owner，deferred commit invariant 又要求成功状态具备 succeeded winner、published
workflow、唯一精确 PackageRelease 和零 private references。这关闭了旧运行时与 rebaseline 的混合部署竞态，
同时没有引入 schema version、历史 reader、双写、feature flag、第二状态机、第二 Queue 或 quota 快捷路径。

### Verification

测试先证明既有成功发布会永久保留 private owner，且冻结 Draft 会接受不完整 public identity；修复后聚焦
Publication/Review/Validation 套件为 52/52，扩展相关回归为 73/73，并覆盖成功释放、成功回放、非成功保留、
共享 object 仍有其他 owner、完整 public metadata 漂移、旧 finalizer 漏删 owner 的提交拒绝、Outbox 唯一性及
quota 在 GC 前继续占用。

Workshop typecheck、全量 lint、3530 个 production sources 的 module boundaries、database check、rebaseline
验证与 current-lineage 双次验证均通过。真实 PostgreSQL 17 verifier 成功应用 4 份 migration，验证首次/二次
执行幂等、PGlite 与 PostgreSQL catalog 一致、deployment compatibility hash 精确匹配；Cloudflare build 通过。
最终 pre-commit `check:affected` 为 34/34 tasks，其中 Workshop unit 为 525/525 files、4030/4030 tests，
workflow 与 Cloudflare Worker suites 同时通过。

首轮独立审查提出 1 项 High（冻结 Draft 正式资产身份不完整）和 1 项 Medium（migration 与旧 writer 的竞态）。
修复后，fresh reviewer 对冻结范围
`bc7d4d8970cb8817ba9a4f9b5589d846c94a7c4c..5a8f60deaf89893889ad76bc6e0a8ea593404a52`
复核完整信任链、并发、GC、环境隔离、代码库一致性和新增复杂度，Critical/High/Medium/Low 均无发现，
`blocking: no`。审查确认没有第二状态机、兼容层、重复 verifier 或不必要基础设施。

没有执行 Preview/Production migration、真实 R2 DELETE/HEAD、真实 Queue/Registry 写入、部署或 push。迁移锁与
提交期不变量已在 PostgreSQL 17 和旧 finalizer 回归中验证，但本轮没有增加双连接同时阻塞/恢复的专项运维测试；
它属于非阻塞的额外信心项。

### Journey

1. 从成功发布的 Submission reference 反向追踪 private object、引用计数、Asset GC、quota settlement、Review 和
   frozen Draft 两条读取链，确认问题是多余永久 owner，而不是创作链路必须保留的物理审计副本。
2. 先用成功/非成功 retention 与正式资产漂移回归固定契约，再把 owner release 放进唯一 post-CAS finalization
   事务，复用现有 private-object transition 和 `asset_gc` Outbox，而不复制计数或清理状态机。
3. 以 current-only migration 原子处理既有成功数据，并用 writer 表锁、INSERT guard、deferred commit invariant
   和最终断言关闭旧运行时竞态，保持 migration second apply 幂等且不提前释放 quota。
4. 把 Review 和 frozen Draft 的正式资产校验收敛到 Publication-owned exact identity 叶子，并把组合 Submission/
   Publication/Validation 的 preview persistence 移回 Authoring 所有权，避免 Assets 反向拥有业务编排。
5. 完成聚焦、数据库、模块边界、Cloudflare build 与根级 affected gate 后，修复首轮审查两项发现；最终独立
   冻结范围审查确认正确性、数据完整性、代码库一致性和复杂度均满足规格。

## [S1] Problem

Workshop 当前把 Submission 对 private canonical image 的引用作为永久审计 owner。一次成功发布已经持久化同字节、
同 SHA-256 的 public release asset、PackageRelease authoring snapshot、ReleaseDocument 和 Registry snapshot，但成功
Submission 仍永久保留 private WebP；private object 因此不能进入 Asset GC，并持续占用作者的 128 MiB private Blob
额度。每个包含新图片的成功版本都会形成一份不再必要的重复物理副本。

Submission 的审计要求是保留不可变内容、来源身份和规范化元数据，不是永久保留最初 pathname 对应的 private 物理对象。
待审、驳回或发布失败的 Submission 尚无完整可信的正式发布闭包，必须继续由 private reference 保证审核与修订可读。

## [S2] Retention and audit contract

- Submission 内容继续不可变，并继续冻结每个图片的 `assetId`、`privateObjectId`、`blobId`、SHA-256、MIME、尺寸、
  byte length、blur metadata、normalizer version 和环境；不增加第二份审计表、兼容 envelope 或历史 reader。
- 待审、驳回和发布失败的 Submission 保留现有 private reference、private preview 与 quota 行为。创建驳回修订仍只能从
  该 Submission 的可信 private owner 恢复图片。
- 只有当前 Submission 对应的 Publication 已在 Registry pointer CAS 之后原子完成 PackageRelease、所有 verified public
  release assets、ReleaseDocument/Registry ledger 和 Publication `succeeded`，才释放该成功 Submission 的 private
  references。一个被驳回的旧 Submission 不因后续版本碰巧发布同一 blob 而被追溯释放。
- 成功发布后的审核图片和已发布冻结 Draft 图片都读取该 PackageRelease 的 public asset。读取时必须把 persisted public
  pathname、store identity、URL/ETag 和完整规范化元数据与 Submission 冻结身份逐项核对；缺失或漂移时 fail closed，
  不回退到可能仍存在的 private 副本。

## [S3] Finalization, ownership release, and GC

- `completeFinalization` 是唯一成功释放 owner 的业务边界。它复用既有发布锁序和 exact fence，在写入 Publication 成功状态
  的同一事务内，先证明该 Submission 的每个 private asset 都有同 `assetId`、`blobId`、SHA-256 和规范化元数据的
  verified public release object，再删除该 Submission 的 private references。
- 数据库 guard 继续禁止任意 UPDATE/DELETE；DELETE 只允许在 exact PackageRelease asset 已验证且对应
  `release_published` Registry request 已成功的事务中发生。引用计数仍由现有 trigger 维护，不在应用层复制计数逻辑。
- 删除 references 后，仅对真实归零的 active object 调用现有 `transitionDisposablePrivateImageToPendingDelete()`，并通过
  现有 `asset_gc` Outbox/Queue 交接。事务提交后立即 best-effort 发布精确 Outbox ID；现有两小时 reconciliation 仍只做
  commit-to-send gap 的兜底。
- Asset GC 继续执行既有 `pending_delete -> DELETE -> HEAD(null) -> deleted` 契约。private quota 只在物理不存在得到证明后
  释放；Publication finalization 不直接修改 `quotaReleasedAt` 或 profile usage。
- 重放必须幂等：成功状态重读不重复删引用、递减计数或创建第二条 GC handoff；Outbox 发送失败不回滚已经提交的发布，
  并由现有 reconciliation 补发。

## [S4] Current-data rebaseline

- 追加一份 journaled、current-only migration，不修改已应用 migration bytes/hash，不增加 schema version、兼容读写、
  feature flag、双写或 staged rollout。
- migration 对现有成功 Publication fail closed：只有 Registry request 已成功，且每个 Submission private reference 都存在
  exact verified public release asset 时才删除 owner；任何不完整 lineage 或 metadata 漂移都中止 migration。
- migration 复用现有 reference trigger 重算引用，对真实归零对象投影为 `pending_delete`，并创建一条 current V1
  `asset_gc` Outbox；它不伪造 R2 删除、不提前释放 quota，也不改写 public asset、ReleaseDocument 或 Registry 内容。
- 本轮只交付并验证本地 migration 和 runtime；不执行 Preview/Production migration、R2 删除、Queue 操作、部署或 push。

## [S5] Out of scope

- 不删除待审、驳回或发布失败 Submission 的 private owner，不把 rejected lineage 自动映射到后续碰巧同哈希的 release。
- 不改变图片 normalizer、public asset pathname/URL、ReleaseDocument/Registry schema、Publication Workflow 步骤或三条
  cleanup Queue topology。
- 不新增 dedup store、copy-on-write、引用服务、通用 scheduler、额外状态机、后台扫描器或 quota 快捷释放路径。
- 不删除 private object 的数据库审计 ledger；GC 后仍保留 immutable identity/metadata 和 verified deletion settlement。

## Tasks

- [x] T1: 固定成功与非成功 retention 回归 — acceptance: 聚焦测试先复现成功发布仍保留 private owner/读取 private 的
  既有缺陷，并最终分别覆盖成功应释放、驳回/失败应保留、public metadata 漂移应 fail closed（covers: S2, S3）
- [x] T2: 收敛成功 finalization 与 current-data migration — acceptance: exact post-CAS success 同事务删除成功 Submission
  references，零引用对象只经现有 Asset GC Outbox 交接；数据库 guard 与 migration 拒绝不完整 public/Registry 证据，
  quota 在 DELETE + HEAD 前保持占用，migration second apply 幂等（covers: S3, S4; depends: T1）
- [x] T3: 统一发布后图片读取 — acceptance: 历史审核和已发布冻结 Draft 都从同一 PackageRelease public asset 读取并验证
  冻结 identity；待审、驳回、失败与驳回修订继续读取 private owner（covers: S2; depends: T2）
- [x] T4: 完成验证与独立复审 — acceptance: 聚焦 Vitest/PostgreSQL migration、Workshop typecheck/lint/database/module
  boundaries、根级相关门禁和必要构建通过；fresh reviewer 分别确认规范符合性、正确性、代码库一致性与新增复杂度合理，
  无未解决 critical finding（covers: S2-S5; depends: T1-T3）
