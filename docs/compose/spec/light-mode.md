---
feature: light-mode
status: delivered
updated: 2026-08-06
branch: dev-cf
commits: 47f164f3d..28a87f662
---

# Light Mode

## Report

**What was built** — Wiki 与 Workshop 获得完整的亮色主题能力,暗色保持默认且渲染逐像素不变。基础设施为 `packages/ui/src/components/theme.tsx`(next-themes,`data-theme` 属性、默认暗色、无 JS 即暗色)与两 app 根 layout 的 Provider 接线,切换入口覆盖 wiki/workshop 桌面头部与移动端菜单。设计令牌在两个 app 各建 `:root[data-theme='light']` 亮色块(绢纸·墨金:暖纸面、墨字、加深古金、暖调阴影),阴影统一经 `--shadow-color` 颜色锚点加 `color-mix` 表达;修复了 workshop 缺失 `--shadow-color` 导致 overlay 浮层全主题丢失阴影的缺陷。

剩余硬编码深色面全部迁移:changelog 时间线、域迁移横幅、gallery 加载卡与 pinned 筛选面板、搜索/版本控件凹面、lore 目录微底色与浅字、character-card 徽标、workshop 骨架屏 shimmer 与 registry sheet 阴影,以及低对比金色微底色(含 favorites 收藏按钮)。wiki 的 `dark:` Tailwind 变体从永不匹配的 `.dark` class 对齐到 `[data-theme='dark']`,与 workshop 一致,`@daoyuan/ui` 组件的 `dark:` 覆盖首次在两 app 确定性生效。模块边界注册 `workshop.shell.ui -> ui.theme` 边。

**Verification** — `pnpm --filter @daoyuan/{ui,wiki,workshop} lint` PASS(workshop 在边界注册后通过);`pnpm --filter @daoyuan/verification test` PASS 69 tests;postcss 解析全部 45 个变更 CSS 文件 PASS;`pnpm --filter @daoyuan/wiki build:cloudflare` 与 workshop 同命令 PASS;ui/workshop/wiki typecheck PASS。

**Journey log** — 1) 检查阶段发现 workshop `--shadow-color` 未定义而 `workshop-overlay.css` 已引用,`var()` 失效使浮层阴影全主题丢失——补令牌即恢复,这是本轮最有价值的既存缺陷修复。2) wiki `dark:` 变体原绑定 `.dark` class,`@source` 已含 `packages/ui/src` 所以 `dark:` 类被编译但从不匹配——对齐 `[data-theme='dark']` 后两 app 渲染口径统一,但会首次改变 wiki 暗色表单控件外观,属预期内行为变化。3) Radix Sheet 是 portal,元素作用域变量必须定义在 sheet 自身而非触发按钮的容器上;第二轮 review 抓住了 `.c-filter-sheet__footer`/`.c-image-version-control` 的变量越界,这是 CSS 变量重构最容易引入的失效模式。4) S2.5「暗色逐像素不变」纪律要求硬编码字面量优先存为变量默认值、亮色再覆写,而不是用相近令牌近似(如 `--panel` ≈ 字面量但非相等);reviewer 通过对比 tokens.css 精确值发现两处漂移并修正。5) `@daoyuan/ui/theme` 新导出必须在模块边界 allowlist 注册边(`workshop.shell.ui -> ui.theme`),否则 workshop lint 失败。

## [S1] Problem

Wiki 与 Workshop 目前只有暗色外观,且大量样式依赖硬编码深色(如 `rgba(13, 16, 12, 0.95)`)、浅色文字(如 `#d9cfb7`)与黑色阴影。没有主题切换能力;若引入亮色,这些硬编码会让面板变黑块、文字对比度失效、阴影突兀。

## [S2] Design

### S2.1 主题模型

- 采用 `next-themes`:`<html data-theme="dark|light">`,默认 `dark`(无 JS 时渲染暗色,与历史行为完全一致),`enableSystem=false`,存储键 `daoyuan-theme`,关闭切换过渡动画。
- `packages/ui/src/components/theme.tsx` 导出 `ThemeProvider`、`ThemeToggle`(图标由 CSS 按 `data-theme` 切换,不依赖客户端挂载)、`useThemeMode`(SSR/挂载前一律回退 `dark`)。两个 app 的根 layout 用 `ThemeProvider` 包裹并加 `suppressHydrationWarning`。
- 切换入口:wiki 桌面端 `WikiRouteHeader` 的 `ThemeToggle`;wiki 移动端 `WikiMobileShell` 菜单 footer 的 toggle 行;workshop 桌面端 `WorkshopHeader` 的 `ThemeToggle`;workshop 移动 sheet 内的切换行。

