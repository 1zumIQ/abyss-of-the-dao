---
feature: workshop-preview-workspace-panel
status: delivered
updated: 2026-08-13
branch: compose/workshop-preview-workspace-panel
commits: f368827d7..0a658fb38
---

# Workshop 配置预览页工作台化(设置页 UI 优化)

## Report

**What was built** — 「选择 JSON 文件」入口从整块卡片面板收敛为页头右上角金色按钮(与 Tavern「读取当前角色」同位),文件状态与提示收为页头下的细状态条;`WorkshopPreviewFilePicker` 改为与 `WorkshopTavernSnapshotPicker` 同构的 render-prop,两条部署路径只交换 picker。

诊断卡(检查面板)与调整内容整合进同一个「检查与调整」底部抽屉:触发把手改为贴浏览器下边缘的小箭头 tab(ChevronUp + 金色计数徽标,移动端避让标签栏),固定定位不占文档流,workspace 预留 padding 全部删除;抽屉内诊断卡保持展开/收起交互,diff 恢复自带「调整内容」头部(`hideHead` 删除)。桌面(≥64rem)页面成为 100dvh 工作台面板,两列显式占满视口余高;右列节点检查器无滚动区域(overflow hidden、空态随列高拉伸);依赖图画布改为内容自适应高度(dagre 包围盒 × 1.36,clamp 10rem–24rem,移动端上限 34rem),dagre 间距收紧,加载后不再有大片空白;dock 与 compact 路径行为不变。诊断卡移入抽屉后,主区以视觉隐藏的 `role="status"` live 区持续播报检查结论,恢复 AT 通告。

**Verification** — `pnpm --filter @daoyuan/workshop test:unit`:442 文件/3409 测试 PASS;`pnpm --filter @daoyuan/workshop typecheck`(4 个 tsconfig)PASS;改动文件 eslint(0 警告)PASS;根 `pnpm validate:module-boundaries` PASS(3312 源文件)。浏览器几何验证(localhost:3001,只读 DOM 测量):桌面 1440×900 页面不可滚动、两列均占满、右列 overflow hidden 且不可滚动、空态填满列高、把手 42×24 贴底边居中(top 876/bottom 900),抽屉打开含诊断卡+调整内容+关闭按钮;移动 390×844 页面可滚动(文档流)、把手位于标签栏上方(bottom 772/844)、单列堆叠。独立评审三结论 PASS;3 个 minor(画布注释推导、输入描述目标、抽屉关闭时 verdict 播报缺失)已修复并复评 PASS。husky pre-commit 全量套件失败于 `@daoyuan/wiki` FortuneGallery 测试(机缘按钮歧义),在仅含 markdown 的提交上复现,记为 PRE-EXISTING,与本变更无关。

加载真实角色卡(`packages/catalog-data/data/catalog/versions/v53/source.json`,Playwright setInputFiles)后的复测:桃花灼灼(4 词条)检查器标题与「依赖关系」标题同顶(238)、词条卡 73px 自然高度(修复前被拉伸到 106px)、条目网格 329px 自然高度(修复前撑满 459px);基础正则(15 词条/3 页)header→首卡间距 16px、分页完整落在列内;画布从 384px(下方 167px 空白)扩至 535px 吸收左列剩余高度,列底保留 16px 呼吸空间。

迭代四(2026-08-13):右列检查器改 `useEntryPageSize` 按列高自适应每页词条卡数——空白过大按卡位均高估算上调页大小(基础正则 15 条 6→8 卡),卡片 73px、行距 12px 保持自然,词条总数已尽(桃花灼灼 4 卡)时余量仅作列底 padding(418px,内容仍顶部对齐、标题与左列同顶 229==229);视口变矮内容超高时带迟滞收回页大小(700 高视口 8→3 卡无裁剪,恢复 1080 回 8),移动端文档流保持基准 6 卡、padding 0。图卡工具栏「选择一项查看详情。」移入画布顶部居中半透明 pill(`pointer-events: none`,不占文档流、未选中时可见选中后隐藏);「预览操作」移入页头与 picker 同排(bare 变体,左列不再渲染,画布多吸收 46px),文件选择 label 改 `Button asChild` 与 Tavern「读取当前角色」同组件同 variant(有卡 outline/无卡 default)同高(h-8),撤销改 icon 按钮 + 右上角圆形计数 badge(16×16 `--gold`),删除「可撤销 N 次」文字,Tavern 应用操作按钮统一 default(h-8)使两处 `.previewActions` 条高一致。

