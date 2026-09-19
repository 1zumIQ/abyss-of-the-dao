---
feature: shared-skeleton-primitives
status: designed
updated: 2026-09-19
branch: dev-cf
---

# 共享骨架原语与首屏揭示对齐

## Report

## [S1] Problem

wiki gallery 与 workshop 目录的首屏加载在两处各写了一套，且规则不同：

- **同一件事两套实现**：骨架微光有 `.c-loading-skeleton`（wiki，金调 + 流光 + 金色细环，1.45s）与 `.c-skeleton`（workshop，中性 muted 渐变滑动，1.6s）；列数与卡宽公式在两处各写一遍（`VirtualizedCharacterGrid.tsx:336` 与 `directory-grid-geometry.ts:30`）；缓动 `cubic-bezier(0.22, 1, 0.36, 1)` 在 11 个文件里重复为字面量；揭示的错落/上浮/窗口时长与相位机只存在于 workshop。
- **首屏规则不一致**：workshop 骨架按实测几何铺满「一屏 + 一行」（`directory-order-skeleton-tiles.ts`），wiki 骨架固定 12 张，390×844 下约 6 行、≈2.8 屏，一屏之外多铺的占位既无收益也拖长文档。
- **加载动画两套形态**：wiki 是固定居中的金环 sigil 浮层，workshop 是进度发丝线 + 骨架淡出 + 卡片错落上浮。同一句「首屏加载」在两个交付单元呈现两种语言，改动与排查成本双份。

（本次不做 simplification ADR：它是把已存在的两套实现收敛到共享原语 + 统一首屏规则，属于实现层收敛，不需要新的架构决策记录。）

## [S2] Design

### S2.1 骨架微光成为单一实现（`@daoyuan/ui/skeleton.css`）

`.c-skeleton` 迁入 `packages/ui/src/styles/skeleton.css`，以 wiki 现样为基准（用户选择「统一成金调微光」）：基础渐变（`--text` 5% → `--gold-bright` 14%）+ `::after` 流光扫过 + 金色细环，含 `--loading-skeleton-shine` 与 `[data-theme='light']` 覆盖、`prefers-reduced-motion` 关闭。workshop 的骨架因此由中性变为金调（用户已确认）。

wiki 的 `c-loading-skeleton` 前缀消失：修饰类机械改名为 `c-skeleton--*`（`c-skeleton--card-title` 等），基类由 `apps/wiki/src/shared/ui/LoadingSkeleton.tsx` 继续施加（该组件是 `aria-hidden` + 类名组合的应用内薄封装，不是第二套微光实现；`apps/wiki/src/shared/ui/loading-skeleton.css` 删除）。workshop 的 6 个 server `loading.tsx` 继续直接用裸类：`primitives.css` 已记录「`@daoyuan/ui` 组件均为 client 入口，server / browser-safe 模块不可引用」，共享层只提供样式，组件不进共享包。

### S2.2 列几何单一来源（`@daoyuan/ui/grid-geometry`）

新增 `packages/ui/src/lib/grid-geometry.ts`（browser-safe，纯函数）：

```text
resolveGridGeometry({ width, cardMinPx, gapPx, columns? }) -> { columns, columnWidth }
columns     = max(1, columns ?? floor((width + gapPx) / (cardMinPx + gapPx)))
columnWidth = (width - gapPx * (columns - 1)) / columns
```

两边的 CSS 词汇（`--character-grid-card-min` / `--directory-card-min` / `--directory-columns`）留在各自 app 的读取函数里（`measureGrid`、`readDirectoryGridGeometry`），只把会漂移的算术收口。

### S2.3 首屏覆盖：wiki 用 CSS 封顶，workshop 保留测量

