---
feature: gallery-desktop-filter-panel-collapse
status: delivered
updated: 2026-08-23
branch: codex/gallery-filter-collapse
commits: a2f399962f02071bce4666e1cb6bfcda191aa54f..72db3103e645a0d8c3386b45a14c874484088c1e
---

# Gallery 桌面筛选栏折叠

## Report

**What was built** — 宽屏人物 Gallery 的固定左侧筛选栏现在可以通过右边框中点的小型胶囊按钮收起和恢复。按钮会随状态切换图标、可见文字、`aria-label` 与 `aria-expanded`；收起后人物内容区利用释放的宽度重新居中，展开后恢复原侧栏布局。折叠状态由 Gallery 页面单独拥有，现有搜索、筛选、排序、收藏与立绘状态不复制、不重置，也不跨刷新持久化。

该入口只在现有固定侧栏断点以上出现。窄桌面继续使用顶部筛选栏，移动端继续使用搜索、菜单和底部 Sheet；双主题、键盘语义与 reduced-motion 均沿用现有设计系统和响应式边界。

**Verification** — `pnpm --filter @daoyuan/wiki exec vitest run src/modules/catalog/gallery/ui/FilterPanel.test.tsx src/modules/catalog/gallery/client/GalleryClient.test.tsx`：2 files / 32 tests PASS；Wiki typecheck 与零警告 lint PASS；`pnpm --filter @daoyuan/wiki test`：236 files passed / 5 skipped、1585 tests passed / 34 skipped；`pnpm --filter @daoyuan/wiki build:cloudflare` PASS；提交钩子 affected gate：24/24 tasks PASS，模块边界覆盖 3458 个 production sources。浏览器在 1720×1000 暗色/亮色下确认按钮位于侧栏右边框中点，收起后侧栏隐藏、内容区从约 861px 扩展到 1380px 并居中、搜索值保持；1440 宽度下入口隐藏且原顶部筛选栏可用；390×844 下原移动端搜索/菜单保留且无横向溢出；页面无错误覆盖层或控制台告警。独立审查对规格符合性、正确性与代码库一致性均无关键问题。

**Journey log** — ① 回归测试先在旧实现上因缺少“收起筛选栏”按钮失败，再以受控组件和页面所有权分别覆盖按钮语义与状态保留。② 收起完整侧栏但保持同一 FilterPanel 挂载，可以自然保留筛选状态及组内折叠状态，无需引入 URL 或浏览器存储。③ 新入口使用 `min-width: 93.8125rem` 与既有 `max-width: 93.75rem` 互补，让宽屏收起状态在缩窄后自动退回原顶部栏/移动端交互。④ worktree 的 Cloudflare dev 缺少未跟踪环境文件，浏览器改用本地 Next 运行验证；搜索/CDN 资产因此进入既有受控不可用状态，但折叠、双主题和响应式布局仍获得真实浏览器证据。

## [S1] Problem

宽屏人物 Gallery 的左侧筛选栏固定占用一整列；用户完成搜索或筛选后无法临时收起它，人物卡片浏览区域也不能利用释放出的空间。现有窄桌面与移动端使用顶部筛选栏、菜单和底部 Sheet，不存在同样的固定侧栏占位问题。

## [S2] Design

- 仅在现有宽屏固定侧栏布局中提供独立的折叠按钮。按钮克制地贴合筛选栏右边框垂直中心，使用既有 Button、Lucide 图标和主题令牌形成小型胶囊把手，不引入新的视觉体系。
- 展开时按钮显示收起方向图标与“收起”文字，`aria-label` 为“收起筛选栏”；折叠时显示展开方向图标与“筛选”文字，`aria-label` 为“展开筛选栏”。按钮始终可键盘聚焦，并通过 `aria-expanded` 与 `aria-controls` 表达所控制面板的状态。
- 折叠隐藏完整桌面筛选栏，人物内容区同步回到视口中心并利用释放的横向空间；展开恢复现有侧栏尺寸、位置、内容和结果区偏移。过渡只作用于布局位置、透明度和按钮反馈，并遵守 reduced-motion。
- 折叠状态由 Gallery 页面客户端边界单独拥有，FilterPanel 作为受控呈现组件接收状态与切换回调。搜索、筛选、排序、收藏与立绘偏好继续由现有所有者管理；折叠不重置、不复制、也不持久化这些状态。
- 在现有侧栏布局断点以下隐藏该按钮，并让筛选面板保持当前展开呈现；移动端顶部栏、菜单、Sheet、筛选条件和触控交互不变。
- 组件测试只覆盖用户可见契约：状态相关的按钮名称、`aria-expanded`、受控切换，以及现有搜索/筛选值在折叠切换后仍可见。CSS 位置、尺寸、颜色和动画值通过浏览器视觉检查验证，不写精确样式单测。

## [S3] Out of Scope

- 不把折叠偏好写入 URL、Cookie、localStorage 或服务端；刷新或重新进入 Gallery 时默认展开。
- 不改变筛选参数、排序、搜索索引、人物卡片、虚拟列表、移动端筛选 Sheet 或响应式断点。
- 不增加通用侧栏框架，也不调整其它页面的侧栏或导航。

## Tasks

- [x] T1: 为 FilterPanel 增加受控宽屏折叠入口与可访问状态 — acceptance: 展开与折叠状态分别提供正确的图标、可见文字、`aria-label`、`aria-expanded` 和切换行为，面板保持同一筛选数据来源 (covers: S2)
- [x] T2: 让 Gallery 页面拥有折叠状态并联动桌面内容布局 — acceptance: 收起后侧栏隐藏、人物区重新居中扩展，展开后恢复原布局；现有搜索与已选筛选条件跨切换保持不变 (covers: S2; depends: T1)
- [x] T3: 完成宽屏精致视觉与响应式边界 — acceptance: 按钮位于侧栏右边框垂直中心、双主题下与现有设计语言一致；侧栏断点以下按钮不可见且移动端现有交互不变；reduced-motion 下无非必要过渡 (covers: S2; depends: T2)
- [x] T4: 验证与审查交付 — acceptance: 相关 Gallery 组件测试、Wiki typecheck/lint 与必要构建通过，宽屏和移动端浏览器检查通过，独立审查对规格符合性、正确性及代码库一致性无关键问题 (covers: S2; depends: T1-T3)
