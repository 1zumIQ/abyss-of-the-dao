---
feature: workshop-tavern-apply-commit-boundary
status: delivered
updated: 2026-08-24
branch: preview-cf
commits: bc8c5e95abc52200d1bf95da3bffc86c0167730a..394ffd57d39ef5835afa4da84dfe2848cbf201ae
---

# Workshop Tavern Apply Commit Boundary

## Report

Controller 现在把四类 Tavern mutation owner 的成功返回视为各自资源的 durable commit boundary，
不再在 owner 已完成 CAS、持久化与精确确认后立即重复读取。全部写入结束后只捕获一次真实最终状态，
并仅用 ownership、ledger、component selection、inventory 与 blocking diagnostics 验证跨资源安装完整性；
成功结果直接携带该 final snapshot，提交完成后的安全本地变化不会再被反转成“写入中途失败”。

同类冗余已在角色 Regex、主世界书定向开关、Workshop 管理世界书与首次绑定路径统一删除；prepared
apply、首次安装、更新和 package removal 继续共用同一个编排与 finalization owner。真实持久化失败、CAS
冲突、角色变化、ledger/inventory 断裂或无法构造安全最终基线时仍然失败关闭并要求重新读取。

验证结果：

- Controller 回归：59/59 通过；Controller、Adapter 与 owner bridge 联合回归：111/111 通过。
- Scripts 类型检查与 lint 通过；Scripts 全量测试：48 个文件、502 项测试通过。
- 模块边界校验：3462 个生产源文件通过；`@daoyuan/scripts` 生产构建通过；`git diff --check` 通过。
- 独立审查覆盖规格符合性、正确性与代码库一致性，无阻断性发现；审查指出的 `apply-readback` 文档偏差
  已在本交付记录中修正。

交付历程：

1. 以五个失败回归复现 owner 已提交但 Controller 全对象复验误报的 Regex、世界书与绑定场景。
2. 将成功所有权收敛到既有 mutation owner，并删除 Controller 四类即时重复 readback 与 final equality helper。
3. 增加 inventory identity 断裂、managed binding 缺失及角色切换的失败关闭回归。
4. 审计 prepared apply、首次安装、更新、移除与 iframe 生命周期，确认前四者共享修复路径，iframe 属于独立边界。
5. 完成全量验证和独立提交范围审查，冻结已审查实现范围。

## [S1] Problem

Tavern 的四类写入 owner——角色 Regex、主世界书定向开关、Workshop 管理世界书与角色绑定——
都已经在返回前完成目标持久化及精确确认。Controller 仍在每一步返回后再次调用 read API，并在
全部写入结束后第三次重新捕获；最终验证又把完整世界书、完整 Regex 集合和完整绑定数组与写前
推导值做全对象等值比较。

这形成了两个问题：同一持久化事实有多个平行 owner；最终捕获中的安全、可识别当前状态可能仅因
宿主归一化或提交完成后的本地变化与推导对象不逐字段相同，就被误报为 `partial-apply`。现场正是
管理世界书、账本、组件选择与角色绑定均已持久化且内部一致，Controller 却在
`apply-final-verification / worldbook` 拒绝成功。相同的冗余核对还存在于 Regex、主世界书和绑定
路径，不能只为当前世界书增加重试或例外。

## [S2] Design

### [S2.1] Mutation completion is the commit boundary

- Adapter 的四类 mutation `Promise<void>` 继续表示一个强合同：只有 owner 已完成 CAS、持久化写入
  与目标精确确认后才 resolve；未知结果、非 2xx、持久化 mismatch、角色变化或 CAS 冲突继续 reject。
- Controller 不再在 mutation resolve 后调用第二套即时 readback。各 mutation owner 继续保留既有的
  reject、CAS、持久化确认与安全字段诊断；删除由 Controller 重复回读产生的 `apply-readback` 阶段，
  不放宽 owner 的 durable confirmation，也不为本次重构扩张错误 taxonomy。
- 不新增 transaction manager、receipt 协议、重试层、兼容 adapter 或第二套状态模型。四个既有 owner
  继续各自拥有其宿主资源，Controller 只编排顺序与跨资源安装完整性。

### [S2.2] One final capture, one next baseline

- 所有需要的 mutation resolve 后，Controller 只执行一次现有 `#captureCurrent()`。该 capture 继续固定
  当前角色、从 owner bridge 的持久化读路径获取绑定和世界书、读取角色 Regex，并生成唯一 final
  snapshot bytes；成功后它直接成为 Workshop 下一轮 apply 的真实基线。