浏览器实测（本文 T9）证明了一件事：**wiki 的骨架在 hydration 之前就是最终输出**。路由 `loading.tsx` 与流式内容是同一份服务端 HTML，`GalleryClient` 在 `!hydrated` 帧渲染同一个壳、水合完成后立即切到真实页面——因此任何客户端测量在 wiki 都来不及成为用户看到的帧（量测出来的那张只存在一帧，随后整个壳被替换）。同时 wiki 的骨架必须与它替换的网格铺同一份窗口（12 张），否则替换时首屏会跳。

因此 wiki 的「一屏」由 CSS 封顶实现：`.c-gallery-loading__grid { max-block-size: 100dvh; overflow: clip }`（`loading.css`）—— 12 张占位在手机上摊开近三屏，裁剪到一屏之内；实测 390×844 下骨架块高 844（内容 2359，被裁），文档高 1015。宽而高的视口里 12 张填不满首屏，那与网格自己的首屏静态窗口一致（网格同样只铺 12 张），不是骨架的偏差。

workshop 的目录壳是 ISR 静态 HTML、骨架在客户端寿命长（seed 就绪才揭示），测量在那里才是真正生效的机制：`apps/workshop/src/modules/registry/ui/client/directory-order-skeleton-tiles.ts` 与 `DirectoryOrderSkeleton` 内的 `useDirectorySkeletonTiles` 保持原样（不抽到共享包：只有一个消费方）。语义不变：行数 = `ceil(首屏高 / 最矮一张已渲染瓦片) + 1 行余量`，`firstScreenHeightPx = window.innerHeight - max(0, bounds.top)`，盒子宽度为 0 或没有可测瓦片时保持上一次结果，并按条目数封顶。

### S2.4 揭示成为单一实现（`@daoyuan/ui/reveal` + `reveal.css`）

新增 `packages/ui/src/components/reveal.ts`：把 workshop 的 `directory-order-reveal-timing.ts` 与 `DirectoryOrderReveal` 的相位机提出来，去掉目录域词汇：

- 常量与派生：`REVEAL_STAGGER_STEP_MS` / `REVEAL_STAGGER_CAP_MS` / `REVEAL_RISE_MS` / `REVEAL_SKELETON_EXIT_DELAY_MS` / `REVEAL_SKELETON_EXIT_MS` / `REVEAL_PROGRESS_MS` / `REVEAL_SETTLE_MARGIN_MS`、`REVEAL_WINDOW_MS = max(错落上限 + 上浮, 骨架延迟 + 淡出, 进度线走满) + 余量`、`revealDelayMs(index)`、`REVEAL_TIMINGS`（注入的 `--reveal-*-ms` 自定义属性对象）。
- `useRevealPhase(pending: boolean): 'pending' | 'revealing' | 'settled'`：挂载时无需等待直接 `settled`（纯客户端挂载不重放）；等待信号变真回到 `pending`、变假进入 `revealing`（渲染期同步，保证网格显隐与状态类落在同一帧）；`revealing` 满 `REVEAL_WINDOW_MS` 后落 `settled`。

新增 `packages/ui/src/styles/reveal.css`：

- `.c-reveal-progress`：金色发丝进度线（`--line` 轨道 + `--gold-bright` 线段往复行进），`.c-reveal-completing .c-reveal-progress::before` 在揭示窗口内改为走满（`clip-path`）。
- `@keyframes c-reveal-rise`：卡片上浮的共享关键帧；`.c-reveal-completing` 是放在**任意祖先**上的揭示状态类（两个 app 的宿主容器不同：workshop 是叠层容器、wiki 是 `<main>`，因此共享层不提供基类布局）。
- `prefers-reduced-motion: reduce` 关闭行进、走满与上浮。

各 app 保留自己的一行上浮选择器（DOM 结构属于各自布局）：workshop 仍是 `.c-directory-masonry__item > *` / `__initial-item > *`（现规则），wiki 新增 `.c-reveal-completing .c-character-card`；两者都消费共享关键帧与 `--reveal-*-ms` / `--reveal-delay`。

