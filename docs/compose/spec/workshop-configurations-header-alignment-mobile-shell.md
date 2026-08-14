---
feature: workshop-configurations-header-alignment-mobile-shell
status: delivered
updated: 2026-08-15
branch: preview-cf
commits: 70fcaa042..abdfdd724
---

# Workshop 本地配置预览页头右对齐与移动端 Shell 适配

## Report

### What was built

重构了 Workshop 本地配置预览（`/workshop/configurations`）页面的页头布局与移动端 shell 交互适配：
1. **桌面端页头右对齐**：将 `LocalPreviewPageHeader` 结构收敛为标准 `.c-page-head` 双槽契约（左侧 `.c-page-head__copy` 承载 `h1` 标题与说明浮层，右侧 `.c-page-head__actions` 承载文件选择/Tavern 动作组与撤销按钮），移除了此前内嵌在 `copy` 中导致的 `max-width: 46rem` 宽度阻断，实现桌面端动作按钮真正贴合页面最右侧边缘。
2. **移动端顶栏黄色高亮按钮**：`WorkshopPreviewFilePicker`（本地 JSON 模式）与 `WorkshopTavernSnapshotPicker`（Tavern 嵌入模式）统一提供 `mobileAction` 契约，分别使用 `FolderOpen` 与 `RotateCcw` 图标，通过 `<MobileShellChrome leadingActions={mobileAction} />` 注册为带有 `c-mobile-topbar__action--highlight` 金色反色高亮样式的移动顶栏按钮，点击直接调起原生文件选择或触发角色快照读取，并同步维护动态无障碍名称（`aria-label` / `title`）与禁用态。
3. **响应式辅助说明与页头收敛**：在 `<= 40rem` 移动断点下隐藏页内 `.c-page-head` 与桌面文件按钮组，消除孤立浮动的两个 `WorkshopHelpHint`（`?` 图标），标题由移动顶栏统一呈现，页面内容区顶部由 `setupBar` 稳定展示读取状态，实现紧凑优雅的移动端体验。

### Verification

- `pnpm --filter @daoyuan/workshop exec vitest run src/app/workshop/(consumer)/configurations/LocalPreviewWorkspace.test.tsx` — PASS (12 tests)
- `pnpm --filter @daoyuan/workshop exec vitest run src/modules/local-preview src/modules/shell` — PASS (61 test files, 477 tests)
- `pnpm --filter @daoyuan/workshop typecheck` — PASS (Cloudflare, app, test, workers)
- `pnpm --filter @daoyuan/workshop exec eslint src/app/workshop/(consumer)/configurations src/modules/local-preview/ui/panel` — PASS (0 errors, 0 warnings)
- `pnpm validate:module-boundaries` — PASS (3356 production sources)
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS
- 独立审查 subagent — APPROVED (Spec compliance, Correctness, Codebase consistency)

### Journey log

1. 定位到桌面端按钮未右对齐的根因：原实现将 actions 放在了 `.pageTitleRow` 内并嵌套在 `.c-page-head__copy` 中，而全局 CSS 为 `.c-page-head__copy` 施加了 `max-width: 46rem`（约 736px），导致动作行被截断在中间；提取为 `.c-page-head__actions` 兄弟节点后即可完全靠右对齐。
2. 移动端黄色高亮按钮复用已有 `.c-mobile-topbar__action--highlight` 样式体系，与创作中心新建作品、全局依赖预览的顶栏按钮体验统一。
3. 发现移动端下页内标题和两个辅助说明图标（`?` 按钮）导致移动端首屏空间浪费与视觉杂乱，通过将顶栏注册为主入口、页内说明按 layout 隐藏，保留 `setupBar` 状态行，使移动端体验更加现代且干净。

## [S1] Problem

