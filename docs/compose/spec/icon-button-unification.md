---
feature: icon-button-unification
status: delivered
updated: 2026-08-07
branch: dev-cf
commits: 19f1ed166..49bc48dc4
---

# Icon Button Unification

## Report

**What was built** — 圆形图标按钮统一为单一基类 `.c-icon-button`,吸收原 action 基座的质感(panel 94% 实底、柔和投影、过渡动画)并补齐完整交互态:**hover** 底加深到 panel-strong + 图标转金(gold-bright)+ 投影微升;**focus-visible** ring;**active** 按压缩放;**disabled** 降透明。关闭/分享/wiki 链接此前 hover 仅 95%→100% 几乎不可见,现在获得与其他按钮一致的反馈。`CharacterActionButton` 及其 SSR 兜底改渲染 `c-icon-button`,`--applause-chrome-bg` 收敛为 `--icon-button-bg`,尺寸修饰收敛为 `c-icon-button--compact`;收藏星标 hover 收敛到统一语言,点赞蓄力环/红图标、分享激活金色态、书签形状保留修饰类不动。

基类放置在 `apps/wiki/src/shared/ui/icon-button.css`,在 globals.css 中紧随 base.css 导入、先于全部模块修饰文件——这是本特性的关键契约:基类必须早于 gallery/applause/favorites/modal 等修饰文件,否则同级选择器平局时基类胜出,书签收藏(44px 无边框透明底)与 compact 尺寸会被静默中和(评审实测发现并修复)。书签/compact/头部 15% 阴影在双主题下经计算样式探针验证恢复。

**Verification** — postcss 解析 globals.css/icon-button.css/modal.css PASS;`pnpm check`(42/42 任务)两次全绿;`pnpm --filter @daoyuan/wiki build:cloudflare` PASS;headless Chrome 计算样式探针(dark/light):modal 头部关闭/分享/收藏三钮背景逐像素一致(panel 94%)、hover 态 panel-strong + gold-bright 生效;gallery 书签收藏 44px/border 0/透明底/无投影/金色恢复;pill 点赞按钮 26px 系 pill 自身尺寸契约。受影响测试(CharacterCard/ApplauseButton/CharacterModalShell,114 tests)全绿。

