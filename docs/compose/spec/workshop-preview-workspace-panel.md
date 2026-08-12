---
feature: workshop-preview-workspace-panel
status: in-progress
updated: 2026-08-13
branch: compose/workshop-preview-workspace-panel
commits: # filled at delivery
---

# Workshop 配置预览页工作台化(设置页 UI 优化)

## Report

## [S1] Problem

`/workshop/configurations` 在上一轮(`workshop-preview-layout`)改成双列后仍有四处体验问题:

1. 独立部署下「选择 JSON 文件」入口是一整块卡片面板(标题 + 状态 + 大按钮),占据页头下方整行;而 Tavern 嵌入模式下同一职责的「读取当前角色」只是一个页头右上角小按钮。两条路径的入口位置与体量不一致。
2. 桌面(≥64rem)诊断卡(检查结果)在左列「依赖关系」区块头之下占据文档流,把画布顶推低;右列检查器却从更高处开始,两列顶部不对称。
3. 页面仍是无限纵向文档流:左列高度由 58dvh 级画布撑开,整页随内容滚出视口,浏览体验不像面板型 dashboard。
4. 依赖图画布固定 `clamp(24rem, 58dvh, 42rem)` 高,小图(1–2 个节点)居中后四周大量空白,每次加载都把页面撑得很高。

## [S2] Design

### 文件选择按钮页头化,与 Tavern 路径同构

- `WorkshopPreviewFilePicker` 改为 render-prop 组件(与 `WorkshopTavernSnapshotPicker` 同构):`children({ action, details })`。
  - `action`:现有金色 `<label>` 触发按钮(文本「选择 JSON 文件 / 更换 JSON 文件 / 正在本地读取 / 刷新后重新选择」)与隐藏 `<input type="file">`,置于页头标题行右侧(`headerAction` 槽,即 Tavern「读取当前角色」所在位置)。
  - `details`:细状态条——左侧「已读取:文件名 / 尚未选择文件 / 当前会话已读取角色卡」,右侧「SillyTavern 角色卡 JSON，最大 16 MiB」(无卡)或「更换文件后，当前调整会重置」(有卡)。置于 `.setupBar`(Tavern details 槽位)。
- 删除卡片面板版式:`compact` prop、`WorkshopSectionHead` 卡片头,及 `workshop-preview-panel.module.css` 中仅被其使用的 `.filePanel`/`.componentHead`/`.fileBody`/`.replaceNote` 规则;保留 `.filePicker`/`.fileInput`/`.fileName` 复用。
- `useEphemeralWorkshopPreviewFile`(inputRef、pagehide 防护、pending import 栅栏)行为不变;embed 模式仍不渲染该 picker。

### 诊断卡单实例移入右列顶部

- `LocalPreviewGraph` 新增 `renderOverlay?: boolean`(默认 `true`);为 `false` 时跳过内部 `LocalPreviewDiagnosticOverlay` 渲染。节点/边高亮仍消费 overlay 视图模型,不受影响。dock 与 compact 路径沿用默认 `true`,行为不变。
- workspace 在 `.inspectorColumn` 内渲染唯一实例的 `LocalPreviewDiagnosticOverlay`(overlay VM + graph nodes),位于 `LocalPreviewSelectedNodeInspector` 之上;全断点仅此一个实例,无重复 DOM/状态/aria-live。
- `LocalPreviewDiagnosticOverlay` 新增 `variant?: 'inline' | 'floating'`(默认 `inline`);workspace 传 `floating`。
  - <64rem:floating 降级为 inline 文档流,展开明细在流内向下推开检查器;单列顺序为 图卡 → 诊断卡 → 检查器。
  - ≥64rem:`.inspectorColumn` 为 `grid-template-rows: auto minmax(0, 1fr)` 两行——诊断槽 + 详情滚动区。诊断槽 `block-size: var(--workspace-section-head-block-size)`,左列「依赖关系」`c-section-head` 同时 `min-block-size` 同一 token(≈3.75rem,覆盖标题行 + 统计行 + gap),使画布顶与检查器顶对齐。诊断槽 `position: relative` 作锚点;展开明细以绝对定位浮层(`inset-block-start: 100%`,带边框/阴影、`max-height: 50dvh` 内滚动)覆盖在详情区之上,折叠即无浮层,两列对称不被打破。`aria-expanded`/`aria-controls`/`aria-live` 语义保持。

### 桌面视口高度面板(100dvh)

- 仅 ≥64rem:页头与 workspace 包进纵向 flex 容器,`block-size: calc(100dvh - var(--workshop-header-block-size))`;`.projections` 为 `flex: 1; min-block-size: 0`,左列(图 + 操作条)与右列详情区各自 `overflow-y: auto; overscroll-behavior: contain`,页面本身不再滚动。`.setupBar`、错误提示行不参与滚动分配。
- 移除右列旧 `position: sticky + max-height` 规则(由 grid 行内滚动区取代);底部悬浮「调整内容」按钮及其避让 padding 不变。
- <64rem 保持文档流与既有 padding/避让规则不变。embed 模式同享(桥接协议无 iframe 高度协商,`100dvh` 即 iframe 视口)。

### 画布内容自适应 compact

- `LocalPreviewGraphCanvas` 由 dagre 布局结果计算节点包围盒高度 `bboxH = maxY − minY + nodeH`,以内容推导的像素值经 CSS 自定义属性注入画布高度;`.previewGraph__canvas` 高度改为 `var(--preview-graph-canvas-block, clamp(24rem, 58dvh, 42rem))`,未提供时(如 dock)保持现状。
- workspace 提供 `--preview-graph-canvas-block: clamp(10rem, bboxH×1.4 + 边距, 24rem)`,小图不再有 58dvh 级空白,大图封顶后由 fitView 填满;dagre 间距收紧 `ranksep 80→64`、`nodesep 40→36`。
- 空态、节点/边视觉、fitView padding、dock 画布高度均不变。

## [S3] Out of Scope

- dock(`WorkshopPreviewPanelContent`)与 compact `WorkshopPreviewGraphExplorer` 的布局不变。
- Tavern 快照 picker、底部「调整内容」抽屉、节点检查器内部排版不变。
- 不引入任何新依赖;不动 Worker/视图模型契约。

## Tasks

- [ ] T1: 文件选择按钮页头化 + 状态条 — acceptance: 页头右上角金色「选择 JSON 文件」标签按钮(与 Tavern 按钮同位),页头下细状态条展示文件名状态与提示;embed 模式不渲染该 picker;既有测试按新契约更新并 PASS (covers: S2)
- [ ] T2: 诊断卡单实例入右列 + 悬浮浮层 — acceptance: 全断点仅一个诊断卡实例;≥64rem 诊断槽与左列「依赖关系」头部同高、画布顶与检查器顶对齐,展开明细为覆盖详情区的浮层;<64rem 顺序为 图卡 → 诊断卡 → 检查器,展开在文档流内下推 (covers: S2)
- [ ] T3: 桌面 100dvh 面板 — acceptance: ≥64rem 页面本身不滚动,左列与右列详情区各自内部滚动;移动端保持文档流 (covers: S2)
- [ ] T4: 画布内容自适应 — acceptance: 1–2 节点小图画布高度贴近内容(≈10rem 下限)无大片空白,大图封顶且 fitView 填满;dock 画布行为不变 (covers: S2)
- [ ] T5: 验证 — acceptance: `pnpm check` 相关子集(vitest、eslint、typecheck、module-boundaries)通过,桌面/移动 Playwright 目视无回归 (covers: S2; depends: T1, T2, T3, T4)
