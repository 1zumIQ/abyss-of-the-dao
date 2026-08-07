---
feature: theme-token-consolidation
status: delivered
updated: 2026-08-07
branch: dev-cf
commits: 7e886bd63..fd9636c49
---

# Theme Token Consolidation

## Report

**What was built** — 站点 CSS 的亮色覆写完成令牌化收敛:30 个文件、~570 行散落的 `[data-theme='light']` 覆写被删除(净 -388 行),组件作用域变量(`--c-*`)的默认值全部改为主题中性的核心令牌引用或 `color-mix` 派生(古金线 → `--gold`/`--gold-bright` 混色、纸面 → `--panel` 族、墨字 → `--text`、红色调 → `--red`、阴影 → `--shadow-color` 混色),随 `<html data-theme>` 自动翻转。两主题同源渲染,`tokens.css`/workshop `globals.css` 双主题块成为唯一令牌源,零新增核心令牌。暗色按约定接受同色系内细微漂移(古金线、墨字、纸面、半透明面),不再承诺逐像素不变。

剩余的 `[data-theme='light']` 块仅含四类特例:白色内高光、亮色专属柔光/投影(alpha 低于暗色)、组件本地状态调色板(fortune 七性别、changelog 增/删/改徽章、applause 心形色)、根级画布(body 背景渐变、embed 上下文遮罩)。widget shadow DOM 不在本次范围。评审发现并修复一处真实回归:gallery 卡片 applause pill 在 light 主题下遗留近黑底(重复声明的暗色字面量),已改为 `--panel` 派生并在运行态验证双主题正确。

**Verification** — postcss 解析全部 30 个变更 CSS 文件 PASS;`rg` 残留断言:四个亮色字面量族在站点 CSS 中零残留(仅存于 tokens.css/globals.css 令牌定义);`pnpm check`(typecheck+lint+test+module-boundaries,42/42 任务)两次全绿,wiki 1405 测试通过;wiki+workshop `build:cloudflare` PASS;headless Chrome 计算样式探针(dark/light 双主题):utility-link/fortune item/reader panel/filter panel/applause button 全部解析为预期令牌值;评审后复探 applause pill 双主题正确。fortune-accessibility 测试改为从 tokens.css 解析 `var()` 背景(WCAG ≥4.5 对比度契约保持)。

**Journey log** — 1) 最隐蔽的失败模式是"同一变量在两个规则里重复声明":applause pill 与 action-button 各自声明了 `--applause-chrome-bg`,删除亮色覆写后 pill 亮色遗留暗字面量——审查后按"声明点全覆盖"重扫才捕获;教训是删除覆写前必须枚举该变量全部声明点。2) fortune 按钮的 `--fortune-btn-accent` 是 `rgb(var() / α)` 三元组格式,无法用 `var(--gold)` 派生,七性别调色板整体保留为状态调色板特例;changelog/applause 的状态色调同理。3) 组件变量的亮/暗两值 alpha 相同 → 可统一为单公式;alpha 不同 → 保留亮色覆写(亮色专属柔光),这两类从证据上就能区分,不必逐条人工判断。4) 全仓唯一"逐像素"守门测试(fortune-accessibility)断言的是 CSS 字面量而非语义,令牌化后需让测试解析令牌源而不是回归字面量。5) body 背景渐变是根级画布而非组件覆写,保留为特例并写入规格 S2.3 第四类,避免把它硬塞进派生公式损害画布质感。

## [S1] Problem

亮色主题的覆写以 `[data-theme='light'] .c-*` 块的形式散落在 ~35 个组件 CSS 文件中(accounts/dialog/mobile-shell/theme/gallery/fortune/modal/character/applause/workshop 等)。这些块大多只是把同一族亮色字面量重排到组件变量上——亮古金线 `rgba(156,123,44,α)`(约 30 处)、近白纸面 `rgba(246,245,241,α)`、亮墨字 `rgba(44,42,30,α)`、亮红 `rgba(177,74,60,α)`——组件自己承担了明暗切换职责,令牌系统(tokens.css / globals.css 的 `:root[data-theme='light']`)没有真正形成单一事实来源。