- 最终安装核对只验证跨资源完整性：当前角色仍拥有唯一 managed Worldbook；ledger revision 与
  `planHash` 对应本次 commit；component selection 与 ledger 同 revision/hash；ledger inventory 与
  final capture 中的 managed Worldbook/Regex 物理身份闭合；capture 本身没有 blocking ownership 或
  projection diagnostic。
- 最终核对不再重复证明各 mutation owner 已经证明的完整目标对象等值，也不要求未被本次计划拥有的
  世界书字段、Regex、additional binding 或顺序保持写前快照。若提交完成后存在新的安全本地状态，
  final snapshot 如实携带它；Workshop 基于该 actual 状态继续显示尚存 diff，而不是把已完成的 commit
  反转成写入失败。

### [S2.3] Similar-path convergence and failure semantics

- 统一删除角色 Regex、主世界书、管理世界书与首次绑定的 Controller 即时 readback；不保留某一种
  资源的特殊双核对路径。
- 合并只用于 final 目标复验的重复 helper。写前 `preflightMatches()`、resource-local CAS、owner durable
  confirmation、角色 session pin、ownership/ledger/inventory 校验和 final snapshot import 全部保留。
- mutation 在 resolve 前失败时，沿现有 `write-failed` / `partial-apply` 与安全字段诊断返回；mutation
  均已 commit 但 final capture 自身不可读取、ownership 不闭合或 ledger/inventory 无效时，仍返回
  `partial-apply` 并要求重新读取。不得把无法构造安全 final baseline 的状态宣称为成功。
- 最终验证的内部失败原因按现有安全字段分类，不记录角色正文、Regex 文本、世界书正文或宿主原始
  payload；不为本次重构扩张 Workshop UI 错误 taxonomy。

### [S2.4] Regression and verification boundary

- 回归先证明旧 Controller 在 owner 已确认提交、final capture 仍安全可识别但完整 managed Worldbook
  或无关主世界书/绑定发生提交后变化时误报 `partial-apply`；修复后 result 成功且 snapshot bytes
  精确编码 final capture。
- Owner bridge 回归继续证明四类 mutation resolve 前完成 CAS 与持久化确认；Controller 回归证明每个
  实际 mutation 只调用一次 owner，之后只有一次 final capture，不通过 mock 调用次数断言私有结构，
  而通过可观察结果、失败阶段和 final snapshot 验证唯一 ownership。
- 审计 prepared apply、package removal 与首次安装共用路径，确保没有遗留的平行即时 readback、
  全对象 final equality 或资源特例。运行 Scripts 聚焦测试、workspace typecheck/lint、相关模块边界与
  必要 build；不写真实 Tavern 用户数据，不部署、发布或写远程状态。

## [S3] Out of Scope

- 不删除 final capture，不放宽角色身份、CAS、ownership、ledger/component selection、inventory、
  resource limit 或持久化确认。
- 不修改 Workshop Tavern session Envelope、durable ledger schema、Registry、ReleaseDocument、
  `.dymod`、数据库、R2 或发布流程。
- 不自动修复或清理现场已有 Tavern 内容，不把真实用户数据复制进测试 fixture。
- iframe 热重载/二次 `load`、鉴权 endpoint fallback 与 jQuery Permissions Policy 告警属于独立生命周期；
  只有审计证明它们与同一 apply commit 所有权直接耦合时才纳入本特性。

## Tasks

- [x] T1: 建立 final verification 假失败回归 — acceptance: owner 已完成提交且 final capture 的
  ownership/ledger/inventory 安全时，提交后安全本地变化不会返回 `partial-apply`，result bytes 反映真实
  final capture；真正的 ledger/inventory/binding 断裂仍失败关闭 (covers: S2.2, S2.3, S2.4)
- [x] T2: 收敛 Controller commit 与 final baseline — acceptance: 四类 mutation resolve 后没有
  Controller 即时重复 readback；一次 final capture 只核对跨资源安装完整性并成为成功 baseline，写前
  CAS 与 owner durable confirmation 不变 (covers: S2.1, S2.2, S2.3; depends: T1)
- [x] T3: 清理同边界冗余并完成类似路径审计 — acceptance: prepared apply、首次安装与 package removal
  共用一个 mutation/finalization 路径，不残留资源特有的全对象 final equality、重复 helper 或第二套
  成功 owner (covers: S2.1, S2.3; depends: T2)
- [x] T4: 完成验证与独立审查 — acceptance: 聚焦回归、Scripts typecheck/lint、相关模块边界及必要 build
  通过；reviewer 对规格符合性、正确性和代码库一致性均无 critical finding (covers: S2.4; depends: T1, T2, T3)
