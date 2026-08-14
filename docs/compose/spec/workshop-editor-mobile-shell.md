---
feature: workshop-editor-mobile-shell
status: in-progress
updated: 2026-08-14
branch: dev-cf
commits:
---

# Workshop 编辑器移动端 Shell 适配

## Report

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

- [ ] T1: 建立共享的当前编辑分区解析，并让侧栏、平板 select 与新移动 chrome 共用 — acceptance: 三种导航表面在同一路径解析出同一分区，现有 URL 与桌面/平板导航行为不变 (covers: S2 复用与验证边界)
- [ ] T2: 新增编辑器移动 chrome 并恢复草稿路由的 Workshop `MobileShell` — acceptance: `40rem` 及以下可见统一顶栏与底部标签栏，顶栏显示草稿身份、保存状态和问题入口，菜单含受保护的返回入口与六个分组分区，当前项有视觉和可访问标记 (covers: S2 共享 shell 重新拥有移动端 chrome; depends: T1)
- [ ] T3: 收敛移动端编辑器布局，隐藏重复私有工具栏与草稿标题，保留元数据和正文标题；不影响较宽视口 — acceptance: 移动端无空白 chrome 占位和重复工具栏/草稿标题，package 徽章、ID、分区正文和表单完整可用，README 与条目详情 sticky 控件正确避让含安全区的共享顶栏，桌面布局目视不变 (covers: S2 响应式责任边界; depends: T2)
- [ ] T4: 增加回归测试并完成针对性静态、单元与浏览器验证 — acceptance: 草稿路由 shell、编辑器 chrome 导航测试通过，Workshop typecheck/lint/相关单测通过，移动、平板与桌面视口无布局回归或运行时错误 (covers: S2 复用与验证边界; depends: T2, T3)
