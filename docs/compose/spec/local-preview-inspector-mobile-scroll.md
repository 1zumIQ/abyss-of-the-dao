---
feature: local-preview-inspector-mobile-scroll
status: delivered
updated: 2026-09-15
branch: fix/local-preview-inspector-mobile-scroll
commits: e41d25292..cfb274c9a
---

# LocalPreviewNodeInspector 移动端页面滑动修复

## Report

**What was built** — 彻底排查并修复了 `LocalPreviewNodeInspector` 在移动端阻断用户手指上下滑动页面的问题。重构了 `local-preview-inspector.module.css` 中的滚动控制：移除了基类 `.nodeInspector` 无条件声明的 `overflow-y: auto` 与 `overscroll-behavior: contain`，重置为 `overflow-y: visible; overscroll-behavior-y: auto; scrollbar-gutter: auto;`，使移动端（`< 64rem`）完全回归自然文档流，触控滚动手势无缝向上冒泡至页面根文档，消除了滑动阻断。在桌面端（`@media (min-width: 64rem)`）对应定高右列按需启用 `overflow-y: auto; scrollbar-gutter: stable;`，保障桌面内容展开时不溢出。同步修复了上游合并遗留的 `errors.ts` 与 `workshop-preview-errors.ts` 重复声明冲突，并在 `LocalPreviewNodeInspector.test.tsx` 中补充了 PostCSS AST 静态样式断言以防止回归。

**Verification** —
- `pnpm --filter @daoyuan/workshop test:unit src/modules/local-preview/ui/components/`: PASS (11 个文件，65 个用例全部通过)
- `pnpm --filter @daoyuan/workshop test:unit src/modules/local-preview/`: PASS (62 个文件，931 个用例全部通过)
- `pnpm --filter @daoyuan/workshop typecheck`: PASS
- `pnpm --filter @daoyuan/workshop lint`: PASS (0 warnings)
- `pnpm validate:module-boundaries`: PASS (4042 生产源文件)
- `pnpm --filter @daoyuan/workshop build:cloudflare`: PASS
- `pnpm check:affected` (Husky pre-commit 验证钩子): PASS (585 个测试文件，5073 个用例全部通过)
- 独立代码审查: PASS (Approved with zero runtime overhead and minimal complexity)

**Journey log** —
1. `overscroll-behavior: contain` 放在无定高约束的内容网格容器上，会导致移动端浏览器内核（WebKit/Blink）在手势命中该容器且容器自身无法消耗滚动距离时直接丢弃滚动事件并阻止向上级页面链式传递，是导致移动端页面滑动卡死的直接根因。
2. CSS Modules 规范中 `composes` 规则必须处于选择器顶层而无法嵌套在 `@media` 内；因此在基类中保留 `c-scroll-region` 的全局滚动条主题色/宽度定义，同时在移动端基类覆盖 `scrollbar-gutter: auto`、在桌面端 `@media (min-width: 64rem)` 启用 `scrollbar-gutter: stable`，既规避了构建约束，又避免了移动端不必要的占位槽。
3. 单元测试结合 PostCSS 解析 AST 进行 CSS 规则断言，无需启动重型浏览器环境即可在 jsdom 测试流中零开销（毫秒级）锁定样式的响应式设计契约，杜绝后续误回归。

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

- [x] T1: 修复 `errors.ts` 中的合并冲突重复声明，恢复工作台测试与编译基线 (covers: S2)
- [x] T2: 重构 `local-preview-inspector.module.css` 中的滚动与滚动链规则，解除移动端滑动阻断 (covers: S1, S2)
- [x] T3: 增加关于移动端与桌面端滚动属性的自动化测试覆盖 (covers: S2)
- [x] T4: 运行工作台全量单测、类型检查与构建验证 (covers: S1, S2; depends: T1, T2, T3)