1. **桌面端页头按钮未右对齐**：在 `/workshop/configurations` 本地配置预览页面中，页头右侧的文件选择按钮（及 Tavern 读取按钮）被嵌套在 `.c-page-head__copy` 容器内；由于全局基础规则 `.c-page-head__copy` 具有 `max-width: 46rem` 约束，导致右侧动作组被卡在页面约中间偏左（约 736px）位置，无法真正贴合页面最右侧边缘。
2. **移动端未接入 MobileShell 顶栏高亮操作**：在移动端视口下，文件选择按钮停留在页内流中，未注册到 Workshop 共享移动端顶栏 `MobileShell`，与其它 Workshop 页面（如创作中心新建作品、全局依赖预览入口）的黄色反色高亮按钮设计不一致。
3. **移动端辅助说明提示符冗余堆叠**：「查看本地配置预览说明」和「查看JSON说明」两个 `WorkshopHelpHint`（`?` 按钮）在移动端没有被合理隐藏，在紧凑的移动屏幕上造成视觉杂乱。

## [S2] Design

### 桌面端页头结构收敛与真正右对齐

- 重构 `LocalPreviewPageHeader`，遵循 Workshop 标准 `.c-page-head` 双槽契约：
  - 左侧 `.c-page-head__copy`：承载页面大标题 `h1` 与页面级 `WorkshopHelpHint` 说明。
  - 右侧 `.c-page-head__actions`：承载文件选择按钮（或 Tavern 读取按钮）、JSON 格式说明 `WorkshopHelpHint` 以及撤销/自动处理按钮组 `WorkshopPreviewActions`。
- `.c-page-head` 本身为 `display: flex; justify-content: space-between`，右侧动作组脱离 `.c-page-head__copy` 的 `max-width` 限制，在桌面端（以及不同宽度视口）自然靠齐页面最右侧。

### 移动端顶栏黄色高亮按钮注册

- `WorkshopPreviewFilePicker` 与 `WorkshopTavernSnapshotPicker` 产出 `mobileAction` 契约：
  - 文件选择模式：使用 `FolderOpen` 图标，绑定隐藏 `<input type="file">` 的点击，携带与桌面按钮语义完全对齐的 `aria-label` 与 `title`（如「选择 JSON 文件」、「更换 JSON 文件」、「正在本地读取」等），并在只读或读取中禁用。
  - Tavern 嵌入模式：使用 `RotateCcw` 图标，触发快照重新读取，携带「读取当前角色」/「重新加载」无障碍名称。
  - 样式复用现有 `.c-mobile-topbar__action.c-mobile-topbar__action--highlight`，呈现金色反色高亮。
- `LocalPreviewWorkspaceLayout` 通过 `<MobileShellChrome leadingActions={mobileAction} title="本地配置预览" />` 将其注册至移动顶栏。

### 移动端说明图标与页头响应式收敛

- 在 `40rem` 及以下移动断点：
  - 隐藏页内 `.c-page-head`（包含页内标题、两个 `WorkshopHelpHint` 浮层触发器与桌面文件按钮）。标题由移动顶栏 `h1` 呈现，操作由顶栏高亮按钮呈现，说明按 layout 适当隐藏，消除移动端漂浮的孤立 `?` 按钮。
  - 页面主内容区顶部保留 `setupBar`（显示当前文件读取状态，如「尚未选择文件」或「已读取：xxx」），并在有撤销/自动修复需求时无缝承载 `WorkshopPreviewActions`。

### 代码质量与可维护性

- 组件化职责清晰，无内联硬编码样式与过度设计。
- 遵循 TypeScript 类型安全与语义化 HTML。
- 补充完整的单测与无障碍断言。

## [S3] Out of Scope

- 不修改底层 Worker 解析、图分析算法与 Tavern 通信协议。
- 不修改其它 Workshop 页面或 Wiki 页面的移动端 chrome。
- 不改变已有 URL 路由或会话状态管理语义。

## Tasks

- [x] T1: 重构 `LocalPreviewPageHeader` 与 CSS 布局，实现桌面端动作组真正右对齐 (covers: S2)
- [x] T2: 为 `WorkshopPreviewFilePicker` 与 `WorkshopTavernSnapshotPicker` 增加 `mobileAction`，并通过 `MobileShellChrome leadingActions` 注册金色高亮顶栏按钮 (covers: S2)
- [x] T3: 优化移动端响应式布局，在移动端适当隐藏说明图标与页头，并在 `setupBar` 保证移动端操作连贯性 (covers: S2; depends: T1, T2)
- [x] T4: 编写并更新单元测试与回归测试，验证右对齐、移动端顶栏注册、无障碍与全量构建 (covers: S2; depends: T1, T2, T3)
