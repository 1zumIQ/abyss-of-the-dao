---
feature: workshop-published-submission-private-asset-release
status: in-progress
updated: 2026-08-29
branch: dev-cf
commits:
---

# Workshop Published Submission Private Asset Release

## Report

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

- [ ] T1: 固定成功与非成功 retention 回归 — acceptance: 聚焦测试先复现成功发布仍保留 private owner/读取 private 的
  既有缺陷，并最终分别覆盖成功应释放、驳回/失败应保留、public metadata 漂移应 fail closed（covers: S2, S3）
- [ ] T2: 收敛成功 finalization 与 current-data migration — acceptance: exact post-CAS success 同事务删除成功 Submission
  references，零引用对象只经现有 Asset GC Outbox 交接；数据库 guard 与 migration 拒绝不完整 public/Registry 证据，
  quota 在 DELETE + HEAD 前保持占用，migration second apply 幂等（covers: S3, S4; depends: T1）
- [ ] T3: 统一发布后图片读取 — acceptance: 历史审核和已发布冻结 Draft 都从同一 PackageRelease public asset 读取并验证
  冻结 identity；待审、驳回、失败与驳回修订继续读取 private owner（covers: S2; depends: T2）
- [ ] T4: 完成验证与独立复审 — acceptance: 聚焦 Vitest/PostgreSQL migration、Workshop typecheck/lint/database/module
  boundaries、根级相关门禁和必要构建通过；fresh reviewer 分别确认规范符合性、正确性、代码库一致性与新增复杂度合理，
  无未解决 critical finding（covers: S2-S5; depends: T1-T3）