**骨架淡出（`completing` 下的骨架退出）留在 workshop**：它是「遮罩」的退场，只有存在遮罩的一侧才需要（见 S2.6 的结构性理由），wiki 不引入遮罩。

### S2.5 缓动成为令牌

`packages/ui/src/styles/tokens.css` 增加 `--ease-standard: cubic-bezier(0.22, 1, 0.36, 1)`；11 个 CSS 文件里的字面量改为 `var(--ease-standard)`（含 `live-grid-reflow.css` 的 `--grid-sidebar-motion`）；唯一的 TS 消费者 `live-grid-reflow.ts` 用同包导出的具名常量 `GRID_REFLOW_EASING`（Web Animations API 读不到 CSS 变量，回退值等于把字面量抄第二遍，因此 TS 侧保留具名常量而非 `getComputedStyle` 兜底）。

### S2.6 wiki 首屏骨架收敛到一屏，并接入揭示形态

- `GalleryLoadingState` 的骨架片数仍是网格测量前的静态窗口（`INITIAL_STATIC_CARD_COUNT`），列模板与网格共用 `.l-character-grid`：骨架与替换它的网格同列、同瓦片尺寸、同片数，替换时首屏不跳。「不超过一屏」由 `.c-gallery-loading__grid` 的 `max-block-size: 100dvh; overflow: clip` 封顶（理由与实测见 S2.3）。
- 固定居中的 sigil 浮层（`c-gallery-loading__stage` / `__focus` / `__sigil*` / `__message` / `__hint`）删除，改为共享 `.c-reveal-progress` 发丝线 + 结果区骨架；`role="status"` + sr-only「正在加载人物列表…」保留（可访问性与既有测试的契约不变）。页面 chrome 骨架与结果区骨架同为一个加载屏：0.42 淡化随浮层一起去掉（骨架现在就是加载屏本身，不再需要为浮层让位），`c-gallery-loading__page` 与 `--stage-only` 规则随之删除。
- **`stageOnly` 变体删除**：它存在的唯一输出是 sigil + sr-only（`GalleryLoadingState` 的其余部分就是整屏骨架）。移除浮层后该变体没有内容，且「水合帧渲染整屏骨架」与 SSR 输出一致——流式内容 HTML 与路由 `loading.tsx` 骨架同形，段级替换因此无闪变。`GalleryClient` 的两个门控分支都渲染同一个 `GalleryLoadingState`。
- **揭示接入**：`GalleryClientContent` 用 `useRevealPhase(galleryReady)` 计算相位，`galleryReady = hydrated && !(fromHome === 'true' && (!isVersionHydrated || defaultVersion !== version))`；`phase === 'revealing'` 时在 `<main>` 上加 `c-reveal-completing`。网格按卡片序号注入 `--reveal-delay`（`revealDelayMs(index)`，虚拟化分支为 `行 × 列 + 列`），上浮作用在卡片根而不是定位包装（与 workshop 同源的理由：包装的 translate 是布局定位）。
  - 相位在首次门控打开时从 `pending` 走到 `revealing`，窗口结束后 `settled`；之后的筛选、排序、滚动重挂载不再回放（虚拟化挂载新卡片时类已移除）。
- **wiki 不做骨架淡出**：wiki 的骨架与内容分处路由/门控边界两侧（骨架由 `loading.tsx` 或门控分支渲染，内容在门控打开后才挂载），同一棵树里不存在「骨架 + 内容」共存的帧；要制造共存只能让真实页面在 hydration 之前渲染，而那正是 `stageOnly` 与既有「首屏遮罩代价」记录要避免的失配面。因此 wiki 的揭示形态是「发丝线 + 一屏金调骨架 → 卡片错落上浮」，退场由框架的段级替换完成。

### S2.7 workshop 改用共享原语（对外行为不变）

