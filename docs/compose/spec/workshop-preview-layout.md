---
feature: workshop-preview-layout
status: delivered
updated: 2026-08-13
branch: compose/workshop-management-mobile-nav
commits: 46955a590..8dc069b7e
---

# Workshop 配置预览页布局重构

## Report

**What was built** — `/workshop/configurations` 从纵向文档流改为分区布局:桌面(≥64rem)下依赖关系图与操作条居左列、节点检查器居右列(`minmax(0,3fr)` / `minmax(20rem,2fr)`),检查器 sticky 置顶、`max-height: 100dvh` 内部滚动;`LocalPreviewWorkspace` 不再经由 `WorkshopPreviewGraphExplorer`,直接组合 surface / actions / inspector 并自持 `selectedNodeId`(explorer 保留给 dock compact 场景)。「调整内容」移出文档流,进入 `WorkshopDrawer`(`side="bottom"`):屏幕底部居中固定悬浮触发按钮(带计数 Badge),抽屉自带遮罩/Esc/底部滑入动画,`workshop-overlay.css` 补齐 bottom 几何(顶部圆角、底部平直贴边、`max-height: 76dvh`、全行程滑入滑出 keyframes);`LocalPreviewUnifiedDiff` 新增 `hideHead` prop 避免与抽屉标题重复。

两处既有缺陷一并修复:删除 `primitives.css` 移动端 `.c-section-head` 单列堆叠规则,actions 与标题恢复同行(40rem 下实测 computed `grid-template-columns` 为两列);节点检查器分页重构为 `1fr auto 1fr` 三段 grid——上一页 / 居中页码「n / N 页 · 共 M 项」/ 下一页,DOM 拍平为 Button+span+Button,删除 meta/actions 包裹层及其 CSS。

**Verification** — `pnpm vitest run`(apps/workshop 全量):442 文件/3409 测试 PASS;`pnpm eslint`(全部改动 TS 文件):0 警告;`pnpm typecheck`(4 个 tsconfig):PASS;根 `pnpm validate:module-boundaries`:PASS(3311 sources);Playwright 截图:桌面 1440px 双列与底部抽屉正常、移动 390px 单列与抽屉正常、触发按钮避让底部标签栏。独立评审结论 PASS with minors,4 个 minor(空 notice 行间距、移动端 padding 重置、overlay 头注释、spec 措辞)已修复并复验。

**Journey log** —
- 双列最初用 `grid-template-areas` 四区("notice/graph/actions/inspector"),评审发现无错误提示时 notice 空行仍占一档行距;改为「左列包裹 div(图+操作条)+ 右列检查器」结构,notice 仅在存在时 `grid-column: 1 / -1` 独占首行,布局更简且无空行。
- 悬浮触发按钮首次截图在移动端被底部标签栏(z-40)遮挡;用 `--mobile-shell-tabbar-size` 计算 `inset-block-end` 避让,z-index 保持 20 低于抽屉遮罩(z-50)。
- `workshop-overlay.css` 以非 layered `@import` 引入,优先级天然高于 @daoyuan/ui Sheet 的 tailwind v4 `@layer utilities` 基类,bottom 几何只需覆盖 inset/radius/shadow 而无需对抗。
- diff 移入抽屉后,两个既有测试断言的页面内文本需要在测试中先点击触发按钮打开抽屉;这是 UI 契约变化带来的合理测试更新。

## [S1] Problem

`/workshop/configurations` 页面是纯纵向文档流：依赖关系图 → 操作条 → 节点检查器 → 调整内容依次堆叠，信息密度低，图与选中节点详情无法同屏对照；「调整内容」长列表占据主流，浏览图和详情时它被闲置在页面底部。

此外有两个既有 UI 缺陷：

- 移动端(≤40rem)`.c-section-head` 被上一任务改为单列堆叠，`actions` 掉到第二行,用户视为意外换行。
- 节点检查器分页是「页码 meta 居左 + 两个按钮居右」的两段式，不符合「上一页 / 页码 / 下一页」的常规模式。

## [S2] Design

