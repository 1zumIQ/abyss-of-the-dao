---
feature: workshop-preview-graph-conflict-actions
status: delivered
updated: 2026-08-24
branch: preview-cf
commits: 94bad7a06dee95c262428f49d85c55ed04a4b727..afef81474fef7232cd86ee8c2bbd2d110f962014
---

# Workshop 依赖图冲突节点快捷处理

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

### What shipped

- Projection graph contract 新增必需的 `canChangeMembership`，统一决定 graph 与 inspector 的 membership
  动作能力。已安装且尚未提交移除的 Package、用户本次直接选择的 proposed-only Package、以及安全可寻址
  的普通可选 CardComponent 才可操作；solver 自动依赖、hard-excluded、required、角色池、不可寻址和
  read-only 节点全部失败关闭。
- 完整配置页与 compact/dock 图通过同一个 `WorkshopPreviewGraphSurface` adapter 复用现有
  remove/clear/component deactivate session actions。可操作冲突节点在原尺寸 card 内显示右侧红色 Trash
  动作区，具有精确可访问名称、单次 pending latch，并隔离节点选择、拖动与画布平移。
- Projection schema、interaction consumer、fixtures、测试和两份稳定架构文档同步更新；没有新增兼容
  reader、Worker 协议、resolver 语义、自动级联删除、第二套错误反馈或远端写入。

### Verification

- Test-first baseline：最初聚焦回归按预期为 `3 files failed / 4 behavior failures`；实现后聚焦行为为
  `4 files / 40 tests passed`。首轮 reviewer 发现 solver proposed-only Package 的 `clear` 会静默 no-op，
  新增 producer 回归先以“expected false, received true”失败，再修复为 `2 files / 32 tests passed`。
- Workshop unit：`510 files / 3968 tests passed`；Local Preview 扩展回归：`55 files / 638 tests passed`。
- Workshop typecheck、Workshop lint、`git diff --check` 均通过；module boundaries 覆盖
  `3462 production sources`；根 Cloudflare build 为 `5/5 tasks successful`。
- 两个实现提交的 pre-commit gate 均为 `26/26 tasks successful`；最终 affected suite 为
  `31 files / 307 tests passed`，workflow 为 `8/8`，Cloudflare Worker tests 为 `18/18`。
- 浏览器验证确认当前 worktree 的 3001 Workshop 页面在清理旧热更新上下文后可正常进入“配置/依赖关系”
  页面。该独立浏览器没有 Tavern host 与真实 conflict proposal，因此没有把假数据注入或组件截图冒充真实
  端到端证据；红色动作区的像素观感与真实宿主触屏命中保留为视觉验证边界。
- 独立 review 精确覆盖
  `94bad7a06dee95c262428f49d85c55ed04a4b727..afef81474fef7232cd86ee8c2bbd2d110f962014`。
  首轮 1 个 critical 与 2 个 non-critical testing gaps 均已修复；第二轮对 spec compliance、correctness、
  codebase consistency 全部判定通过，critical 与 non-critical findings 均为 0，并独立重跑
  `2 files / 32 tests passed`。

### Journey evidence

1. 用户在依赖图中直接识别红色冲突端点，不需要先打开右侧详情寻找隐藏操作。
2. 可安全退出的冲突 card 右侧显示“移除… / 取消安装… / 停用…”图标按钮；不可提交动作的节点不显示伪入口。
3. 点击 card 正文仍选择节点；点击动作区只提交现有 membership mutation，不触发节点选择或画布手势。
4. 请求期间全部图内冲突动作单飞禁用；完成后沿现有 session revision 重新投影，失败继续进入既有错误区域。
5. 完整配置页与 compact/dock 图消费同一 capability 与 adapter，不存在页面分叉。

## [S1] Problem

Local Preview 已用单一 Flow 图清楚展示依赖、冲突双方和节点状态，也已在右侧节点检查器提供
Package 移除、取消安装和普通 Card 组件停用能力。但是解决冲突所需的直接动作只存在于检查器：
用户必须先识别冲突节点、选中它，再从整组版本、开关和恢复操作中找到一个无文字的移除图标或
“停用组件”。当 resolver 已证明当前组合无解、因而不再显示“自动处理”时，Flow 图本身没有可触达的
处理入口，造成“冲突可见但无法处理”的体验。

## [S2] Design

### [S2.1] Projection-owned membership capability

- Flow graph node 增加一个必需的 `canChangeMembership` 能力事实。能力由现有 Projection owner 按当前
  proposal、action provenance、read-only 状态和 CardManifest 结构一次计算：尚未提交移除意图的已安装
  Package 可移除，用户本次直接选择且尚未安装的 Package 可取消；solver 自动引入且没有 direct intent
  的 Package 不显示无效入口。普通 Card 组件只有在非 required、addressable 且不属于 implementation
  角色池时可停用；required、角色池、不可寻址、只读或已退出拟议集合的节点不可操作。