### S2.2 Tailwind `dark:` 变体

- 两个 app 都把 `dark:` 变体重绑定为 `@custom-variant dark (&:is([data-theme='dark'] *))`,使 `@daoyuan/ui` 组件内的 `dark:` 工具类随站点主题确定性生效(默认暗色下生效,亮色下不生效),与 OS 媒体查询无关。
- wiki `apps/wiki/src/shared/styles/tailwind.css` 当前仍绑定 `.dark` class(永不匹配,`dark:` 类被编译但不生效)——对齐到 `[data-theme='dark']` 后,暗色模式下 @daoyuan/ui 表单控件首次应用其 `dark:bg-input/30` 等既有覆盖,两 app 对同一共享组件渲染口径一致。

### S2.3 设计令牌

- `packages/ui/src/styles/tokens.css` 与 workshop `apps/workshop/src/app/globals.css` 各定义暗色基础块 + `:root[data-theme='light']` 亮色块(「绢纸·墨金」:暖纸面 `--bg: #f4f1e8`、墨字 `--text: #2c2a1e`、加深古金 `--gold: #8a6d2f`,含 `color-scheme: light`)。
- 阴影统一通过颜色锚点 `--shadow-color`(暗色 `#000000`,亮色暖棕 `#40351a`)加 `color-mix(in srgb, var(--shadow-color) N%, transparent)` 表达,不再出现硬编码黑色阴影。
- **缺陷修复**:workshop `globals.css` 当前未定义 `--shadow-color`,而本次已改的 `workshop-overlay.css` 已引用它——`var()` 未定义使整条声明无效,workshop 浮层(overlay/sheet)在全部主题下丢失阴影。必须在 workshop 暗色根与亮色块中补上该令牌。
- 组件级配色沿用既有模式:默认样式引用 `var(--*)` 或组件内 `--c-*` 变量,文件末尾以 `[data-theme='light'] .c-*` 覆写变量/样式,不新增全局魔法。
- 暗色逐像素不变纪律:被迁移的字面量若与既有令牌不完全相等(如 `rgba(9,12,8,…)` 与 `--panel-soft`),保留字面量作为组件变量的默认值,亮色块再覆写;不得用近似令牌替代。变量必须定义在使用点的祖先元素上——Radix Sheet 等 portal 内容要在 sheet 自身定义变量,不能挂在触发容器。

### S2.4 剩余硬编码迁移(亮色下失效的深色面与低对比元素)

逐文件把硬编码深色表面、浅色文字、黑色阴影、金色微底色 token 化并补亮色覆写:

| 文件 | 现状 | 处理 |
|---|---|---|
| wiki `changelog/ui/changelog.css` | timeline 节点 `rgba(13,16,12,0.95)`、back-btn `rgba(13,16,12,0.4)`、hover `#fff` | 节点/按钮底色走 `--bg` 派生 + `color-mix` 金线,`changelog-*` 变量保留暗色字面量,亮色覆写 |
| wiki `preferences/ui/migration.css` | 固定迁移横幅 `rgba(18,22,15,0.97)` + 浅色文字 `#d9e5d7`/`rgba(242,234,216,0.88)` | 横幅走 `--panel-soft`(与字面量相等)+ `migration-*` 文本变量,亮色覆写 |
| wiki `gallery/ui/loading.css` | 加载卡 `rgba(13,16,12,0.86)` + 金色渐变 | 走 `--bg`/`--panel` 派生 + `color-mix` 金色,自动翻转 |
| wiki `gallery/ui/responsive.css` | pinned 筛选面板 `rgba(23,26,20,0.94)` | 走 `--panel` 系,自动翻转 |
| wiki `gallery/ui/gallery.css` | utility-link 深色底、搜索/版本控件凹面 `rgba(9,12,8,…)` | `--utility-link-*` 与 `--filter-panel-*-bg`/`--filter-sheet-*-bg` 变量保留字面量,亮色覆写;sheet portal 变量定义在 `.c-filter-sheet` |
| wiki `app/composition/wiki-mobile-shell.css` | 活动 tab 文字 `#1d1608` | 与 `mobile-shell.css` 相同:走 `--mobile-tabbar-active-text` 变量,亮色覆写 |
| wiki `lore/ui/lore.css`、`lore-directory.css` | 金色微底色 `rgba(200,164,90,0.025)`、浅字 `#d6ccb8` | 微底色改 `color-mix`,文字走 `--lore-entry-link-text` 变量,亮色覆写 |
| wiki `gallery/ui/character-card.css` | 浅字 `#d9cfb7`(图片卡叠加) | 徽标文字变量,亮色覆写为 `--text-muted` |
| wiki `app/composition/catalog-route-loading.css` | 微金线/微底色 | 与 lore 同样处理 |
| wiki `preferences/ui/favorites.css` | 星标 `#efe7d4`、书签深底 `#10130d` | `favorite-*` 变量 + 亮色块(纸色书签、墨色星标、`--shadow-color` 投影) |
| workshop `shell/ui/primitives.css` | 骨架 shimmer 高光 `rgba(242,234,216,0.11)`、destructive hover `rgba(208,107,97,0.2)` | shimmer 高光走 `color-mix(in srgb, var(--text) N%, transparent)`;destructive hover 走 `--error` 混色 |
| workshop `registry/ui/registry.css` | 隔行微底色、`rgb(0 0 0 / 50%)` 阴影 | 改 `color-mix`(依赖 T1) |