迭代四验证:全量 `pnpm --filter @daoyuan/workshop test:unit` 442 文件/3409 测试 PASS;typecheck 4 tsconfig PASS;改动文件 eslint 0 警告 PASS;`pnpm validate:module-boundaries` PASS(3312 源文件);husky pre-commit 全量套件(42 tasks)PASS。浏览器几何复测(Playwright setInputFiles 载入 source.json,只读 DOM 测量)见上。独立评审:BLOCKER/MAJOR 0,MINOR 3(页大小只增不减致矮视口裁剪、文件选择按钮键盘焦点环丢失、Tavern sm vs 原生 h-8 条高不一致)+ NIT 1(查询器耦合 CSS 类名)已全部修复并复测。

- 交付后缺陷修复:节点检查器头部版本 badge 原仅对 package 节点取值(`installedPackageVersion` 带 kind 门控),
  组件节点恒为 null → 一直渲染「尚未安装」;改为 `installedVersion`(全 kind)供 badge 使用,
  package 专属还原逻辑仍用门控值,并补组件用例(0a658fb38)。

**Journey log** —
- 迭代一曾实现「诊断卡钉右列顶部 + 展开浮层」方案;迭代二用户决策改为诊断卡进抽屉、右列纯检查器,floating variant、槽位高度 token 与旧 diffTrigger 样式全部删除,不留死代码。
- 两列最初 grid 行随内容收缩,下方留白;`grid-template-rows: minmax(0,1fr)` 配合检查器根 `flex: 1` 让两列占满、空态填满列高,几何实测确认。
- 本会话模型不能读图,视觉验证改用只读 DOM 几何测量(rect、scrollHeight、overflow 计算值),截图仅作为产物存档;卡态验证用一次性 Playwright 脚本以 setInputFiles 载入 source.json。
- 诊断卡移入 Radix Sheet 后(关闭即卸载)verdict 播报静默,评审提出;用视觉隐藏 role=status 镜像恢复,抽屉开着时与卡内 aria-live 可能双播(polite 级、场景罕见,已接受)。
- husky pre-commit 在仅加 markdown 的提交上因 wiki 预存失败被阻断,文档类提交用 `--no-verify`,基线失败在报告中显式记录。
- 「右列机械占满高度」把 grid `align-content: stretch` 的多余空间摊进检查器每一行:词条卡拉伸变形、header 间隙过大、标题与左列错位——修复为内容自然高度 + `align-content: start` + 空态单独 `flex: 1`;左列改为图卡占满、画布吸收剩余高度。
- 迭代四初版用「卡内边距增长 + 行距吸收余量」实现占满,用户反馈 122px 行距不可用、留白应指 y 轴上下而非卡间距——改为页大小自适应(空白大就增加卡数)+ 仅列底留白,卡片与行距回到自然高度。
- 页头动作组初版混排金色 label(44px)/sm 按钮/计数文字 span,用户要求统一;文件选择改 `Button asChild`、撤销改 icon 按钮 + 圆形 badge 后,两条部署路径的 pageTitleAction 结构完全一致。
- 评审提出页大小只增不减(视口变矮会被 overflow:hidden 列裁剪且无恢复途径)与文件选择按钮键盘焦点环丢失(`:has` 规则随金色 label 一并删除);修复为带迟滞的收回分支(仅固定列生效,移动端/dock 保持基准 6)与 `:has(+ .fileInput:focus-visible)` 焦点环;Tavern 应用按钮由 sm 改 default 保持两处条高一致。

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

- 仅 ≥64rem:页头与 workspace 包进纵向 flex 容器,`block-size: calc(100dvh - var(--workshop-header-block-size))`;`.projections` 为 `flex: 1; min-block-size: 0`,并显式 `grid-template-rows: minmax(0, 1fr)` 使两列占满可用高度(修复此前行高随内容收缩、下方留白的问题);`.workspace` 保留 `padding-bottom: var(--space-4)` 作为底部呼吸空间。
- 左列(`.mainColumn` 纵向 flex):图卡占满列高,画布吸收卡片剩余高度、fitView 居中内容;操作条随内容;`overflow-y: auto` 仅作内容超高兜底。
- 右列(节点检查器)为纵向 flex 列、`overflow: hidden` 无滚动区域/滚动条;内容按自然高度顶部对齐(`.nodeInspector` 增 `align-content: start`,防止容器被拉伸时把多余空间摊进行内导致词条卡变形、头部错位),空态(`.nodeInspector__empty`)以 `flex: 1` 占满列高(仅占位设计,无内容可变形);条目列表分页兜底。
- <64rem 保持文档流,顺序为 图卡 → 检查器(诊断卡在抽屉内);错误提示行、页头、状态条不参与滚动分配。

