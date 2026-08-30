---
feature: workshop-unpublished-quota-lifecycle
status: delivered
updated: 2026-08-16
branch: codex/workshop-unpublished-quota-lifecycle
commits: cae4de6d92f9209e2682484a91b1035ab8ccbe35..35fa6902791ba74fb0779a49e8926b674e0269e4
---

# Workshop Unpublished Quota Lifecycle

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### Delivered

- 以 package 级 `workshop_unpublished_quota_allocations` 作为当前未发布工作项的唯一额度归属，
  以 `workshop_unpublished_private_image_allocations` 去重持有私有图片；Draft、Submission 引用
  只表达内容闭包、Blob 存活与审计关系。内容与图片从草稿、审核、驳回待修订、批准、发布中到
  发布失败全程连续计费，转换只改变权威 holder，不重复增加或提前释放。
- Draft → Submission promotion 在同一事务和稳定锁顺序下校验 candidate、额度与精确图片闭包，
  冻结不可变 Submission 后收敛引用；提交后作者仍可通过原 Draft asset URL 读取该 Submission
  的精确资产，越权或关系不匹配继续失败关闭。candidate 比 Draft 增长时使用
  `current usage - old allocation + candidate bytes` 做写前 admission，超额稳定返回既有
  `MUTABLE_DRAFT_QUOTA_EXCEEDED` / HTTP 413，失败不产生 Submission 或冻结 Draft，并可安全重试。
- rejected revision 原子把同一个 allocation 转移到唯一 successor workflow 并重建 Draft refs；
  review、publication failure/retry 不改用量。只有 publication success finalization、未发布
  package 硬删除或真正放弃未发布资源时删除 allocation 并释放一次，immutable Submission 与
  应保留的 private Blob 审计关系继续存在。
- 账本由 PostgreSQL 触发器和 deferred commit validators 统一维护并核对 allocation、active
  private object 和 upload-intent reservation 明细。`workshop_image_upload_intents` 的
  INSERT/UPDATE/DELETE 也在提交期验证 `sum(reserved_bytes)` 与 profile usage 完全一致，应用遗漏、
  直接 SQL 旁路和并发竞争均 fail closed。
- Dashboard 只读写当前 Envelope V2，字段和文案收敛为未发布内容、未发布私有图片与上传预留；
  旧 URL、API、鉴权、Submission/Release wire 和稳定错误码保持不变。
- Drizzle 在既有 baseline、integrity 之后只新增
  `20260816073706_rebaseline_unpublished_quota_lifecycle` 一条原子 phased migration 和一份最终
  snapshot。migration 在任何 DDL 前要求所有 Workshop 业务表为空，再按最终 Schema、约束/关系、
  生命周期函数、触发器与 deferred validators 的依赖顺序完成；没有旧数据 backfill、grandfather、
  渐进约束、旧 reader 或滚动发布兼容分支。

### Verification

- 修复后定向生命周期回归：4 个关键 integration/API 文件、39 tests PASS；独立 reviewer 又对
  精确修复增量重跑 5 个受影响文件、77 tests，全部 PASS。
- 最终 implementation commit 的 pre-commit 门禁：42/42 affected tasks PASS；Workshop 单元/
  集成测试 458 files、3520 tests PASS；durable workflow 8/8 PASS；Workers 5 files、12 tests
  PASS；模块边界验证覆盖 3360 个 production sources 并通过。
- Workshop `typecheck`、`lint`、`db:check` 与 `git diff --check` 均 PASS；Drizzle check 确认
  journal 恰为 baseline、integrity、rebaseline 三条。
- 真实 PostgreSQL 17 current-lineage/concurrency 验证 PASS：隔离容器禁用网络且不暴露宿主端口；
  current/replica 首次各应用 3 条 migration、重复执行各应用 0 条；PGlite/current/replica catalog
  精确一致，最终为 44 tables、572 columns、478 validated constraints、205 valid-ready indexes、
  93 hardened invoker functions、102 enabled triggers。Draft CAS、80 MiB upload reservation、
  last-admin 与 Registry takeover 并发均严格一胜一负，reservation 明细总和与 usage ledger 同为
  83,886,080 bytes。
