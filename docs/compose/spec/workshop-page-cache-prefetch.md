---
feature: workshop-page-cache-prefetch
status: delivered
updated: 2026-08-10
branch: compose/workshop-page-cache-prefetch
commits: a4e5a052c..abebbb3a8
---

# Workshop Page Cache and Intent Prefetch

## Report

**What was built** — Workshop 公开页面从「几乎全量 no-store」转为显式缓存策略 + 意图预取。
`/workshop/configurations` 与 `/workshop/access-gate/{denied,preparing}` 成为 SSG
（`force-static` + `revalidate=false`，一年 CDN TTL）；`/workshop/packages/:packageId`、
`/workshop/packages/:packageId/releases/:version`、`/workshop/publishers/:publisherId` 成为
惰性 ISR（`revalidate=300`，MISS 时 Worker 渲染一次，CDN 缓存 + SWR）。公开目录页的
query/type/cursor 全部移入客户端 nuqs URL 状态（筛选、分页不再触发页面导航，非法值回退默认），
服务端只渲染默认投影；分页聚焦/播报改为内存 pending 状态。固定路由 `/workshop` 因
Next 16 会在构建期预渲染声明 `revalidate` 的固定路由（构建期无法访问 Registry），保持
`force-dynamic`，并已写入 D1 契约。

`IntentLink`/`IntentPrefetchLink` 提取到 `@daoyuan/ui/intent-prefetch-link`，wiki 全部使用点
切换为包导入（行为零变化，5 个测试保持）；`WorkshopHeader` 桌面导航、抽屉、创作 CTA 与
`WorkshopMobileShell` 标签栏全部接入 `prefetchMode="full"` 意图预取——空闲页面零导航 RSC，
hover/触摸只扇出目标路由，点击复用完整 RSC。移动端菜单新增共享的
`useMobileShellThemeMenuItem`（`@daoyuan/ui/mobile-shell`），wiki 与 workshop 同步获得
亮色模式切换。新增 production-only 网络预算 E2E 锁住空闲零请求、单目标意图与缓存策略分界。

**Verification** — `pnpm check:affected` 41/41（wiki 1512 passed，workshop 3381 passed，
module boundaries 3300 sources）；`pnpm build:cloudflare` 5/5、`pnpm build:vercel` 5/5；
Cloudflare 生产产物（vinext build + wrangler dev）头探测：configurations/access-gate RSC
`CDN-Cache-Control: public, max-age=31536000, stale-while-revalidate=31536000` + `Cache-Tag`，
packages RSC `max-age=300`，dashboard RSC `no-store` 且无 CDN 头；`e2e/workshop-prefetch-budget.spec.ts`
2/2（`PLAYWRIGHT_BASE_URL` 指向本地生产产物 + `DAOYUAN_PREFETCH_BUDGET_E2E=true`）。聚焦测试：
wiki `IntentLink.test.tsx` 5/5，workshop shell 33/33，registry + local-preview 885/885，
registry 客户端/筛选/分页/hook 45/45。

**Journey log**

- vinext 的 mounted-slot no-store 缺陷只影响拦截式路由；workshop 无命名 slot，全部 RSC 都是
  canonical 变体，可直接缓存——根因是未声明策略（`?` 分类 ≠ static）。
- Next 16 在构建期预渲染所有声明 `revalidate` 的固定路由（`build/index.js`），而构建期无法访问
  Registry；动态区段路由（packages/publishers）无 `generateStaticParams` 则不预渲染，惰性 ISR
  在两条交付线上成立。公开目录因此保持 `force-dynamic`。
- 本地 `build:vercel` 门槛无 Registry 密钥，是固定路由不能 ISR 的直接证据；wiki 的 ISR 页面
  全部有构建期 catalog 数据，repo 先例一致。
- 无 prefetch inlining 的生产构建中，`full` 意图预取会先取 loading shell 再取完整 RSC（同一目标
  两个请求）；预算 E2E 按「只扇出目标 + 完整 RSC 只取一次」断言，而非硬编码单请求。
- 客户端 nuqs 状态下，筛选范围变更必须同时清除 keyset cursor，否则 Registry 拒绝
  scope/cursor 不匹配（评审发现的关键回归，已在 hook 层修复并加回归测试）。

## [S1] Problem

