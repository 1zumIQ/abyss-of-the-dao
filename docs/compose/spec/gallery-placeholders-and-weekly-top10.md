---
feature: gallery-placeholders-and-weekly-top10
status: delivered
updated: 2026-09-18
branch: preview-cf
commits: b6f4e5999..ca6ae1d08
---

# Gallery 首屏占位与周榜前十

> 由 [shared-skeleton-primitives](shared-skeleton-primitives.md) 接续:S2.1 的「三处片数必须相等」与
> `c-loading-skeleton--*` 类名已被取代——整屏骨架改为按首屏覆盖测量,微光与揭示原语进了
> `packages/ui`。本文其余设计(周榜上限、同形加载行、单一骨架边界)仍然有效。

## Report

**What was built** — 首屏占位窗口收敛成一个数字：`ui/grid-window.ts` 的 `INITIAL_STATIC_CARD_COUNT`（12）同时驱动整屏骨架（路由 `loading.tsx`）、网格列数测量前的静态窗口、虚拟化阈值和网格未测列数行，`RESPONSIVE_SKELETON_CARD_COUNT = 8` 删除；整屏骨架按同一份 `.l-character-grid` 列模板铺满，因此骨架与它替换的首屏网格同列数、同瓦片尺寸、同高度。页面内层 `<Suspense>` 删除后段级 `loading.tsx` 成为唯一骨架边界，dev 流式 HTML 的整屏骨架副本由 3 份降到 2 份。唯一残留位移是周榜框的 chrome（行首 18px、整行 26px），路由骨架在数据到达前无法知道该版本是否有周榜组，这是 §8.2 已纳入 virtualizer estimate 的既定几何。

周榜组上限 7 → 10；网格第 0 行的加载态现在渲染与真实周榜行逐槽位同形的占位：`min(列数, 10)` 张组内骨架位于同一个金框（含标签位骨架药丸），其余列是普通卡骨架，槽位总数恒等于该行实际会渲染的卡数，行 0 的 chrome padding 与其 virtualizer estimate/measurement key 共用同一个 `rowShowsFeaturedGroup` 判定，不产生持续抖动或滚动改写。成组资格按架构文档 §6.3 收口：零赞人物不是合法首行候选，`resolveTop` 先过滤 `count > 0` 再取前 10，稀疏周不补齐（顺带删除与该过滤重复的 `hasPositiveCount` 守卫）。

**Verification** —

- `pnpm --filter @daoyuan/wiki exec vitest run src/modules/catalog/gallery src/modules/catalog/applause` → PASS，43 files passed / 1 skipped，519 passed / 24 skipped
- `pnpm --filter @daoyuan/wiki test:unit`（全量）→ PASS，253 files passed / 5 skipped，1780 passed / 34 skipped
- `pnpm --filter @daoyuan/catalog test:unit` → PASS，51 files，362 passed
- `pnpm --filter @daoyuan/ui typecheck` → PASS；`pnpm --filter @daoyuan/ui test:unit` → 4 passed
- `pnpm --filter @daoyuan/wiki typecheck` → PASS
- `pnpm --filter @daoyuan/wiki lint`、`pnpm --filter @daoyuan/catalog lint`、`pnpm --filter @daoyuan/verification lint` → PASS
- `pnpm validate:module-boundaries` → PASS（4064 production sources；base 上该项为 FAIL，见 journey log ⑤）
- 提交钩子 `pnpm check:affected`（`turbo typecheck lint test:unit test:resolver-wasm test:workflow test:workflow:cloudflare validate:module-boundaries --affected`）→ 45/45 tasks PASS
- 浏览器实测（本地 vinext dev server，临时 Playwright spec 用后删除；骨架用 `javaScriptEnabled: false` 读取，避免流式内容替换掉 fallback）：390 / 1440 / 2600px 三视口 3/3 通过 —— 骨架恒为 12 张、列数 2/5/11，瓦片盒与真实卡盒逐视口相等（180×393 / 187×404 / 182×396），骨架 span 2408 / 1243 / 807 vs 同槽位真实行 2408 / 1244 / 808，无残留骨架，行 1 位移 26px（断言小于半行 pitch）
- 周榜组在真实页面按 `min(列数, 10)` 成组（11 列视口实测组内 10 张、标签「上周 Top 10」；5 列 5 张；2 列 2 张）

