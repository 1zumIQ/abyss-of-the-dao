---
feature: unified-select-controls
status: delivered
updated: 2026-08-25
branch: dev-cf
commits: a65fa65d7..92bc398f8
---

# Unified Select Controls

## Report

下拉控件现在由 `packages/ui` 的一个私有闭合态视觉契约统一尺寸、圆角、边框、语义颜色、focus-visible、invalid 与暗色状态，现有 `SelectTrigger` 和 `NativeSelect` 共同消费该契约。公开 API 没有增加；Radix Select 继续负责需要自绘 listbox、键盘/焦点、碰撞定位与 Portal 的场景，NativeSelect 继续负责无 JavaScript GET 表单、移动系统 picker、长列表和透明 Pin 等真实原生语义。

Workshop「插入位置」改为分组的、起始边对齐且绑定 trigger 宽度的 popper，菜单从 trigger 外侧展开；SelectItem 抵御 Workshop 全局 focus outline 泄漏，同时保留内部 accent 高亮。共享 Select Portal 使用有 fallback 且高于 Dialog 的语义层级。Workshop 的统一圆角和移动触控政策覆盖两种下拉，普通控件在移动端获得一致触控高度，显式 `sm` 仍保持紧凑。Wiki 人物版本选择显式固定 `item-aligned`，画廊既有 popper 合同不变。

独立审查首先发现 NativeSelect `sm` 未排除移动放大、私有视觉常量被误暴露为公共包入口两项偏差；两项均已修复并复核关闭。最终审查范围为 `a65fa65d7..92bc398f8`，无剩余高/中严重度问题。

### Verification

- `pnpm --filter @daoyuan/ui typecheck` — 通过。
- `pnpm --filter @daoyuan/ui lint` — 通过。
- Workshop 聚焦 Vitest：`EntryFields.test.tsx` 与 `EditorSectionSelect.test.tsx` — 2 个文件、18/18 通过。
- Wiki 聚焦 Vitest：`FilterPanel.test.tsx`、`gallery-application.test.tsx`、`CharacterDetailContent.test.tsx`、`CharacterModalShell.test.tsx` — 4 个文件、132/132 通过。
- `pnpm validate:module-boundaries` — 3460 个 production sources 通过；共享视觉常量只登记为 UI 私有 area，且仅有两条显式内部依赖边。
- `pnpm check` — 47/47 任务通过；最终非缓存 Workshop 结果为 514 个测试文件、3972/3972 测试，workflow 8/8，Cloudflare workers 18/18。
- `pnpm build:cloudflare` — 5/5 构建任务通过。
- `pnpm build:vercel` — 5/5 构建任务通过。第一次与 Cloudflare 并行运行时因 Next build 互斥锁退出；Cloudflare 结束后串行重跑通过，未作为产品失败处理。
- 两次实现提交的 pre-commit 门禁均通过；最终修正提交为 41/41 任务通过。
- `git diff --check a65fa65d7..92bc398f8` — 通过。
- 真实 Chromium、390×844、实际共享组件与 Workshop CSS：插入位置 trigger/listbox 左边界和 352px 宽度一致，菜单在 trigger 下方 4px 展开，viewport 横向溢出为 0，选中项可见且无粗 outline；深浅主题均通过；Escape 关闭后焦点返回 combobox。Dialog 探针中 overlay/content/menu 层级分别为 80/81/90，第一次 Escape 仅关闭 Select，第二次关闭 Dialog。
- 移动尺寸探针：普通 NativeSelect 为 44px 且 `min-block-size: 44px`，`size="sm"` 为 28px 且未被移动规则放大。

本地 Cloudflare 开发入口的固定 inspector 端口被另一个受保护 worktree 占用；当前 worktree 的 Next 开发入口又缺少有效 Registry/auth 运行配置，因此没有把错误页冒充真实业务页验收。浏览器几何使用临时 Vite harness 加载实际共享组件与 Workshop 全局 CSS 完成；harness、服务、浏览器标签和视口覆盖均已清理。真实业务数据、周边滚动容器组合仍是发布前视觉验收边界。

### Journey log

