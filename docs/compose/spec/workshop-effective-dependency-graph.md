---
feature: workshop-effective-dependency-graph
status: delivered
updated: 2026-08-18
branch: codex/workshop-effective-dependency-tree
commits: 1a11ec676f553012cfef2d8bdba845c5217ba5c1..d4b622ca9b01d672e0464ac662b6f936996804f1
---

# Workshop 有效依赖图

## Report

**What was built** — 本地配置预览的默认依赖图改为 proposed-selected 的通用有效依赖闭包：
所有活动 CardComponent、DLC 与 MOD 都能成为根，并只沿活动 dependency 传递展开；conflict
不再把孤儿拉入图，直接失败目标与缺失关系仍保留诊断证据，actual-only 的已移除/被替换节点
不再反向污染当前图。无 package 时，当前活动的普通组件和原版角色池注入仍显示，停用的
`Workshop 角色池注入` 进入画布左下角默认关闭的“未启用组件”折叠区；package 解析并选中
Workshop 实现后，package、Workshop 注入及其传递依赖进入主图，原版注入退出主图并进入折叠区。
折叠区为只读名称/版本清单，不参与主图布局、统计或诊断高亮；完整统一差异继续保留主图外的
变化。投影 Schema 约束主图/折叠区互斥，并允许未变化的停用组件不出现在只表达变化的 unified
diff 中；若存在对应差异项，则严格核对组件类型、标题与调整后版本。实现未增加角色池 ID 特判、
组件启用接口、resolver 行为或新的持久化/跨进程契约。

**Verification** — PASS — test-first 证明旧实现会在无 package 时错误返回空图；角色池无 package
与 package 替换回归、直接失败目标、transitive dependency、fold 展开/统计、空态、Schema 与
可访问摘要均通过。PASS — `src/modules/local-preview` 全套 48 文件/458 测试；审查修复 focused
2 文件/19 测试；配置页 13 测试。PASS — Workshop typecheck、改动文件 ESLint、diff check。
PASS — 最终 pre-commit 42/42 tasks，其中 Workshop unit 473 文件/3642 测试、
workflow 8/8、Cloudflare workers 15/15；module boundaries 覆盖 3406 个 production sources。
PASS — 第二轮 fresh reviewer 对规格符合性、正确性与代码库一致性均无 critical/major/minor
发现。未执行真实浏览器响应式视觉检查；本次也未部署、推送、发布 Registry 或修改数据库/远端对象。

**Journey log** —

1. 最初的完整 CardManifest 投影把未选中的 Workshop 替代实现当成当前依赖；随后只从 package
   出发的收窄又误伤了无 package 时实际生效的普通 CardComponent。最终统一为 proposed 活动根
   与 dependency 闭包，不再按 package 或组件 ID 推断意图。
2. 为保留已知但未启用的替代组件，新增独立折叠投影而不是把库存混入主图；同一 proposed 状态
   同时决定主图与折叠区，Schema 保证两者不重叠。
3. 第一次独立审查发现 cross-model Schema 错把折叠库存等同于 unified diff，导致未变化的停用
   组件在完整 Worker 投影路径被拒绝。修复后，preserved inactive 无需差异项，changed inactive
   才与差异项核对，并增加完整 `createLocalPreviewProjectionV1` 回归。
4. Registry 不可用的最终静态核对发现折叠项线性摘要可能播报内部 owner ID；改为复用通用可访问
   标题 fallback，并把折叠项纳入“所有可访问播报不含机器 ID”的行为测试。

## [S1] Problem

默认依赖图曾先展示 CardManifest 中的完整组件库存，随后又被收窄为只从活动 package
出发的依赖闭包。前者会把未选中的 `Workshop 角色池注入` 等替代实现误画成当前依赖，
后者则会在没有 package 时错误隐藏角色卡中实际生效的其它 CardComponent。

图需要表达拟议配置最终选中的有效依赖树，而不是 Registry 库存，也不是 package 专属视图。
其中 package 与 CardComponent 都可以是当前活动根；未被选中的互斥实现、已停用节点和仅由
conflict 关联的孤儿不能获得与有效节点相同的视觉权重。

## [S2] Design

默认依赖图改为 proposed-selected 的活动 dependency 闭包：

