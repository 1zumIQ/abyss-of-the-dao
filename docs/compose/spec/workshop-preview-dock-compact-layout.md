---
feature: workshop-preview-dock-compact-layout
status: in-progress
updated: 2026-08-23
branch: preview-cf
---

# Workshop Preview Dock Compact Layout

## Report

## [S1] Problem

Workshop 悬浮预览 dock 的“查看完整预览”操作位于 `dockBody` 末尾，额外占据一整行 footer，使有限高度的依赖图区域不够紧凑。依赖图同时被 dock 外壳和 `dockGraph` card 样式双重包裹，形成没有信息层级意义的 card 嵌套，并进一步消耗内边距。

## [S2] Design

- 将 desktop dock 的“查看完整预览”入口迁入现有 `WorkshopSectionHead` 右上角 actions 槽，与展开/收起按钮组成紧凑操作组；入口在 dock 收起和展开状态均可访问，展开后 body 内不再重复渲染 footer 操作行。内部导航复用 `WorkshopNavigationLink` 的 intent-prefetch 契约，常驻可见时不产生 idle RSC，hover/focus/touch 意图才预取完整配置路由。
- 共享详情组件以显式展示契约区分容器：desktop dock 关闭详情 footer，移动端依赖预览弹层继续保留底部“查看完整预览”入口，维持既有移动端导航能力。
- desktop dock 的依赖图移除额外 padding、border、border-radius 与 background，直接使用 dock body 的间距和外层 dock chrome；移动端弹层的 graph card 外观保持不变。
- 保留现有 lazy-loading 边界、依赖图交互、诊断提示、自动处理、节点检查器、路由与响应式可见性。

## [S3] Out of Scope

- 不重设计完整配置预览页、移动端弹层、依赖图内部头部或节点画布。
- 不改变 Worker、session、view-model、路由和数据契约，不引入新依赖。
- 不调整悬浮 dock 的整体尺寸、定位、断点或展开状态逻辑。

## Tasks

- [ ] T1: 先补充 dock 操作位置的行为回归测试 — acceptance: 收起状态可访问“查看完整预览”，展开后入口不重复且移动端弹层仍可访问该入口；desktop dock 空闲时无配置路由 RSC，hover 意图仅预取完整配置路由 (covers: S2)
- [ ] T2: 将 desktop dock 完整预览入口迁入统一头部 actions，并收敛共享详情 footer 的展示契约 — acceptance: dock body 仅承载通知、依赖图、预览操作和选中详情，所有既有交互继续工作 (covers: S2; depends: T1)
- [ ] T3: 去除 desktop dock graph 的冗余 card chrome — acceptance: dock graph 不再拥有额外 padding、border、圆角或背景，mobile modal graph 外观保持既有 card 层级 (covers: S2; depends: T2)
- [ ] T4: 完成针对性验证与视觉检查 — acceptance: panel 单测、生产 prefetch budget、Workshop typecheck/lint/module-boundaries 通过，desktop dock 的操作位置和裸 graph 层级经浏览器检查符合设计 (covers: S2; depends: T1, T2, T3)