- `DirectoryOrderSkeleton` 改用 `useFirstScreenTileCount`（`fallbackCount = INITIAL_VISIBLE_ITEMS`、`maxTiles = itemCount`）；`directory-order-skeleton-tiles.ts` 与其单测移入共享包。
- `directory-grid-geometry.ts` 的算术改为调用 `resolveGridGeometry`（保留 `--directory-*` 词汇与 `textHeight`）。
- `DirectoryOrderReveal` 改用 `useRevealPhase` + 共享 `REVEAL_TIMINGS`；`DirectoryOrderSkeleton` 的进度线用共享 `.c-reveal-progress`；骨架瓦片、叠层容器、`hidden` 网格、`noscript`、淡出与 `--completing` 的现有行为全部保留（仅类名与模块来源变化）。
- `directory-order-reveal-timing.ts` 删除（内容进共享包）。

### S2.8 测试边界去重

- 共享包补纯函数测试：`resolveGridGeometry` 的列数/卡宽边界；`resolveFirstScreenTileCount` 的覆盖不变式与封顶（由 workshop 现有的 `directory-order-skeleton-tiles.test.ts` 迁入并改写，不新造第二份）。
- 删除跨层重复断言：`DirectoryOrderSkeleton.test.tsx` 不再复算 `60 / 25` 这类与纯函数测试重复的精确值，改为「量测后比水合帧多铺」「视口变矮后铺得更多」「不超过 itemCount」这类只证明**接线**的断言；不再用 `status.children[1].children.length` 这类私有结构索引，改为按骨架瓦片的公开类查询。
- wiki 侧删掉「整屏骨架片数 == 网格静态窗口片数」这条已不再成立的断言，换成「未量测时骨架片数 = 网格静态窗口（水合契约）」+「给盒子与视口后骨架片数增加（接线）」。
- 既有 `apps/wiki/src/app/loading-state.test.tsx` 的 stageOnly 用例随变体删除而删除，`VersionLoading` 的 `role="status"` 契约用例保留。

### S2.9 文档与边界登记

- `docs/architecture/gallery-ordering-architecture.md` §8.1：占位窗口不再「三处相等」，改为「骨架按一屏覆盖、网格静态窗口仍是 `INITIAL_STATIC_CARD_COUNT`」，并补骨架/揭示的共享来源。
- 两份既有 spec（`gallery-placeholders-and-weekly-top10`、`workshop-directory-loading-reveal`、`workshop-directory-downloads-wait-reveal`）在 Report 顶部各加一行指向本 spec 的 supersession 说明。
- `packages/ui/package.json` 新增 4 个导出（`./skeleton.css`、`./reveal.css`、`./grid-geometry`、`./reveal`）；`tooling/verification/module-boundaries/package-entries.ts` 为两个样式入口登记 id（`ui.skeleton-styles` / `ui.reveal-styles`，否则 `./reveal.css` 与 `./reveal` 会撞名），`config.ts` 的 `uiEntryFamilySourceIds` / `uiEntryFamilyTargetIds` 登记新入口，并放行 workshop 到 `ui.reveal` 与 `ui.grid-geometry` 的依赖边（wiki 侧由 family policy 覆盖）。

## [S3] Out of Scope

- 不改 workshop 目录的排序契约、`hidden` 网格遮罩语义、下载量等待的复用与 `noscript`：这些是已交付行为，本 spec 只换原语来源。
- 不给 wiki 增加遮罩/骨架淡出（理由见 S2.6）；不改 gallery 的筛选面板、空态/错误态、搜索与周榜逻辑。
- 不改 `CharacterCardSkeleton` / `MasonryPackageCard` / `PackageCard` 的结构与卡片视觉，只让它们的分片尺寸类改名或复用共享微光。
- 不改两边的路由 `loading.tsx` 之外的 route loading 骨架（admin / drafts / create / configurations / dashboard / review、`CatalogRouteLoading`）：它们的微光随共享类一起变金调，其余不动。
- 不新增 e2e；首屏覆盖的几何等价由纯函数测试 + 组件级接线测试 + 既有的浏览器夹具口径覆盖，不把一次性测量固化成重型用例。

