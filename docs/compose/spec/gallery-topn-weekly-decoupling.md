---
feature: gallery-topn-weekly-decoupling
status: delivered
updated: 2026-08-07
branch: compose/gallery-topn-weekly-decouple
commits: 934fb8ea5..c99700810
---

# Gallery Top N 与 weekly 请求解耦

## Report

**What was built** — Gallery"上周 Top N"首行与 weekly 请求完全解耦：`orderGalleryCharacters` 不再在 `weeklyRanking.state === 'idle' | 'loading'` 时短路返回骨架，featured 首行的充要条件收敛为"SSR `featuredTop` ready + 列数已测"，weekly 的 idle/loading/failed/计数不完整一律不影响首行；骨架的唯一来源变成列数未知。weekly 快照只保留 `ranked` 尾部排序与徽标职责，`appliedMode` 语义不变（weekly 未 ready 时 ranked 意图仍回退 `random`/`legacy` 尾部，不宣称已完成排序）。

**Verification** — `pnpm --filter @daoyuan/wiki exec vitest run src/modules/catalog/gallery src/modules/catalog/applause`：492 passed / 24 skipped。根 `pnpm check`：42/42 tasks PASS（wiki test 1437 passed / 34 skipped、typecheck、lint `--max-warnings=0`、模块边界 3257 sources，均为新鲜运行；pre-commit `check:affected` 同步通过）。

**Journey log** — ① 重构时先写了 `featureEnabled` early-return，会破坏"筛选视图 + ranked 意图仍按周榜排序"的既有语义（`gallery-ordering.test.ts` 过滤用例拦截），必须先把 `weeklyCounts`/`orderedCharacters`/`appliedMode` 算完再判断 `featureEnabled`。② jsdom 的 `crypto.getRandomValues` 是真实 CSPRNG（node `randomFillSync`），discovery 随机序断言只能靠"置顶人数把随机尾部压缩到 1 人"保证确定性，新增用例沿用该模式。③ 旧代码在 weekly 在途时对 unavailable/空 ids 的 featured 也会先出骨架（weekly 闸早退），解耦后骨架只属于"featured ready 但列数未知"——评审指出 spec 初稿"现状不变"表述不准确，已修正。④ pre-commit hook 即 `pnpm check:affected`，仅改 wiki 时可用它做窄验证，根 `pnpm check` 全绿兜底。

## [S1] Problem

SSR Top N（`GalleryData.featuredTop`，来源为上一周快照）已随 RSC 在首屏可用，但 `orderGalleryCharacters` 在 `weeklyRanking.state === 'idle' | 'loading'` 时短路返回 `featuredRow: { state: 'loading' }` 骨架（`gallery-ordering.ts:153-159`），只有 weekly `/rankings/weekly` 请求完成后才把 SSR `characterIds` 投影成真实首行。

该耦合是 SSR 迁移前的历史遗留：featuredTop 原本由 weekly 响应携带，首行必须等 weekly；迁移后数据来源已与 weekly 无关（Envelope v3 彻底移除 featured 数据），渲染闸却保留了下来。

用户可感知的后果：首屏到"上周 Top N"可见的时间 = weekly 请求 RTT + 列数测量，而实际上只需列数测量；weekly 失败/计数不完整时整行首行消失（原子回退），尽管 SSR 数据完好。

## [S2] Design

首行渲染与 weekly 完全解耦：

