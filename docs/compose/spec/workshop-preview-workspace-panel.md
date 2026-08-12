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

`/workshop/configurations` 在上一轮(`workshop-preview-layout`)改成双列后仍有以下体验问题:

1. 独立部署下「选择 JSON 文件」入口是一整块卡片面板(标题 + 状态 + 大按钮),占据页头下方整行;而 Tavern 嵌入模式下同一职责的「读取当前角色」只是一个页头右上角小按钮。两条路径的入口位置与体量不一致。
2. 桌面(≥64rem)页面仍是无限纵向文档流:两列不占满视口余高(下方留白),右列是一个恒有滚动条的滚动区域;诊断卡在左列图卡内占据文档流,把画布顶推低,两列顶部不对称。
3. 依赖图画布固定 `clamp(24rem, 58dvh, 42rem)` 高,小图(1–2 个节点)居中后四周大量空白,每次加载都把页面撑得很高。
4. 「调整内容」与节点检查器分散在主区与悬浮按钮之间,主区可用高度被抽屉触发按钮的避让留白侵蚀;期望整合为底部抽屉,触发入口改为贴浏览器下边缘的小箭头把手,不占文档流。

## [S2] Design

### 文件选择按钮页头化,与 Tavern 路径同构

- `WorkshopPreviewFilePicker` 改为 render-prop 组件(与 `WorkshopTavernSnapshotPicker` 同构):`children({ action, details })`。
  - `action`:现有金色 `<label>` 触发按钮(文本「选择 JSON 文件 / 更换 JSON 文件 / 正在本地读取 / 刷新后重新选择」)与隐藏 `<input type="file">`,置于页头标题行右侧(`headerAction` 槽,即 Tavern「读取当前角色」所在位置)。
  - `details`:细状态条——左侧「已读取:文件名 / 尚未选择文件 / 当前会话已读取角色卡」,右侧「SillyTavern 角色卡 JSON，最大 16 MiB」(无卡)或「更换文件后，当前调整会重置」(有卡)。置于 `.setupBar`(Tavern details 槽位)。
- 删除卡片面板版式:`compact` prop、`WorkshopSectionHead` 卡片头,及 `workshop-preview-panel.module.css` 中仅被其使用的 `.filePanel`/`.componentHead`/`.fileBody`/`.replaceNote` 规则;保留 `.filePicker`/`.fileInput`/`.fileName` 复用。
- `useEphemeralWorkshopPreviewFile`(inputRef、pagehide 防护、pending import 栅栏)行为不变;embed 模式仍不渲染该 picker。

### 「检查与调整」底部抽屉(诊断卡 + 调整内容)

- 诊断卡(`LocalPreviewDiagnosticOverlay`)与调整内容(`LocalPreviewUnifiedDiff`)整合进同一个 `WorkshopDrawer`(`side="bottom"`),`LocalPreviewDiffDrawer` 重构为 `LocalPreviewInspectionDrawer`:抽屉标题「检查与调整」,正文依次为诊断卡(检查面板,inline 变体、自带头部)与 diff(恢复自带「调整内容」头部,`LocalPreviewUnifiedDiff` 删除已无用的 `hideHead` prop)。
- 诊断卡全断点仅此一个实例(渲染于抽屉内);`LocalPreviewGraph` 新增 `renderOverlay?: boolean`(默认 `true`),workspace 传 `false` 关闭图卡内渲染,节点/边高亮仍消费 overlay 视图模型;dock 与 compact 路径沿用默认 `true`,行为不变。
- 触发把手:小箭头 tab 固定定位——桌面 `inset-block-end: 0` 贴浏览器下边缘居中(移动端避让 `--mobile-shell-tabbar-size` 与 safe-area),内容为 ChevronUp 图标 + 有调整时的金色计数徽标(`N`),`aria-label` 为「打开检查与调整(，N 项调整)」;抽屉打开时被抽屉面板与遮罩覆盖。把手不占文档流:删除 workspace 为触发按钮预留的 `padding-bottom`(桌面 `--space-16` 与移动端 `--space-12` 均移除);接受因此产生的权衡——页面滚动到底时末行内容可能与把手轻微重叠。
- 诊断卡移入抽屉后,主区以视觉隐藏的 `role="status"` live 区(内容为 overlay 标题,`aria-live` 沿用 overlay VM 的 `polite`)持续播报检查结论变化,恢复抽屉关闭时的 AT 通告。