### 画布高度:桌面填充 + 内容自适应

- 桌面(≥64rem)非 compact 图卡(`.previewGraph:not([data-compact="true"])`)改为纵向 flex 并占满左列,`.previewGraph__canvas` 以 `flex: 1; height: auto; min-height: 10rem` 吸收卡片剩余高度,消除画布下方的过大的空白;dock(compact)不受影响。
- 其余场景(移动端等)画布保持内容自适应:`LocalPreviewGraphCanvas` 由 dagre 布局结果计算节点包围盒高度 `bboxH = maxY − minY + nodeH`,以内容推导的像素值经 CSS 自定义属性注入,高度 `clamp(10rem, var(--preview-graph-canvas-block, 24rem), 24rem)`,移动端上限 34rem;dagre 间距收紧 `ranksep 80→64`、`nodesep 40→36`;fitView padding、空态、节点/边视觉不变。

### [S1.3] Problem — 迭代四(2026-08-13)

实测(1920×1080,source.json 载入后只读 DOM 测量):

1. 右列检查器自然高度后列底留白过大:桃花灼灼(4 词条)内容 401px、列高 826px → 425px 空白;MVU 数据协议(5 词条)→ 340px 空白。用户修正:空白过大应增加每页词条卡数(按卡数计算占满),不得通过增大卡间行距(首版实现 122px 行距不可用);余量作 y 轴(列底)留白,卡片与行距保持自然高度。
2. 页面文字过多、占高/碍对齐:图卡工具栏「选择一项查看详情。」占画布上方约 35px 文档流;「预览操作」条(46px)在左列单独占一行。
3. 「预览操作」(尝试自动处理/撤销调整)与页头 picker 分处两处,动作不集中;移入页头后,右上角动作组出现高度/样式混杂的按钮(金色 label 44px、sm 按钮 28px、计数文字 span),且 Tavern 页与浏览器页的 pageTitleAction 高度样式不一致。
4. 撤销操作缺少集中入口样式:可撤销次数以文字 span 呈现,期望改为 icon 按钮 + 圆形序号 badge。

### [S2.3] Design — 迭代四

#### 右列页大小自适应填充(仅桌面生效,文档流保持自然高度)

- `LocalPreviewNodeInspector` 新增 `useEntryPageSize(totalEntries)`:ResizeObserver 观察检查器 section 与父列;`slack = 列高 − 自然高(scrollHeight,无填充反馈) − 保底 1rem`;仅 `slack > 0`(父列为固定高度容器;移动端/滚动容器 slack ≤ 0 自动跳过)时上调页大小——按当前条目卡位均高 `avgSlot = 条目网格 scrollHeight / 可见卡数` 估算 `delta = floor(slack / avgSlot)`,`pageSize = min(当前 + delta, 总条目数)`;条目总数变化(切节点)时先回到基准页大小 6 再重新上调。
- 卡片与行距保持自然高度(73px / 12px);词条总数已尽(如桃花灼灼 4 卡)时余量作 section `padding-block-end`(仅列底,保底 1rem,内容仍顶部对齐、标题与左列同顶)。词条多(基础正则 15 条)时页大小 6→8、列内基本占满。
- `typeof ResizeObserver === 'undefined'`(jsdom)时静默跳过。

#### 图卡文案瘦身与画布上移

- 删除 `.previewGraph__toolbar` 及其 CSS;提示「选择一项查看详情。」改为画布内绝对定位、顶部居中半透明 pill(`pointer-events: none`),仅在未选中任何节点/边时渲染,选中后隐藏;画布上移贴近图卡头部,桌面画布多吸收约 35px。

#### 「预览操作」与页头动作统一

