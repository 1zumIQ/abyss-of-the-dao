---
feature: workshop-contextual-help
status: in-progress
updated: 2026-08-14
branch: dev-cf
commits:
---

# Workshop 编辑器与本地配置按需帮助

## Report

## [S1] Problem

Workshop 编辑器已经在条目分区内提供 `HelpHint`，用可点击的 Popover 收起字段说明；但该组件和样式仍由 authoring 的 entries 私有目录拥有，其它编辑分区与“本地配置预览”无法在不形成横向业务模块依赖的前提下复用。基本信息、图片与样式、README、依赖与冲突以及本地配置页因此仍用 `FieldDescription` 或自定义段落常驻展示用途、格式和限制说明，移动端尤其占用纵向空间，帮助交互也不一致。

静态帮助与状态反馈目前还混用相同的“描述”外观。若机械隐藏全部描述，会同时藏起校验错误、警告、加载/保存状态、空态、确认风险和完成操作所需的指引；这些信息必须继续直接可见。

## [S2] Design

### Workshop 级按需帮助原语

- 将现有 authoring `HelpHint` 的行为提升为 Workshop 自有的 `WorkshopHelpHint`，归属 `apps/workshop/src/modules/shell/ui/`；不提升到 `packages/ui`，因为当前只有 Workshop 一个 delivery unit 消费。
- 组件继续复用现有 `@daoyuan/ui/popover`，以真实 `button` 作为触发器，提供“查看{label}说明”的可访问名称，并支持鼠标、触摸和键盘激活以及 Escape 关闭。帮助内容仅在 Popover 打开时展示，不依赖 hover 或原生 `title` 承载完整说明。
- 组件通过 `@/modules/shell/ui/WorkshopHelpHint` 直接公共入口按需引入；不要求消费者导入 shell 根 barrel，也不允许 local-preview 反向依赖 authoring。组件样式跟随该入口局部加载，删除 entries 私有的触发器/内容样式与旧 `help-hint` barrel。
- 模块边界只登记 `WorkshopHelpHint` 直接入口及 `workshop.shell.ui -> ui.popover`；迁移完成后若 authoring 不再直接消费 Popover，则移除其冗余边。不得新增第三方依赖或扩大到 Wiki/Scripts。

### 文案分类与可访问契约

- 收起：不随当前数据或操作变化的用途、格式、范围、兼容性与安全限制说明。触发器紧邻对应标题或字段标签，帮助文案不在关闭状态重复常驻。
- 保留常驻：校验错误、保存/加载/检查状态、警告、当前选择或计算结果、空态、删除/覆盖等确认对话说明，以及完成当前操作所需的拖拽、粘贴、选择或恢复指引。
- 被收起的 `FieldDescription` 不再留下指向未挂载节点的 `aria-describedby`；字段仍与 `FieldLabel`、当前错误和其它确实常驻的说明正确关联。动态 live region、`role="status"`/`role="alert"` 与确认语义不变。

### 迁移范围

- 编辑器：迁移条目分区现有帮助入口；把基本信息的分区用途、三个字段规则与公开封面规则，内容条目的分区用途，图片与样式的分区用途/上传格式与 CSS 限制，README 用途，依赖与冲突的分区用途/搜索规则/版本范围规则，以及版本与提交的分区用途收进共享帮助。条目高级设置的分类摘要、发布分区的生命周期状态、资源拖放指引、空态与所有动态反馈继续常驻；上传区不再重复展示已经收进帮助的格式行。
- 本地配置预览：把页头用途和独立 JSON 导入的文件格式/大小限制收进共享帮助；文件名、尚未选择/已读取状态、更换文件会重置调整的警告、Tavern 连接与应用状态、检查结论、图表操作指引和空态继续常驻。
- 只调整说明的呈现与必要的邻接布局，不改变字段值、Autosave、上传、Registry 搜索、依赖求解、Tavern bridge、路由、API 或响应式业务行为。

### 验证边界

- 共享组件测试覆盖关闭时说明不常驻、触发后说明可见、可访问名称与关闭行为；消费者测试只选编辑器和本地配置各一个代表面，避免逐条复制文案断言。
- 运行 Workshop 相关单测、类型检查、变更文件 lint、模块边界验证与 `git diff --check`；通过浏览器在移动和桌面视口确认标题/标签与帮助按钮对齐、Popover 不溢出视口，动态反馈仍直接可见。

## [S3] Out of Scope

- 不把错误、警告、状态、空态、确认风险或操作指引改成 Tooltip/Popover。
- 不重写 `@daoyuan/ui/popover`，不新增独立 Tooltip 依赖，也不向 Wiki、Scripts 或 `packages/ui` 推广 Workshop 专属帮助原语。
- 不重构编辑器表单、预览数据流或业务组件层级；不改变既有文案含义，只在必要时合并同一帮助入口中的相邻静态说明。
- 不改条目高级设置 disclosure、发布流程、对话框和本地预览图表主体的交互或视觉设计。

## Tasks

- [ ] T1: 将 authoring 私有 `HelpHint` 提升为 Workshop 直接入口并迁移现有条目消费者 — acceptance: 条目字段帮助行为与文案不变，消费者只从 `@/modules/shell/ui/WorkshopHelpHint` 引入，旧组件/私有帮助样式被删除，模块边界无 authoring-to-local-preview 或根 barrel 新依赖 (covers: S2 Workshop 级按需帮助原语, S2 文案分类与可访问契约)
- [ ] T2: 收敛编辑器其余静态说明 — acceptance: 基本信息/公开封面、内容条目、图片与样式、README、依赖与冲突、版本与提交中的目标用途/格式/限制说明关闭时不占布局且可由邻接帮助按钮完整读取；上传区不再常驻重复格式行，错误、警告、状态、空态、确认说明与操作指引仍直接可见，字段不存在悬空 `aria-describedby` (covers: S2 文案分类与可访问契约, S2 迁移范围; depends: T1)
- [ ] T3: 收敛本地配置预览静态说明 — acceptance: 页头用途与独立 JSON 文件要求通过共享帮助按需展示；文件会话状态、重置警告、检查/Tavern 反馈、图表指引和空态保持常驻，local-preview 不依赖 authoring (covers: S2 文案分类与可访问契约, S2 迁移范围; depends: T1)
- [ ] T4: 增加代表性回归测试并完成静态、单元与浏览器验证 — acceptance: 共享帮助、编辑器代表面与本地配置代表面测试通过，Workshop typecheck/lint、模块边界和 diff 检查通过，移动/桌面视口下帮助可操作且无布局或反馈可见性回归 (covers: S2 验证边界; depends: T2, T3)
