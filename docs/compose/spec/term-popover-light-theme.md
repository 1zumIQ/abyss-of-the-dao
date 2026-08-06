---
feature: term-popover-light-theme
status: in-progress
updated: 2026-08-06
branch: dev-cf
commits: 60c5986f3..<head-sha> # filled at delivery
---

# Term Popover Light Theme

## Report

## [S1] Problem

术语词条 popover(宿主页面内 shadow DOM chrome,`dao-term-popover`)的全部配色硬编码为暗色(如 `--dao-popover-bg: rgba(18,20,15,0.98)`)。宿主页面处于亮色主题时弹层是黑色块,文字与点缀完全错位。

当前主题判断(`resolveHostTheme`)只读 `<html data-theme>` 与 `prefers-color-scheme`,二者都是"声明"信号:实测 SillyTavern 在 `style.css` 硬编码 `body { color-scheme: only light }` 且系统偏好可背离实际渲染主题,暗色 tavern 会被误判为亮色。另外每次打开 popover / 预热或打开 embed iframe 都会重新解析一次主题(getComputedStyle + matchMedia),属于可避免的反复判断。

## [S2] Design

### S2.1 主题解析:三层信号 + 每文档缓存观察器

`apps/scripts/src/modules/catalog/embed/host-theme.ts` 重构为两部分:

- `resolveHostTheme(doc)`:纯解析函数,按优先级:
  1. `<html data-theme>` 白名单值(`light`/`dark`,经 `parseEmbedTheme`);
  2. **视觉真实值**:`getComputedStyle(body).backgroundColor`(透明则回退 `documentElement`),WCAG 相对亮度 ≥ 0.5 → `light`,否则 `dark`;
  3. 兜底 `prefers-color-scheme: light`(仅当背景完全透明/不可解析)。
  阈值 0.5 依据:纸白亮度 ≈0.86、深色面板 ≈0.01,中间地带罕见。

- `getHostThemeObserver(doc)`:每 `Document` 单例(WeakMap 缓存),懒解析一次,此后:
  - `getTheme()` 读缓存,不再触发计算;
  - `MutationObserver` 监听 `documentElement` 的 `style` / `data-theme` 属性变化(SillyTavern 经内联样式写 `--SmartTheme*` 变量即命中)+ `prefers-color-scheme` 媒体查询变化;每次突变批只重算一次,值变化才通知订阅者;
  - `subscribe(listener)` 返回退订函数;观察器随页面存活,不显式销毁。

### S2.2 Popover 亮色适配:变量化 + 单一覆盖块

`packages/catalog/src/terms/popover/term-popover-element.ts` 样式重构(组件自身 shadow DOM,不能引用宿主或 wiki 令牌,亮色值按 wiki light 令牌镜像硬编码):

- 把散落在规则里的暗色字面量提升为 `:host` 级 `--dao-popover-*` 变量默认值:卡片阴影 `--dao-popover-shadow`、按钮描边/悬停描边 `--dao-popover-action-border(-hover)`、焦点环 `--dao-popover-focus-ring`,以及 kind/related 各变体的底色、描边、分隔线(character/lore 两组)。
- 新增**唯一** `:host([data-theme='light']) { … }` 块,以同一组变量覆盖亮色值:纸白面板(`#fcfbf7`)、墨字(`#2b2a26`)、次要文字(`#6c6960`)、古金(`#9c7b2c`/悬停 `#7f631f`)、玉绿(`#4c7a5e`/悬停 `#3a6350`)、中性发丝线(`rgba(82,79,68,…)`)、柔化阴影。
- 无 `data-theme` 属性时维持现有暗色默认(逐像素不变)。

### S2.3 属性注入与性能契约

- terms widget runtime:`install` 时 `getHostThemeObserver().subscribe(applyHostTheme)` 并立即应用一次;`applyHostTheme(theme)` 给所有已挂载 `dao-term-popover` 设 `data-theme`;`openTermPopover` 挂载后同步设置新 popover 的 `data-theme`。
- `resolveTrustedPopoverEmbed` 的 iframe URL 主题改为读缓存 `getTheme()`(预热与打开不再各自解析)。
- applause widget:iframe src 构建改读缓存 `getTheme()`。
- 性能契约:打开 popover、预热/打开 iframe 均不触发主题计算;解析只发生在首次访问与真实主题突变时。

## [S3] Out of Scope

- `dao-modal-frame` 自身 chrome(加载态 / fallback 面)的亮色适配。
- 其他宿主表面(applause 按钮、term 高亮标记等)。
- 依赖 SillyTavern 私有 API(`getContext().powerUserSettings.theme` 主题名解析)。
- 亮色值从 wiki 令牌动态注入(保持组件自包含)。

## Tasks

- [ ] T1: 实现三层解析 + `getHostThemeObserver` 缓存观察器 — acceptance: 单测覆盖 attr 优先于背景、深底→dark、浅底→light、透明→matchMedia 兜底、突变后重算并通知订阅者、重复 `getTheme()` 不重算 (covers: S2.1)
- [ ] T2: popover 样式变量化 + `:host([data-theme='light'])` 单一覆盖块 — acceptance: 样式块中除变量默认值外无散落暗色字面量;亮色块只覆写变量;无属性时暗色渲染不变(现有 popover 测试全绿) (covers: S2.2)
- [ ] T3: terms widget 注入 `data-theme`(挂载 + 订阅 live 更新)并切换缓存读取;applause 切换缓存读取 — acceptance: runtime 测试断言挂载 popover 带 `data-theme`;documentElement 突变后已挂载 popover 属性同步更新;applause iframe URL 仍带正确 `?theme=` (covers: S2.3)
