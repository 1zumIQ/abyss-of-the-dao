---
feature: local-preview-inspector-mobile-scroll
status: in-progress
updated: 2026-09-15
branch: fix/local-preview-inspector-mobile-scroll
commits: 
---

# LocalPreviewNodeInspector 移动端页面滑动修复

## Report

## [S1] Problem

在移动端浏览器（iOS Safari、Android Chrome 等触屏设备）中，用户浏览本地配置预览页面时，手指在 `LocalPreviewNodeInspector`（节点检查器）区域上下滑动无法滚动页面，页面出现完全阻断/卡死现象。

### 根因排查

在 `apps/workshop/src/modules/local-preview/ui/components/local-preview-inspector.module.css` 中，`.nodeInspector` 根选择器被无条件声明为：

```css
.nodeInspector {
  composes: c-scroll-region from global;
  container: node-inspector / inline-size;
  display: grid;
  min-width: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  align-content: start;
  gap: var(--space-4);
  padding-block-end: var(--node-inspector-pad-bottom, 0rem);
}
```

1. 在移动端（`< 64rem` 视口），工作台处于常规文档流排版，页面整体通过根文档上下滚动，`.nodeInspector` 本身没有定高约束（自然高度），其 `scrollHeight === clientHeight`（无独立滚动余量）。
2. 然而，`overflow-y: auto;` 将其标记为了滚动容器，配合 `overscroll-behavior: contain;`，现代移动浏览器内核（WebKit 与 Blink）会禁止该容器向祖先容器（即根文档）进行任何滚动链传递（scroll chaining）。
3. 当用户手指在检查器区域（空态、加载态、卡片列表或分页条）上下滑动时，触摸滚动手势被 `.nodeInspector` 捕获；由于自身无滚动距离且链式传播被切断，手势被彻底丢弃，导致用户无法上下滑动页面。
4. 此外，`composes: c-scroll-region from global` 会注入 `scrollbar-gutter: stable;`，在移动端非定高滚动容器上不仅无用，还会保留不必要的滚动条占位槽。

## [S2] Design

遵循现代、简洁、优雅、不盲目堆砌复杂度的原则，采用全局最优与职责归位的最佳实践：

### 1. 滚动职责分明：移动端彻底回归自然文档流

- 在基础样式（包括移动端与小屏）中，`.nodeInspector` 仅作为内容网格容器，**不得声明 `overflow-y: auto`、不得声明 `overscroll-behavior: contain`、不得注入 `c-scroll-region`**。
- 移动端无论条目卡处于普通态还是差异面板展开态（`[data-detail-open]`），高度均自然延伸，用户通过单手自然滑动屏幕浏览完整内容。

### 2. 桌面定高约束下的按需滚动与滚动条样式

- 仅在桌面端大屏视口（`@media (min-width: 64rem)`），工作台右列属于定高列（`inspectorColumn` 高度由视口固定，`overflow: hidden`）。
- 在桌面端，当条目内容差异展开（`[data-detail-open]`）或内容超出可用列高时，`.nodeInspector` 在桌面媒体查询内启用 `overflow-y: auto;`。
- 彻底移除有害的 `overscroll-behavior: contain`——在桌面端工作台页面本身已固定不滚，而在浮动 preview dock 内移除 contain 避免阻断 dockBody 的滚轮事件传播。
- 仅在桌面端需要滚动时按需引入滚动条规范样式（`c-scroll-region`），避免移动端无端占用 `scrollbar-gutter`。

### 3. 极简与高维护性

- 仅在 `local-preview-inspector.module.css` 做精准、结构化的最佳实践收敛，不增加额外的运行时状态、不增加额外的 JS 监听器或复杂的条件逻辑，保持零运行时开销。

## [S3] Out of Scope

- 不修改底层 Worker、数据模型与 session 通信协议。
- 不改动 `useEntryPageSize` 桌面端条目分页的容量测算逻辑。
- 不改动 `LocalPreviewWorkspace` 的桌面双列布局断点与基本框架。

## Tasks

- [ ] T1: 修复 `errors.ts` 中的合并冲突重复声明，恢复工作台测试与编译基线 (covers: S2)
- [ ] T2: 重构 `local-preview-inspector.module.css` 中的滚动与滚动链规则，解除移动端滑动阻断 (covers: S1, S2)
- [ ] T3: 增加关于移动端与桌面端滚动属性的自动化测试覆盖 (covers: S2)
- [ ] T4: 运行工作台全量单测、类型检查与构建验证 (covers: S1, S2; depends: T1, T2, T3)
