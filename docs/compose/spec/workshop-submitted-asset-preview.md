---
feature: workshop-submitted-asset-preview
status: in-progress
updated: 2026-08-15
branch: preview-cf
commits: 892221040..892221040
---

# Workshop Submitted Asset Preview

## Report

## [S1] Problem

作者提交审核后，private 图片会从可变 Draft 引用原子交接给不可变 Submission 引用，Draft
引用删除并释放可变配额；草稿本身同时冻结为只读。作者编辑器仍使用既有、已鉴权的
`/workshop/api/drafts/:draftId/assets/:assetId/preview` URL 展示封面、角色图片、README 图片和
资源卡片，但当前预览解析器只接受 Draft 引用且要求 `quotaReleasedAt` 为空，因此合法的已提交
图片在交接后返回 `404 ASSET_NOT_FOUND`。图片没有丢失，失败发生在作者预览读取边界。

## [S2] Design

### 生命周期感知的作者预览解析

- 保持既有 Draft asset preview URL、HTTP 响应、浏览器描述符和 UI 组件不变；作者不切换到只对
  审核权限开放的 Submission review endpoint。
- 解析器继续先按 Draft、package 和当前 actor 做资源级鉴权；已删除 package、无读取能力的 actor
  和不存在的 Draft 仍统一失败关闭为 `ASSET_NOT_FOUND`，不暴露资源是否存在。
- 可变 Draft 的 private 图片继续要求物化 Draft 中的精确 `assetId -> privateObjectId + blobId`
  映射、同 Draft 引用、同 package、同环境、`active` 对象及未释放可变配额。
- Draft 冻结且同一 work item 已有 Submission 时，private 图片也可从该 Submission 的不可变引用
  解析。查询必须同时绑定 Draft work item、package、Submission、`assetId`、`privateObjectId` 和
  引用冻结的 `blobId`，并要求对象属于同 package、环境匹配、状态为 `active`、对象 `blobId`
  与引用一致且存在可读取 `etag`。该路径不要求 `quotaReleasedAt` 为空，因为可变配额释放正是
  提交交接的既定语义，Submission 引用本身负责保留对象。
- Submission 引用是冻结快照的资源闭包，因此即使 Draft 基础内容与分区物化状态暂时不同，精确
  Submission 引用仍可作为已提交 private 图片的权威预览身份；不能退化为仅按对象 ID 或 Blob
  pathname 查找。
- 继承 release、已发布 release 和仍在编辑的 Draft asset 继续沿用现有解析与 Store 读取路径；
  不改变 promotion、引用计数、额度账本、GC、审核预览或发布流程。

### 回归与安全边界

- 数据库集成回归覆盖真实的交接后形态：Draft 已冻结、Draft private 引用已删除、Submission
  private 引用存在、对象仍为 `active` 且可变配额已释放。原作者通过原 URL 对应的 service
  contract 取得并打开同一规范 WebP；其他 actor 对同一地址仍得到 `ASSET_NOT_FOUND`。
- 现有可变 Draft、继承 release、Blob identity 校验和 HTTP handler 测试继续通过；不新增仅验证
  SQL 形状、内部调用次数或实现命名的测试。

## [S3] Out of Scope

- 不修改另一分支已处理的重复校验/重复提交按钮状态。
- 不修改编辑器保存资产分区、ValidationSnapshot 或 Submission content 的持久化格式。
- 不保留或重建可变 Draft private 引用，不重新计费已提交图片，也不改变 private image GC 保留策略。
- 不新增作者可访问的 Submission API，不放宽审核员预览权限，不改变公开发布后的资产 URL。

## Tasks

- [ ] T1: 增加提交交接后的 private asset 预览回归 — acceptance: 冻结 Draft 在只保留精确 Submission 引用且可变配额已释放时，原作者可读取同一规范图片，其他 actor 仍得到 `ASSET_NOT_FOUND`（covers: S2）
- [ ] T2: 实现生命周期感知的 private asset 描述符解析 — acceptance: 原 Draft preview URL 在可变与已提交阶段均解析正确，Submission 路径绑定同一 work item/package/asset/blob 并保持所有失败关闭条件（covers: S2; depends: T1）
- [ ] T3: 验证既有 Draft、release 与 HTTP 契约无回归 — acceptance: 定向资产/路由测试、Workshop typecheck 与 lint 通过，必要的构建 gate 通过（covers: S2; depends: T2）
- [ ] T4: 完成独立审查和交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性且无 critical finding，feature 文档记录最终验证范围（covers: S2; depends: T3）
