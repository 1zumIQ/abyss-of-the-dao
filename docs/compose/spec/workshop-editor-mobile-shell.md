---
feature: workshop-editor-mobile-shell
status: delivered
updated: 2026-08-14
branch: dev-cf
commits: a3b2bdc61a6eaa76bbd492f3fc5927c0b1f79f2c...3ddcd941ffdeaeb6d966651e8ed999563f233535
---

# Workshop 编辑器移动端 Shell 适配

## Report

已将草稿编辑器重新接入 Workshop 共享移动 shell：移动端恢复统一顶栏、底部标签栏和「创作」当前状态，草稿标题、自动保存、问题入口、返回创作中心与六个编辑分区收敛到共享 chrome。页内重复工具栏与草稿标题仅在移动断点隐藏，package 状态、ID、正文标题和表单保持完整，平板与桌面继续使用原有工具栏和侧栏。

编辑分区解析现在由 authoring routes 的单一 helper 提供；移动菜单离开编辑器前复用 `DraftEditorProvider` 的保存/冲突保护。Workshop shell 同时提供包含安全区的移动顶栏偏移，README 工具条与条目详情返回栏共同消费，避免旧私有顶栏的空白占位或遮挡。当前分区具有视觉与可访问标记，保存失败/冲突入口具备至少 `2.75rem × 2.75rem` 的触控区域。

### Verification

- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/ui/editor src/modules/authoring/ui/state src/modules/shell/ui` — PASS，34 个测试文件、198 项测试。
- `pnpm --filter @daoyuan/workshop typecheck` — PASS，Cloudflare、应用、测试与 Workers 四套 TypeScript 配置。
- 变更 TypeScript 文件 ESLint、`pnpm check:root`、`git diff --check` — PASS。
- `pnpm validate:module-boundaries` — PASS，3356 个 production sources。
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS；仅保留既有的大 chunk 非阻塞警告。
- 两次提交的 pre-commit 全量受影响检查 — PASS，42/42 tasks；最终 Workshop 单测 456 files / 3492 tests，workflow 8/8，Workers 12/12。
- 已登录本地浏览器 — PASS：`390×844` 下共享顶栏/底栏、菜单、身份元数据和表单连续且无横向溢出；README sticky 为 top `72` / 顶栏 bottom `64`，条目详情 sticky 为 top `64` / 顶栏 bottom `64`；`768` 与 `1280×900` 下原平板/桌面 chrome、工具栏、侧栏和标题保持可见。
- 独立审查 — PASS：审查范围 `a3b2bdc61a6eaa76bbd492f3fc5927c0b1f79f2c..3ddcd941ffdeaeb6d966651e8ed999563f233535`，critical `0`、minor `0`。

### Journey

1. 定位到草稿路由关闭 `MobileShell` chrome、但主容器仍预留 shell 空间，是顶部空白与底部导航缺失的共同根因。
2. 首次浏览器验证发现把 editor action 作为 chrome registration 内容会跨出 provider 上下文，改用 `MobileShellTopBarActions` portal 后保留 React 逻辑树上下文。
3. 首轮独立审查发现移动返回入口绕过草稿离开保护、两处 sticky 仍依赖旧双顶栏偏移；随后提取 programmatic navigation guard，并让 authoring sticky 共同消费 shell offset。
4. 修正后补充脏数据延迟保存、冲突阻止、当前项可访问名称测试，并以移动滚动几何、平板与桌面视口完成复核；独立审查最终通过。

## [S1] Problem

Workshop 草稿编辑路由主动关闭共享 `MobileShell` chrome，却仍由页面主容器预留共享顶栏与底部标签栏空间。移动端因此出现顶部空白、缺少全局标签导航，同时编辑器又在内容宽度内渲染一套独立的返回、分区选择、问题与保存状态工具栏；草稿身份和当前分区信息随之重复，整体与现有 Workshop 移动端 shell 脱节。

## [S2] Design

### 共享 shell 重新拥有移动端 chrome

- `/workshop/drafts/**` 不再设置 `MobileShell.hideChrome`。在 `40rem` 及以下恢复 Workshop 统一的固定顶栏、底部标签栏、安全区避让和「创作」选中状态；路由、标签目的地和桌面 Workshop 头部保持不变。
- 草稿编辑器通过 `MobileShellChrome` 注册页面级 chrome：顶栏标题使用当前草稿的展示身份，右侧保留自动保存状态与问题清单入口；移动端 shell 的既有设置/主题菜单继续可用。
- 编辑器分区进入 shell 菜单：先提供「返回创作中心」，再按现有「内容 / 资源 / 发布」分组列出全部六个分区，并用勾选和可访问名称标记当前分区。分区导航继续使用既有 `draftEditorPath`、`router.prefetch` 与 `router.push`；离开编辑器的返回入口必须先通过 `DraftEditorProvider` 的保存/冲突保护，不新增 URL 或状态来源。

### 响应式责任边界

- `40rem` 及以下隐藏编辑器私有 `c-ed-topbar`，避免与共享顶栏重复；保存状态和问题入口使用共享顶栏的标准 action 几何与触控尺寸。
- README 工具条与条目详情返回栏的 sticky 偏移统一消费 Workshop shell 暴露的移动顶栏高度（含安全区），不保留被移除的私有顶栏占位。
- 移动端将已进入共享顶栏的草稿标题从页内身份头视觉隐藏，但保留 package 类型、工作流状态、只读状态与 package ID；各编辑分区自己的 `h2` 标题继续作为正文层级，不与草稿身份混用。
- `40rem` 以上至 `64rem` 以下继续使用现有编辑器工具栏；`64rem` 及以上继续使用现有桌面侧栏、身份头、保存状态和问题入口。桌面视觉和交互不改。

### 复用与验证边界

- 把当前分区解析收敛为 authoring routes 的单一 helper，供桌面侧栏、平板 select 与移动 shell 共同使用，删除三份 pathname 匹配逻辑。
- 增加可独立测试的编辑器移动 chrome 组件；测试只覆盖共享 shell 是否在草稿路由出现、标题/菜单/当前项与导航结果，不对 CSS 数值或内部 effect 次序做断言。
- 通过移动端浏览器视口、可访问树与布局几何检查确认顶栏、正文起始位置、身份元数据、表单和底部标签栏形成连续布局，并以桌面视口回归确认原布局未变化。

## [S3] Out of Scope

- 不改变草稿 API、自动保存并发语义、校验问题数据、权限或只读规则。
- 不改变编辑分区 URL、字段内容、表单结构、底部标签栏目的地或 Workshop 全局 shell 的公共接口。
- 不重新设计 `40rem` 以上的平板工具栏与桌面侧栏，也不调整各分区正文的业务布局。
- 不修改其它 Workshop 页面或 Wiki 的移动端 chrome。

## Tasks

- [x] T1: 建立共享的当前编辑分区解析，并让侧栏、平板 select 与新移动 chrome 共用 — acceptance: 三种导航表面在同一路径解析出同一分区，现有 URL 与桌面/平板导航行为不变 (covers: S2 复用与验证边界)
- [x] T2: 新增编辑器移动 chrome 并恢复草稿路由的 Workshop `MobileShell` — acceptance: `40rem` 及以下可见统一顶栏与底部标签栏，顶栏显示草稿身份、保存状态和问题入口，菜单含受保护的返回入口与六个分组分区，当前项有视觉和可访问标记 (covers: S2 共享 shell 重新拥有移动端 chrome; depends: T1)
- [x] T3: 收敛移动端编辑器布局，隐藏重复私有工具栏与草稿标题，保留元数据和正文标题；不影响较宽视口 — acceptance: 移动端无空白 chrome 占位和重复工具栏/草稿标题，package 徽章、ID、分区正文和表单完整可用，README 与条目详情 sticky 控件正确避让含安全区的共享顶栏，桌面布局目视不变 (covers: S2 响应式责任边界; depends: T2)
- [x] T4: 增加回归测试并完成针对性静态、单元与浏览器验证 — acceptance: 草稿路由 shell、编辑器 chrome 导航测试通过，Workshop typecheck/lint/相关单测通过，移动、平板与桌面视口无布局回归或运行时错误 (covers: S2 复用与验证边界; depends: T2, T3)