- 最终独立审查对 `45aae0044..35fa69027` 的 17 文件修复增量逐项复核，确认上一轮发现的两项
  Critical 均按根因关闭，未引入新回归；Spec compliance、Correctness、Codebase consistency
  全部 PASS，Critical/High/Medium/Low findings 均为 0。
- 全部验证仅使用本地代码、临时数据库和本地容器；没有部署、推送或连接/修改远程数据库。

### Journey

1. 初始生命周期把“mutable Draft reference”误当作额度 owner，promotion 删除 Draft refs 时连带
   释放额度；最终模型将计费归属提升为独立 package allocation，使引用生命周期与计费生命周期解耦。
2. 用户明确 Workshop 可直接重建后，删除了为历史数据和渐进发布设计的多段 migration、backfill、
   grandfather 与兼容测试，收敛为一个空库 preflight 后形成最终状态的 phased migration。
3. 全 package latest-workflow selector 先确定唯一当前 workflow，再判断 unrevised rejected 是否应
   持有 allocation，避免旧 rejected 在后续独立 workflow 或发布后被重新“复活”计费。
4. 第一轮独立审查发现 upload intent reservation 未进入数据库对账，以及 Submission candidate
   正向增长只依赖最终 CHECK、没有稳定业务错误投影；两处均在权威锁/提交边界修复并补充真实回归。
5. 最终复核确认原 Draft asset URL、不可变 Submission、持续计费、原子释放、并发/重放与失败回滚
   共同闭环，且没有残留的 pre-launch 兼容层。

## [S1] Problem

Workshop 当前把 8 MiB 内容额度和 128 MiB private 图片额度定义为“可变 Draft 工作集”。
Draft 提交后，内容额度立即扣除；private 图片由 Draft 引用交接给不可变 Submission 引用后，
最后一个 mutable 引用删除会设置 `quotaReleasedAt` 并扣除图片账本。审核、批准、发布中和
发布失败阶段因此不占作者额度。

这是旧架构、数据库约束和回归测试共同锁定的行为，但已经不符合现在的产品目标，并造成
三个用户可见问题：作者可通过多个 package 连续提交，把仍由平台保留的未发布内容移出个人
额度；Dashboard 会在审核中错误显示额度已经腾空；被驳回后创建修订又需要重新取得额度，
可能使作者无法继续处理原工作项。

目标是让额度连续跟随“当前未发布工作项”，而不是跟随某一种 Draft/Submission 引用：
`draft → submitted/awaiting_review → rejected 等待修订 → approved → publishing/
publish_failed` 全程计费；驳回修订只转移额度所有权，不重复计费；仅发布成功或未发布
package 硬删除时释放。已发布和被当前工作项替代的历史 Submission 继续作为不可变审计证据
保留，但不占当前工作项额度。

Workshop 尚未上线，数据库可直接清空并按当前 lineage 重建。本次只形成最终模型，不迁移
旧 Workshop 业务数据，也不为历史字段、旧 Dashboard 响应、存量超额或滚动发布保留兼容层。

## [S2] Design

### 单一的未发布额度分配模型

- 新增 package 级 `unpublished quota allocation` 作为当前未发布工作项的 canonical quota
  owner。每个 package 最多一行，绑定当前 `workItemId`；同一个分配跨 Draft、Submission、
  审核和发布尝试存续，驳回修订只把它原子切换到 successor work item。
- 分配行保存 MOD 内容的计费 owner 和 canonical payload bytes；DLC 内容继续不占个人内容
  额度。新增规范化的 private-image allocation 子表，以 `privateObjectId` 去重并从对象权威行
  读取 owner 与 byte length，不复制 Blob metadata。
- Draft/Submission private references 继续只表达内容闭包、Blob 存活和 GC；
  `referenceCount` 与 `mutableReferenceCount` 保留原含义。`quotaReleasedAt` 只表达该 private
  object 是否仍计入 owner 的图片账本，不再由“是否存在 mutable reference”间接决定。
- `workshop_profile_usage` 的内容账本改为明确的 `unpublishedContentBytes`；图片账本继续表示
  尚未释放的 canonical private objects，并与上传预留共同受 128 MiB 限制。账本由分配关系
  和对象生命周期的集中数据库函数维护，业务事务不再在多个模块手写加减法。