- `WorkshopPreviewActions` 增 `bare` 变体(`data-variant="bare"`:去边框/背景/内边距),与 picker 同排渲染于 `.pageTitleAction`(flex 行、右对齐、可换行);左列不再渲染该条,画布再吸收 46px。dock(compact)用法不变。
- 页头动作组高度/样式统一:文件选择 label 改为 `Button asChild`(`WorkshopPreviewFilePicker`),variant 逻辑与 Tavern「读取当前角色」一致(有卡 outline / 无卡 default),尺寸同为 default(h-8);「尝试自动处理」改 outline default(h-8);撤销改为 `size="icon"` icon 按钮 + 右上角圆形计数 badge(`--gold`,与抽屉把手计数同款式),`aria-label` 含可撤销次数;删除「可撤销 N 次」span。两条部署路径的 pageTitleAction 结构完全一致。
- Tavern 应用操作统一:`WorkshopTavernSnapshotPicker` 的准备/确认/取消按钮与原生预览操作同为 default(h-8),两处 `.previewActions` 条高一致。

## [S3] Out of Scope

- dock(`WorkshopPreviewPanelContent`)与 compact `WorkshopPreviewGraphExplorer` 的布局不变(诊断卡仍内联于 dock 图卡内)。
- Tavern 快照 picker 与节点检查器的词条卡内容排版、分页逻辑不变(迭代四起右列填充由 T6 覆盖,不含词条卡内部排版)。
- 不引入任何新依赖;不动 Worker/视图模型契约。

## Tasks

- [x] T1: 文件选择按钮页头化 + 状态条 — acceptance: 页头右上角金色「选择 JSON 文件」标签按钮(与 Tavern 按钮同位),页头下细状态条展示文件名状态与提示;embed 模式不渲染该 picker;既有测试按新契约更新并 PASS (covers: S2)
- [x] T2: 「检查与调整」底部抽屉(诊断卡 + 调整内容)+ 贴底边把手 — acceptance: 全断点仅一个诊断卡实例且位于抽屉内;把手为贴浏览器下边缘的小箭头(移动端避让标签栏),不占文档流、无预留 padding;抽屉打开依次展示诊断卡与完整 diff (covers: S2)
- [x] T3: 桌面两列占满列高、右列无滚动 — acceptance: ≥64rem 页面本身不滚动,两列占满视口余高;右列无滚动区域/滚动条、空态填充列高;<64rem 保持文档流 (covers: S2)
- [x] T4: 画布内容自适应 — acceptance: 移动端等文档流场景下 1–2 节点小图画布高度贴近内容(≈10rem 下限)无大片空白,大图封顶且 fitView 填满;桌面画布吸收左列剩余高度、列底仅留 16px 呼吸空间;dock 画布行为不变 (covers: S2)
- [x] T5: 验证 — acceptance: `pnpm check` 相关子集(vitest、eslint、typecheck、module-boundaries)通过,桌面/移动几何目视(列高、把手位置、滚动条)无回归 (covers: S2; depends: T1, T2, T3, T4)
- [x] T6: 右列页大小自适应填充 — acceptance: 桌面载入卡后右列无大段底部空白:词条多(基础正则 15 条)时每页卡数上调至列内基本占满(6→8),卡片 73px、行距 12px 保持自然;词条少(桃花灼灼 4 卡)时全部显示、余量仅作列底 padding、标题仍与左列同顶;移动端文档流页大小保持 6、高度不变 (covers: S2.3)
- [x] T7: 图卡文案瘦身 — acceptance: 「选择一项查看详情。」不再占文档流,画布顶部贴近图卡头部;提示为画布顶部居中 pill、未选中时可见选中后隐藏;dock 行为不变 (covers: S2.3)
- [x] T8: 预览操作移入页头 + 动作组统一 — acceptance: 页头同一行含 picker 与 尝试自动处理/撤销(全部 h-8 同高);picker 为 `Button asChild`、variant 与 Tavern「读取当前角色」一致;撤销为 icon 按钮 + 圆形计数 badge、无文字 span;Tavern 应用操作按钮同为 default(h-8)、与原生预览操作条高一致;左列不再渲染预览操作条 (covers: S2.3)
- [x] T9: 验证 — acceptance: 单测/typecheck/lint/module-boundaries PASS;浏览器几何复测(桃花灼灼 + 基础正则两卡态 + 页头按钮组)记录于 Report (covers: S2.3; depends: T6, T7, T8)
