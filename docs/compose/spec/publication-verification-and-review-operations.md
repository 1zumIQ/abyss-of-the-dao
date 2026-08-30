---
feature: publication-verification-and-review-operations
status: delivered
updated: 2026-08-20
branch: dev-cf
commits:
  - 7cb3574a9 fix(workshop): repair publication recovery
  - d9bdba9a4 fix(workshop): close publication recovery gaps
  - e51fdf419 fix(workshop): reset retry after new attempt
---

# Publication Verification and Review Operations

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

已交付 current-only 的发布图片校验与审核恢复链路。发布服务、默认/Vercel provider 和 Cloudflare provider 现在共同严格消费完整的当前 `NormalizedPrivateImageMetadata`；发布 planning、写入以及 public Blob 写后读回均由 ledger owner 精确投影当前二进制身份，不再把 ledger 描述符误交给元数据 schema，也不再经过 V1 schema、V1 类型、fallback 或降级读取。合法的 `blurDataURL` 因此不会再被误判为图片完整性失败，而摘要、尺寸、容器、完整解码或未知字段漂移仍然失败关闭。

审核工作台新增了 reviewer-only 发布任务数据面和 private API。publication owner 以 latest attempt 投影 `pending`、`running`、`failed` 当前状态，以 `greatest(publication.updatedAt, latestAttempt.updatedAt)` 和 publication ID 形成稳定有界 cursor；成功任务退出操作列表。MOD/DLC 权限在 capability 和 SQL 两层一致执行，安全失败证据继续经过持久化 envelope hash 校验。工作台支持前后分页、运行中任务五秒轮询、失败任务静止展示、详情导航及人工重试；队列与发布任务的普通读取失败相互隔离，撤回型错误仍撤回整个页面。

重试刷新覆盖独立发布详情、三个第一页筛选 key 和实际承载任务的当前分页 key。工作台、独立发布详情和审核提交详情中的重试组件都由 latest attempt ID 驱动生命周期；新的 attempt 出现后不会保留上一轮已经 committed 的禁用状态。集成验证还发现并修正了 Workflow 启动失败路径未清除派发时间和 lease 栅栏的问题，使失败 attempt 符合数据库约束并可继续人工恢复。

验证结果：聚焦回归、publication 数据库集成、审核 API/UI 和轮询测试通过；Workshop lint 与全部 TypeScript 配置通过；Workshop `488` 个测试文件、`3710` 个测试通过；Workflow `8/8`、Workers `16/16` 通过；Cloudflare build 通过；affected monorepo `42/42` 任务和 `3405` 个生产源码模块边界检查通过。独立 reviewer 对 `a3e10de1e..e51fdf419` 复审并重跑聚焦测试与 typecheck，最终没有 critical、high、medium、low 或其他阻断 finding。

本次没有部署、修改 preview 数据库/R2、重试或清理既有远端 publication，也没有执行真实登录浏览器验收；现存失败任务需要在代码部署后由有权限审核者显式重试。

## [S1] Problem

Workshop 发布服务的 provider 适配器没有共享同一个当前图片元数据契约。数据库读取层向发布任务提供带 `blurDataURL` 的当前规范化图片元数据，但 Cloudflare 校验器仍把完整对象交给历史 V1 strict schema，导致合法 WebP 在字节、摘要和完整解码前被误判为 `PUBLICATION_IMAGE_INTEGRITY_FAILED`。默认/Vercel 校验器通过手工投影 V1 字段绕过了同一冲突，进一步制造了 provider 行为分叉和已经无效的历史兼容边界。

审核工作台只列出 `awaiting_review` 提交。批准会立即把提交移出唯一可发现列表，而发布详情路由必须预先知道 `releasePublicationId`；因此审核者离开刚批准的提交后无法发现仍在等待、运行或已经失败的发布任务，也就无法读取失败证据或使用已有的人工重试能力。

## [S2] Design

### D1 当前图片元数据是唯一发布校验契约

- 发布图片校验端口直接接收并严格解码 `NormalizedPrivateImageMetadata` 当前契约；当前契约要求完整的规范化二进制身份和 `blurDataURL`。校验器不再读取 `NormalizedPrivateImageMetadataV1`，也不再把当前对象降级投影成 V1。
- Cloudflare 与默认/Vercel provider 共享同一输入契约和失败语义，各自保留真正属于 provider 的完整解码实现：Cloudflare Images binding 与默认 provider 的 `sharp/libvips`。
- 合法当前元数据必须进入 hash、容器和完整解码阶段；缺少 `blurDataURL`、额外未知字段、摘要/尺寸漂移或不可完整解码的对象继续失败关闭。
- Workshop 尚未发布，本次只更新同部署发布路径的所有生产调用者和测试，不增加 V1 reader、兼容分支、迁移器或 fallback。与该校验端口无关的其他已命名领域协议不在本次顺带改版。

