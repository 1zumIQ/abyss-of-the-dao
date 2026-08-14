---
feature: workshop-mobile-shell-title-collapse-scroll-top
status: in-progress
updated: 2026-08-15
branch: preview-cf
commits: 
---

# Workshop 移动端 Shell 标题折叠 Logo 与滚动置顶对齐

## Report

## [S1] Problem

在移动端视口（`<= 40rem`）下，Wiki 的移动端顶栏在用户离开页面顶部（`scrollY > 24`）时，会自动将品牌标题（`c-mobile-shell-title__context` 即「道渊 WIKI |」）平滑折叠，展开展示精简的方形 Logo 图标（`c-mobile-shell-title__mark`），并在顶栏操作区动态插入平滑返回顶部的置顶按钮（`c-mobile-topbar__scroll-top`）。

而 Workshop 的移动端 Shell（`WorkshopMobileShell`）原先仅在公开目录区段（`isDirectorySection`）启用了 `scrollToTop`，在本地配置预览（`/workshop/configurations`）、创作中心（`/workshop/dashboard`、`/workshop/drafts/*`、`/workshop/create`）、管理中心（`/workshop/admin/*`、`/workshop/review/*`）等核心工作区与管理页面上均未开启置顶与折叠逻辑。导致这些页面在移动端滚动长列表与复杂表单时，无法享受折叠 Logo 节省顶栏空间以及一键平滑返回顶部的体验，两端的 Shell 行为与视觉规范存在不一致。

## [S2] Design

### 全局启用滚动置顶与标题折叠 Logo

1. **统一 Workshop MobileShell 的 `scrollToTop` 策略**：
   - 将 `WorkshopMobileShell` 中的 `scrollToTop={isDirectorySection}` 升级为全局启用（`scrollToTop` 或 `scrollToTop={true}`）。
   - 在 Workshop 的所有子页面（公开目录、本地配置预览、创作中心、草稿编辑、管理中心与审核工作台）中，当页面离开顶部（`scrollY > 24`）且未处于搜索展开状态时，顶栏均统一呈现：
     - `.c-mobile-shell-title` 自动添加 `data-brand-collapsed="true"` 属性，使品牌前缀 `.c-mobile-shell-title__context`（「道渊工坊 |」）平滑收缩折叠，展示精简 Logo 图标 `.c-mobile-shell-title__mark`（`/daoyuan-logo.png`）。
     - `.c-mobile-topbar__actions` 前置插入 `ScrollTopAction`（带 `ArrowUpToLine` 图标与「返回顶部」无障碍标签），点击后平滑滚动回顶部（在用户开启减少动态偏好时立即瞬移至顶部）。
     - 当滚动回到顶部（`scrollY <= 24`）时，自动恢复品牌前缀「道渊工坊 |」并移除置顶按钮。

2. **保持交互与焦点可恢复性**：
   - 搜索展开状态（`searchOpen`）保持最高互斥优先级：在展开搜索栏时自动临时隐匿置顶按钮，搜索关闭后恢复。
   - 保留各页面注册的 `leadingActions`（如创作中心创建按钮、配置页文件选择按钮等）、`search` 与 `menu` 的正确排列次序与无障碍标签。

3. **测试契约与代码健壮性**：
   - 更新 `WorkshopMobileShell.test.tsx`：删除原先将 `scrollToTop` 限制为仅公开目录的旧断言，补充覆盖各核心路由（配置预览、创作中心、管理中心等）在滚动后均能正确展示「返回顶部」按钮与折叠 Logo 的断言。
   - 确保全部相关测试与边界用例通过。

## [S3] Out of Scope

- 不修改 Wiki 的移动端 Shell 行为。
- 不更改桌面端或平板端（`> 40rem`）的导航结构、侧边栏或顶栏设计。
- 不更改 `@daoyuan/ui` 的底层组件公共 API 或 CSS 变量命名契约。

## Tasks

- [ ] T1: 调整 `WorkshopMobileShell` 全局启用 `scrollToTop` — acceptance: 在 Workshop 的所有页面均启用 `scrollToTop`，并在滚动时触发 `MobileShellTitle` 的 Logo 折叠与置顶按钮 (covers: S2)
- [ ] T2: 更新并补充 `WorkshopMobileShell.test.tsx` 单元测试 — acceptance: 覆盖公开目录、配置预览、创作中心、管理中心等多路由的滚动置顶与 Logo 折叠行为测试 (covers: S2; depends: T1)