**Journey log** —

① 既有分析来自另一份 worktree（`.codex/worktrees/bdeb`），本 worktree 的代码与它一致但必须重新取证：用 `data-probe` 属性临时区分两个 fallback 后，流式 HTML 里的 3 份整屏骨架并非"两处边界各一份"，而是框架把段级 loading 边界套了两层（`<template id="B:0">` 与 `<div hidden id="S:0">` 内各一份）+ 页面内层 Suspense 一份。所以"收敛到一处"的可达结论是删掉页面级那份后仍余 2 份同形副本，可删的只有一份。

② 用户未回答"保留哪处边界"的选择题，按 Never-Ask 取推荐项：保留路由 `loading.tsx`（首屏流式与客户端切换版本共用），删页面内层 `<Suspense>`。fallback 组件不变，可见行为不变。

③ 加载行"与真实周榜组同形"要求行 0 的 chrome padding 和 virtualizer 的 estimate/measurement key 同源：`min(列数, 10)` > 0 时行网格进入 `--featured`（padding-block 26px），若 estimate 仍按普通行算，第 1 行起会整体偏 26px。因此把"该行是否渲染周榜组"提成一个判定，父组件用它同时算占位跨度、estimate 与 measurement key。

④ 审查提出的三处收口：网格原本 `import ... from '@daoyuan/catalog/applause/protocol'`，会把 zod/wire-codec/character-registry 闭包带进客户端组件，改为 `.../applause/domain/contracts`（与 `gallery-ordering.ts` 同一说明符）并注册更窄的依赖边；放大上限会把零赞人物补进「上周 Top N」（§6.3 明确零赞不是合法候选；dev 数据实测上一周仅 7 人有赞，收口前会补成 10 人组），改为先过滤 `count > 0`；`parseFeaturedTop` 的上限分支补上用例。

⑤ base 提交（`02aff9e98`）把带 `'use client'` 的 hook 模块放在 `packages/ui/src/lib`，被入口规则判为 browser-safe 后在 `validate:module-boundaries` 报 `runtime-boundary`，会挡住任何提交；本特性单独一个前置提交把它移到 `src/components`（与该包 `window-virtualizer` / `use-document-shuffle-seed` 的既有约定一致），只改路径不动内容。

## [S1] Problem

Gallery 首屏有两处卡片占位，两处的数量都不是网格真实的首屏窗口：

1. **整屏骨架（`GalleryLoadingState`）固定 8 张**。它是路由 `loading.tsx`、页面内层 `<Suspense>` 与 `GalleryClient` 首帧共用的首屏骨架，而网格在列数测量前输出的是静态窗口 `INITIAL_STATIC_CARD_COUNT = 12` 张卡。同一视口下 8 张与 12 张落在不同行数（1440px 实测 2 行 vs 3 行），骨架被真实网格替换时首屏高度跳变。
2. **周榜加载行按列数铺满均质瓦片**，而替换它的真实第 0 行是「金色整框 + Flame 标签 + 周榜组 + 普通卡尾部」。格数相同（不跳版），但骨架承诺的形状与真实形状不一致；列数超过周榜上限时，尾部本应是普通卡的位置也画成了组内瓦片。

此外同一个骨架在冷启动流式 HTML 里存在 3 份：`apps/wiki/src/app/(route-modal)/[version]/(gallery)/page.tsx` 内层 `<Suspense>` 与路由 `apps/wiki/src/app/(route-modal)/[version]/(gallery)/loading.tsx` 表达的是同一个边界，页面级那份是纯重复。

周榜组当前上限为 7（`APPLAUSE_FEATURED_TOP_LIMIT`），需要扩展为最多 10 位。

## [S2] Design

### S2.1 首屏占位窗口单一来源

新增 `apps/wiki/src/modules/catalog/gallery/ui/grid-window.ts`，把 `INITIAL_STATIC_CARD_COUNT` 从 `VirtualizedCharacterGrid.tsx` 移到该模块并导出。它是「网格在知道列数之前铺多少张卡」的唯一数字，承担三处消费：