### 桌面双列(图左 + 详情右)

- 视口 ≥64rem 时，预览区变为双列 grid:左列依次为依赖关系图(`WorkshopPreviewGraphSurface`)与整宽操作条(`WorkshopPreviewActions`),右列节点检查器(`LocalPreviewSelectedNodeInspector`,约 `minmax(20rem, 2fr)` 对 `minmax(0, 3fr)`)。右列检查器 `position: sticky` 置顶并限制 `max-height: 100dvh` 内部滚动,长条目列表不撑开页面;错误提示存在时独占首行,不存在时不产生空行。
- <64rem 保持单列,顺序:图 → 操作条 → 检查器。
- 实现:`LocalPreviewWorkspace` 不再经由 `WorkshopPreviewGraphExplorer`(该组合保留给 dock 的 compact 场景),改为直接组合 surface / actions / inspector 三个组件并自持 `selectedNodeId`,各子树挂布局区域 class;双列 CSS 落在 `local-preview-workspace.module.css`。

### 调整内容底部抽屉

- `LocalPreviewUnifiedDiff` 移出文档流,放入 `WorkshopDrawer`(`side="bottom"`,即 `@daoyuan/ui` Sheet,自带遮罩/Esc 关闭/底部滑入动画),桌面与移动端一致。
- 触发器为固定于屏幕底部居中的悬浮按钮「调整内容」,带计数 Badge(`N 项调整`,无调整时显示 0/纯文本);抽屉内容为现有 `LocalPreviewUnifiedDiff`,组件新增 `hideHead` prop,抽屉内用 `WorkshopDrawerTitle` 承担标题以避免双标题。
- 页面底部预留内边距避免悬浮按钮遮挡内容;按钮 z-index 低于抽屉遮罩。

### 移动端 section-head 单行

- 删除 `primitives.css` 40rem 下 `.c-section-head` 单列堆叠规则(title/actions 两行 grid 全局一致);`actions` 槽保留内部 `flex-wrap`,标题列 `minmax(0,1fr)` 收缩,极窄屏由 actions 内部换行兜底,不再整槽掉到第二行。

### 分页三段式

- `entryPager` 改为 `1fr auto 1fr` 三段 grid:上一页(start)/ 页码居中(`<strong>n</strong> / N`,faint 附带「共 M 项」)/ 下一页(end),DOM 拍平为 Button + span + Button,移除 meta/actions 两个包裹 div 及其 CSS。
- 2026-09-17 起计数文案改为与公开内容清单一致的「已显示至 X / Y」(见 `workshop-preview-client-profile-alignment` 的后续轮次);三段 grid 几何不变。

## [S3] Out of Scope

- dock(`WorkshopPreviewPanelContent`)与 compact 模式的 `WorkshopPreviewGraphExplorer` 布局不变。
- 抽屉的视觉风格沿用 `c-workshop-overlay__surface--drawer` 现有 chrome,不重设计 Sheet 原语。
- 依赖图画布内部(react-flow)与 diff 条目内容排版不变。

## Tasks

- [x] T1: 桌面双列布局 — acceptance: ≥64rem 视口下依赖图与节点检查器并排两列、操作条在图列之下、检查器 sticky 内部滚动;<64rem 保持单列 (covers: S2)
- [x] T2: 调整内容底部抽屉 — acceptance: 文档流不再含调整内容 section;底部固定悬浮按钮带计数;点击后抽屉自底部滑出展示完整 diff,Esc/遮罩可关闭 (covers: S2)
- [x] T3: 移动端 section-head 修复 — acceptance: 40rem 视口下各卡头部 actions 与标题保持同行,不再整槽换行 (covers: S2)
- [x] T4: 分页三段式 — acceptance: 分页栏为 上一页 / 居中页码(含条目总数)/ 下一页 (covers: S2)
- [x] T5: 验证 — acceptance: `pnpm check` 相关子集(vitest、eslint、typecheck、module-boundaries)通过,桌面/移动 Playwright 截图目视无回归 (covers: S2; depends: T1, T2, T3, T4)