- 节点详情 interaction projection 直接复用 graph node 的该能力，不再单独重复 CardManifest 条件。
  React 只消费能力，不根据标题、ID、冲突颜色或条目开关猜测权限。
- 该字段属于未上线 Workshop 同一构建闭包内的 current-only Projection graph contract；producer、Zod
  decoder、empty/fixture 和全部 consumer 原子更新，不增加可选字段、旧 reader 或兼容分支。

### [S2.2] Conflict-node direct action

- 只有 `attention === conflict`、仍在 proposed graph 且 `canChangeMembership === true` 的节点，在
  Flow card 右侧显示一体化红色动作区。其它警告、缺失依赖、普通节点和不可操作冲突节点维持现有
  card，不显示禁用的伪入口。
- 动作严格复用现有 proposal mutation：已安装 Package 发出 remove intent；本次准备安装的 Package
  清除 intent；普通 Card 组件发出 `set-owner-activation(enabled: false)`。不调用条目或 owner 的运行
  开关，不自动级联删除，不更改 resolver、hard exclusion、undo、apply 或 Tavern 写入语义。
- 两个冲突端都可安全退出时，两边都显示动作，由用户决定保留哪一项；一端不可退出时只在另一端
  显示。动作成功后沿现有 session revision 重新投影图和差异，并可通过已有撤销入口恢复。

### [S2.3] Reusable Flow presentation and interaction

- 共享 `WorkshopPreviewGraphSurface` 负责把 session 的 Package/component 动作适配成一个节点退出回调，
  完整配置页与 compact/dock 图复用同一条路径，不在页面分别实现。
- 自定义 Flow node card 保持现有静态布局坐标和总尺寸；可操作冲突节点只在 card 内划分正文区与右侧
  红色图标按钮，不让按钮宽度参与 ELK 重排。按钮使用现有 Button 与 Trash 图标，具有精确可访问名称：
  “移除 …”“取消安装 …”或“停用 …”。点击按钮不会误触节点选择、拖动或画布平移。
- 一次只提交一个节点动作。请求期间相关 Flow 动作禁用并保留焦点语义；失败继续走现有 session
  action error surface，不增加第二套 Toast、确认弹窗或错误状态容器。

### [S2.4] Verification boundary

- View-model 回归证明 Package、普通组件、required/角色池组件和 read-only 状态得到精确能力，并证明
  interaction projection 复用同一事实。
- React 行为回归通过 role/name 验证：两个可操作冲突端分别出现精确动作；普通或不可操作节点没有
  入口；点击不会选择节点，且 Package remove/clear 与 component deactivate 到达既有 session action。
- 不断言精确 CSS 数值、BEM 类、私有 DOM 层级或图标节点。布局继续由现有静态几何测试和必要的
  浏览器视觉检查证明。

## [S3] Out of Scope

- 不改变 Flow 连线、冲突颜色、图例、节点排序、ELK 路由、fitView 或右侧节点检查器现有操作。
- 不恢复 terminal UNSAT 状态下的“自动处理”，不新增依赖选择器、自动卸载策略或批量冲突修复。
- 不允许通过“全部启用/停用”条目开关绕过安装集合冲突，不改变 Package/组件生命周期语义。
- 不修改 Registry、CardManifest、resolver、Worker action protocol、Tavern apply plan、数据库、R2、
  部署或任何远端状态。

## Tasks

- [x] T1: 建立 graph capability 与 Flow 快捷动作失败回归 — acceptance: 当前实现因缺少节点能力和
  “移除/取消安装/停用”可访问按钮而失败，测试覆盖双端可操作、不可操作端和点击不选择节点
  (covers: S2.1, S2.2, S2.4)
- [x] T2: 收敛节点 membership capability — acceptance: graph projection 成为 Package/普通组件退出
  权限的单一事实源，interaction projection 复用该字段，required/角色池/read-only 节点失败关闭，
  current-only schema 与 fixture 同步 (covers: S2.1, S2.4; depends: T1)
- [x] T3: 实现共享 Flow 冲突节点动作 card — acceptance: 完整配置页与 compact/dock 共用一个 session
  action adapter；可操作冲突节点在原尺寸 card 右侧显示红色按钮并执行 remove/clear/deactivate，
  pending、焦点、节点选择和既有错误反馈保持正确 (covers: S2.2, S2.3, S2.4; depends: T2)
- [x] T4: 同步稳定架构事实并完成工程验证 — acceptance: 本地配置预览架构记录 Flow 直接退出能力；
  聚焦 Vitest、Workshop typecheck/lint、module boundaries、diff check 与必要构建检查全部通过
  (covers: S2.1, S2.2, S2.3, S2.4; depends: T3)
- [x] T5: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性，
  无未解决 critical finding；spec 记录 reviewed range、最终验证和 journey evidence
  (covers: S1, S2; depends: T4)
