---
feature: term-widget-surface-theme-completion
status: delivered
updated: 2026-08-06
branch: dev-cf
commits: 6f7fc530b..40f2fc1f7
---

# Term Widget Surface Theme Completion

## Report

**What was built** — `daoyuan-term-widget` 的两个亮色主题缺陷已修复。popover 打开闪烁:主题现在作为 `TermPopoverConfig.theme` 的一部分在挂载时经 `configure()` 写入 `data-theme`、先于首帧渲染,`openTermPopover` 删除挂载后的 setAttribute —— 挂载流程中 append 与 configure 在同一同步任务内完成,浏览器不存在"先暗后亮"的中间帧。`dao-modal-frame` 的宿主侧 chrome(loading 卡片、spinner、loading 文案、fallback 标题/正文、两种关闭按钮、focus 环)从散落暗色字面量重构为 `:host` 级 `--dao-frame-*` 变量(暗色默认逐字节不变,reviewer 以自动展开比对确认),并新增唯一 `:host([data-theme='light'])` 覆盖块,镜像 popover 亮色调色板;`applyHostThemeToWidgetSurfaces` 订阅同时同步 popover 与 frame,两个 frame 创建点(warm 与直接打开)经 `createThemedModalFrame` 注入主题,loading/fallback 首帧即为正确配色。

配套:模块边界注册 `catalog.terms.popover -> catalog.modal.embed.protocol`(element 引入 `EmbedTheme` 类型);新增 4 个契约测试(element/host 挂载主题、frame 主题 + live 同步、loading 样式变量化断言),frame 样式断言从规则字面量迁移到 `:host` 变量默认值。

**Verification** — `@daoyuan/catalog` vitest 26 files/161 tests PASS;catalog lint/typecheck PASS;scripts 全量 vitest 44 files/378 tests PASS;scripts lint/typecheck PASS;`validate:module-boundaries` 3242 sources PASS;独立 reviewer 无 critical,逐值比对暗色默认零漂移,wiki typecheck PASS;commit 时 pre-commit 钩子(check:affected + verify:local)通过。

**Journey log** — 1) 闪烁根因在注入时序:主题属性晚于首帧渲染,而非配色值错误;修复方式是让主题成为配置的一部分(element 自持 `data-theme` 契约),比在 host 侧改注入时机更内聚。2) frame chrome 与 popover 同源同构,直接沿用既有"变量默认 + 单一亮色覆盖块"评审结论,不做第二种形态。3) module-boundaries 规则是字面量导出路径 → 注册 ID 的映射,新增跨模块 import 必须先查 `package-entries.ts` 的 idMap(directory 分组会把 `embed/protocol/*` 折叠为 `catalog.modal.embed.protocol`),而不是猜 ID。4) 测试断言随重构迁移:样式断言从"规则内字面量"改为"`:host` 变量默认值 + 规则引用 var()",防止测试与实现重复漂移。

## [S1] Problem

`daoyuan-term-widget` 的两个亮色主题缺陷:

1. **加载态未适配亮色**:打开 embed 时 `dao-modal-frame` 的宿主侧 chrome(loading 卡片、spinner、关闭按钮、fallback 面)全部硬编码暗色字面量(`rgba(18, 20, 15, 0.96)` 底、`#f2ead8` 文字等),且 frame 元素从不接收 `data-theme`。亮色宿主页面上 loading 卡片是黑色块。上一特性(`term-popover-light-theme`)明确将此项列为 Out of Scope,本次补全。
2. **popover 打开瞬间闪烁**:`openTermPopover` 在 `mountTermPopover()` 返回**之后**才执行 `popover.setAttribute('data-theme', hostThemeObserver.getTheme())`(runtime.ts:1619)。挂载流程中 `configure()` → `render()` 已经用暗色默认变量完成首帧渲染,随后属性翻转才变亮色 —— 每次打开 popover 都会闪一下暗色("窥探天道"按钮首帧黑色)。

根因同源:`data-theme` 注入时机晚于元素首帧渲染;frame 则完全没有主题契约。

## [S2] Design

沿用既有主题契约与样式形态(上一特性的评审结论:亮色只允许 `:host([data-theme='light'])` 单一变量覆盖块,无选择器级重复;暗色默认逐像素不变)。

### S2.1 Popover 主题在挂载时生效(闪烁修复)

`packages/catalog/src/terms/popover/term-popover-element.ts`:

- `TermPopoverConfig` 增加 `theme?: EmbedTheme`(`@daoyuan/catalog/embed/protocol/theme` 联合类型,与既有 `data-theme` 属性取值一致)。
- `configure()` 在 `render()` 之前写入 `data-theme` 属性(仅当传入 theme)。未传时行为不变(暗色默认)。
- 既有的 live 同步路径(`applyHostThemeToPopovers` 订阅)不变。

`apps/scripts/src/modules/catalog/terms/widget/entrypoint/runtime.ts` 的 `openTermPopover`:

- mount 配置中传 `theme: hostThemeObserver.getTheme()`,删除挂载后的 `popover.setAttribute('data-theme', …)` 行。
- 契约:popover 元素首帧即带正确 `data-theme`,不再存在暗色首帧。

### S2.2 Frame chrome 变量化 + 单一亮色覆盖块

`runtime.ts` 中 `DaoModalFrameElement.render()` 样式重构(镜像 popover 的变量化模式):

- 将散落的暗色字面量提升为 `:host` 级 `--dao-frame-*` 变量默认值(取值与原字面量逐像素一致):
  `--dao-frame-bg`、`--dao-frame-border`、`--dao-frame-card-shadow`、`--dao-frame-text`、`--dao-frame-muted`、`--dao-frame-gold`、`--dao-frame-gold-hover`、`--dao-frame-gold-dim`(spinner 轨道)、`--dao-frame-button-bg`、`--dao-frame-button-bg-hover`、`--dao-frame-action-border`、`--dao-frame-action-border-hover`、`--dao-frame-focus-ring`、`--dao-frame-fallback-title-shadow`、`--dao-frame-fallback-text-shadow`、`--dao-frame-fallback-button-bg/-border/-shadow/-text/-text-shadow`。
- loading 卡片、spinner、loading 文案、fallback 标题/正文、两种关闭按钮、focus-visible 环全部改用变量引用。
- 新增**唯一** `:host([data-theme='light'])` 块,以同一组变量覆写亮色值(镜像 popover 亮色调色板:纸白面板、墨字 `#2b2a26`、次要 `#6c6960`、古金 `#9c7b2c`/悬停 `#7f631f`、中性发丝线、柔化阴影;fallback 标题/正文的黑色重阴影换成白色柔光晕;fallback 实心金按钮底色/描边/文字不变,仅阴影柔化)。
- 无 `data-theme` 时维持现有暗色默认(逐像素不变)。

### S2.3 Frame 主题注入 + live 同步

`runtime.ts`:

- `applyHostThemeToPopovers` 改名为 `applyHostThemeToWidgetSurfaces`,选择器扩为 `dao-term-popover, dao-modal-frame`;模块级订阅不变。
- frame 创建即注入主题(两个创建点:`warmEmbedFrameForRecord` 与 `openEmbedFromPopoverRecord` 的新建分支,`frame.setAttribute('data-theme', hostThemeObserver.getTheme())`)。预热路径下 loading 处于 `display:none`,激活时首帧即为正确主题;live 主题突变由订阅同步。

## [S3] Out of Scope

- applause widget 表面、term 高亮标记等其他宿主表面。
- embed iframe 内部内容(已由 `?theme=` 查询参数驱动)。
- 亮色值从 wiki 令牌动态注入(保持组件自包含)。
- `dao-modal-frame` 元素抽离 runtime.ts 独立成模块(其依赖的受信解析/状态机助手数量多,抽离收益小于耦合成本)。

## Tasks

- [x] T1: `TermPopoverConfig.theme` + `configure()` 先写属性再渲染;runtime `openTermPopover` 改走 mount 配置并删除挂载后 setAttribute — acceptance: `mountTermPopover({ theme: 'light' })` 后元素立即带 `data-theme="light"`;runtime 打开 popover 测试断言属性来自配置;既有"挂载 popover 携带主题 + live 同步"测试保持绿色 (covers: S2.1)
- [x] T2: `DaoModalFrameElement` 样式变量化 + `:host([data-theme='light'])` 单块 — acceptance: 样式规则除变量默认值外无暗色字面量;亮色块只覆写变量;既有 frame 样式断言改为断言 `:host` 变量默认值,逐值与原字面量一致 (covers: S2.2)
- [x] T3: 订阅改 `applyHostThemeToWidgetSurfaces`(两 tag);两个 frame 创建点注入 `data-theme` — acceptance: 打开 embed 后 frame 带 `data-theme` 且与宿主主题一致;body 背景突变后已挂载 frame 属性同步更新 (covers: S2.3)
- [x] T4: 全量验证 — acceptance: `@daoyuan/catalog` vitest 与 `scripts` vitest 全绿;两 workspace lint/typecheck 通过;`validate:module-boundaries` 通过 (covers: S1)