### 桌面视口高度面板 + 双列占满列高

- 仅 ≥64rem:页头与 workspace 包进纵向 flex 容器,`block-size: calc(100dvh - var(--workshop-header-block-size))`;`.projections` 为 `flex: 1; min-block-size: 0`,并显式 `grid-template-rows: minmax(0, 1fr)` 使两列占满可用高度(修复此前行高随内容收缩、下方留白的问题)。
- 左列(图 + 操作条)占满列高,`overflow-y: auto` 仅作内容超高兜底;右列(节点检查器)为纵向 flex 列,`overflow: hidden` 无滚动区域/滚动条,检查器根节点随列高拉伸(空态占满列高、内容态顶部对齐按列高适配,条目列表已分页兜底)。
- <64rem 保持文档流,顺序为 图卡 → 检查器(诊断卡在抽屉内);错误提示行、页头、状态条不参与滚动分配。

### 画布内容自适应 compact

- `LocalPreviewGraphCanvas` 由 dagre 布局结果计算节点包围盒高度 `bboxH = maxY − minY + nodeH`,以内容推导的像素值经 CSS 自定义属性注入画布高度;`.previewGraph__canvas` 高度改为 `clamp(10rem, var(--preview-graph-canvas-block, 24rem), 24rem)`,移动端上限 34rem;未提供时(dock 等非 compact 兜底)取 clamp 中值。dock compact 变体仍以更高优先级规则保持原视口高度 `clamp(18rem, 42dvh, 28rem)`,行为不变。
- dagre 间距收紧 `ranksep 80→64`、`nodesep 40→36`;fitView padding、空态、节点/边视觉不变。

## [S3] Out of Scope

- dock(`WorkshopPreviewPanelContent`)与 compact `WorkshopPreviewGraphExplorer` 的布局不变(诊断卡仍内联于 dock 图卡内)。
- Tavern 快照 picker、节点检查器内部排版与分页逻辑不变。
- 不引入任何新依赖;不动 Worker/视图模型契约。

## Tasks

- [ ] T1: 文件选择按钮页头化 + 状态条 — acceptance: 页头右上角金色「选择 JSON 文件」标签按钮(与 Tavern 按钮同位),页头下细状态条展示文件名状态与提示;embed 模式不渲染该 picker;既有测试按新契约更新并 PASS (covers: S2)
- [ ] T2: 「检查与调整」底部抽屉(诊断卡 + 调整内容)+ 贴底边把手 — acceptance: 全断点仅一个诊断卡实例且位于抽屉内;把手为贴浏览器下边缘的小箭头(移动端避让标签栏),不占文档流、无预留 padding;抽屉打开依次展示诊断卡与完整 diff (covers: S2)
- [ ] T3: 桌面两列占满列高、右列无滚动 — acceptance: ≥64rem 页面本身不滚动,两列占满视口余高;右列无滚动区域/滚动条、空态填充列高;<64rem 保持文档流 (covers: S2)
- [ ] T4: 画布内容自适应 — acceptance: 1–2 节点小图画布高度贴近内容(≈10rem 下限)无大片空白,大图封顶且 fitView 填满;dock 画布行为不变 (covers: S2)
- [ ] T5: 验证 — acceptance: `pnpm check` 相关子集(vitest、eslint、typecheck、module-boundaries)通过,桌面/移动几何目视(列高、把手位置、滚动条)无回归 (covers: S2; depends: T1, T2, T3, T4)