### S2.5 行为边界

- 暗色(默认)渲染逐像素不变,除两处有意变化:S2.2 的 wiki `dark:` 覆盖生效、S2.3 的 workshop 阴影恢复。
- 亮色只在 `[data-theme='light']` 生效;嵌入 iframe 的 widget(如 applause embed)各自独立,不继承宿主主题。
- 服务端 OG 图渲染(`og-render.tsx`)保持 Discord 风格深色,不属于主题范围。

## [S3] Out of Scope

- 跟随系统主题(`enableSystem`)与主题持久化跨域同步。
- 现有 `--shadow` 整组令牌的收敛(阴影仍以字面量 + `--shadow-color` 混色表达)。
- 既有 28 个 ahead commit 与其它无关积压。
- 嵌入式 widget 内部主题化(applause/embed close-surface 已自带双套样式)。

## Tasks

- [x] T1: workshop `globals.css` 补充 `--shadow-color`(暗色根 `#000000` + 亮色块 `#40351a`) — acceptance: `workshop-overlay.css` 的 `color-mix(... var(--shadow-color) ...)` 恢复有效,浮层阴影在两种主题下渲染 (covers: S2.3)
- [x] T2: wiki `changelog.css` 深色面/浅字 token 化并补亮色覆写 — acceptance: 文件内无失效深色 `rgba(13,16,12,…)` 面,亮色块存在 (covers: S2.4)
- [x] T3: wiki `migration.css` 迁移横幅 token 化并补亮色覆写 — acceptance: 横幅背景/状态色随令牌翻转,亮色下可读 (covers: S2.4)
- [x] T4: wiki `gallery/loading.css` 与 `gallery/responsive.css` pinned 面板 token 化并补亮色覆写 — acceptance: 加载卡与 pinned 面板亮色下为纸面背景 (covers: S2.4)
- [x] T5: wiki `gallery.css` 深色混合底座与 `wiki-mobile-shell.css` 活动 tab 文字改变量 + 亮色覆写 — acceptance: 两处不再引用失效深色字面量 (covers: S2.4)
- [x] T6: wiki 低对比打磨:`lore.css`、`lore-directory.css`、`character-card.css`、`catalog-route-loading.css`、`favorites.css` 微底色/浅字 token 化 — acceptance: 五文件亮色下对比度达标,无 0.02~0.04 透明微底残留 (covers: S2.4)
- [x] T7: workshop `primitives.css` shimmer/`--error` 混色与 `registry.css` 阴影改 `--shadow-color` — acceptance: workshop 亮色下骨架高光可见,registry sheet 阴影随主题 (covers: S2.3, S2.4; depends: T1)
- [x] T8: wiki `tailwind.css` 的 `dark:` 变体对齐为 `&:is([data-theme='dark'] *)` — acceptance: 与 workshop 一致,`dark:` 类在 wiki 暗色模式生效 (covers: S2.2)