Workshop 公开页面当前几乎全量 `no-store`（本地探测：`/workshop/`、`/workshop/configurations`
均返回 `Cache-Control: no-store`）。根因是 vinext 对未声明缓存策略的路由一律按待定动态处理：
`resolveAppPageRscResponsePolicy` 在无 `revalidate` / `force-static` / `force-dynamic` 时返回空策略，
CDN adapter 将其归一为 `no-store`。静态安全的页面（如 `/workshop/configurations`）也必须显式声明
策略才会被缓存（见 `docs/reports/2026-08-10-workshop-prefetch-cache-investigation.md`）。

同时，`WorkshopHeader` 的 4 个导航 `Link` 全部使用默认视口预取，每次页面加载发出 2–4 个 no-store
RSC 预取：CDN 不可缓存、Router Cache 只能复用 loading shell、点击仍需第二次完整 RSC。

## [S2] Design

### D1 公开页面显式缓存策略

vinext 的 CDN 策略契约（wiki 已交付并验证，见 `docs/compose/spec/modal-static-assets.md` S2/S4）：

- 可缓存页面输出 `Cache-Control: public, max-age=0, must-revalidate` +
  `CDN-Cache-Control: public, max-age=<route-ttl>, stale-while-revalidate=<seconds>` + `Cache-Tag`；
- 动态/鉴权/无策略页面保持 `Cache-Control: no-store`，无 `CDN-Cache-Control`/`Cache-Tag`。

逐路由策略：

| 路由 | 策略 | 声明 |
| --- | --- | --- |
| `/workshop/configurations` | SSG | `dynamic = 'force-static'` + `revalidate = false` |
| `/workshop/access-gate/{denied,preparing}` | SSG | `dynamic = 'force-static'` + `revalidate = false` |
| `/workshop`（公开目录） | 动态 | `dynamic = 'force-dynamic'`（见下） |
| `/workshop/packages/:packageId` | ISR | `revalidate = 300` |
| `/workshop/packages/:packageId/releases/:version` | ISR | `revalidate = 300` |
| `/workshop/publishers/:publisherId` | ISR | `revalidate = 300` |
| `/workshop/dashboard`、`/workshop/create*`、`/workshop/drafts*`、`/workshop/admin*`、`/workshop/review*`、`/workshop/api/**` | no-store | 不变（鉴权/写操作） |

包/发布者/版本页数据来自运行时 R2 物化 Registry，构建期不可得，因此只用惰性 ISR
（MISS 时 Worker 渲染一次，CDN 缓存 + SWR 后台再验证），不引入 `generateStaticParams`。

**固定路由的 Vercel 限制**：Next 16 会在构建期预渲染所有声明 `revalidate` 的固定路由
（`build/index.js`：`if (!isDynamic) { staticPaths.set(...) }`），而构建期无法访问 Registry
（本地 `build:vercel` 与 CI 都不具备运行时密钥），因此 `/workshop` 不能声明 `revalidate`；
同时该页已无任何动态 API 访问，Next 会把无 `revalidate` 的固定路由也判定为可静态生成，
必须显式 `dynamic = 'force-dynamic'`。动态区段路由（packages/releases/publishers）没有
`generateStaticParams`，不会被构建期预渲染，运行时惰性 ISR 在两条交付线上都成立。
公开目录因此保持动态/no-store（与 wiki S4 中 `/` 等固定动态路由一致），其余收益不变。

### D2 目录与发布者页 searchParams 客户端化（nuqs）

服务端页面读取 `searchParams` 会使路由标记动态（`app-page-search-params-observation` →
`markDynamicUsage`），即使声明 revalidate 也不会写入缓存。因此：

- workshop 根布局增加 `<NuqsAdapter>`（与 wiki 一致），`package.json` 增加 catalog 依赖 `nuqs`。
- 新增共享客户端 hook `useDirectoryQueryState()`（`@/modules/registry/ui/client`）：
  - `query`：`parseAsString`，空串归一为 `null`，超过 `MAX_REGISTRY_SEARCH_QUERY_CHARS` 或
    `registrySearchQuerySchemaV1` 校验失败时回退 `null`；
  - `type`：`parseAsStringLiteral(['all','dlc','mod']).withDefault('all')`；
  - `cursor`：`parseAsString`，`opaqueRegistryCursorSchemaV1.safeParse` 失败时回退 `null`；
  - 返回 `{ query, type, cursor, isDefault, setQuery, setType, setCursor }`，
    URL 写入统一走 nuqs（shallow replace）；`setQuery`/`setType`（范围变更）同时清除
    `cursor` 键，避免分页游标越过其筛选范围（Registry 拒绝 scope/cursor 不匹配）；
    `useRegistryCursorState` 额外提供 `clearCursor` 供该清除复用。