## Tasks

- [ ] T1: 新增 `packages/ui/src/styles/skeleton.css`（金调微光基准）与 `reveal.css`（发丝线、`c-reveal-rise`、`c-reveal-completing`、reduced-motion），`tokens.css` 增加 `--ease-standard` — acceptance: `.c-skeleton` 只有一份定义；两处样式文件被两个 app 全局引入；`live-grid-reflow.css` 与其余 10 个 CSS 文件不再出现缓动字面量 (covers: S2.1, S2.4, S2.5)
- [ ] T2: 新增 `packages/ui/src/lib/grid-geometry.ts` 与单测 — acceptance: 给定宽/卡最小宽/间距得到列数与卡宽；`columns` 覆盖生效；窄于一列时为 1 (covers: S2.2)
- [ ] T3: 首屏覆盖按各自可行机制落地 — acceptance: wiki 骨架块在 390×844 下不超过一屏（`max-block-size` 生效、内容被裁）且片数仍等于网格静态窗口；workshop 的 `directory-order-skeleton-tiles.ts` 与其 hook 留在应用内、行为不变（不抽共享包：只有一个消费方）(covers: S2.3)
- [ ] T4: 新增 `packages/ui/src/components/reveal.ts`（常量、`REVEAL_WINDOW_MS`、`revealDelayMs`、`REVEAL_TIMINGS`、`useRevealPhase`）— acceptance: 挂载即就绪时 `settled`、不播动画；等待变真回 `pending`、变假进 `revealing`，窗口后 `settled`；`REVEAL_WINDOW_MS` 仍为 900 (covers: S2.4)
- [ ] T5: wiki 骨架与揭示接入（`GalleryLoadingState` 一屏封顶 + 进度线 + 删 sigil/`stageOnly`；`GalleryClient` 相位 + `--reveal-delay`；`c-loading-skeleton*` → `c-skeleton*` 改名，删 `loading-skeleton.css`）— acceptance: 骨架片数等于网格静态窗口、骨架块被裁到一屏之内；加载态仍有 `role="status"`；门控打开后卡片带 `c-reveal-completing` 窗口并在窗口结束后移除；`c-loading-skeleton` 在仓库内无残留 (covers: S2.1, S2.3, S2.6)
- [ ] T6: workshop 改用共享原语（`directory-grid-geometry` 调共享算术、`DirectoryOrderReveal` 用共享相位与时长、骨架用共享进度线与微光）— acceptance: workshop 目录的揭示行为与测试口径不变（水合帧 12 张、量测后覆盖一屏、itemCount 封顶、900ms 窗口、不重放）；`directory-order-reveal-timing.ts` 删除，首屏覆盖模块留在应用内 (covers: S2.1, S2.4, S2.7)
- [ ] T7: 清理重复测试（workshop 骨架组件测试改为接线断言、去掉私有结构索引；wiki 换掉已失效的片数相等断言并删除 stageOnly 用例）— acceptance: 同一算术不在两层断言；组件测试不再索引 `children[n]` 或切分 HTML 字符串 (covers: S2.8)
- [ ] T8: 文档同步（架构 §8.1、三份既有 spec 的 supersession 行）与边界登记（package.json 导出 + module-boundaries family 集与依赖边）— acceptance: `pnpm validate:module-boundaries` 通过且新增入口在 family 集内；架构文档不再声称「三处片数必须相等」 (covers: S2.9)
- [ ] T9: 验证与独立审查 — acceptance: 聚焦单测（wiki gallery、workshop registry/ui）、两端 typecheck、`eslint --max-warnings=0`、`pnpm validate:module-boundaries`、`pnpm check:affected` 全绿；浏览器夹具复核 wiki 390 / 1440 视口的骨架覆盖与揭示窗口；独立审查含**新增复杂度是否合理**的专项结论 (covers: S2; depends: T1-T8)
