---
feature: workshop-conflict-recovery-apply
status: in-progress
updated: 2026-08-24
branch: preview-cf
base: 0ab2ef11b03227e59958279e19479b2d75a8d3d0
---

# Workshop 冲突处理后的组件恢复与应用

## [S1] Problem

真实 SillyTavern 角色 `《道渊》v5.3` 中，内置 `MVU 状态栏` CardComponent 与已安装的
`自定义 MVU 状态栏` MOD 发生冲突。执行“自动处理”后，resolver 正确停用内置组件，主图也正确
移除该节点，但组件没有进入“未激活组件”，因此用户失去了重新激活它的入口。根因是候选投影把
`actual.components` 与 `proposal.components` 的并集误作当前选中集合；actual 只应描述应用前状态，
不能继续占用 proposal 已退出的组件。

同一路径在准备应用时还会以“安装内容或应用计划验证失败 / 安装内容验证”结束。当前控制器把
已验签安装内容的物化与本地 Regex 目标身份核对放在同一个诊断阶段；当新目标的签名内 ID 与角色卡
已有 Regex 冲突时，控制器直接把本地身份冲突错误归到安装内容。结果既阻止了本可安全隔离身份的
应用，也让用户误以为需要重试下载或校验安装包。

## [S2] Design

### [S2.1] Proposal-owned component choices

- `proposal.components` 是“当前选中组件”的唯一事实源；`actual.availableComponents` 继续提供完整、
  可寻址的 CardComponent 候选库存。候选投影只排除仍在 proposal 中的组件，不再排除仅存在于
  actual 的组件。
- 普通组件从 proposal 退出后进入“未激活组件”，角色池实现从 proposal 退出后进入“其他角色池方案”。
  重新激活/切换继续发送既有 `set-owner-activation` action，并由同一 Worker 投影把它移回主图；
  不新增组件 ID 特判、第二套组件列表或页面本地状态。
- 完整 projector/Worker 回归覆盖 actual → proposal → graph，而不是只测试手工构造的 React fixture；
  UI 继续通过现有可访问名称提供激活入口。

### [S2.2] Controller-owned Regex target identity

- 签名 Dymod Regex 的 `content.id` 只作为首选身份，不假设它在目标角色卡中全局唯一。Tavern 控制器
  在准备阶段统一解析目标：已由当前 ledger/marker 精确拥有的 Regex 始终复用现有 ID；新托管 Regex
  的首选 ID 若已被任何本地 Regex 或本批次另一目标占用，则分配一个新的 UUID，并把最终 ID 写入
  resolved target 与安装 ledger。
- 分配结果必须在 prepare 与 apply preflight 之间稳定。preflight 重新读取本地状态后，复用 prepared
  resolved target 中的分配作为 identity hint，再次验证该 ID 仍未被占用；任何角色切换、外部写入、
  owned marker 漂移、重复/歧义身份仍失败关闭，不覆盖或接管本地内容。
- 世界书 UID 继续复用既有确定性空位分配；本次不增加通用 ID 框架。Regex UUID 生成使用控制器现有
  随机能力并提供最窄的测试注入点，避免 Worker 预先分配 Tavern 身份或把宿主写入细节泄漏到协议。

### [S2.3] Verification and local-preflight diagnostics

- Registry descriptor/index、release document、artifact hash、媒体类型与 Dymod schema 的验证仍由
  artifact verifier 独立完成，并继续报告 `artifact-verification`。本次不得通过放宽签名、hash、
  schema 或版本校验来换取应用成功。
- verified transport 产出之后的 plan-to-local-target 物化属于 `apply-preflight`。Regex 身份、保留正文、
  本地碰撞和 ledger 对齐失败报告字段 `regexes`；世界书正文、UID、库存和 ledger 对齐失败报告字段
  `worldbook`；跨类型或无法安全归属的 plan 闭包仍报告 `plan`。用户看到的是实际可行动的阶段，
  Console 可保留隐私安全的内部原因，但 UI 不展示 Regex/世界书正文。
- 共享 Tavern failure schema 已有 `apply-preflight`、`regexes`、`worldbook` 和 `plan`，因此不扩展跨 realm
  协议。Workshop 的通用私有安装内容读取错误保留给真正的下载/解码失败，不用于包装控制器本地核对。

### [S2.4] End-to-end acceptance

- 先保存当前角色 PNG、settings 和 worlds 的恢复副本；测试允许按用户授权修改现有角色卡 Regex、
  世界书与绑定。
- 在真实 Chrome + SillyTavern + 当前 3001/3002 bundle 中完成旅程：读取角色 → 恢复冲突 → 自动处理 →
  原 `MVU 状态栏` 出现在“未激活组件”并可激活 → 再次自动处理 → 应用成功 → 重新读取当前角色 →
  冲突保持解除、已安装 MOD 与停用组件状态可恢复、没有部分写入或错误的安装内容提示。
- 应用前后核对角色 PNG、settings 与 worlds 的持久化结果；失败用例证明真实 artifact 验签错误仍在任何
  Tavern 写入前终止。端到端结束后保留用户已授权的成功配置，并报告恢复副本位置。

## [S3] Out of Scope

- 不改变 resolver 的冲突选择策略、CardManifest 依赖/冲突声明、自动处理按钮语义或 package 生命周期。
- 不把 actual 与 proposal 合并成兼容读取，不新增隐藏组件缓存、别名、双写或旧协议 reader。
- 不自动覆盖、删除或接管无法由 ledger/marker 唯一证明所有权的 Regex/世界书；歧义状态继续要求重新读取
  或人工处理。
- 不修改 Registry、发布数据、数据库、R2、远端对象，不 push、不部署、不发布 Scripts。

## Tasks

- [x] T1: 建立真实投影与控制器失败回归 — acceptance: actual-only 普通组件/角色池实现当前会从候选
  消失；新托管 Regex 的签名 ID 与本地 Regex 冲突时当前 prepare 失败，且本地物化错误当前误报为
  artifact verification (covers: S2.1, S2.2, S2.3)
- [x] T2: 修复 proposal-owned component choices — acceptance: 退出 proposal 的普通组件与角色池实现
  分别进入既有候选组，激活/切换后回到主图并退出候选组；projector、Worker 与可访问 UI 回归通过
  (covers: S2.1; depends: T1)
- [x] T3: 收敛 Regex 身份分配与本地 preflight 诊断 — acceptance: 新目标只在首选 ID 被占用时获得稳定
  UUID，prepare/preflight 复用同一分配并持久化到 ledger；已拥有 ID、外部写入、重复身份和 artifact
  验签仍严格失败；本地 Regex/世界书物化错误报告正确阶段与字段 (covers: S2.2, S2.3; depends: T1)
- [ ] T4: 完成本地工程与真实端到端验证 — acceptance: 聚焦测试、Workshop/Scripts 相关模块测试、
  typecheck、lint、module boundaries、fresh local Scripts bundle 与必要构建通过；Chrome 旅程在恢复副本
  保护下完成实际 apply/readback，并核对持久化结果 (covers: S2.4; depends: T2, T3)
- [ ] T5: 完成 fresh 独立审查与交付记录 — acceptance: reviewer 覆盖规格符合性、正确性、数据完整性、
  安全边界和代码库一致性，无未解决 critical finding；spec 记录 reviewed range、验证与 journey evidence
  (covers: S1, S2; depends: T4)
