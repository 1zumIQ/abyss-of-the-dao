---
feature: workshop-published-package-editing
status: in-progress
updated: 2026-08-22
branch: dev-cf
commits: pending
---

# Workshop Published Package Editing

## [S1] Problem

创作中心把已发布作品的作者操作直接暴露为“创建下一版本”，并在命令执行期间显示“正在创建…”。
这个文案泄漏了不可变 Release 背后的实现步骤，没有表达作者真正想做的“编辑作品”。同一命令在
Dashboard 和 Release workspace 各自维护一份异步流程：两处都只在失败分支清除 pending，成功后
依赖路由跳转卸载组件；authoring transport 又没有为该短事务设置 deadline。请求不返回，或命令
成功但客户端导航没有完成时，界面就会无限停在不可操作的“正在创建…”。

当前 Development 的正式发布页提供了直接运行证据：`勇敢妞妞@1.0.0` 的内容统计是 1 个
Worldbook、0 个 Character。代码链也证明类型没有在后续投影中漂移：Authoring Draft → immutable
Submission 使用 `entry.type`，Publication Release inventory 使用同一个 type 作为 `kind`，Registry
和 Tavern plan/controller 继续原样传递 kind，Runtime 最后只把 `kind === "character"` 的实体加入
角色随机池。因此 v1.0.0 是在首份作者草稿中把该条目创建成了 Worldbook；发布、安装和 Runtime
都正确保留了这个错误类型，没有把 Character 逐层投影错。

编辑器已经拥有 Worldbook ↔ Character 的原位转换命令。两种实体共享完整内容形状，转换只更新
类型判别并保留 entry ID、正文、图片和排序；当前阻塞点是作者无法可靠进入下一份可变草稿，而不是
缺少内容迁移能力。

## [S2] Design

### [S2.1] 作者动作统一为“编辑”

已发布 Release 继续保持只读，服务端 `next-version` command、唯一 active workflow、base release
快照校验和 draft projection 契约保持不变。作者界面把这个内部命令统一呈现为“编辑”：

- Dashboard 的主操作和更多菜单都显示“编辑”，执行中显示“正在打开…”；
- frozen Release workspace 显示“编辑作品”，并解释“正式版本保持只读，编辑会基于最新正式版本
  准备一份新草稿”；它不再作为危险操作呈现；
- 已经存在活动草稿时仍使用现有“继续编辑”，不得再创建第二个 workflow；
- 错误文案描述“无法打开编辑器”，不要求作者理解 next-version 领域命令。

内部 API、route pathname、dashboard action kind 和持久化模型不为了 UI 文案改名，也不引入
`edit`/`next_version` 双写或兼容层。

### [S2.2] 每次打开编辑器都有终态

`createNextVersionDraft` 是一个短 JSON command，在 client API owner 处附加固定 deadline。deadline
中止与其它 mutation 网络失败使用现有 uncertain-outcome 契约：界面提示“操作结果尚未确认，请重新
读取最新状态后再继续”，因为服务端可能已经提交，客户端不得自动重试并创建重复 workflow。

Dashboard 和 frozen Release workspace 都必须在 command handler 的 `finally` 中清除本地 pending；
成功路径仍先失效 authoring dashboard，再用受信任的本地 draft route 执行 `router.push`。组件是否
因导航卸载不再是按钮恢复的前置条件。服务端 transaction、package row mutex、快照投影与 active
workflow conflict 仍是唯一写入 authority。

### [S2.3] 勇敢妞妞的修复路径

本代码变更不改写已发布的 `勇敢妞妞@1.0.0`，也不直接写 Development/Preview 数据。交付后的作者
路径是：在创作中心点击“编辑” → 基于 v1.0.0 打开新草稿 → 在条目页对“勇敢妞妞”执行“转换为
角色” → 设置下一 SemVer → 校验、审核并发布。只有新 Release 安装成功后，Tavern durable ledger
和 `__DaoyuanWorkshopRuntime__.characters` 才会观察到 Character；旧 v1.0.0 继续准确表示一个
Worldbook。

### [S2.4] Verification

- client API 回归以不会自行结束的 fetch 证明 next-version command 在 deadline 后进入现有
  uncertain-outcome 失败，而不是永久 pending；不自动重试 mutation；
- Dashboard 组件回归从作者可见语义证明 published action 显示“编辑”，成功 command 即使测试中的
  router 不卸载组件也恢复可操作，并导航到返回的 draft route；
- Release workspace 回归证明编辑动作不再属于危险操作，文案与 pending 状态一致；
- 保留既有 next-version integration tests，继续证明最高 SemVer Release、entry type、稳定 identity、
  inherited assets、单 active workflow 和 snapshot hash 的领域契约；
- 运行 Workshop 聚焦测试、typecheck、lint、`git diff --check`，再用当前 cwd 匹配的 3001
  Development 服务做只读浏览器验收。创建真实草稿、修改远端内容与发布新版本仍需单独授权。

## [S3] Out of Scope

- 不修改或删除 `勇敢妞妞@1.0.0`，不创建真实下一版本，不转换远端条目，不发布、部署、写 Registry、
  R2 或数据库。
- 不把正式 Release 变成可变记录，不绕过 validation/review/publication，不改变 SemVer 或 active
  workflow 规则。
- 不重命名服务端 command、route、dashboard action kind 或持久化字段，不增加历史 reader、双写、
  alias、自动重试或乐观创建。
- 不改变 Worldbook、Character、ReleaseDocument、Tavern plan、ledger 或 Runtime 的协议；它们保留
  当前失败关闭与类型原样投影语义。
- 不为所有 Workshop 网络请求引入统一 timeout framework；本功能只界定创建下一草稿这个短命令。

## Tasks

- [ ] T1: 建立 published edit 的 UI 与 deadline 失败回归 — acceptance: 修复前可观察到“创建下一版本”、成功后依赖卸载清除 pending，且悬空 next-version fetch 没有终态（covers: S2.1, S2.2, S2.4）
- [ ] T2: 收敛已发布作品的编辑语义与命令生命周期 — acceptance: 两个入口统一显示编辑语义；next-version command 有 deadline、uncertain outcome 不重试；两处 handler 都无条件恢复 pending，正式 Release 仍只读（covers: S2.1, S2.2; depends: T1）
- [ ] T3: 固化勇敢妞妞类型根因与安全修复路径 — acceptance: 规格和现行代码/页面证据证明 v1.0.0 从作者草稿开始就是 Worldbook、后续各层原样投影，并明确用新草稿的既有原位转换修复而不改远端数据（covers: S1, S2.3, S3）
- [ ] T4: 完成聚焦验证与独立审查 — acceptance: 相关 tests、Workshop typecheck/lint、diff check 和只读浏览器验收有新鲜结果；review 分别确认规格符合性、正确性与代码库一致性，无未解决 critical finding（covers: S2.4; depends: T1, T2, T3）