## [S2] Design

### S2.1 原则:组件变量主题中性

组件作用域变量(`--c-*`)的**默认值**必须主题中性,只允许三种形态:

1. 直接引用核心令牌:`var(--token)`;
2. 由核心令牌派生:`color-mix(in srgb, var(--token) α%, transparent)`;
3. 与主题无关的恒定值(如 `--shadow-color` 混色、透明)。

不再允许"默认值为暗色字面量、亮色块再覆写"的形态。凡默认值可派生,原 `[data-theme='light']` 覆写即删除。

**暗色漂移契约(本次有意变更)**:派生后暗色渲染与旧字面量有细微漂移,全部在既有令牌的色系内(古金线 `rgba(194,163,91,α)`→`--gold` `#c8a45a` 系、墨字 `#2c2a1e`→`--text` `#2b2a26` 系、纸面 `#f6f5f1`→`--panel` 系、半透明面从旧暗字面量改由 `--panel` 族派生)。不再承诺"暗色逐像素不变";两主题同源渲染,单一事实来源。

### S2.2 字面量族 → 派生公式

| 字面量族 | 已出现 | 派生公式 |
|---|---|---|
| 亮古金线 `rgba(156,123,44,α)` | ~30 处 / 10+ 文件 | `color-mix(in srgb, var(--gold) α%, transparent)` |
| 近白纸面 `rgba(246,245,241,α)` | ~15 处 | `color-mix(in srgb, var(--panel) α%, transparent)`;原暗色默认贴 `--panel-strong`/`--panel-soft` 语义的改用对应令牌 |
| 亮墨字 `rgba(44,42,30,α)` | ~7 处 | `color-mix(in srgb, var(--text) α%, transparent)`;不透明处直接 `var(--text)` |
| 亮红 `rgba(177,74,60,α)` | ~3 处 | `color-mix(in srgb, var(--red) α%, transparent)` |
| 亮色阴影 `rgba(102,98,90,α)` 等 | 少量 | `color-mix(in srgb, var(--shadow-color) α%, transparent)` |
| 白色内高光 `rgba(255,255,255,α)` | ~12 处 | **不可派生**(暗色渲染无此高光)→ 保留组件特例 |

### S2.3 组件 `[data-theme='light']` 块的存留标准

重构后,组件内 `[data-theme='light']` 块**仅允许**四类内容:

1. 白色内高光(`rgba(255,255,255,…)` 内阴影/内发光);
2. 亮色专属柔光/投影(暗色渲染中不存在的 shadow/glow 叠加,或 alpha 与暗色不同的柔化);
3. 结构性 hover/active 色调调整与组件本地状态调色板(派生无法表达的形态变化,如 fortune 性别 accent 三元组、changelog 徽章、applause 心形色);
4. 根级画布与上下文遮罩(body 背景渐变、embed iframe 的 `--modal-backdrop` 上下文覆写)。

凡块中内容仅为"把变量重指到核心令牌/其派生值",该条一律删除;块清空则整块删除。widget shadow DOM(`packages/catalog` popover/frame 的 `:host([data-theme='light'])` 单块、`apps/scripts` runtime.ts)已符合"特例单块"形态,不在本次范围。

### S2.4 核心令牌

`tokens.css` 与 workshop `globals.css` 的 `:root`/`:root[data-theme='light']` 双主题块保持为唯一令牌源,不改现有令牌值。**默认不新增核心令牌**:高光族 alpha 随组件各异(0.24~0.96),每组件自持 `--c-*` 变量 + 特例覆写是诚实表达。仅当实施中发现 ≥3 文件的不可派生重复值时,才在双主题块补充新令牌(亮色值同时进两个 app 的令牌文件),并在本规格记录。实施审计结论:无新增。

### S2.5 行为边界