- 发布者页新增同构的 `cursor` 读取（`useRegistryCursorState`），
  服务端页面与 `generateMetadata` 不再读取 `searchParams`。
- `DirectoryFilters`（桌面 GET form）与 `DirectoryMobileChrome`（移动端顶栏搜索/类型菜单）
  改为同一 nuqs 状态源：提交/输入即更新 URL，不清除其余键；「清除」重置全部键。
- 分页（`DirectoryPagination`/发布者分页）：保留带注释的锚点（`data-registry-pagination-next`），
  左键点击截获为 nuqs `setCursor` 的客户端浅更新（新标签页/中键保持原服务端导航语义）；
  `useRegistryPaginationFocus` 从 sessionStorage+导航方案改为内存 pending 状态：
  点击分页后记下期望路径，`ready && currentPath === expectedPath` 时聚焦结果标题并播报
  announcement（键盘与辅助技术行为不变）。
  - 注(2026-09-17，取代本文件所有 URL 游标/分页描述，superseded)：目录改为虚拟化瀑布流
    （`useDirectoryCollection` 走完游标链）后已无分页渲染点与页位置：`RegistryPagination`、
    `useRegistryPaginationFocus`、`.c-pub-pagination`、`useRegistryCursorState`、筛选与排序的
    cursor 清除逻辑、两页「回到…开头」按钮及其 `?cursor=` 读取全部删除；本文件其它位置的
    `cursor` URL 契约、GET 表单参数名与「分页走客户端状态」条目同样不再现行。遗留的
    `?cursor=` 参数不再被读取，也不影响 ISR projection 复用判断。
- 服务端目录/发布者页只渲染**默认投影**（`query=null, type='all', cursor=null`）；客户端
  `usePinnedConsumerProjection` 在非默认 URL 状态下以 `null` 种子进入 loading，再由客户端
  registry session 取数（现有 `ConsumerMissingContent` 路径）。
- 行为边界：非法 query/type/cursor 由 404 改为回退默认视图（与 wiki Gallery 的 clamp 语义一致）；
  `public-page-routes.test.tsx` 相应更新。

### D3 意图预取（提取共享组件）

- 将 wiki 的 `IntentLink` / `IntentPrefetchLink` 原样迁移到
  `packages/ui/src/components/intent-prefetch-link.tsx`，经 `@daoyuan/ui/intent-prefetch-link`
  导出（`IntentLink`、`IntentPrefetchLink`、`IntentLinkProps`、`IntentPrefetchLinkProps`）。
  语义不变：默认 `prefetch={false}`，intent（mouse/focus/touch）期间按 `auto`（null）/`full`（true）
  激活，intent 结束或目标变化撤销资格，触摸后兼容鼠标/聚焦事件不复活。
- wiki 全部使用点切换为包导入：`shared/ui/index.ts`、`WikiMainNavigationLink`、`WikiRouteHeader`、
  `LoreDirectory`、`LoreDirectoryPages`、`MarkdownSection`、`CharacterCard`、
  `ChangelogCharacterLink`；`IntentLink.test.tsx` 改从包导入（行为回归覆盖保留在 wiki）。
  `WikiMainNavigationLink`（pending marker + `full`）留在 wiki。
- `WorkshopHeader` 桌面导航 4 链接、移动抽屉链接、创作中心按钮链接，以及
  `WorkshopMobileShell` 标签栏 `linkComponent` 全部改用 `IntentPrefetchLink` + `prefetchMode="full"`
  （与 wiki 主导航一致；鉴权页 hover 的完整渲染成本为有界读模型查询，点击直接复用）。
  embed 模式下 `target="_blank"` 的管理链接保持新窗口语义，不特殊处理预取。

### D4 移动端主题切换同步

- `@daoyuan/ui/mobile-shell` 新增 `useMobileShellThemeMenuItem`：内部使用
  `useThemeMode()`（`@daoyuan/ui/theme`），渲染 `kind: 'toggle'` 的亮色模式条目
  （label「亮色模式」、Sun 图标、checked = light）。
- wiki 与 workshop 的 `menuFooterItems` 都改用它（消除分叉）；workshop 移动菜单因此获得
  亮色模式切换，与 wiki 行为一致。

### D5 网络预算 E2E

新增 `e2e/workshop-prefetch-budget.spec.ts`（production-only，`DAOYUAN_PREFETCH_BUDGET_E2E === 'true'`
门控，参照 `e2e/wiki-prefetch-budget.spec.ts`）：