**Journey log** — 1) 基类与修饰类的级联契约是"源码顺序"而非特异性:统一后基类被放进 modal.css(导入顺序 #26),而它必须赢过的修饰文件(gallery #15/applause #18/favorites #19)全在它前面,导致同级平局全部反转——书签收藏被中和成 34px 圆饼、compact 尺寸失效。评审通过比对编译产物字节位置实锤;修复是把基类移到独立共享文件并提到导入序最前,并在文件头注释钉死该顺序不变量。2) 测试断言只能证明类名渲染正确,证明不了级联结果;书签回归需要计算样式探针(2.75rem/无边框/透明底/无阴影)才能暴露。3) shadcn Button 的 tailwind 类(hover:bg-muted、size-8)全部落在 @layer utilities,无分层 CSS 无条件胜出,无需逐条处理。4) 移动基类还顺带复活了 applause.css 里此前静默失效的 reduced-motion `transition: none` 平局规则。

## [S1] Problem

桌面 modal 头部四个圆形图标按钮(关闭/分享/wiki 链接/收藏)样式不一致:关闭/分享/wiki 链接用 `.c-icon-button`(panel-soft 95% 素底、无投影、hover 仅 95%→100% 几乎不可见),收藏/点赞用另一套基类 `.c-character-action-button`(panel 94% 实底 + 柔和投影 + 明显 hover)。两套基类并存导致同屏按钮质感割裂,且 chrome 三钮缺少可感知的 hover 反馈。

## [S2] Design

### S2.1 统一基类 `.c-icon-button`

基类位于 `apps/wiki/src/shared/ui/icon-button.css`,为唯一圆形图标按钮基类,吸收 action 基座的质感:

- `--icon-button-bg: color-mix(in srgb, var(--panel) 94%, transparent)`(由 panel-soft 95% 升级);
- 新增 `box-shadow: 0 0.125rem 0.5rem color-mix(in srgb, var(--shadow-color) 22%, transparent)`;
- 新增 `transition`(color/border-color/background/box-shadow 150ms + transform 120ms)、`font: inherit; line-height: 1; cursor: pointer`、`flex: 0 0 auto`(尺寸上 min-width/min-height 约束);
- 完整交互态:**hover** 底 → `var(--panel-strong)` + `color: var(--gold-bright)` + 阴影升至 `0 0.25rem 0.75rem … 30%`;**focus-visible** `outline: 0.125rem solid var(--ring)`;**active** `transform: scale(0.96)`;**disabled** `opacity: 0.48; cursor: not-allowed`。
- **导入顺序契约(关键)**:icon-button.css 在 globals.css 中紧随 base.css 导入、先于所有模块修饰文件(gallery/applause/favorites/modal 等)。基类规则与修饰规则同为无分层、同级选择器按源码顺序决胜;基类在前保证修饰类(书签/compact/control-btn/星标等)赢平局。若移动导入顺序必须保持此不变量。
- `.c-icon-button svg` 保留尺寸变量,补 `flex: 0 0 auto`。
- 既有修饰与尺寸覆写契约不变:`--icon-button-size/--icon-button-icon-size` 变量、`.c-icon-button.c-character-modal__control-btn`、`.c-icon-button.c-page-header__action-menu-trigger`(gallery.css)。

### S2.2 类名迁移:action 基座并入

- `CharacterActionButton.tsx` 与 applause SSR 兜底 `ui-dependencies.tsx` 渲染类从 `c-character-action-button [--standard|--compact]` 改为 `c-icon-button [c-icon-button--compact]`(`--standard` 即默认,删除)。
- `applause.css` 全部 `.c-character-action-button*` 选择器改名 `.c-icon-button*`;原基类规则(body 样式、hover/active/disabled/focus)删除,由 S2.1 基类承担;`--standard`/`--compact` 尺寸修饰收敛为 `.c-icon-button--compact { --icon-button-size: 1.875rem; --icon-button-icon-size: 0.9375rem; }`。
- `--applause-chrome-bg`/`--applause-chrome-bg-hover` 变量统一改由 `--icon-button-bg` 承担:applause.css 的 hover 规则引用、`.c-character-card__applause-pill` 覆写、character-detail.css 的 hero 覆写(`background: color-mix(panel 85%)` → `--icon-button-bg: color-mix(in srgb, var(--panel) 85%, transparent)`),使 hero 点赞按钮也获得统一 hover。

### S2.3 特殊形态修饰保留

- 点赞 `.c-applause-button`:蓄力环 `::after`、红色图标显式色(不受基类 hover 的 `color` 影响,svg 自带 color)、hold 状态全部保留。
- 收藏 `.c-favorite-button--star`:星标 `is-active` 金色填充保留;删除 star 变体冗余的 `:hover` border-color/color 规则(基类 hover 已给 bg+金图标,语义一致)。
- 收藏 `.c-favorite-button--bookmark`:结构(书签形状/inset 金线/drop-shadow、44px 尺寸、透明底、无边框)由 favorites.css(导入于基类之后)赢平局,保留原样。
- 分享 `.is-share-fragment-active`:金色填充态与自身 hover 保留,以特异性与源码顺序(modal.css 晚于基类)覆盖基类 hover 的 bg/color,无冲突。
- wiki 链接 `.c-embed-modal__wiki-link svg` 金色图标保留;其专属 `:focus-visible` 规则删除(基类已提供)。
- 尺寸覆写保留:hero 点赞 `--icon-button-size: 2.25rem`、pill 的 `--icon-button-size/--icon-button-icon-size`(26px 按钮为 pill 自身契约)。

### S2.4 行为边界

- 关闭/分享/wiki 链接:底从 panel-soft 95% → panel 94% + 新增投影;hover 从近不可见变为 底加深+金图标+投影升。视觉升级,无结构性变化。
- 收藏/点赞:外观不变(基类取值即原 action 质感);图标默认尺寸由 1.125rem → 1.25rem(10% 内微调,统一契约),compact/pill/hero 覆写不受影响。
- 双主题:新值全部来自既有令牌(panel/panel-strong/shadow-color/gold-bright/ring),无需亮色覆写。
- 其余既有 `.c-icon-button` 使用者(gallery action-menu-trigger、share dialog 关闭、SharedFragmentHighlight、standalone share trigger、modal loading/lore 返回关闭)自动获得新基类与 hover,无需改动。

## [S3] Out of Scope

- `packages/ui` 的 `.c-theme-toggle`(跨 app 共享组件,仅引用 `--icon-button-*` 变量,不并入)。
- 书签收藏变体的结构视觉、点赞蓄力环/红图标语义、分享激活金色态。
- 既有 `--icon-button-*` 变量契约与 `c-icon-button--compact` 之外的新尺寸体系。

## Tasks

- [x] T1: `shared/ui/icon-button.css` 统一基类(panel 94% 底、投影、transition、hover/active/disabled/focus 完整态)+ globals.css 导入序(紧随 base.css) — acceptance: 基类含全部交互态且先于全部修饰文件导入;postcss 解析通过;双主题下 hover 计算样式为 panel-strong 底 + gold-bright 图标 (covers: S2.1)
- [x] T2: 类名迁移(`CharacterActionButton.tsx` + `ui-dependencies.tsx` 渲染 `c-icon-button`;applause.css 选择器改名、收敛 `--standard/--compact`、`--applause-chrome-bg` → `--icon-button-bg`) — acceptance: 仓库内 `c-character-action-button` 零残留;gallery 卡片收藏/点赞按钮渲染 `c-icon-button c-icon-button--compact` (covers: S2.2)
- [x] T3: 修饰收敛(favorites.css star hover 冗余规则删除、hero 点赞改 `--icon-button-bg` 覆写、wiki-link 专属 focus 规则删除) — acceptance: 收藏 hover 与基类一致;hero 点赞 hover 生效;postcss 解析通过 (covers: S2.3)
- [x] T4: 测试断言更新(CharacterCard.test / CharacterModalShell.test / ApplauseButton.test 中 `c-character-action-button*` → `c-icon-button*`) — acceptance: 相关测试套件全绿 (covers: S2.2)
- [x] T5: 全量验证 — acceptance: `pnpm check` 全绿;wiki `build:cloudflare` PASS;headless 探针断言 modal 头部四钮与 hero 点赞在 dark/light 双主题下基类一致、hover 态(panel-strong 底 + gold-bright 图标 + 投影)生效;书签收藏(44px/无边框/透明底/无阴影)与 compact 尺寸契约恢复 (covers: S2.4; depends: T1-T4)
