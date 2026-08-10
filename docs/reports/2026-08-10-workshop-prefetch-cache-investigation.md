# Workshop 预取与页面缓存排查报告（2026-08-10）

结论先行：workshop 目前「几乎全量 no-store」的根因**不是** vinext 的 mounted-slot 缺陷，而是
**所有公开页面都没有声明任何缓存策略**（`revalidate` / `dynamic = 'force-static'`）。vinext 对
未声明策略的路由一律按待定动态（pending dynamic）处理并输出 `no-store`，即使页面本身是纯静态。
导航栏 4 个页面中，公开目录与本地预览两个页面**可以合理支持 SSG/ISR**（公开目录需先做一处
searchParams 客户端化改造）；创作中心与管理中心因鉴权不可缓存，必须保持 no-store。预取浪费的
解法与 wiki 已交付方案一致：显式缓存策略 + 意图式预取（intent prefetch）。

排查全程只读（仅本地构建验证），工作区除构建产物 `apps/workshop/dist`（git-ignored）外保持干净。

## 1. 现状证据

### 1.1 生产构建分类（`vinext build`，2026-08-10 本地复现）

```
Route (app)
┌ ? /workshop
├ ? /workshop/access-gate/denied
├ ? /workshop/access-gate/preparing
├ ? /workshop/admin/card-manifests
├ ? /workshop/admin/packages          ← 管理中心的列表页被分类为 Unknown
├ ? /workshop/admin/publishers
├ ? /workshop/configurations          ← 本地预览被分类为 Unknown
├ ƒ /workshop/dashboard               ← 创作中心 Dynamic
├ ƒ /workshop/drafts/:draftId/**
├ ƒ /workshop/create{,/dlc}
├ ƒ /workshop/packages/:packageId     ← 公开包详情 Dynamic
├ ƒ /workshop/packages/:packageId/releases/:version
├ ƒ /workshop/publishers/:publisherId
├ ƒ /workshop/review/**
└ λ /workshop/api/**（全部 Dynamic）
```

`?`（Unknown）与 `ƒ`（Dynamic）在运行时都解析为 no-store，见 1.2。

### 1.2 vinext 策略解析（生产代码路径）

`node_modules/vinext/dist/server/app-page-response.js` → `resolveAppPageRscResponsePolicy`：

```js
if (options.isForceDynamic || options.dynamicUsedDuringBuild) return { cacheControl: NO_STORE };
if (options.revalidateSeconds === 0) return { cacheControl: NO_STORE };
if ((options.isForceStatic || options.isDynamicError) && !options.revalidateSeconds
    || options.revalidateSeconds === Infinity) return { cacheControl: STATIC, cacheState: "STATIC" };
if (options.revalidateSeconds) return { cacheControl: buildRevalidateCacheControl(...), cacheState: "MISS" };
return {};   // ← 未声明任何策略：无 Cache-Control
```

无策略时 `app-page-cache-finalizer.js` 走 `applyPendingDynamicCdnHeaders` →
`cdn-adapter.runtime.js` 的 `buildResponseHeaders`：`!input.cacheControl → Cache-Control: no-store`。
**所以 `?` 分类 ≠ 可静态化，未声明策略 = no-store，这是 workshop 全量 no-store 的直接原因。**
静态安全的页面（如 `/workshop/configurations`）也必须显式声明策略才会被缓存。

### 1.3 运行时验证（本地 dev，与 wiki 对照）

| 请求 | workshop dev | 说明 |
| --- | --- | --- |
| `/workshop/` | `Cache-Control: no-store, must-revalidate` | 公开目录 |
| `/workshop/configurations` | `Cache-Control: no-store` | 纯静态页面，仍 no-store |
| `/workshop/dashboard` | `Cache-Control: no-store, must-revalidate` | 鉴权页 |
| `/workshop/admin/packages` | `Cache-Control: no-store, must-revalidate` | 鉴权页 |
| wiki `/v53`（对照，dev 亦全 no-store） | `no-store, must-revalidate` | dev 不验证生产缓存行为，仅佐证 |