1. 空闲页面（如 `/workshop/`）零导航 RSC；hover 只触发目标完整 RSC（`next-router-prefetch` 为空、
   segment-prefetch 为空）；点击后该目标无第二次 RSC。
2. 缓存策略分界：`/workshop/configurations` 的 canonical RSC 返回
   `Cache-Control` 含 `max-age=0`、`CDN-Cache-Control` 含 `max-age`、带 `Cache-Tag`；
   `/workshop/packages/:packageId`（如 `dlc:daoyuan.core`）为有限 ISR；
   `/workshop/dashboard` RSC 为 `no-store` 且无 `CDN-Cache-Control`/`Cache-Tag`。

## [S3] Out of Scope

- Phase 3：发布完成时的 Cache-Tag purge（`revalidateTag`）与 cron 页面再渲染，不在此次实施。
- 私有页面与 `/workshop/api/**` 的 no-store 边界不放松。
- 不改 URL 结构、数据契约、GET 表单参数名（`query`/`type`/`cursor` 保持不变）；
  唯一行为变化是非法筛选值的 404 → 默认视图回退（D2）。
- 不修改 vinext 补丁、不引入 prerender、不改 Cloudflare/Vercel 部署配置。
- `WikiMainNavigationLink` 的 pending marker 样式与 CSS 类不共享、不迁移。

## Tasks

- [x] T1: 提取 `IntentLink`/`IntentPrefetchLink` 到 `@daoyuan/ui/intent-prefetch-link` 并切换 wiki 全部使用点 — acceptance: 包导出两组件与类型；wiki 8 个使用点与 `IntentLink.test.tsx` 改从包导入；`pnpm --filter @daoyuan/wiki exec vitest run src/shared/ui/IntentLink.test.tsx` 全部通过，wiki 行为无变化 (covers: D3)
- [x] T2: `WorkshopHeader` 与 `WorkshopMobileShell` 接入 full 意图预取 — acceptance: 桌面 4 导航链接、抽屉链接、创作中心按钮链接、移动标签栏默认 `prefetch=false`，hover/聚焦/touch 后转为 `prefetch=true`；`WorkshopHeader.test.tsx`/`WorkshopMobileShell.test.tsx` 断言 prefetch 切换与调用方事件保留 (covers: D3; depends: T1)
- [x] T3: `MobileShellThemeToggleItem` 共享组件并接入两站移动菜单 — acceptance: `@daoyuan/ui/mobile-shell` 导出该组件；wiki 与 workshop 的 `menuFooterItems` 均改用它；workshop 移动菜单出现亮色模式 toggle 且可切换主题，wiki 行为不变 (covers: D4)
- [x] T4: 公开页 SSG 策略（configurations、access-gate denied/preparing） — acceptance: 三个页面声明 `dynamic = 'force-static'` + `revalidate = false`；本地生产产物探测返回 `CDN-Cache-Control: public, max-age=31536000...` 与 `Cache-Tag`，HTML 与 RSC 均可缓存 (covers: D1)
- [x] T5: 目录/发布者 searchParams 客户端化（nuqs）并为 Registry 动态区段页 ISR — acceptance: `/workshop` 声明 `dynamic = 'force-dynamic'`（固定路由 ISR 在 Vercel 构建期需要 Registry，不可行）、`/workshop/packages/:packageId`、`/workshop/packages/:packageId/releases/:version`、`/workshop/publishers/:publisherId` 声明 `revalidate = 300`；服务端页面与 `generateMetadata` 不再读取 `searchParams`；`useDirectoryQueryState` 对非法 query/type/cursor 回退默认；筛选（桌面 form + 移动 chrome）与分页走客户端状态；分页聚焦/播报在无导航更新下保持；`public-page-routes.test.tsx` 与相关组件测试更新并通过 (covers: D1, D2)
- [x] T6: 网络预算 E2E（`e2e/workshop-prefetch-budget.spec.ts`） — acceptance: 本地生产产物 + `DAOYUAN_PREFETCH_BUDGET_E2E=true` 下 3 个场景通过：空闲零导航 RSC、hover 单目标完整 RSC 且点击复用、canonical 静态/ISR 可缓存 vs dashboard no-store (covers: D5; depends: T2, T4, T5)
- [x] T7: 交付验证与收尾 — acceptance: `pnpm check`（affected：workshop + wiki typecheck/lint/test、module boundaries）、`pnpm build:cloudflare`、`pnpm build:vercel` 通过；生产产物头探测记录各公开页/鉴权页缓存策略；spec 收尾 `status: delivered` 并记录提交区间 (covers: D1–D5; depends: T1–T6)