- 亮色呈现允许小幅漂移(派生公式下与旧字面量 ΔE < 4%,色系内),暗色按 S2.1 契约漂移;两主题下无新的结构性变化(hover/active 语义不变)。
- 已迁移为派生公式的组件,删除其 `[data-theme='light']` 覆写,不产生行为差异。
- 模块边界、组件 BEM 结构、无新依赖、无新文件(除既有约定外)。
- 硬编码暗色字面量中凡可派生者(阴影 `rgba(2,3,2,α)`/`rgba(13,16,12,α)`/`rgba(0,0,0,α)` → `--shadow-color` 混色)一并收敛,评审后补齐。

## [S3] Out of Scope

- widget shadow DOM 主题化(`packages/catalog` popover/frame/markdown、`apps/scripts` widget chrome)——已是特例形态。
- `--shadow`/`--radius` 整组令牌收敛(light-mode 遗留)。
- applause embed iframe 内部(独立双套样式)。
- 既有令牌值的调整与视觉重设计。

## Tasks

- [x] T1: 审计 `tokens.css` 与 workshop `globals.css` 双主题块,确认派生规则覆盖全部字面量族;若有 ≥3 文件的不可派生重复值,补充核心令牌(双主题块同步) — acceptance: 派生规则表(S2.2)与实际字面量族一一对应,无遗漏;令牌变更(若有)记录于本规格 (covers: S2.2, S2.4)
- [x] T2: `packages/ui` 四文件(`account-settings-dialog.css`/`dialog.css`/`mobile-shell.css`/`theme.css`)按 S2.1–S2.3 重构 — acceptance: 各文件 `[data-theme='light']` 块仅含特例内容;`rgba(156,123,44|246,245,241|44,42,30|177,74,60)` 字面量不再出现(白色高光除外);postcss 解析通过 (covers: S2.1, S2.2, S2.3)
- [x] T3: wiki shared 六文件(`styles/base.css`/`styles/layout.css`/`ui/catalog-search-controls.css`/`ui/loading-skeleton.css`/`ui/toast.css`/`app/composition/wiki-mobile-shell.css`)重构 — acceptance: 同上,块内容仅特例;字面量族消除;postcss 解析通过 (covers: S2.1, S2.2, S2.3)
- [x] T4: wiki modal 族六文件(`modal.css`/`modal/responsive.css`/`media-preview.css`/`modal-loading-skeleton.css`/`embed.css`/`close-surface.css`)重构 — acceptance: 同上(本组白色高光特例最多,保留项须逐条符合 S2.3 三类) (covers: S2.1, S2.2, S2.3)
- [x] T5: wiki gallery 族与 fortune 四文件(`gallery.css`/`gallery/responsive.css`/`character-card.css`/`fortune.css`)重构 — acceptance: 同上 (covers: S2.1, S2.2, S2.3)
- [x] T6: wiki character 族、lore、applause 六文件(`character.css`/`detail-content.css`/`character-detail.css`/`navigation.css`/`lore.css`/`applause.css`)重构 — acceptance: 同上 (covers: S2.1, S2.2, S2.3)
- [x] T7: wiki 其余六文件(`changelog.css`/`migration.css`/`favorites.css`/`share-dialog.css`/`sharing.css`/`auth.css`)重构 — acceptance: 同上 (covers: S2.1, S2.2, S2.3)
- [x] T8: workshop(`globals.css` 亮色块、`editor.css`)重构 — acceptance: 同上;workshop 亮色令牌块保持完整 (covers: S2.1, S2.2, S2.4)
- [x] T9: 全量验证 — acceptance: postcss 解析全部变更文件 PASS;`rg` 残留断言:站点 CSS 中 `rgba(156,123,44|246,245,241|44,42,30|177,74,60)` 仅存在于特例块;`pnpm check` 全绿;wiki+workshop `build:cloudflare` PASS;dev 服务双主题视觉抽查(明暗各主要页面)无结构性异常 (covers: S2.5; depends: T2-T8)