- `proposed` 中所有活动 package 与 CardComponent 都是候选根。CardComponent 的活动性继续
  复用领域层 `localPreviewComponentResolutionEnabled`，不按组件 ID、名称或类型写 UI 特判。
- 从这些根只沿活动 dependency 传递展开。所有能从当前选择正常解析到的 package、DLC、MOD
  与 CardComponent 都使用同一套闭包规则；conflict 不扩张闭包，只有两个端点均已可见时才
  进入图。
- 依赖缺失、目标停用或版本不兼容时，活动来源与直接失败目标（若目标存在）仍作为阻断证据
  展示，缺失目标继续形成 unresolved relation。仅作为失败目标进入图的非活动/未确认节点不再
  展开自己的依赖；若该节点本身也是独立活动根，则仍展示它自己的有效依赖。
- 可见节点集合只由 `proposed` 的当前选择决定。`actual` 继续为这些节点和它们之间仍可对照的
  关系提供 before 状态、版本与变更标记，但 actual-only、已移除或已被替换的节点不重新进入
  默认图；完整统一差异仍保留所有变化。
- 初始读取角色卡时 `proposed === actual`，因此没有 package 也会展示当前生效的普通
  CardComponent。未选中的 `Workshop 角色池注入` 是停用孤儿，不进入图；当前选中的
  `原版角色池注入` 正常进入图。
- 用户启用 package，resolver 通过普通 dependency/conflict 规则选中
  `Workshop 角色池注入` 后，它成为活动节点并进入图；被替换为停用状态的
  `原版角色池注入` 不再显示。该行为完全由通用选择状态驱动，不增加角色池专用分支。
- `proposed` 中已识别、明确停用且没有作为直接阻断目标进入主图的 CardComponent，统一进入
  画布边角的“未启用组件”折叠区。折叠区默认关闭，只展示数量与可展开的名称/版本清单，
  不参与主图布局、节点/关系统计或诊断高亮，也不在本次改动中新增启用按钮。
- 一个折叠区组件因用户拟议切换而变为活动，或被新加入 package 的活动 dependency 直接要求
  时，便从折叠区退出并按同一通用闭包规则进入主图；实现替换后，退为停用状态的旧实现进入
  折叠区。主图与折叠区不重复同一组件。

过滤仍属于 UI view-model 的投影职责。完整 actual/proposed 状态、resolver 输入与结果、
Registry/CardManifest、条目正文、Tavern apply plan 和统一差异契约保持不变。

## [S3] Out of Scope

- 不改变 package/CardComponent 的依赖、冲突、启停、候选选择或求解规则。
- 不自动扫描 Character 内容、自动添加 Workshop 注入依赖或提供手动启用替代组件的接口。
- 不删除 CardManifest 中的原版/Workshop 角色池互斥实现，也不改变角色卡条目绑定。
- 不新增图筛选器、完整库存视图、组件启用按钮或新的 package 安装交互。
- 不部署 Workshop、发布 Registry、修改数据库或远端对象。

## Tasks

- [x] T1: 锁定无 package 与角色池孤儿行为 — acceptance: 无活动 package 时仍显示当前活动
  CardComponent；未选中的 Workshop 注入不显示，当前选中的原版注入显示 (covers: S2)
- [x] T2: 锁定 package 驱动的实现替换 — acceptance: package 解析并选中 Workshop 注入后，
  默认图显示 package、Workshop 注入及其有效依赖，不显示已被替换的原版注入；完整差异仍保留
  替换信息 (covers: S2)
- [x] T3: 实现 proposed-selected 通用闭包投影 — acceptance: package/CardComponent 使用相同
  活动根与传递 dependency 规则，conflict-only 孤儿不可见，直接失败目标与 unresolved relation
  仍可诊断，actual-only 节点不进入默认图 (covers: S2; depends: T1, T2)
- [x] T4: 增加通用未启用组件折叠区 — acceptance: 不在主图中的明确停用 CardComponent 在画布
  边角默认折叠展示，展开后可读名称与版本；进入主图后不重复，折叠区不改变主图统计
  (covers: S2; depends: T3)
- [x] T5: 同步架构语义并完成验证 — acceptance: 架构文档与最终行为一致；聚焦单测、Workshop
  local-preview 测试、typecheck、改动文件 lint、diff 检查与仓库级相关门禁通过
  (covers: S2; depends: T4)