- **featuredRow `ready` 的充要条件**：无搜索 && `featureEnabled` && `featuredTop.state === 'ready'` && 列数已测（`featuredColumnCount` 已知）&& 能从候选集解析出至少一位 SSR 人物。weekly 快照不参与判断。
- **weekly 快照的唯一职责**：驱动 `ranked` 尾部排序与徽标。`idle` / `loading` / `failed` / `ready` 但计数不完整一律不影响首行。
- **骨架（`featuredRow.state === 'loading'`）的唯一来源**：列数未知（`isKnownColumnCount` 不成立）。此状态保持现状：首行渲染前网格持续显示响应式骨架，`aria-busy` 语义不变。
- **`featuredTop` 为 `unavailable` / 未携带**：不渲染首行、不渲染骨架。旧代码在 weekly 在途时对任何 featured 状态都先出骨架（weekly 闸早退）；解耦后骨架只属于"featured ready 但列数未知"，与 weekly 和 unavailable 均无关。
- **SSR ids 全部无法解析**（如候选集裁剪后无交集）：不出首行（现状不变）。
- **`appliedMode` 语义保持**：weekly 未 ready 或计数不完整时，`ranked` 意图回退为 `random` 尾部、`appliedMode: 'random'`；`legacy` 意图保持 `legacy` 尾部。降级视图不得声称"已完成排序"。
- **失败语义**：weekly `failed` 或计数不完整时，SSR 首行照常渲染（来源仍为 SSR 的 `previous`）；此前"本周失败 → 首行整体消失"的原子回退取消。

`orderGalleryCharacters` 的控制流调整为：

```text
有搜索 → legacy 原样返回（无首行）
fallback 尾部 = legacy 序 / 稳定随机序
weeklyCounts = mode === 'ranked' ? completeWeeklyCounts(candidates, weekly) : undefined
有序候选 = weeklyCounts ? ranked 序 : fallback 尾部
appliedMode = weeklyCounts ? 'ranked' : fallbackMode
!featureEnabled → 返回有序候选
featuredTop 非 ready → 返回有序候选
列数未知 → 有序候选 + featuredRow loading 骨架
解析 SSR ids → 空 → 返回有序候选
否则 → [featured, ...去重尾部] + featuredRow ready
```

不变项：weekly 协议与 Envelope v3、SSR featuredTop 的 strict-previous 解析、列数测量与虚拟化、modal 期间 `useRetainedWeeklyRanking` 冻结（只影响 ranked 尾部）、`VirtualizedCharacterGrid` 骨架/featured chrome 渲染。

文档同步：`docs/architecture/gallery-ordering-architecture.md` 的状态模型表（§3）、周榜失败规则（§7）、三阶段首绘与 featured chrome 切换（§8）按本设计改写。

## [S3] Out of Scope

- 不把首行提前渲染进 SSR HTML（列数必须客户端测量，服务端不知道视口列数）。
- 不改 weekly 协议、缓存、SSR featuredTop 解析（strict-previous）与 `unavailable` 判定。
- 不改列数测量、骨架组件、虚拟化或 featured chrome 视觉/无障碍契约。
- 不改徽标与单卡点赞 standalone 行为。
- 不引入任何新的客户端请求、轮询或存储。

## Tasks

- [x] T1: 重构 `orderGalleryCharacters`：featured 首行只依赖 SSR featuredTop + 列数测量；weekly 只驱动 ranked 尾部；更新 `gallery-ordering.test.ts`（weekly idle/loading/failed/incomplete × 三模式 × 列数已知/未知 × SSR ids 的矩阵用例；重写"weekly loading 骨架"与"原子回退"两组旧断言） — acceptance: 单测通过且覆盖：weekly 在途/failed/incomplete 时列数已知 → `featuredRow` ready 且尾部按 fallback；列数未知 → 骨架；SSR ids 空/unavailable → 无首行；ranked 未 ready 时 `appliedMode` 仍为 `random` (covers: S2)
- [x] T2: 更新 `GalleryClient.test.tsx` 集成用例：weekly 请求在途（pending fetch）与 weekly 失败两种场景下 SSR 首行仍渲染（含 `data-featured-*` 与 `data-ranking-state` 断言） — acceptance: wiki gallery 集成测试通过 (covers: S2; depends: T1)
- [x] T3: 改写 `gallery-ordering-architecture.md` §3 状态模型表、§7 失败规则、§8 三阶段首绘与 featured chrome 切换描述 — acceptance: 文档每个状态行与实现行为一一对应，无"周榜与列数 ready"类旧表述残留 (covers: S2; depends: T1)
- [x] T4: 全量验证：`pnpm --filter @daoyuan/wiki test`、typecheck、lint、`pnpm check` — acceptance: 全部 PASS；失败项标注 PRE-EXISTING 并给出标识 (covers: S2; depends: T1-T3)