- 网格静态窗口（列数未测时的 SSR/首帧切片）与虚拟化阈值；
- 网格未测列数时的第 0 行占位数量（原 `RESPONSIVE_SKELETON_CARD_COUNT = 8` 删除）；
- 整屏骨架 `GalleryLoadingState` 的瓦片数量。

三处必须相等：骨架与它会替换的首屏网格输出同形，替换不改变首屏高度。整屏骨架继续使用 `.l-character-grid` 的 `auto-fill` 列模板（与网格静态窗口同一份 CSS 列公式），因此「按列数铺满」由 CSS 列模板与占位数量共同决定，不需要 JS 测量。

窗口值取 12：它同时覆盖当前布局可达到的最大列数（实测 2400px 为 10 列、2600px 为 11 列），并保留余量，未测列数的单行骨架不会因列数超过窗口而被横向截断。

**残留量（已知、有意保留）**：路由骨架在数据到达前渲染，无法知道该版本是否有周榜组，因此不预留 featured chrome；真实网格的第 0 行一旦渲染周榜组，框的 block padding 会让首行下移 `--featured-row-padding-block-start`（实测 18px，整行 chrome 26px）。这是 featured 组的既定几何（§8.2 已把它纳入 virtualizer estimate，不产生滚动跳变），不是占位窗口的偏差；真正的占位偏差（原 8 vs 12，1440px 下 420px）已消除。

### S2.2 单一骨架边界

保留路由 `loading.tsx`（Next 的段级 loading UI，同时服务首屏流式与客户端切换版本），删除 `page.tsx` 内层 `<Suspense>`：`VersionPage` 直接返回 `<VersionGallery version={version} />`，版本数据的挂起冒泡到路由边界。fallback 组件不变，可见行为不变，流式 HTML 少一层同形骨架（实测 dev 流式 HTML 的整屏骨架副本 3 → 2）。

（决策来源：用户未回答该选择题，按 Never-Ask 取推荐项「保留 loading.tsx」。）

### S2.3 周榜组上限 7 → 10

`packages/catalog/src/applause/domain/contracts.ts` 的 `APPLAUSE_FEATURED_TOP_LIMIT` 由 7 改为 10，消费方全部跟随常量，无独立魔数：

- SSR 解算 `selectTopWeeklyCharacters(..., limit)` 最多取 10 位；
- 客户端首行跨度 `min(列数, 10, 候选数)`；
- 当时仍保留的 `parseFeaturedTop` helper 上限校验（本特性交付时补上了该分支用例；后续清理见下文）。

这是**放宽**而非收窄：新 reader 继续接受历史 7 人负载；旧客户端收到 10 人负载时按自身上限取前 7 位渲染，不报错（兼容性落在渲染侧上限，不依赖 `parseFeaturedTop` —— 它在 v3 迁移后已无生产调用方，仅由测试持有）。该值是容量上限、不是持久化结构，因此不改协议版本、不改 schema 版本、不迁移历史数据。

2026-10-12 测试清理移除了未消费的 `parseFeaturedTop` helper 与专属用例。当前容量行为由
SSR 解算与真实网格覆盖；`applauseWeeklyResponseCodec` 继续读取 flat v1、Envelope v2/v3，
并在迁移历史 weekly body 时丢弃 `featuredTopByVersion`，此次清理没有改变该兼容路径。

同时按本文 §6.3 既有契约收口成组资格：零赞人物不是合法首行候选，`resolveTop` 先过滤 `count > 0` 再取前 10，成组人数因此等于该版本上一周实际有点赞的人物数（不足上限不补齐）。该收口顺带删除了与过滤条件重复的 `hasPositiveCount` 守卫。收口前，上限越大会让「上周 Top N」越多地混入零赞人物（dev 数据实测：上一周仅 7 人有赞，收口前会补齐成 10 人组）。

### S2.4 周榜加载行与真实周榜组同形

`CharacterRowGrid` 的 loading 与 ready 两条渲染分支合并为一组「槽位」计算，避免出现两份 featured 组标记：

```text
ready:                slotCount = 候选数,                featuredCount = 实际成组人数
loading + 列数已测:    slotCount = 列数,                  featuredCount = min(列数, 10)
loading + 列数未测:    slotCount = 首屏占位窗口,          featuredCount = 0
```

