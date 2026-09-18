---
feature: grid-reorder-flip-unification
status: in-progress
updated: 2026-09-18
branch: dev-cf
commits: 80bfea04f..filled-at-delivery
---

# 重排 FLIP 与卡片渲染槽的统一（wiki 人物小全 + workshop 公开目录）

## Report

## [S1] Problem

workshop 公开目录在 `7a7abbd22` / `1a0c43b2b` 拿到了两处修复：顺序变化由 FLIP 接管（触发信号 = 条目数组引用变化 **且** 可见 key 序列变化），以及渲染槽稳定化让既有的 `memo` 卡片真正生效。wiki 人物小全的网格（`apps/wiki/src/modules/catalog/gallery/ui/VirtualizedCharacterGrid.tsx`）是同一问题的另一个实例，两处都没有：

1. **顺序变化没有任何过渡**：wiki 网格只把 FLIP 用在"侧栏列宽变化"这一种重排上（`observeGridResize` → `updateMetrics(true)`）。切换排序、切换筛选、搜索命中更新、周榜数据到达时，卡片直接跳到新坐标；移动端上这次跳变同时是明显卡顿。
2. **卡片 `memo` 形同虚设**：`CharacterCard` 是 `memo` 的，但 wiki 传给它的两个回调每遇相关变化就换标识——`useGalleryModalOpening.selectCharacter` 依赖 `characterSequenceEntries`（`filteredCharacters` 一变就重建），`UserPreferencesProvider` 的 `toggleFavorite` 在 context value 的 `useMemo` 内现建（收藏列表一变就换标识）。于是列表每次变化都重渲染全部已挂载卡片，而那一次提交正是 FLIP 的第一帧。

两处应该只有一份实现：重排 FLIP 的触发信号、跳过条件与基准帧语义是同一套，且其中两条（"动画途中捕获到的矩形是过渡态"、"零尺寸基准会得到从零放大的闪动"）是 workshop 那边由独立审查逐个钉出来的缺陷。wiki 复制一份，等于把同一批坑再踩一遍。

## [S2] Design

### 共享重排 FLIP：`@daoyuan/ui/live-grid-reflow`

把 workshop 网格里的重排路径整体提到两个 app 已经在用的共享模块（`packages/ui/src/lib/live-grid-reflow.ts`，两个 app 都通过 `@daoyuan/ui/live-grid-reflow` 引入），新增：

```ts
export type GridTarget = {
  element: HTMLElement; x: number; y: number; width: number;
  transformX?: number; transformY?: number;
};

export function captureSettledFrames(
  grid: HTMLElement, elements: Iterable<HTMLElement>, motions: ReadonlyMap<HTMLElement, GridMotion>,
): Map<string | HTMLElement, GridFrame>;

export function useGridReorderFlip(input: {
  grid: RefObject<HTMLElement | null>;
  items: readonly unknown[];
  itemSelector: string;
  targets: () => readonly GridTarget[];
  motions: Map<HTMLElement, GridMotion>;
  suspended: boolean;
}): void;
```

契约（沿用 workshop 已验证的语义，不再各自解释）：

- **条目身份 = `viewTransitionName`**。`itemSelector` 命中的元素按文档顺序取其 `viewTransitionName` 序列，既作"可见 key 序列"，也作 FLIP 基准帧的键。两个网格都已经给每个条目写了唯一的名字（workshop `workshop-card:<packageId>`、wiki `wiki-card:<version>:<id>`），因此**元素被 React 重挂载后基准帧仍然对得上**——wiki 的行按"首个人物"作 key，重排必然换 key、必然重挂载，靠名字对齐才拿得到"从旧位置滑到新位置"而不是淡入。
- **触发信号两部分**：`items` 引用变化 **且** 序列发生变化。滚动只会移动挂载窗口，条目数组引用不变；计数/偏好等与顺序无关的重建会换引用但序列不变——两者都不该起动画。首帧（序列尚未建立）不参与。
- **基准帧每次提交后重取**（`captureSettledFrames`）：正在播放的 FLIP 用它已定的**目标帧**而不是动画途中的视觉位置，零尺寸基准（网格曾被隐藏）直接弃用。同一个函数也作为两条 FLIP 路径共用的"重排前基准"。
- **跳过**：`suspended`（调用方传入：侧栏重排 FLIP 正在跑、或网格被冻结）、网格没有可见盒子、卡片根（`article`）上仍有 CSS 入场动画、`prefers-reduced-motion: reduce`。"仍在跑的 FLIP"与 CSS 悬停过渡不在此列——`animateGridFrames` 自己会重定向它们；`getAnimations` 只报元素自身与伪元素的动画，卡片内部的反馈（骨架微光、掌声脉冲）挡不住重排。
- 进入视口的条目淡入、离开的自然卸载，由既有 `animateGridFrames` 负责，不改动。
- **基准帧只留一个函数**：`captureSettledFrames` 取代 `captureGridFrames`（后者删除），三处共用：workshop 公开目录瀑布流、workshop 编辑器资源画廊、wiki 人物网格。资源画廊因此也改成"在跑的 FLIP 取目标帧"的基准，行为差异只出现在"重排在动画途中被触发"的那一次提交的起点。

### wiki 网格：一条重排路径，一套目标几何

`VirtualizedCharacterGrid` 把侧栏路径里现成的"卡片最终几何"抽成一个模块级函数，侧栏路径与重排路径共用（对应 workshop 的 `itemTargets()`）：