### D2 审核工作台拥有可发现的当前发布任务面

- 审核工作台在待审核提交之外展示一个独立的“发布任务”区段，列出当前需要审核者关注的 `pending`、`running` 和 `failed` publication；成功任务退出该操作列表，完整单条历史仍由既有发布详情页拥有。
- publication 模块拥有查询、排序和状态投影。列表按 `updatedAt`、`releasePublicationId` 倒序，使用有界 cursor pagination；review 模块只负责 RBAC、HTTP 投影和 UI 组合，不复制 publication lifecycle 判定或失败解码。
- 列表沿用审核类型筛选：moderator 只能读取 MOD；admin 可读取 MOD/DLC，并按当前 `packageType` 筛选。每条记录提供包、版本、持久化状态、更新时间、最近一次失败的安全错误信息、详情链接和 `canRetry`。
- 列表项复用已有 `PublicationRetry` 命令组件。重试成功同时失效单条发布状态和发布任务列表；列表存在 `pending`/`running` 项时按现有五秒节奏刷新，只有失败项时停止自动轮询，保留显式重新读取。
- 列表读取失败与待审核队列失败相互隔离：一个数据面不可用时，另一个仍可查看；鉴权/封禁等撤回型错误仍撤回整个审核工作台。

### D3 当前部署契约与验证边界

- 新增的 publication 操作列表是当前部署内的 private reviewer API：请求和响应从 `unknown` 经 Zod 严格校验，writer/reader 同版本发布，不提供历史 reader。
- 回归测试覆盖：两个 provider 接受完整当前元数据；Cloudflare 不再因 `blurDataURL` 误报；publication 查询只返回未完成/失败任务并稳定分页；review RBAC 与投影正确；审核工作台展示失败原因、详情和重试入口；重试失效列表 key。
- 不通过 mock 调用次数代替用户行为；UI 测试断言可访问状态、失败反馈、链接和重试控件，持久化测试证明筛选、排序和 cursor 行为。

## [S3] Out of Scope

- 不迁移、清理或重试 preview/production 的现有 publication；不部署、不写 R2、不修改远端数据库。
- 不把成功 publication 做成完整历史浏览器；成功记录继续通过既有精确详情 URL 和包发布记录读取。
- 不改变发布失败分类、是否允许人工重试的 lifecycle 规则、审核决定事务或 Workflow 调度语义。
- 不为尚未发布的 Workshop 增加任何历史图片元数据 reader、双版本路径或兼容迁移。

## Tasks

- [x] T1: 将发布图片校验端口及 Cloudflare/default provider 收敛到当前规范化图片元数据契约，并先建立回归失败 — acceptance: 带 `blurDataURL` 的当前元数据在两个 provider 完成实际校验；缺字段、未知字段及二进制漂移失败关闭；生产发布路径不再引用 V1 图片元数据类型或 schema (covers: S2/D1, S2/D3)
- [x] T2: 在 publication owner 中实现审核操作列表的当前查询契约、稳定 cursor 与状态投影 — acceptance: 查询只返回 `pending`/`running`/`failed`，按更新时间与 ID 稳定倒序，类型权限和 cursor 边界由集成测试证明 (covers: S2/D2, S2/D3)
- [x] T3: 暴露 reviewer-only publication 列表 API，并接入审核工作台独立数据面 — acceptance: 审核者可从工作台发现失败 publication、读取安全失败信息、打开详情并看见重试入口；列表错误不遮蔽待审核提交，撤回型错误仍撤回页面 (covers: S2/D2, S2/D3; depends: T2)
- [x] T4: 让 publication retry 同时刷新单条详情和操作列表，并完成轮询策略 — acceptance: 重试登记后工作台列表读取最新状态；有运行中任务时五秒刷新，仅失败任务时不自动轮询 (covers: S2/D2; depends: T3)
- [x] T5: 运行聚焦测试、Workshop typecheck/lint、模块边界与 Cloudflare build，并完成独立评审 — acceptance: 所有相关检查通过且 reviewer 对 spec compliance、correctness、codebase consistency 无 critical finding (covers: S2/D1, S2/D2, S2/D3; depends: T1, T2, T3, T4)
