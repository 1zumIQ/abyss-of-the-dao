---
feature: workshop-preview-repair-removal-recovery
status: superseded
updated: 2026-09-15
branch: preview-cf
---

# Workshop 自动处理与卸载恢复链路

> 状态注记（2026-09-15）：本文未实施的交付由
> [`workshop-tavern-missing-entry-recovery.md`](./workshop-tavern-missing-entry-recovery.md)
> 接管（status: delivered，2026-09-11）。本文保留为设计历史。

## Report

## [S1] Problem

Local Preview 的 resolver、hard pin、hard exclusion 与原子 proposal revision 已能安全处理
缺失依赖和可替换版本，但两个消费边界截断了这些能力：

- 新导入的 exact 配置以 `resolution.status = unchecked` 开始。历史关系诊断可以先把缺失依赖、
  版本不兼容或冲突投影为 `invalid`，而 UI 把所有已有 verdict 都视为“resolver 已稳定运行”，
  因此隐藏「自动处理」。可由 resolver 加入依赖或调整未锁定版本的配置没有可达入口。
- 用户对 actual package 发出 remove intent 后，该 actual-only removed package 按设计退出 proposed
  主图；目录与 Package/Release 详情却只从主图节点读取 actual membership/version，于是把它显示为
  「未安装」，把选择性恢复动作从「撤销卸载」错误改成「安装」或 exact hard pin。

现有 React 测试在有 remove intent 时强制保留一个 `actual: true, proposed: false` graph node，构造了
生产 projector 不会产生的状态，因而只证明 presentation model 能消费正确输入，没有覆盖 actual
inventory、remove intent、统一差异、主图过滤和消费者选择器之间的真实链路。

## [S2] Design

### [S2.1] Worker-owned repair availability

- Worker 继续拥有 repair action 与 proposal resolution 生命周期，并在 current view state 中提供
  单一 `repairAvailable: boolean`。UI 只消费该能力，不再从 final verdict 猜测 resolver 是否运行。
- exact、可写配置满足以下任一条件时可 repair：
  1. proposal 尚为 `unchecked`，且当前完整 verdict 为 `invalid`；这表示历史关系已发现 blocker，
     但 resolver 尚未证明结果；
  2. 当前为既有 `resolution-incomplete` 或 `closure-incomplete` no-verdict，可重试求解或闭包水合。
- `resolved` 或 `unsatisfiable` 后仍为 invalid 的稳定状态不再提供 repair；健康的 unchecked
  `valid`/`valid-with-warnings` 也不显示无意义入口。checking 期间沿用现有禁用态，read-only、
  unsupported/generic card 继续失败关闭。
- 点击仍是显式用户动作，不在导入时无条件运行 resolver。既有 actual root、hard pin、hard
  exclusion、no-op 撤销帧抑制与 applied/unchanged/failed 反馈语义保持不变。
- Preview Worker/client 是同一 Workshop build 的内容哈希原子闭包；view state 新字段随当前协议
  原子重基线为 Preview Envelope v9，只读 current v9，不增加旧版 reader、alias 或可选兼容字段。

### [S2.2] Actual inventory as the package-selection authority

- UI session 建立一个 browser-safe 纯 package selector，统一合并三项正交事实：
  `installedReleases` 提供 actual membership/version，proposed-visible graph node 提供 proposed
  membership/version 与 hard pin，`packageIntents` 提供用户直接意图。
- 某 package 只要有至少一个 installed release summary 即为 actual。只有该 package 恰好有一个
  observed release 时才投影 `actualVersion`；矛盾的多 release inventory 保持 `actual: true`、
  `actualVersion: null`，与 domain `selectedRelease` 的 fail-closed 语义一致，不任意挑选版本。
- removed actual package 即使没有 graph node，仍投影为
  `actual: true, proposed: false, intent: remove`。目录显示「已安装 …，将卸载」并以「撤销卸载」
  清除 remove intent；精确 Release 页面保留同一状态和「撤销卸载」次操作。`clear` 恢复未锁定的
  actual root，不引入 exact hard pin。
- Provider 的细粒度 package subscription 与目录/详情直接选择都复用该 selector；索引集合包含
  installed inventory ID，并继续复用相等 selection 的对象身份，避免无关 package 重渲染。
- 不改变 graph 的 proposed-selected 主图契约：actual-only removed package 只留在统一差异和消费
  安装状态中，不重新进入图布局、节点统计或 inspector 选择。

### [S2.3] Regression and verification boundary

- repair 回归从 Worker current state 证明：无 package intent 的 exact imported configuration 在
  `unchecked + historical invalid` 时提供 repair；resolver 完成、稳定无解或健康 unchecked 状态
  不提供。React 只断言当前 view contract 对应的可见/不可见与既有禁用行为。
- removal 回归使用生产 domain/projector 组装
  `actual -> remove intent -> diff -> graph projection`，确认主图确实没有 removed package；随后经过
  共享 package selector 和 directory/release presentation，断言「将卸载」与「撤销卸载」以及
  clear intent。不得再以 intent 存在为理由伪造 graph node。
- 运行 focused domain/Worker/view-model/session/UI tests、Workshop typecheck/lint、module-boundary
  validation 与受影响构建门禁；验证全部结束后再由 fresh reviewer 独立检查规格符合性、正确性和
  代码库一致性。

## [S3] Out of Scope

- 不改变 resolver 求解算法、候选排序、hard pin/exclusion 或“不能静默删除 actual root”的安全策略。
- 不让 repair 自动放宽约束、自动移除/停用 actual 内容，也不在导入后无条件形成 proposal 调整。
- 不把 removed actual package 放回 proposed 主图，不新增第二套图、actual mirror state 或页面级补丁。
- 不在诊断提示旁新增版本选择、保留或移除动作；本次只恢复现有 action surface 的可达性和语义。
- 不部署、不发布、不访问远端 Provider，不修改 Tavern、Registry、R2、数据库或 Production。

## Tasks

- [ ] T1: 建立 repair 可达性失败回归 — acceptance: Worker current state 对 unchecked historical invalid 报告可 repair，稳定 resolved/unsatisfiable invalid 与健康 unchecked 状态不可 repair；React 可见性消费同一字段 (covers: S2.1, S2.3)
- [ ] T2: 建立 removed actual 完整投影失败回归 — acceptance: production projection 过滤 removed graph node 后，共享 selection 仍保留 actual/version，目录与 exact Release 均显示将卸载并发出 clear，而不是 install/pin (covers: S2.2, S2.3)
- [ ] T3: 实现 Worker-owned repair availability 与 Preview Envelope v9 — acceptance: action availability 精确区分 unchecked invalid、retryable incomplete 与 resolver terminal state；协议、空状态、文档和 producer/consumer 原子更新 (covers: S2.1; depends: T1)
- [ ] T4: 收敛 actual/proposed/intent package selection — acceptance: Provider 与目录/详情复用单一纯 selector，removed actual 和矛盾 inventory 均 fail closed 投影，未改变主图节点集合或 clear 的 unlocked 语义 (covers: S2.2; depends: T2)
- [ ] T5: 完成工程验证 — acceptance: focused regressions、相关 Local Preview 套件、Workshop typecheck/lint、module boundaries 与受影响构建门禁在最终实现上通过，失败均有明确分类 (covers: S2.3; depends: T3, T4)
- [ ] T6: 完成独立审查与交付记录 — acceptance: reviewer 对全部 acceptance criteria、正确性和代码库一致性无未解决 critical finding；spec 记录 reviewed range、最终验证和 journey evidence (covers: S1, S2; depends: T5)
