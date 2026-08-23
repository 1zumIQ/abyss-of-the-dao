---
feature: workshop-preview-action-continuity
status: in-progress
updated: 2026-08-23
branch: dev-cf
commits:
---

# Workshop Preview Action Continuity

## Report

## [S1] Problem

Local Preview 已经拥有安全的依赖求解和 package intent，但两处消费端投影切断了用户可执行的恢复路径：

- 精确角色卡导入后的 proposal 仍可能是 `unchecked`，历史关系检查却已经能给出缺少依赖、版本范围不满足或声明冲突的 `invalid` verdict。React 只按最终 verdict 决定是否展示「自动处理」，无法区分“resolver 尚未运行”和“resolver 已稳定证明无解”，所以前一种可修复状态也隐藏入口。
- actual-only package 被准备移除后按设计退出 proposed 主图。目录、Package/Release 详情和 Provider package selection 却只从主图节点反推 actual 安装事实，于是把真实已安装 package 显示成“未安装”，并把无损的“撤销卸载”替换成会新增 exact hard pin 的安装/切版动作。
- 现有 package intent UI fixture 只要有 intent 就伪造 graph node，构造了真实 graph projector 不会产生的 removed-actual 节点，因此 presentation 单测没有覆盖生产数据流。

## [S2] Design

### [S2.1] Worker-owned repair capability

Local Preview 的完整 UI projection 作为 proposal、verdict 与用户动作能力之间的唯一边界，在 V3 中增加 `capabilities.repair`；React 只消费该能力，不再从 verdict 猜测 resolver 历史。能力仍由 proposal resolution 状态的 owner 在同一次纯投影中计算，不在 Worker facade、Provider 或组件中各写一份判断。

`capabilities.repair` 只在可写的精确角色卡中成立，并满足以下任一条件：

- proposal 仍为 `unchecked`，且完整历史诊断已经形成 `invalid` verdict；这表示 resolver 尚未运行，缺失依赖或可调整的未锁定版本仍可能被修复。
- verdict 为 `no-verdict`，reason 是 `resolution-incomplete` 或 `closure-incomplete`；保持现有可重试语义。

一次 repair 已得到 `unsatisfiable`，或 resolver 已完成但剩余 blocker 不属于上述条件时，能力为 false。只读、过期、非精确角色卡和其它 no-verdict 原因也不提供动作。域层以一个纯判定函数拥有这套规则，Projection V3 把结果与对应 verdict 原子产出，所有 UI 入口复用同一字段。

Local Preview Projection V2 和 Worker `postMessage` 都属于同一 Workshop build 的 current-only 内容闭包；本次分别原子重基线为 Projection V3 与 Preview Envelope v9。producer、decoder、所有消费者、fixtures 与架构登记一起升级；删除 V2 名称、旧 view shape 和重复推断，不加入 alias、默认值、历史 reader 或兼容分支。

### [S2.2] Inventory-owned package selection

Projection V3 增加完整、稳定排序的 `packages` action-selection 列表，作为 Provider、目录和 Release actions 的唯一选择状态来源：

- `actual` 与 `actualVersion` 直接来自有效 proposal state 所绑定的 actual package inventory；主图是否包含节点不得改变已安装事实。
- `proposed`、`proposedVersion` 与 `hardPinned` 直接来自同一 effective proposal state；graph 只是这份状态的 proposed-visible 可视投影，removed actual package 没有节点时仍自然投影为 `proposed=false`。
- 当前 package intent 与 hard pin 来自同一有效 proposal/intent overlay；unsupported-card 能力仍是 card summary 的全局约束。

`packages` 覆盖 actual、proposed 与 direct intent 的 package ID 并带有严格唯一性和跨 graph/diff 一致性检查；actual-only removed row 保留在该列表和统一差异中，但不回到主图。Worker view state 现有的 `installedReleases`、`packageIntents`、`locks`、`exclusions` 四套消费摘要被这一份规范化 selection 取代并从 wire 删除；面板统计和 hydration 后是否继续 repair 都从 Projection V3 读取，避免同一事实的多份协议投影。