- 数据库直接约束未发布内容不超过 8 MiB、未发布 private 图片加上传预留不超过 128 MiB；
  不存在 grandfather overage 或“超限但缩减可继续”的兼容分支。应用层仍返回既有稳定错误
  code，数据库作为并发条件下的最终 fail-closed 边界。

### 生命周期和原子转换

- 创建 MOD Draft 时创建 package quota allocation；Draft 内容保存只更新 allocation payload，
  图片 attach/detach 通过同一套 allocation 同步逻辑增加或移除对象。任何正向增长都使用账户
  总未发布用量检查；缩减始终允许。
- 提交时先冻结精确 Submission refs，再把 allocation 的图片集合收敛为 candidate 实际使用的
  private objects，最后删除 Draft refs并冻结 Draft。used assets 保持计费且不重复增加；unused
  Draft assets 释放。内容分配更新为该 candidate 的 canonical 计费表示，不出现“先释放、后
  补回”的外部状态。
- `submitted`、`awaiting_review`、`rejected`、`approved`、`publishing` 和
  `publish_failed` 状态转换不得改变 allocation 或 profile usage。rejected Submission 在尚未
  创建 successor revision 时继续代表当前未发布工作项。
- 创建驳回修订时，先验证 rejected Submission 与 allocation 的内容/图片闭包精确一致，再在
  一个事务内创建新 workflow/Draft、把 allocation 绑定切换到新 `workItemId`、重建 Draft refs。
  相同内容和对象不要求额外 quota headroom；并发/replay 只能产生一个 successor，失败则旧
  Submission allocation 和账本完整回滚。
- 发布失败和重试继续持有 allocation。只有 publication finalization 成功并把 workflow 转为
  `published` 的同一事务，才删除 allocation、释放内容与 private 图片账本；immutable
  Submission refs 和 private Blob 历史仍保留。finalization replay 必须验证已释放终态，不能
  二次扣账。
- 未发布 package 硬删除依靠 package-root cascade 删除 allocation，并按稳定的
  profile/object 锁顺序精确释放；公开发布后的软删除、withdraw/yank 不重新计费或删除历史。
- Draft 中未使用图片的 detach、提交时未进入 candidate 的图片、取消/过期上传和显式放弃的
  未发布资源，继续按其权威引用/预留生命周期释放；同一对象同时被当前未发布工作项持有时
  不得提前释放。

### 数据库不变量与单一迁移

- 用关系约束和 deferred commit validators 证明：每个 current unpublished package 恰有一个
  allocation；allocation 只绑定允许计费的 workflow 状态；Draft 阶段图片集合与 Draft refs
  一致，冻结阶段与当前 Submission refs 一致；published workflow 不得残留 allocation。
- private object 的局部 CHECK 只保留表内可证明事实；跨表的“计费但无 mutable ref”合法性由
  allocation FK/validator 证明，不把 Submission 历史 refs 混入 `mutableReferenceCount`。
- 本次新增 Drizzle lineage 只保留一条 migration 和一份最终 snapshot；既有 baseline/integrity
  历史不改。该 migration 在同一事务内按依赖阶段完成最终表/列、FK/CHECK/索引、旧生命周期
  trigger 替换、allocation/ledger 同步函数和 deferred validators，不拆成多条 journal 记录。
- migration 明确要求 Workshop 业务表为空；若在未 rebaseline 的数据库上误执行则在任何结构
  改动前失败关闭。SQL 不包含旧数据 selector、backfill、存量账本重算、临时宽松约束、
  `NOT VALID` 过渡或后续 contract 清理阶段。
- 最终 journal 仅在既有两条记录之后增加这一条 migration；meta 仅增加与最终 Drizzle Schema
  对应的一份 snapshot，`prevId` 直接指向既有 integrity snapshot。

### API、Dashboard 与错误行为

- Dashboard 用量 contract 使用 `unpublishedContentBytes` 等明确字段；writer 与 reader 只接受
  当前 Envelope 版本，不保留尚未上线的 V1 usage 迁移。UI 标签改为“未发布内容”和
  “图片空间”，说明审核、发布中及发布失败仍计费，并把 canonical 图片与上传预留作为明细。