### 1.4 「slot RSC 只能 no-store」与 workshop 的关系

- vinext 对 **mounted-slot 变体** RSC 一律 no-store（`applyMountedSlotRscNoStoreHeaders`），这是
  wiki 拦截式 modal 路由的隔离边界，wiki 也明确保留该行为（`modal-static-assets.md` S4：
  「mounted-slot RSC stays `no-store`」）。
- mounted-slot 只统计**非 children 的命名 slot**（`app-elements.js` `getMountedSlotIds` 过滤
  `parsed.name !== "children"`）。workshop **没有任何拦截路由/命名 slot**，客户端
  `X-Vinext-Mounted-Slots` 恒为空 → workshop 的全部 RSC 请求都是**无上下文的 canonical 变体**，
  完全处于可缓存范围内。该 vinext 缺陷对 workshop 导航页**不构成障碍**。
- 共享补丁 `patches/vinext@1.0.0-beta.5.patch`（wiki 的 `fix(vinext): apply CDN policy to static RSC`
  hunk）已在 monorepo 全局生效：缓存命中的 canonical RSC 会正确带出 CDN 策略头。**workshop 无需再打补丁。**

## 2. 逐页结论

| 页面 | 当前 | 缓存能力 | 前置条件 |
| --- | --- | --- | --- |
| `/workshop`（公开目录，导航） | no-store | **ISR** | 必须把 `searchParams`（query/type/cursor）移入客户端；服务端不再读 searchParams |
| `/workshop/configurations`（本地预览，导航） | no-store | **SSG** | 无阻塞；补 `force-static` + `revalidate = false` 即可 |
| `/workshop/dashboard`（创作中心，导航） | no-store | 不可缓存 | `headers()` + DB 鉴权数据，必须保留 no-store |
| `/workshop/admin/packages`（管理中心，导航） | no-store | 不可缓存 | `force-dynamic` 鉴权布局，必须保留 no-store |
| `/workshop/packages/:packageId` | no-store | **ISR** | 无 searchParams；惰性 ISR 即可 |
| `/workshop/packages/:packageId/releases/:version` | no-store | **ISR** | 同上 |
| `/workshop/publishers/:publisherId` | no-store | **ISR** | 需把 `cursor` 分页移入客户端 |
| `/workshop/access-gate/{denied,preparing}` | no-store | **SSG** | 无阻塞 |
| `/workshop/api/**` | no-store | 不可缓存 | 保持现状 |

说明：

- **不可用 SSG 的场景**：包/发布者页的数据来自运行时 R2 物化 Registry，构建期不可得，
  不能 `force-static`（会触发构建期静态渲染失败）；只能用 `revalidate = N` 的惰性 ISR
  （MISS 时 Worker 渲染一次，此后 CDN 缓存，SWR 后台再验证）。
- **searchParams 即动态**：vinext 对页面内 `await searchParams` 打动态标记
  （`app-page-search-params-observation.js` → `markDynamicUsage`），即使声明 revalidate 也会在
  渲染后 `consumeDynamicUsage()` 为真而跳过缓存写入。wiki 的 S4 契约同样把
  「request-search-param pages」留在动态组。因此 `/workshop` 与发布者页要 ISR，
  必须先消除服务端 searchParams 读取。
- 客户端能力已具备：`usePinnedConsumerProjection`（`registry/ui/client`）以客户端
  registry session 为主数据路径，服务端 initialProjection 只是种子；客户端可自行读取
  `/workshop-static/registry/v1/current.json` 与签名 Index。目录过滤目前是
  `DirectoryFilters` 的 GET form 提交（服务端导航），改造方向与 wiki Gallery 的
  client URL state（nuqs）一致。

## 3. 预取浪费的具体形态

- `WorkshopHeader`（`modules/shell/ui/WorkshopHeader.tsx`）渲染 4 个导航 `Link`，全部使用默认
  `prefetch={null}`，且 Header 位于所有页面共享的 `/workshop/layout.tsx`。
