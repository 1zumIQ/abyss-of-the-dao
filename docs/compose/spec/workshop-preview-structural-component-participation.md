---
feature: workshop-preview-structural-component-participation
status: in-progress
updated: 2026-08-17
branch: dev-cf
---

# Workshop Preview Structural Component Participation

## Report

## [S1] Problem

Workshop 本地预览把组件的词条聚合状态同时用作结构节点的求解参与状态。对于 exact actual-state 中 `required: true`、manifest 明确没有成员词条的结构组件（当前为 `daoyuan.core`），原始 `enabled` 按成员聚合规则为 `null`；该值进入 resolver 后被当作真实不确定输入拒绝，导致修改其他组件的词条后无法生成完整 verdict，“准备应用到 Tavern”按钮消失，自动处理也无法使状态变为可应用。

另有一个独立的反馈可见性问题：Tavern 空闲状态没有 picker detail 时，Workspace 不渲染反馈栏，因此自动处理返回的 `unchanged` 或 `applied` 反馈虽已记录却不可见。

## [S2] Design

### [S2.1] Component participation projection

增加一个共享、无状态的组件 participation 派生函数。它先保留已有的非空 `enabled`；只有当组件同时满足 `enabled === null`、`required === true` 且 `entries.length === 0` 时才派生为 `true`，其余 `null` 原样保留。

该投影只用于需要判断组件结构节点是否参与的读取路径：resolution request、historical relation diagnostics，以及 graph 的组件 activity。package 继续使用原始 `enabled`。组件和词条的展示、diff、Tavern apply plan、undo 以及序列化协议继续使用原始 `enabled` 与 `entries`，不新增持久字段或跨进程字段，也不把零成员组件伪造成某个成员已开启。

### [S2.2] Resolution safety

Resolver 对真实不确定输入继续 fail closed：required 且有成员但成员状态未知的组件 participation 仍为 `null`，adapter 仍拒绝含 `null` 的求解请求。Apply 按钮的 valid-verdict 门槛保持不变；修复只让明确的零成员 required 结构节点以确定状态进入现有求解流程。

### [S2.3] Tavern apply and undo exactness

Tavern apply plan 继续完全由 manifest 成员词条和 proposal entry 差异生成。零成员结构组件不会产生 Tavern 写入；修改“桃花灼灼”中的“桃幽”时，apply 只包含该词条的开关变化，undo 也只撤销这次词条调整。

### [S2.4] Embedded repair feedback

Workspace 的反馈栏由当前 setup 内容或 repair feedback 消息共同决定是否渲染。Tavern 空闲状态即使 setup 为空，也能短暂显示 `unchanged` 或 `applied` 反馈；反馈生命周期结束后恢复为空。沿用现有 feedback 状态与样式，不增加 Toast、并行反馈状态或布局体系。

### [S2.5] Verification boundary

回归测试覆盖四个核心行为：required 零成员的 participation 为 `true` 但原始聚合仍为 `null`；required 非空且未知成员仍无法求解；真实 v5.3 形状下修改“桃幽”能得到 valid verdict；apply/undo 只包含“桃幽”而不包含 `daoyuan.core` 的虚假写入。另以 Workspace 可观察输出验证 Tavern 空闲反馈可见并按既有生命周期消失。

## [S3] Out of Scope

- 不修改 manifest、actual/proposal schema、session envelope、持久化或跨进程协议。
- 不把一般的 `null` component/package 状态强制转换为启用，也不放宽 resolver 或 apply 按钮的安全门槛。
- 不改变 entry UI、entry diff、package 语义、Tavern 控制器写入格式或既有布局样式。
- 不新增 Toast、通知中心或通用状态管理抽象。

## Tasks

- [ ] T1: 增加共享 component participation 投影并接入 resolution、历史关系与 graph activity — acceptance: required 零成员按结构节点参与，required 非空未知成员仍保持不确定，所有展示与协议中的原始聚合值不变 (covers: S2.1, S2.2)
- [ ] T2: 以真实 v5.3 组件形状验证 verdict、Tavern apply plan 与 undo — acceptance: 修改“桃幽”恢复 valid verdict，计划和撤销只包含“桃幽”的开关变化，不包含 `daoyuan.core` 写入 (covers: S2.2, S2.3, S2.5; depends: T1)
- [ ] T3: 修复 Tavern 空闲状态的 repair feedback 渲染条件 — acceptance: setup 为空时 `unchanged`/`applied` 反馈仍可见，反馈结束后 Workspace 恢复无反馈栏 (covers: S2.4, S2.5)
- [ ] T4: 运行窄层测试、相关类型与静态检查，并复验浏览器中的原始交互 — acceptance: 所有新增回归与相关既有检查通过，真实页面修改“桃幽”后出现可应用动作且自动处理反馈可见 (covers: S2.2, S2.3, S2.4, S2.5; depends: T1, T2, T3)