1. 全量审计确认“统一”应是一个视觉与选择标准、两种明确语义实现；强制把无 JavaScript 表单、系统 picker 和 Pin 覆层迁成 Radix 会制造行为回归。
2. 截图中的粗金框来自 Workshop 未分层的全局 `:focus-visible` 覆盖 Tailwind layer 内的 option outline reset；修复归入共享 SelectItem 焦点所有权。
3. `z-modal` 源自 Wiki 已定义变量的历史假设，迁入 Workshop 后没有 fallback 且低于共享 Dialog；由共享 token 建立 Select 专属语义层级。
4. 尝试移除 NativeSelect 的 `use client` 后，模块边界验证证明 UI client public entry 必须声明该边界，因此恢复现有正确分类，没有以本次视觉重构改变运行时合同。
5. 独立审查促使 `sm` 移动合同覆盖两种实现，并把共享 class 从公共导出收回为显式私有 area，避免为内部复用新增长期 API 负担。

## [S1] Problem

DaoYuan 已经在 `packages/ui` 提供 Radix `Select` 与 HTML `NativeSelect`，但两者的闭合态视觉契约以两串近似 class 独立维护，Workshop 还有两个有特殊语义的原生 `<select>`。这让“存在多种行为实现”被误解为“没有统一组件”，也增加了尺寸、圆角、焦点、禁用与错误状态继续漂移的风险。

截图中的 Workshop「插入位置」使用共享 Radix Select，却把移动端全宽 trigger 与默认 `item-aligned` 菜单组合。菜单没有绑定 trigger 宽度并覆盖在仍显示焦点环的 trigger 上；Workshop 全局 `:focus-visible` 还会覆盖 SelectItem 的低优先级 outline reset，给当前 option 套上突兀的粗金框；调用点又直接把 `SelectItem` 放进 `SelectContent`，缺少 `SelectGroup` 提供的组合和内边距。因此菜单出现左右错位、错误的 option 焦点环、内容贴边等明显视觉问题。

共享 Select 还存在两个同源缺口：其 Portal 使用没有 fallback 的 `z-modal`，Workshop 未定义 `--z-modal`，且共享 Dialog 本身位于 `z-modal + 30/+31`，因此菜单在 Workshop 中没有可靠层级、在 Dialog 内会落到遮罩和内容下方；Workshop 的移动触控规则只覆盖 `NativeSelect`，现有 Radix trigger 仍保持紧凑桌面高度。

## [S2] Design

### 单一视觉契约，两种明确行为

- `packages/ui` 继续是下拉控件的唯一通用所有者。抽取一个内部共享的闭合态视觉契约，由 `SelectTrigger` 与 `NativeSelect` 同时消费，统一高度变体、圆角、边框、语义颜色、字体、focus-visible、invalid、disabled 与暗色状态；各实现只保留自身必需的布局、图标、原生 appearance、selection 和 value slot 规则。
- Radix `Select` 是需要一致自绘菜单、键盘与焦点管理、碰撞定位和选中标记的 JavaScript 复合控件；`NativeSelect` 是需要无 JavaScript HTML 表单、移动系统 picker、长列表或特殊透明覆层时的明确原生出口。统一的是产品视觉和选择标准，不把不同语义强行伪装成单一 DOM 实现。
- `NativeSelect` 不增加 hook、状态或浏览器 I/O；它继续遵循 `packages/ui` 现有的 client public entry 分类。Server Component 中的 GET 筛选仍输出真实原生表单，并保持无 JavaScript 可操作与提交语义。
- 不新增数据驱动 Select wrapper、迁移别名或兼容层；现有组合式 API 继续是唯一公开接口。

### Radix 菜单、分组与定位

- 共享 Select 保留 `item-aligned` 默认值，避免改变 Wiki 人物详情的紧凑版本 pill；刻意依赖该模式的调用点显式声明 `position="item-aligned"`，使其产品合同不再依赖隐式默认。
- 普通表单型下拉显式使用 `position="popper"` 与起始边对齐；需要全宽菜单的调用点把菜单宽度绑定到 Radix trigger width。菜单从 trigger 外侧展开，不再覆盖触发器及其 focus ring。
- 所有 `SelectItem` 必须位于 `SelectGroup` 内。Workshop「插入位置」补齐分组并保持现有八个值、受控 Draft 更新、disabled 与可访问 label 合同不变。
- SelectItem 明确拥有复合 listbox 内部的 focus-visible outline reset，并继续以 accent 背景和文字表示当前键盘焦点；应用级全局焦点规则不得给 option 叠加第二个粗 outline。Select trigger 仍保留完整 focus-visible ring。
- `packages/ui` 建立 Select Portal 的语义弹层层级，使用 `--z-modal` fallback 并高于共享 Dialog content。应用调用方不得再用局部 z-index 修补共享菜单。