```ts
function captureCardTargets(grid: HTMLElement): GridTarget[]   // 现有计算，逐字保留
```

- 重排接线：`useGridReorderFlip({ grid: gridRef, items: characters, itemSelector: CARD_ELEMENTS, targets: captureCardTargets, motions, suspended: reflowing || freezeMeasurements })`（`targets` 由 hook 传入它已经取到的网格元素，调用方不必再判一次空）。
- 条目元素取 `.c-character-card`（而不是行包装节点）：静态分支与虚拟化分支都只有卡片是共同元素，且只有卡片带 `viewTransitionName`。
- `freezeMeasurements`（route modal 打开时冻结背景）与侧栏重排正在跑时都不补间。
- 两条路径的基准帧统一用 `captureSettledFrames`。

### wiki 渲染槽稳定化

- `toggleFavorite`：改为在 state 更新函数内从 sanitize 后的列表推导（`setStoredFavoriteList((previous) => …)`），而不是在 context value 的 `useMemo` 里现建。标识稳定，语义不变（仍以 sanitize 后的列表为准，storage 归一化仍由既有 effect 负责）。
- `selectCharacter`：改为"最新输入 ref"（`characterSequenceEntries` / `galleryModalRouteScope` / `portraitPreferences` / `version` 在提交后写入 ref，点击时读取），依赖只剩稳定的 `openRouteModal` / `resolveGalleryRoute`。标识稳定，行为取最新值。

稳定后：列表变化与收藏切换只重渲染真正变化的卡片；重排那一次提交不再顺带重渲染整个已挂载网格。

### 测试边界

- jsdom（`apps/wiki`）：网格重排接线——顺序变化在卡片上起动画（虚拟化与静态两种排布各一例，另加"上一次补间还在跑时再次重排"），只有条目引用变化而序列不变、滚动导致的窗口移动、`suspended`（`freezeMeasurements`）、减少动效都不起动画。每个用例只断言本次 rerender 产生的动画（先清空记录）。以 `HTMLElement.prototype.animate` 替身记录 WAAPI 动画（jsdom 没有实现；两个网格的既有守卫本来就按"取不到就当没有"处理）。
- jsdom（`apps/wiki`）：槽标识契约——`useGalleryModalOpening.selectCharacter` 跨列表变化保持标识，`UserPreferencesProvider.toggleFavorite` 跨收藏变化保持标识。
- 真页 e2e（`e2e/wiki-gallery-reorder.spec.ts`，`/v54` + 4× CPU 降速）：切排序后卡片出现 WAAPI 动画帧、切筛选后留下的人出现真正的位移补间、结束后静止无重叠、滚动位置不变、单次交互长任务不越过守护线；滚动不触发任何卡片补间。长任务守护线取自实测峰值并留余量，它不用于分辨修复与否（那是量出来的基线对比），只防"演变成卡顿级长任务"。
- workshop 既有 `e2e/workshop-directory-reorder.spec.ts` 与 `e2e/workshop-sidebar-reflow.spec.ts` 在改用共享 hook 后必须保持通过。

## [S3] Out of Scope

- 不改 wiki 的虚拟化 key 策略（行仍以首个人物为 key）。卡片跨重挂载的连续性由"基准帧按 `viewTransitionName` 对齐"解决。
- 不改 wiki 的排序计算本身（每次 `candidates` 变化重排全量列表）与图片加载策略。
- 不改 workshop 编辑器资源画廊的视觉与布局（只把它换成同一个基准帧函数；它的重排语义不变，因为它没有顺序变化的补间）。
- 不改两个网格的视觉、卡片内部结构、虚拟化阈值与 URL 状态协议。

## Tasks

- [ ] T1: 共享重排 FLIP — 在 `@daoyuan/ui/live-grid-reflow` 提供 `captureSettledFrames` + `useGridReorderFlip`（触发信号、跳过条件、基准帧语义如上），workshop `VirtualizedPackageMasonry` 改为调用它并删除本地副本 — acceptance: workshop 侧行为不变（`e2e/workshop-directory-reorder.spec.ts` 与 `e2e/workshop-sidebar-reflow.spec.ts` 通过），网格里不再有本地的重排信号/守卫代码 (covers: S2)
- [ ] T2: wiki 重排接线 — `VirtualizedCharacterGrid` 抽出唯一的卡片几何函数，两条路径共用 `captureSettledFrames`，接上 `useGridReorderFlip`（`suspended = reflowing || freezeMeasurements`） — acceptance: 顺序变化时卡片出现 FLIP 动画并收敛、无重叠、滚动位置不变；序列不变的重渲染与滚动不起动画 (covers: S2; depends: T1)
- [ ] T3: wiki 渲染槽稳定化 — `toggleFavorite` 与 `selectCharacter` 标识稳定 — acceptance: `UserPreferencesProvider.test.tsx` 与 `use-gallery-modal-opening.test.tsx` 的标识契约用例通过（且"稳定不等于读旧值"由后者用最新偏好打开详情的用例钉住），重排交互在主线程上的开销由 spec 的 Report 给出与基线的对比 (covers: S2; depends: T2)
- [ ] T4: 验证与独立审查 — acceptance: 聚焦单测/typecheck/lint/module boundaries、`e2e/wiki-gallery-reorder.spec.ts`、wiki 与 workshop 的 reflow 套件通过；独立审查含"新增复杂度是否合理"审计且无 critical finding (depends: T1, T2, T3)
