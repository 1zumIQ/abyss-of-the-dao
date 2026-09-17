---
feature: workshop-management-pagination
status: in-progress
updated: 2026-09-17
branch: preview-cf
commits: ""
---

# Workshop 管理区统一上下页分页

## Report

## [S1] Problem

管理区（`/workshop/admin/*`）与审核工作台的列表分页不完整且不一致：

- 9 个 URL 游标列表点（内容管理、版本管理、发布者管理、发布者详情×3、清理异常×3、审核队列待审核提交）只有"下一页"，且混用 4 种文案（下一页/更早的版本/更早的处罚记录/更早的角色记录）；游标无历史，任何界面都无法回到上一页，刷新或深链进入第 N 页后只能靠浏览器后退。
- 下一页控件由客户端数据派生（`state.data?.nextCursor`），翻页时整块列表被加载面板替换、读取失败时被失败面板替换，控件随之中途消失。
- 同一页面上并存两种分页模型：`/workshop/review` 上半部分是 next-only 链接，下半部分"发布任务"却是内存栈 + 上一页/下一页按钮；清理异常一页三条泳道各自独立翻页但无任何页位信息。
- 卡片清单页整页直出（经决策维持，见 [S3]）。

后端 11 处列表的 `limit + 1` 判定与 keyset 条件经审计均正确，无需改动。

## [S2] Design

### 共享分页展示原语

新增 `WorkshopListPager`（`modules/shell/ui/`，client），所有管理区/审核列表分页渲染同一个组件：

- Props：`previousAvailable: boolean; nextAvailable: boolean; pending?: boolean; onPrevious(): void; onNext(): void; caption?: ReactNode`。
- 上一页与下一页均不可用时返回 `null`（单页列表不渲染分页条）；`pending` 时两按钮禁用（翻页期间只禁用不消失）；文案固定「上一页」「下一页」；`caption` 为可选计数说明（供 offset 型列表显示"已显示至 N / T"）。
- 样式收敛到 `primitives.css` 的单一类（吸收并删除 `administration.css` 的 `.c-admin-pagination`、`review.css` 的 `.c-review-pagination`、`registry.css` 的 `.c-pub-content-pager` 重复规则，含 ≤40rem 全宽按钮规则）。
- `ConsumerReleaseInventoryPager` 改为该原语的薄委托：保留其 offset 语义与 N/T 计数（经 `caption`），消费端与审核分区视觉等价，行为不变。

### 共享游标栈 hook

新增 `useCursorPages`（`modules/shell/ui/use-cursor-pages.ts`，client），一次实例管理一个页面上的全部泳道：

```ts
useCursorPages<Lanes>({
  initial: Lanes,                    // 各泳道游标，来自服务端解析的 searchParams
  hrefFor?: (cursors: Lanes) => Route, // 既有路由 builder；省略则不做 URL 同步
})
// → { cursors, canPrevious(lane), previous(lane), advance(lane, nextCursor) }
```

- `cursors` 为各泳道游标栈的栈顶；`advance` 压入下一页游标，`previous` 弹栈；`canPrevious` = 该泳道栈深 > 1。
- 每次翻页后用 `history.replaceState(history.state, '', hrefFor(newCursors))` 写回地址栏——沿用 `useReviewSectionSelection` 的既有模式（保留 history.state、不堆历史栈），URL 参数名与格式与现状完全一致，深链与分享不失效。挂载时不同步（深链保持原样）。
- 重同步：`initial` 的派生 key（有 `hrefFor` 时为 `hrefFor(initial)`，否则为其 JSON）变化时（筛选 GET 导航、深链进入），整组栈重置为 `initial`——与 `useReviewSectionSelection` 按值重同步相同。
- 浏览器后退回到翻页前的 URL（replaceState 语义），与审核分区现状一致；上一页按钮是主回退入口。
- 该 hook 不拥有 SWR/fetch；查询仍由各页 Data 组件经既有 `hooks.ts` 发起。

### 数据接线（各页 Data 组件）

- 游标来源从"服务端 query prop 直接透传"改为 hook 栈顶：SWR 查询用 `{ ...query, cursor: pages.cursors.<lane> }`。
- 全部管理区/审核列表 SWR hook 加 `keepPreviousData: true`（SWR 2.4.1，仓内已有用法）：翻页时 `data` 保持上一页内容、`isLoading` 为 true，列表与分页条保持挂载、按钮禁用；冷加载仍显示加载面板；错误走既有 `AdministrationStaleData` / `ReviewStaleData` 横幅（列表保留可见）。
- 展示组件（`PackageGovernance`、`PublisherList`、`CleanupSection`、`ReleaseGovernance`、`PublisherDetail` 各节、`ReviewQueue`、`PublicationOperations`）改为 `pager?: ReactNode` 槽位渲染在列表末尾，删除 `nextHref` / `hasPreviousPage` / `onNextPage` / `onPreviousPage` 等分页 props；Data 组件用 `WorkshopListPager` 构造（`pending = isLoading`）。
- 失败面板的 `returnTo` 改用当前游标（`hrefFor(pages.cursors)`）构造。
- 筛选表单维持 GET 导航，不改造为客户端状态；表单不带游标参数，提交后 URL 无游标 → hook 重置回第一页。
- URL 参数名与格式、API 路径、read model、路由 builder、页面查询解析器全部不变；数据库与后端零改动。

