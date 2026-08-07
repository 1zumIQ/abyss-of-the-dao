---
feature: icon-button-unification
status: in-progress
updated: 2026-08-07
branch: dev-cf
commits: <base-sha>..<head-sha> # filled at delivery
---

# Icon Button Unification

## Report

## [S1] Problem

桌面 modal 头部四个圆形图标按钮(关闭/分享/wiki 链接/收藏)样式不一致:关闭/分享/wiki 链接用 `.c-icon-button`(panel-soft 95% 素底、无投影、hover 仅 95%→100% 几乎不可见),收藏/点赞用另一套基类 `.c-character-action-button`(panel 94% 实底 + 柔和投影 + 明显 hover)。两套基类并存导致同屏按钮质感割裂,且 chrome 三钮缺少可感知的 hover 反馈。

## [S2] Design

### S2.1 统一基类 `.c-icon-button`

`apps/wiki/src/modules/catalog/modal/ui/modal.css` 的 `.c-icon-button` 升级为唯一圆形图标按钮基类,吸收 action 基座的质感:

- `--icon-button-bg: color-mix(in srgb, var(--panel) 94%, transparent)`(由 panel-soft 95% 升级);
- 新增 `box-shadow: 0 0.125rem 0.5rem color-mix(in srgb, var(--shadow-color) 22%, transparent)`;
- 新增 `transition`(color/border-color/background/box-shadow 150ms + transform 120ms)、`font: inherit; line-height: 1; cursor: pointer`、`flex: 0 0 auto`(尺寸上 min-width/min-height 约束);
- 完整交互态:**hover** 底 → `var(--panel-strong)` + `color: var(--gold-bright)` + 阴影升至 `0 0.25rem 0.75rem … 30%`;**focus-visible** `outline: 0.125rem solid var(--ring)`;**active** `transform: scale(0.96)`;**disabled** `opacity: 0.48; cursor: not-allowed`。
- `.c-icon-button svg` 保留尺寸变量,补 `flex: 0 0 auto`。
- 既有修饰与尺寸覆写契约不变:`--icon-button-size/--icon-button-icon-size` 变量、`.c-icon-button.c-character-modal__control-btn`、`.c-icon-button.c-page-header__action-menu-trigger`(gallery.css)。

### S2.2 类名迁移:action 基座并入

- `CharacterActionButton.tsx` 与 applause SSR 兜底 `ui-dependencies.tsx` 渲染类从 `c-character-action-button [--standard|--compact]` 改为 `c-icon-button [c-icon-button--compact]`(`--standard` 即默认,删除)。
- `applause.css` 全部 `.c-character-action-button*` 选择器改名 `.c-icon-button*`;原基类规则(body 样式、hover/active/disabled/focus)删除,由 S2.1 基类承担;`--standard`/`--compact` 尺寸修饰收敛为 `.c-icon-button--compact { --icon-button-size: 1.875rem; --icon-button-icon-size: 0.9375rem; }`。
- `--applause-chrome-bg`/`--applause-chrome-bg-hover` 变量统一改由 `--icon-button-bg` 承担:applause.css 的 hover 规则引用、`.c-character-card__applause-pill` 覆写、character-detail.css 的 hero 覆写(`background: color-mix(panel 85%)` → `--icon-button-bg: color-mix(in srgb, var(--panel) 85%, transparent)`),使 hero 点赞按钮也获得统一 hover。

### S2.3 特殊形态修饰保留

- 点赞 `.c-applause-button`:蓄力环 `::after`、红色图标显式色(不受基类 hover 的 `color` 影响,svg 自带 color)、hold 状态全部保留。
- 收藏 `.c-favorite-button--star`:星标 `is-active` 金色填充保留;删除 star 变体冗余的 `:hover` border-color/color 规则(基类 hover 已给 bg+金图标,语义一致)。
- 收藏 `.c-favorite-button--bookmark`:结构(书签形状/inset 金线/drop-shadow)不受基类影响,保留原样。
- 分享 `.is-share-fragment-active`:金色填充态与自身 hover 保留;源顺序上位于基类 hover 之后,覆盖基类 hover 的 bg/color,无冲突。
- wiki 链接 `.c-embed-modal__wiki-link svg` 金色图标保留;其专属 `:focus-visible` 规则删除(基类已提供)。
- 尺寸覆写保留:hero 点赞 `--icon-button-size: 2.25rem`、pill 的 `--icon-button-size/--icon-button-icon-size`。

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

- [ ] T1: modal.css `.c-icon-button` 升级为统一基类(panel 94% 底、投影、transition、hover/active/disabled/focus 完整态) — acceptance: 基类含全部交互态;postcss 解析通过;双主题下 hover 计算样式为 panel-strong 底 + gold-bright 图标 (covers: S2.1)
- [ ] T2: 类名迁移(`CharacterActionButton.tsx` + `ui-dependencies.tsx` 渲染 `c-icon-button`;applause.css 选择器改名、收敛 `--standard/--compact`、`--applause-chrome-bg` → `--icon-button-bg`) — acceptance: 仓库内 `c-character-action-button` 零残留;gallery 卡片收藏/点赞按钮渲染 `c-icon-button c-icon-button--compact` (covers: S2.2)
- [ ] T3: 修饰收敛(favorites.css star hover 冗余规则删除、hero 点赞改 `--icon-button-bg` 覆写、wiki-link 专属 focus 规则删除) — acceptance: 收藏 hover 与基类一致;hero 点赞 hover 生效;postcss 解析通过 (covers: S2.3)
- [ ] T4: 测试断言更新(CharacterCard.test / CharacterModalShell.test / ApplauseButton.test 中 `c-character-action-button*` → `c-icon-button*`) — acceptance: 相关测试套件全绿 (covers: S2.2)
- [ ] T5: 全量验证 — acceptance: `pnpm check` 全绿;wiki `build:cloudflare` PASS;headless 探针断言 modal 头部四钮与 hero 点赞在 dark/light 双主题下基类一致、hover 态(panel-strong 底 + gold-bright 图标 + 投影)生效 (covers: S2.4; depends: T1-T4)