- 保持既有 Draft preview URL、作者/审核权限、Submission/Release wire、private/public Blob
  URL 和稳定 HTTP error code。既有 `MUTABLE_DRAFT_QUOTA_EXCEEDED` code 保持不变，
  用户文案准确解释为账号未发布内容额度；图片额度、单文件尺寸和规范化尺寸错误按
  `error.code` 区分，不再仅按共同的 HTTP 413 显示模糊提示。
- Dashboard 显示真实 `used / quota`；上传、attach 与内容增长给出可操作的额度提示，释放、
  发布和删除路径仍可执行。

### 验证边界

- 数据库集成回归覆盖一次真实 promotion：used private object 在 Draft refs 删除后仍计费，
  unused object 释放，作者原 preview URL 仍可用，其他 actor 仍失败关闭。
- 生命周期回归覆盖审核决定、发布失败/重试不改变用量，驳回修订在额度恰好用满时原子转移，
  发布成功与硬删除只释放一次，以及 replay/并发/注入失败后账本与 authoritative holder 一致。
- migration 验证从空 PostgreSQL 依次执行既有 baseline、integrity 和唯一新增 migration，核对
  最终 Schema/snapshot、关键约束与触发器，并在 PostgreSQL 17 上执行真实事务与并发回归；
  不构造旧 Schema 或存量回填 fixtures。

## [S3] Out of Scope

- 不改变 8 MiB 内容和 128 MiB private 图片额度数值，不新增独立待审额度或 submission 数量
  配额。
- 不改变不可变 Submission、审核记录和已发布 private source 的审计保留策略，也不把个人当前
  工作项额度扩张为平台历史总存储上限。
- 不修改另一分支处理的重复校验/重复提交入口和编辑器保存资产状态丢失问题。
- 不新增 submission withdrawal 功能，不改变审核 RBAC、发布重试策略、GC grace period、R2
  对象格式或公开 Release asset 生命周期。
- 不兼容未上线 Workshop 的历史数据库内容、旧 Dashboard usage response 或存量超额；本地和
  后续环境必须先清空 Workshop 数据再应用最终 lineage。
- 本交付只修改本地代码、迁移、文档和测试；不连接或改写 Preview/Production 数据库，不部署、
  发布或推送分支。

## Tasks

- [x] T1: 建立最终未发布额度 allocation Schema 与单一 phased migration — acceptance: 既有 baseline/integrity 后只新增一条原子 migration 和一份 final snapshot，空库形成唯一 current allocation 模型、精确图片闭包、硬额度约束与 deferred validators，非空业务库失败关闭且无 backfill/grandfather/过渡结构（covers: S2）
- [x] T2: 统一 Draft 创建、保存和 private image attach/detach 的 allocation 写路径 — acceptance: 内容/图片增长受账户总未发布用量限制，缩减与释放可用，所有 Draft 写路径不再各自手写重复账本转换（covers: S2; depends: T1）
- [x] T3: 实现 Draft → Submission 连续计费 — acceptance: used 内容/图片提交后用量连续且只计一次，unused 图片释放，冻结预览与权限契约保持不变（covers: S2; depends: T2）
- [x] T4: 实现 rejected Submission → revision allocation 原子转移 — acceptance: 满额账号可恢复同一工作项且用量不跳变，并发、replay 或事务失败都只保留一个权威 allocation（covers: S2; depends: T3）
- [x] T5: 将唯一释放点接入 publication success 与 unpublished hard delete — acceptance: review、publish failure/retry 不释放；成功 finalization 和硬删除各自原子释放一次并保留应有审计 refs（covers: S2; depends: T3）
- [x] T6: 收敛 Dashboard 当前用量 contract、文案和 quota-specific 反馈 — acceptance: 当前 Envelope 唯一读写未发布内容与图片用量，不保留 V1 usage reader，审核/发布中计费和不同 413 原因对用户准确可见（covers: S2; depends: T1）
- [x] T7: 完成最终生命周期与 fresh-lineage 验证 — acceptance: 定向集成测试、Workshop 数据库门禁、typecheck、lint、完整相关测试及 PostgreSQL 17 current-lineage/concurrency 验证通过，且未执行远端写入（covers: S2; depends: T3, T4, T5, T6）
- [x] T8: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性且无 critical finding，feature 文档记录最终验证范围（covers: S2; depends: T7）