- Next.js 16 / vinext 默认视口预取对带 `loading.tsx` 的动态路由只取 **loading shell** RSC
  （wiki HAR 实测：11.4 KB shell，点击后再取 79.3 KB 完整 RSC）；`prefetch={true}` 才取完整 RSC。
- workshop 的 configurations / dashboard / admin 均有 `loading.tsx`，因此**每次页面加载都会发出
  2–4 个 no-store RSC 预取请求**：CDN 不可缓存、Router Cache 只能复用 shell、点击仍需第二次完整
  RSC。这正是「预取大量无法使用和缓存的 no-store rsc 请求」的来源。
- wiki 已交付的同款解法（`modal-static-assets.md` S7 + `IntentPrefetchLink`）：
  导航链接默认 `prefetch={false}`（不参与视口批量预取），鼠标/键盘/触摸意图到达时才启用
  该链接的预取；主导航用 `full`（完整 RSC），其余列表用需求驱动策略。意图结束或目标变化后
  撤销后续资格，已完成的预取仍可被点击复用。

## 4. 建议实施计划

### Phase 1：公开页面显式缓存策略（收益主体）

1. `/workshop/configurations`、`/workshop/access-gate/*`：`export const dynamic = 'force-static'` +
   `export const revalidate = false`（SSG，一年 CDN TTL）。
2. `/workshop/packages/:packageId`、`/workshop/packages/:packageId/releases/:version`、
   `/workshop/publishers/:publisherId`：`export const revalidate = 300`（惰性 ISR；发布频率低，
   SWR 兜底；数值可后续按发布节奏调整）。
3. `/workshop`（公开目录）：把 query/type/cursor 的读取与 URL 写入移入客户端组件
   （参照 wiki Gallery 的 nuqs 用法；`DirectoryFilters` 改为客户端表单），服务端只渲染默认投影，
   声明 `export const revalidate = 60`（目录页「最新发布」的新鲜度要求更高）。
4. 验证：`pnpm build:cloudflare` 产物上逐个探测公开页 RSC 的
   `Cache-Control: public, max-age=0, must-revalidate` + `CDN-Cache-Control: public, max-age=N,
   stale-while-revalidate=…` + `Cache-Tag`；鉴权页保持 `no-store`。

### Phase 2：导航意图预取（消除 no-store 预取浪费）

5. 将 wiki 的 `IntentPrefetchLink`/`IntentLink`（`apps/wiki/src/shared/ui/`）提取到共享包
   （wiki + workshop 两个交付单元消费，符合仓库边界规则），wiki 与 workshop 同时切换。
6. `WorkshopHeader` 的 4 个导航链接改用意图预取：
   - 公开目标（`/workshop`、`/workshop/configurations`）：意图时 `full`（Phase 1 后命中 CDN）；
   - 鉴权目标（`/workshop/dashboard`、`/workshop/admin/packages`）：意图时 `auto`（仅 loading
     shell）或 `full`，权衡 hover 渲染成本与点击复用收益（wiki 主导航统一用 `full`，workshop
     鉴权页有 DB 读取，建议 `auto`）。
7. 参照 `e2e/wiki-prefetch-budget.spec.ts` 增加 workshop 网络预算测试：空闲页面零导航 RSC；
   意图只触发目标；公开 RSC 可缓存、鉴权 RSC no-store。

### Phase 3（可选，后续）

8. 发布完成时通过 Cache-Tag `revalidateTag` purge 公开页（CDN adapter 已支持
   `cache.purge({ tags })`），把「新发布立即可见」从 revalidate 窗口提升为即时。
9. 2 小时 cron（`runWorkshopScheduledMaintenance`）可顺带触发公开页再渲染，收敛 SWR 漂移。

## 5. 风险与边界

- 目录/发布者页的 searchParams 客户端化是唯一有 UI 行为影响的改动（URL 语义保持不变，
  GET 表单行为保留），需要覆盖深度链接、清除筛选、分页聚焦的回归测试。
- ISR 页面在部署后/驱逐后/冷区首次请求会回源渲染一次（wiki S6 已接受的运营权衡）。
- 私有页与全部 API 路由的 no-store 边界不放松；不改变任何 URL、路由结构、数据契约。