- 槽位 0..featuredCount 位于 `c-character-virtual-grid__featured-group`（同一 `--featured-columns` 与 `gridColumn: span N`），因此金色整框、边框内缩、行内 pitch 与真实周榜组逐像素同源；loading 时组内左侧标签位放一条 `LoadingSkeleton` 药丸（新增尺寸变体 `c-loading-skeleton--featured-label`），不写数字——行本身 `aria-hidden="true"` 且不带 `role`/`aria-label`，加载中不承诺具体人数。
- 其余槽位是普通卡骨架（loading）或普通卡（ready），索引连续，`CharacterCardSkeleton` 的 `index` 交替规则跨组延续。槽位总数因此恒等于该行实际会渲染的卡数（已测列数或候选数），行高不变。
- 列数未测时保持既有设计：单行响应式骨架、无框无标签（`--unmeasured` 的横向裁切不变），框只在列数测量后出现。
- 加载行的组宽是上限值：骨架只知道上限而不知道上一周实际有点赞的人数，因此稀疏周里加载行的框会比真实组宽（槽位总数与行高一致）。这是列数已测后仅持续到排序结果重算的一帧状态，换取骨架不依赖额外数据。

### S2.5 文档同步

`docs/architecture/gallery-ordering-architecture.md` 按本设计更新：术语（「最多 7 位」、「`min(列数, 7, 候选数)`」）、§6.3 尾部 tie-break 表述与零赞候选规则、§8.1 三阶段首绘的 `min(列数, 7)` 与未测量骨架段落（8 → 共享窗口，并补 measured 加载行形状、占位窗口单一来源）。

## [S3] Out of Scope

- 不改 `FeaturedRowMarker` 的真实标签文案与 `role="group"` 无障碍语义（仅新增 loading 占位的药丸）。
- 不改 `GalleryClient` 首帧的 `stageOnly` 提示层（它是 hydration 门控，不是卡片骨架来源）。
- 不新增 e2e 规格：几何等价以本地浏览器实测 + 既有单测覆盖，不把一次性测量固化成重型用例。
- 不改排行榜落地页与 weekly/monthly/yearly 榜单页（它们展示完整榜单，不受首行上限影响）。
- 不改 applause 协议版本、Redis 键、缓存策略。

## Tasks

- [x] T1: 抽出 `ui/grid-window.ts` 的共享占位窗口，整屏骨架与网格未测列数行改用它，删除 `RESPONSIVE_SKELETON_CARD_COUNT` — acceptance: 单测断言整屏骨架、网格测量前静态窗口、网格未测列数行三处占位数量相同；浏览器实测骨架与它替换的网格同列数、同 tile 尺寸、同 span（差值 ≤2px），唯一残留位移是周榜框 chrome（18px 行首 / 26px 整行，小于半行）(covers: S2.1)
- [x] T2: 删除 `page.tsx` 内层 `<Suspense>`，仅保留路由 `loading.tsx` — acceptance: dev 流式 HTML 的整屏骨架副本由 3 份降为 2 份（框架段级边界自身），首屏仍显示骨架、内容正常流式渲染 (covers: S2.2)
- [x] T3: `APPLAUSE_FEATURED_TOP_LIMIT` 改为 10，并让成组资格收敛到「上一周有点赞」 — acceptance: 12 位候选、列数 ≥ 10 时成组 10 人；wire reader 拒绝超过上限 1 位的负载；上一周仅 3 人有点赞时不补齐（组内 `week > 0`）(covers: S2.3)
- [x] T4: loading 行按 `min(列数, 10)` 渲染 featured 组骨架 + 普通卡骨架尾部 — acceptance: 列数 > 10 时该行出现金色整框 + 10 张组内骨架 + 列数-10 张组外骨架，且组成与「替换它的真实行」逐槽位一致；列数 ≤ 10 时整行都是同一组骨架 (covers: S2.4)
- [x] T5: 同步 `gallery-ordering-architecture.md` — acceptance: 文档不再出现 7 人上限与 8 张未测量骨架的描述，术语、§6.3 零赞规则与 §8.1 与本设计一致 (covers: S2.5)