### Workshop 几何与保留的原生出口

- Workshop 现有 primitive 圆角与移动触控政策同时覆盖 `[data-slot="select-trigger"]` 和 `[data-slot="native-select"]`。普通 Radix trigger 在小于 `40rem` 时获得与其它表单控件一致的最小触控高度；显式 `sm` 紧凑变体继续由调用方产品语义控制，不被常规移动规则强制放大。
- 公开目录和 Admin GET 筛选保留原生表单，以维持服务端渲染及无 JavaScript 提交；移动编辑分区、长/动态编辑列表继续使用 NativeSelect；Package Pin 的透明原生 select 继续由专用图标控件所有。这些是已审计的行为边界，不是未整合的重复实现。
- 不改变 URL、query、FormData、Draft 值、导航保存保护、Pin 意图或任何领域状态机。

### 验证边界

- 单元测试继续通过角色、名称、option 选择和最终领域状态验证公开行为，不断言 Tailwind class、`data-position`、z-index 数值、CSS 变量或 Portal 私有 DOM。
- 共享 UI 运行 typecheck/lint；Wiki 与 Workshop 运行现有 Select/NativeSelect 代表性测试，证明紧凑 item-aligned、普通 popper、disabled option、表单 name、Draft 更新和异步导航未回归。
- 真实浏览器在 Workshop 移动宽度打开「插入位置」，验证菜单从 trigger 外侧展开、起始边和宽度匹配、位于 viewport 内、选中项可见、无横向溢出，键盘关闭后焦点返回 trigger；同时检查深浅主题。若本地数据或权限阻止进入该真实页面，使用已有可达 fixture 或明确报告未完成的视觉边界，不以 jsdom 代替几何证明。

## [S3] Out of Scope

- 不把全部 NativeSelect 迁成 Radix，不改变无 JavaScript GET 表单、移动系统 picker、长列表或 Pin 覆层的行为。
- 不重做 Dialog、Sheet、Popover 的完整 overlay stack，也不修改 Wiki 人物版本 pill 或画廊版本选择器的产品外观。
- 不新增依赖，不修改路由、数据/API 契约、数据库或远端状态，不部署、不发布。
- 不为 `packages/ui` 新建一整套测试基础设施；几何和层级由代表性真实浏览器路径验证。

## Tasks

- [x] T1: 收敛共享 Select/NativeSelect 闭合态视觉与原生表单边界 — acceptance: 两种组件消费同一组通用尺寸和状态样式，NativeSelect 继续输出真实原生表单并遵循既有 client public entry 分类，公开 API 保持不变 (covers: S2 单一视觉契约，两种明确行为)
- [x] T2: 修复共享 Select Portal 层级与 Workshop 移动触控政策 — acceptance: Workshop Select 菜单拥有有效且高于共享 Dialog content 的语义层级，普通移动 trigger 与 NativeSelect 遵循相同最小触控政策，显式紧凑变体不被放大 (covers: S2 Radix 菜单、分组与定位; S2 Workshop 几何与保留的原生出口; depends: T1)
- [x] T3: 修复并固化现有 Radix Select 调用点 — acceptance: Workshop「插入位置」使用分组、从 trigger 外侧按起始边等宽展开、option 仅用内部 accent 高亮而不出现全局粗 outline，并保持八项 Draft 行为；Wiki 人物版本选择显式保留 item-aligned，画廊现有 popper 合同不变 (covers: S2 Radix 菜单、分组与定位; depends: T1)
- [x] T4: 完成聚焦静态、行为与真实浏览器验证 — acceptance: UI/Workshop/Wiki 聚焦检查通过；浏览器证明 Workshop 菜单几何、viewport、焦点和深浅主题合同，或明确记录不可进入真实数据路径的剩余边界 (covers: S2 验证边界; depends: T2, T3)