Provider 只把 `projection.packages` 建成一次 O(1) Map，并保留现有 per-package `useSyncExternalStore` 订阅；变化比较与 unsupported-card 合成由一个独立纯模块拥有。目录/Release presentation 只接收 package selection，不读取 graph 或完整 preview state。UI 单测直接构造 selection contract，生产数据流则由 projection、Worker 与 Provider 集成测试证明，不再在 provider mock 中复制 graph 推断。

当 exact Release 正是本次准备移除的 actual version 时，主操作为“撤销卸载”并发送 `clear`，不得发送 `pin`；浏览其它 available Release 时仍可显式切换并 hard-pin，同时保留“撤销卸载”次操作。目录保持“已安装 vX，将卸载”与“撤销卸载”。

### [S2.3] Regression boundary

回归覆盖真实 projector 形状，而不是为 intent 合成节点：

- Worker removal 后 Projection V3 的 package selection 保留 actual release，proposed graph 不包含该 package，统一差异仍记录 removal；wire 不再携带并行的 installed/intent summaries。
- Provider 在上述状态中返回 `actual=true`、精确 actual version、`proposed=false`、remove intent，并且其它 package consumer 不因该变化重渲染。
- 目录与相同 exact Release 均显示将卸载并提供无 hard pin 的选择性恢复；执行恢复发送 `clear`。
- 初始 `unchecked + historical invalid` 提供自动处理；稳定 `unsatisfiable + invalid` 不提供；既有 incomplete retry 继续提供。

## [S3] Out of Scope

- 不放宽 hard pin、hard exclusion，也不允许 resolver 静默删除或关闭 actual 内容。
- 不改变停用/启用与安装 membership 的既有分离语义。
- 不把 actual-only removed package 重新放回 proposed 主图；它继续只出现在统一差异与消费端安装状态中。
- 不新增通用 action framework、第二份 package store、协议兼容层或远端迁移；`capabilities` 只承载本次已经存在且需要投影 owner 信息的 repair 动作。
- 不部署、不发布、不写 Registry/R2/数据库/Tavern，也不 push 或合并分支。

## Tasks

- [ ] T1: 先建立 Projection V3 capability/package selection 失败回归 — acceptance: `unchecked + historical invalid` 为可修复，`unsatisfiable + invalid` 不可修复，两个既有 incomplete reason 仍可修复；removed actual 在 graph 外仍产生精确 selection 与 removal diff (covers: S2.1-S2.3)
- [ ] T2: 原子重基线 Projection V3 与 Worker Envelope v9 — acceptance: projection 只输出一份规范化 `packages + capabilities`；Worker view 删除 installed/intent/lock/exclusion 并行摘要；所有 V2 名称和旧 wire shape 删除，v9 current-only round-trip及旧/未来版本拒绝通过 (covers: S2.1, S2.2; depends: T1)
- [ ] T3: 建立共享 package-selection 模块并接入 Provider与消费端 — acceptance: Provider 从 Projection V3 建一次 Map，graph 无 removed 节点时仍返回精确 actual/removal selection；只有发生变化的 package subscriber 被通知；UI/provider mocks不再复制graph推断 (covers: S2.2, S2.3; depends: T2)
- [ ] T4: 修正目录与 exact Release 的选择性恢复动作 — acceptance: 目录和同版本 Release 显示将卸载及“撤销卸载”，点击只发送 `clear`；浏览其它 Release 仍可显式 `pin` 切版 (covers: S2.2, S2.3; depends: T3)
- [ ] T5: 用分层真实边界替换假安全 fixture — acceptance: projection/Worker 断言同时覆盖selection保留、graph排除和diff记录；Provider覆盖per-package订阅；consumer测试只验证selection到可访问动作，不再声称手工graph fixture代表生产链路 (covers: S2.3; depends: T1-T4)
- [ ] T6: 同步架构事实并完成本地门禁 — acceptance: 本地配置规格和schema evolution登记与最终行为一致；focused tests、Workshop typecheck、lint及相关完整测试通过 (covers: S2.1-S2.3; depends: T1-T5)
