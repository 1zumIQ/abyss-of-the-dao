---
feature: workshop-tavern-initial-character-capture
status: in-progress
updated: 2026-08-30
branch: preview-cf
commits: b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2..b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2
---

# Workshop Tavern 首次自动读取角色卡

## Report

## [S1] Problem

Tavern 内打开 Workshop 配置页时，页面已经会自动启动 Local Preview session 并连接 Tavern
bridge，但连接 ready 后不会读取角色卡。用户每次打开页面都必须再点击一次「读取当前角色」，才能
看到当前角色卡的安装状态和可执行调整。

现有 `WorkshopPreviewProvider` 已完整拥有 capture 的事务边界，包括 bridge/session currentness、
并发互斥、snapshot 导入、失败投影和重新读取时的旧基线清理；缺失的是 Tavern 页面进入时的一次
调用策略。本次应复用该动作，不在组件中复制 capture 流程或建立第二套初始化状态机。

## [S2] Design

### [S2.1] Picker-owned initial capture policy

- `WorkshopTavernSnapshotPicker` 继续作为 Tavern 配置页进入与操作投影的 owner。picker 挂载后仍
  激活现有 bridge；当 Preview session 已离开 `initializing` 和现有 Worker `checking` 忙碌状态、
  bridge 首次进入 `ready`，且当前没有 Tavern baseline、没有进行中的 capture/prepare/apply、
  session 可写时，自动调用一次既有 `captureTavernSnapshot()`。
- 一次性门闩只属于当前 picker mount，并在发出异步动作前同步关闭，避免 React Strict Mode、
  store 通知或普通 rerender 重复读取。页面真正离开后再次打开会建立新的 picker mount，因此会
  重新读取当时的当前角色卡。
- Provider 继续独占 capture 状态、snapshot identity、错误处理与并发控制；不新增 action、Context
  字段、协议消息、Worker 状态或通用生命周期框架。

### [S2.2] Preserve explicit recovery and prepared work

- 自动读取只替代每次打开后的首次手动点击。既有按钮继续存在：成功后显示「重新读取」，失败后
  仍由用户显式重试；自动失败不在同一 mount 内循环重试。
- 如果 picker ready 时已有 Tavern baseline、prepared/applying 操作或只读 session，则本次 mount
  视为已经完成初始决策，不清理既有工作，也不在其稍后变化时补发隐式 capture。
- 角色切换、Controller reload、session invalidation 与 apply 后重新读取继续沿用现有 host/Provider
  恢复语义；本次不把这些事件改成新的自动重试策略。

### [S2.3] Regression and verification boundary

- 组件回归从用户可观察的 action 边界证明：初始化未完成或 bridge 未 ready 时不读取；两者就绪后
  自动读取恰好一次；Strict Mode 与 rerender 不重复；手动「重新读取」仍可再次调用同一动作。
- 跨 zone Tavern 浏览器路径证明打开页面后无需点击即可从当前角色形成 baseline，并继续只有一个
  可见读取/重新读取动作。测试观察按钮语义和真实 host capture 副作用，不断言私有 ref、effect
  实现或源代码文本。
- 最终运行 focused Workshop tests、相关 typecheck/lint/module-boundary 检查和可用的 Tavern 浏览器
  回归。验证结束后由 fresh reviewer 分别检查规格符合性、正确性、代码库一致性和新增复杂度是否
  必要。

## [S3] Out of Scope

- 不改变 capture payload、Tavern Envelope、Controller、snapshot/Registry/Worker contract 或应用
  计划语义。
- 不自动执行 resolver repair、prepare 或 apply，不隐藏重新读取入口，也不吞掉既有错误提示。
- 不新增通用初始化 orchestrator、Context 状态、重试器、定时器、缓存或第二套 Tavern lifecycle。
- 不部署、不发布 Scripts CDN、不 push，不写 Preview/Production、Tavern、Registry、R2 或数据库。

## Tasks

- [ ] T1: 建立首次自动读取红色回归 — acceptance: Preview 初始化与 bridge ready 缺一时不读取；
  两者齐备后在 Strict Mode 和 rerender 下只调用一次 capture，随后手动重新读取仍会再调用
  (covers: S2.1, S2.3)
- [ ] T2: 接入 picker-owned initial capture policy — acceptance: Tavern 页面首次 ready 后自动导入
  当前角色 baseline；已有 baseline、进行中/prepared 操作、只读或首次失败不会触发隐式重复读取，
  Provider 和跨 realm contract 无新增状态或分支 (covers: S2.1, S2.2; depends: T1)
- [ ] T3: 完成相关门禁、浏览器证据与独立审查 — acceptance: focused tests、Workshop 静态检查、
  module boundaries 和可用 Tavern browser regression 有新鲜结果；fresh reviewer 对规格、正确性、
  一致性与复杂度分别给出无 critical finding 的结论 (covers: S2.3; depends: T2)