### 逐页迁移范围

| 页面 | 泳道 | URL 同步 |
|---|---|---|
| 内容管理 `/admin/packages` | 1 | ✓（`packageGovernanceRoute`） |
| 版本管理 `/admin/packages/[id]` | 1 | ✓（`packageReleaseGovernanceRoute`） |
| 发布者管理 `/admin/publishers` | 1 | ✓（`publisherAdministrationListRoute`） |
| 发布者详情 `/admin/publishers/[id]` | punishments/releases/roles | ✓（`publisherAdministrationDetailRoute`；一条合并 SWR 查询不变） |
| 清理异常 `/admin/cleanup` | uploads/privateObjects/publications | ✓（`cleanupAdministrationRoute`） |
| 审核队列 `/workshop/review` 待审核提交 | 1 | ✓（`reviewQueuePagePath`） |
| 审核队列 `/workshop/review` 发布任务 | 1 | ✗（无既有 URL 契约，活动队列深链意义有限；纯内存栈，复用同一 hook 不传 `hrefFor`） |
| 审核详情各清单分区 | offset 栈 | 维持现状，经 `ConsumerReleaseInventoryPager` 委托自动统一视觉 |

## [S3] Out of Scope

- 卡片清单页维持整页直出、不加分页（用户决策：只读核对页完整性优先，组件默认折叠，当前规模可控）。
- 清理异常 private-objects / publications 两条泳道的排序键 `plannedAt` 为状态推导值，清理项重试或状态变化后会在升序中前后移动，跨页可能出现重复或跳过——接受该漂移（用户决策：接受漂移、改动最小、不动数据库）；uploads 泳道按不可变的 `uploadDeadlineAt` 排序无此问题。
- 后端 keyset（`limit + 1`）、游标条件、API/URL 契约、数据库 schema 均不动。
- 审核详情非模态分区 URL 中被接受但忽略的 `offset`（无 producer 的空转契约）保持现状。
- 公开目录（registry）的虚拟化瀑布流分页与其 ISR/URL 约束不受影响。

## Tasks

- [ ] T1: 新增 `WorkshopListPager` 并统一分页样式 — acceptance: 组件单测覆盖"双不可用返回 null、pending 禁用、回调触发、caption 渲染"；`ConsumerReleaseInventoryPager` 改为委托且消费端/审核分区测试仍绿；三处重复分页样式规则删除、收敛进 `primitives.css` (covers: S2 共享分页展示原语)
- [ ] T2: 新增 `useCursorPages` — acceptance: 单测覆盖 advance/previous/canPrevious、hrefFor 的 replaceState 同步、initial 变化整组重置、省略 hrefFor 时绝不写地址栏 (covers: S2 共享游标栈 hook)
- [ ] T3: 迁移内容管理与发布者管理 — acceptance: 两页均有上一页/下一页；翻页不触发 RSC 导航且列表保持挂载（pending 禁用）；筛选提交回到第一页；深链游标 URL 直达该页；jsdom 测试更新 (covers: S2 数据接线; depends: T1, T2)
- [ ] T4: 迁移版本管理与发布者详情（三泳道） — acceptance: 三列表独立翻页互不串扰、URL 各自游标同步、一条合并 SWR 查询行为不变；测试更新 (covers: S2 逐页迁移范围; depends: T1, T2)
- [ ] T5: 迁移清理异常（三泳道） — acceptance: 三条泳道独立翻页与 URL 同步，行为同 T4；测试更新 (covers: S2 逐页迁移范围; depends: T1, T2)
- [ ] T6: 迁移审核队列（待审核提交 + 发布任务 + `PublicationOperations` 槽位） — acceptance: 队列上一页/下一页可用；发布任务翻页行为不变、控件与全局一致；测试更新 (covers: S2 逐页迁移范围; depends: T1, T2)
- [ ] T7: 回归验证 — acceptance: `pnpm --filter @daoyuan/workshop test:unit` 全绿；`pnpm typecheck` PASS；变更文件 eslint PASS；`pnpm validate:module-boundaries` PASS (covers: S2 数据接线; depends: T3, T4, T5, T6)
