---
feature: gallery-topn-ssr-and-rankings
status: delivered
updated: 2026-08-07
branch: compose/gallery-topn-ssr-and-rankings
commits: 3423c6c42..4593b9797
---

# Gallery TopN SSR 与 applause 周月年排行榜

## Report

**What was built** — Gallery 的"上周 Top N"首行从客户端周榜 API 改为 SSR:服务端在 `loadVersionGalleryData` 内按版本读取上一周快照,经 strict-previous 的 `resolveFeaturedTopByVersion` 解算后随 `GalleryData.featuredTop` 进入 RSC;任何失败(构建期无运行时配置、Redis 不可达、单版本数据集异常)都映射为 `unavailable`,不渲染首行、不抛错、不 toast。weekly HTTP 协议升到 Envelope v3,body 与 `X-Applause-Featured-Top` header 彻底移除 `featuredTopByVersion`(flat v1 / Envelope v2 历史 reader 迁移时剥离),Runtime Cache 快照只存周计数、cache key 不再含 dataset 指纹,客户端 store 与 `mergeFeaturedTopByVersion`/toast 三层逻辑全部删除。新增 `/applause/rankings` 落地页(上周 Top 5 预览 + 周/月/年历史索引)与 weekly/monthly/yearly 三个 ISR 排行榜路由(generateStaticParams 枚举自 2026-07 起的已闭卷周期,dynamicParams 兜底新周期首访)。Gallery 与排行榜页面加 `revalidate = 604800`(年榜 2592000),Cloudflare Worker 新增每周日 16:05 UTC 的 cron trigger,`scheduled()` 经内部派发调用受 `APPLAUSE_CRON_TOKEN` 保护的 revalidate route,逐个失效 Gallery 版本页与排行榜 layout;Vercel 线不配 cron,只靠 revalidate 兜底。

**Verification** — `pnpm --filter @daoyuan/catalog test` 161 passed;`pnpm --filter @daoyuan/wiki test` 1429 passed (34 skipped);`pnpm --filter @daoyuan/wiki typecheck` PASS;`pnpm --filter @daoyuan/wiki lint` PASS;`pnpm validate:module-boundaries` PASS (3257 sources);`pnpm --filter @daoyuan/wiki build:cloudflare` PASS(build 报告 `/:version (604800s)` 与三个 board 路由标记 ISR);`pnpm build:vercel` PASS;`pnpm check` 42/42 tasks PASS(首轮有一次与改动无关的 lore 搜索用例在满载下 flake + workshop 进程被杀,重跑全绿)。

**Journey log** — ① 首版把 `parseApplauseWeeklyResponse` 保留 `publishedVersionKeys` 参数,typecheck 报 unused;协议层的 wire reader 在 v3 迁移后只剩 `parseFeaturedTop`(S2.4 指定的 `'current'`→unavailable 迁移点),保留为独立 value reader。② vinext 的 `cacheTag` 只在 "use cache"/unstable_cache 作用域内生效(CDN adapter 的 Cache-Tag 只来自 render 期隐式 path tags),页面级 tag 名 `applause-featured-top` 在无 data adapter 的 CF 线上不可落地,改为 cron 路径级 `revalidatePath`(经 CDN adapter 的 tag purge 端到端验证有效);tag 相关字样留在 spec 仅作历史记录。③ `scheduled()` 内部派发最初设计为 self-fetch 公开 URL,改为直接 `handler.fetch` 注入合成 Request——同一 worker 内带请求上下文(含 `ctx.cache`),免去公网往返与 origin 变量依赖。④ 模块边界:board 类型最初放 applause server 模块,`catalog.applause.ui`(client 类)引用它触发边界错误,把 DTO 类型下沉到 `catalog.applause.application`(browser-safe)解决。⑤ 周界枚举用 origin 日 2026-07-01(周三,ISO 周 W27)起每 7 天步进,`getBeijingPeriods` 自然产出连续 weekId;落地页预览按 S2.7 的最小读法只做"上周"(周/月/年三预览是另一种读法,未采用)。

## [S1] Problem

1. Gallery 上周 TopN 当前由客户端从 `GET /api/v1/characters/applause/rankings/weekly` 拉取,与本周 rank 徽标共享同一响应 body 与缓存策略(`public, max-age=0, must-revalidate` + `s-maxage=11`)。TopN 的内容在该周内不可变,却被迫与短 TTL 徽标耦合,无法获得浏览器级或 CDN 级长缓存。
2. 客户端 `use-gallery-ordering` 从 weeklyRanking 合并 featuredTop,失败时由 `useRetainedWeeklyRanking` + `mergeFeaturedTopByVersion` 跨 revalidation 兜底,辅以 `unavailableTopNoticeWeeksByDocument` 的 WeakMap toast 去重;周切换边界与权威时间完全依赖服务器 `asOf` 反推。合并/兜底/toast 三层逻辑复杂。
3. weekly API 还在 `X-Applause-Featured-Top` JSON header(独立 schemaVersion 2)冗余携带 featuredTop 时,客户端优先用 header、缺失时回退 body,这条双通道只服务 TopN,无人复用。
4. 无排行榜页面:用户无法查看过去周/月/年的完整点赞排行;applause repository 已能按任意 weekId 读取历史周计数、按任意 periods 读取 day/week/month/year 全档位计数,但没有任何 SSG/ISR 页面消费这份数据。

## [S2] Design

### S2.1 Gallery 上周 TopN 改为 SSR

`[version]/(gallery)/page.tsx` 仍是 async Server Component,`dynamicParams = false` + `generateStaticParams`,新增 `export const revalidate = 604800` 与 `export const fetchCache`/tag 用于 cron 主动再生成。`loadVersionGalleryData(version)` 在原有 dataset 投影基础上,新增稳健的服务端 featuredTop 解算:

- 调用 `ApplauseRepository.readWeeklyRankings(ACTIVE_CHARACTER_IDS, getPreviousBeijingWeekId(new Date()))` 取得上一周每角色的周计数;失败时整体返回 `unavailableFeaturedTopByVersion`,不阻塞页面渲染。
- 复用既有 `resolveFeaturedTopByVersion`(改为 strict-previous 语义,见 S2.4)按版本解算 `ApplauseFeaturedTopByVersion`,通过 `catalogRuntime.loadFeaturedTopDataset`/`publishedVersionKeys`(与 `applause-server.ts` 同一 composition entry)注入 dataset。
- 把 `featuredTopByVersion[version]` 投影到 `GalleryData`,作为 SSR 初始值随 RSC 携带到客户端。`GalleryData` 增加可选 `featuredTop: ApplauseFeaturedTop` 字段(单版本,由 loader 按 `version` 选取);`ApplauseFeaturedTopSource` 协议保留 `'previous'` 枚举,`'current'` 被废弃但 codec 仍容忍历史读入后弃用。

错误边界:读 Redis(dataset/cache)失败、单版本 dataset 解析失败均映射到 `state: 'unavailable'`,不出 TopN 行;不抛错、不阻塞 characters 列表渲染、不触发 toast(见 S2.3)。

### S2.2 Gallery ordering 从 SSR props 取 featuredTop

`useGalleryOrdering` 接口新增 `featuredTop?: GalleryFeaturedTop` 直接来自 `initialData.featuredTop`,不再从 `weeklyRanking.featuredTopByVersion` 反推。`gallery-ordering.ts`:

- `resolveFeaturedCharacters` 删除 `source === 'current'` 分支(随 strict-previous 生效,该分支已不可达);只保留对 `featuredTop.characterIds` 的查表。
- `orderGalleryCharacters` 在 `featuredTop.state === 'ready'` 时使用 SSR 提供的 `characterIds` 投影成首行;`state === 'unavailable'` 时不出首行(`featuredRow` 缺省)。

`GalleryClientContent` 不再引用 `weeklyRanking.featuredTopByVersion`、`unavailableTopNoticeWeeksByDocument`、`showToast('上周 Top N 暂不可用…')` toast effect 全部删除。`applause client store` 不再持有/合并 featuredTop(见 S2.5)。

### S2.3 一周对齐再生成:cron + revalidate 兜底

Gallery 页面 `revalidate = 604600`(下方说明约值)作为兜底:`[version]/(gallery)/page.tsx` 顶层 `export const revalidate = 604800`(整周秒数)让访问流量触发 stale-while-revalidate 后台再生成,容忍漂移。

权威对齐由 cron 触发:Wiki Production Cloudflare Worker 增设 `scheduled()` handler + `wrangler.jsonc` 的 `triggers.crons: ["1 16 * * 1"]`(每周日 16:01 UTC = 周一 00:01 Asia/Shanghai;Cloudflare cron 用 Quartz 星期 1-7、1 = 周日)。`cloudflare-worker.ts` 的 `scheduled()` 派发一个内部 fetch 到新的 cron route handler(由 vinext 路由匹配 `POST /api/cron/...` 形式),该 route handler:- 遍历 `PUBLISHED_VERSION_KEYS`,`revalidatePath(versionPath(version), 'page')` 失效每个 gallery 页面 ISR。
- 一并 `revalidatePath('/applause/rankings', 'layout')` 失效所有历史排行榜页面(最新一周期将随 cron 再生成;已闭卷周期即使重新再生成也保持相同内容)。

cron route handler 校验来源:Cron Trigger 的 scheduled 事件通过 `cloudflare-worker.ts` 注入,route handler 不接受外部 GET(仅接受由 `scheduled()` 内部 fetch 转发的请求;用共享 secret header 或 `request.cf?.cronSource` 等价手段做守护)。本特性的实现细节由 T7 给出最终方案;route handler 至少返回 `204 No Content` 并 `no-store`。

> 交付修正:页面级 tag 名 `applause-featured-top`(S2.1/T5 字样)未落地。vinext 的 `cacheTag` 只在 "use cache"/unstable_cache 作用域内生效,CF 线未配置 data adapter,该 tag 无法随页面 HTML 发射;cron 实际使用路径级 `revalidatePath`(CDN adapter 经隐式 `_N_T_` path tags 做 edge purge,端到端验证有效)。`scheduled()` 以 `handler.fetch` 直接注入合成 Request(同 worker 请求上下文,含 `ctx.cache`),不经过公网。落地页预览按最小读法只展示"上周 Top 5"(S2.7 的"各 period 顶尖角色"未做月/年预览)。

注意:不在 `apps/wiki/vercel.json` 配置 Vercel cron——考察发现 wiki 生产域由 CF Worker 承载,Vercel 只承担 preview/历史线;Vercel cron 仅在生产 deployment 运行,与本特性目标不对齐。Vercel 线仅靠页面 `revalidate = 604800` 兜底。

### S2.4 strict-previous 回退语义

`resolveFeaturedTopByVersion`(目前在 `applause/server/featured-top.ts`)签名/行为改为:

- 仅依赖 `previousCounts`;删除 `currentCounts` 入参与 `hasPositiveCount(candidates, previousCounts)` 的 current-fallback 分支。
- 上一周计数缺失/任一角色计数非有效时,该版本返回 `{ state: 'unavailable' }`;不再 fallback 到本周 Top 7。
- 单版本 dataset 加载异常仍只映射该版本到 `unavailable`,不影响其他版本。

`ApplauseFeaturedTopSource` 枚举仍保留 `'previous' | 'current'`，但生产 SSR 解算只产出
`'previous'`。旧 weekly wire 的兼容归 `applauseWeeklyResponseCodec` 所有：flat v1 与
Envelope v2 中的 `featuredTopByVersion` 在归一化到 v3 时整体丢弃，不再进入 SSR 或客户端状态。
2026-10-12 测试清理删除了仅由测试消费的 `parseFeaturedTop` helper 与其独立用例；真实 codec
的历史字节读取与字段丢弃覆盖继续保留。

### S2.5 weekly API 彻底移除 featuredTopByVersion

`Applause HTTP、Runtime Cache | Envelope v2 | flat v1` 的 Envelope 版本递增至 v3:`applauseWeeklyResponseCodec` 的 `dataSchema` 移除 `featuredTopByVersion` 字段;`persistedSchema` 增加 `weeklyCurrentV3Schema` 与 `weeklyLegacySchema`、`weeklyCurrentV2Schema` 并存;`migrate` 把 v2/v3/flat v1 的 `featuredTopByVersion` 字段丢弃(`Reflect.deleteProperty(data, 'featuredTopByVersion')`),返回无该字段的当前 `data`。`encodeApplauseWeeklyResponse` writer 仅输出 v3。

`ApplauseWeeklyBaseResponse` 收敛为 `ApplauseWeeklyResponse`(去掉 `featuredTopByVersion` 持久字段);`ApplauseWeeklySnapshot = ApplauseWeeklyResponse`(快照不再含该字段)。`readWeekly` 服务停止调用 `resolveFeaturedTopByVersion`,只产出 characters 周计数快照、cache 仅存周计数。`ranking-cache` 的 cache key 不再包含 `featuredTopDatasetFingerprint`(因子已与缓存的值脱钩,featuredTop 不再属于周快照);保持 `environment`/`registry-fingerprint` 维度以隔离环境,旧 key 自然失效。

`X-Applause-Featured-Top` JSON header 与其 codec `applauseFeaturedTopHeaderCodec`、`APPLAUSE_FEATURED_TOP_HEADER_SCHEMA_VERSION`/`APPLAUSE_FEATURED_TOP_HEADER_LEGACY_SCHEMA_VERSION` 全部删除;`handler.weeklySnapshotResponse` 不再写该 header,不再构造 `featuredTopHeader` 对象。

`parseApplauseWeeklyResponse(value, publishedVersionKeys)` 移除第二参数 `featuredTopHeader`,不再解析 header、不再产出 `featuredTopByVersion`,返回的 snapshot 仅含 characters/periods。

`schema-evolution.md` 第 3 节登记表更新此线的当前写入/历史读取为 `Envelope v3 | flat v1、Envelope v2`。

### S2.6 客户端 applause store 移除 featuredTop

`client-store-contract.ApplauseWeeklyRankingSnapshot` 移除 `featuredTopByVersion` 字段;`InertApplauseStore.IDLE_WEEKLY_SNAPSHOT` 同步收敛;`client-store.fetchWeekly` 不再读 `APPLAUSE_FEATURED_TOP_HEADER`;`parseApplauseWeeklyResponse` 调用更新为新签名;`publishNewerWeeklySnapshot`/`publishWeeklySnapshotFromFull`/`patchWeeklyRankingFromPost` 不再带 featuredTop,`mergeFeaturedTopByVersion` 删除。`useApplauseWeeklyConsumer`/`useApplauseWeeklyRanking` 仍仅供徽标/排序使用,不携带 featured 信息,但 gallery 不再消费它们提供 featuredTop(改消费 SSR initialData)。

### S2.7 历史排行榜页面

新增独立路由组 `/applause/rankings` 与三个 period 子路由,全部 SSG 优先 ISR 兜底:

- `/applause/rankings` 落地页:展示最近一周期(默认上周)各 period 的顶尖角色,并提供周/月/年 tab 切换链接到具体历史页。
- `/applause/rankings/weekly/[weekId]`:历史周榜,展示该周 `ACTIVE_APPLAUSE_CHARACTERS` 全部角色的周计数排序结果(top N 与完整列表由 UI 决定)。
- `/applause/rankings/monthly/[monthId]`:历史月榜,展示该月 month 计数排序。
- `/applause/rankings/yearly/[yearId]`:历史年榜,展示该年 year 计数排序。

数据源:Server Component 直接调 `ApplauseRepository.readWeeklyRankings(ACTIVE_CHARACTER_IDS, weekId)`(周)或 `readRankings(ACTIVE_CHARACTER_IDS, periodsForMonthOrYear)`(月/年,`periods` 构造时仅 month/year 维度参与展示,day/week 字段使用任意合法占位,reader 仅消费展示维度)。失败则渲染页面骨架并标注"数据暂不可用",不抛错。

排序:`compareWeeklyCharacters` 复用作为周榜 tie-break;月/年引入 `compareApplauseCounts`(复用现有 applaus dimension `rankApplauseCounts` 的逻辑入口)按对应维度降序 + 角色 id tie-break。

`generateStaticParams` 枚举从 `APPLAUSE_RANKINGS_HISTORY_ORIGIN`(新增常量,固定日期,见 T6 实现选择,默认 2026-07-01 之后)起至今一最近的已闭卷 cycle;`dynamicParams = true` 让浏览器首次访问当日/最近一周期或部署后新出现的周期时动态再生成,而非 404。`revalidate = 604800`(周/月一致,周 cron 周期对齐)、年页 `revalidate = 2592000`(月度级);闭卷周期内容不可变,即使再生成得到相同输出,缓存命中即可。

### S2.8 cron 路径与边界时序

- 周界 cron 在每周一 00:05 Beijing 一次性:① 失效所有 gallery 版本页(每个版本路径上 `featuredTop` 已在 boundary 时由本周的上一周快照填充至 ready 或 unavailable);② 失效所有 board 页的 layout 子树,让最新周期页再生成、闭卷周期页(内容不变)在缓存中保留。
- 月/年界再生成由月/年 revalidate 自身短 TTL 兜底流:在月切换时 cron 仍以周末节奏跑,期间第一次访问触发不命中 → 再生成正确月页。月度边界不强制单独 cron(实现复杂度高、收益低,留待后续);若需要,可另加 `0 16 1 * *`(每月 1 日北京时间)。

### S2.9 平台与构建期行为

- Build/SSG prerender 期仓库(Redis REST)不可达:gallery 与 board 页 prerender 时 featuredTop/排行数据全部为 unavailable 骨架;后续运行时首次访问(包括 cron 之后的边界首次流量、或 Vercel 线 `revalidate` 流量驱动)再生成填入真实数据。这是 ISR 在 CF Worker 下的预期行为:静态产物含骨架缓存,运行时再生成覆盖。
- 平台兼容:CF 线新增 `triggers.crons` 与 `scheduled()`;Vercel 线无 cron,仅 `revalidate` 兜底。两条线在 ISR 语义上等价(`revalidate = N` 在 vinext 中由 `cdnAdapter` + Cache API 处理)。

## [S3] Out of Scope

- 历史排行榜页 UI 的视觉设计与组件抽取(复用现有 CharacterCard 或新建单独 row 组件)由 T6 给出最小可用版本;不在本特性中追求完整体验。
- 顶部落地页 `/applause/rankings` 是否做"实时本周榜"区(动态 SSR 当前周实时榜)——不做。本周榜只能由现有客户端徽标页展示;新页面只覆盖已闭卷历史期 + 上周/上月/上年最近闭环。
- weekly snapshot 内部 cache 的_SECONDS 减少以适配 SSR 高频读:不强约束,沿用现有 `APPLAUSE_FULL_CHAIN_FRESH_MS` 语义。
- Workshop `registerCharacterConsumer` 等其它消费者无受影响,本特性不动 stores 的 character/quota 入口。
- Applause `'current'` source 在 modal/detail/coatcoat 中的其它消费(查库未发现任何消费点,见 T3 验证);本特性只保证 gallery ordering 与 SSR 不再产出/消费 `'current'`。如果存在隐藏消费由 T3 catch。

## Tasks

- [x] T1: `loadVersionGalleryData` 接入 applause runtime,新增 `resolveGalleryFeaturedTop` server 函数;`GalleryData` contract 增加 `featuredTop?: ApplauseFeaturedTop` — acceptance: `[version]/page.test.tsx` 注入 mock repository,验证 SSR HTML 与 `initialData.featuredTop` 携带 ready/unavailable 两种态;失败路径渲染骨架不 throw (covers: S2.1, S2.4)
- [x] T2: `useGalleryOrdering` 新增 `featuredTop` 入参读 SSR initialData;`GalleryClient` 把 `initialData.featuredTop` 传入;删除 `weeklyRanking.featuredTopByVersion` 消费与 `unavailableTopNoticeWeeksByDocument` toast effect — acceptance: Gallery ordering unit test 用 SSR `featuredTop={ready,previous}` 渲染首行;`unavailable` 不出首行;`applauseClient.featuredTopByVersion` 输入被忽略 (covers: S2.2; depends: T1)
- [x] T3: weekly HTTP/Cache 协议升至 Envelope v3,移除 `featuredTopByVersion` body 字段与 `X-Applause-Featured-Top` header 及其 codec/常量;`readWeekly` 不再解算 featuredTop;更新 `schema-evolution.md` 登记表 — acceptance: wire-codecs v3 writer 不含 featuredTop;v2/flat-v1 历史 reader 迁移为 strip field;weekly handler test 不再断言 header;archive test 保留历史 codec migration fixtures (covers: S2.5; depends: T1)
- [x] T4: `resolveFeaturedTopByVersion` 改 strict-previous,移除 current-fallback 与 `currentCounts` 参数;`ApplauseFeaturedTopSource` codec 容忍历史 `'current'` 但 reader 迁移为 unavailable — acceptance: featured-top.test.ts 覆盖 previous 有数据→ready、previous 全零/任一缺失/单版本 resolver throw 三种→unavailable;`source === 'current'`(历史 wire)被 reader 视为 unavailable (covers: S2.4; depends: T1, T3)
- [x] T5: gallery 页 `revalidate = 604600` (`604800`)+ 数据/页面走 tag 名 `applause-featured-top` 供 cron 失效;`ranking-cache` key 移除 `featuredTopDatasetFingerprint` 维度(`honoring 现有 `environment`+`registry-fingerprint` 与 tag) — acceptance: gallery 页 export revalidate 在 build 报告中标记 ISR `[version]`;`ranking-cache.unit` 加入新 key form 测试 (covers: S2.1, S2.3; depends: T3)
- [x] T6: 新增 `/applause/rankings`、`/applause/rankings/weekly/[weekId]`、`/applause/rankings/monthly/[monthId]`、`/applause/rankings/yearly/[yearId]` 路由,Server Component 直调 repository + 角色数据按 week/month/year 排序;`generateStaticParams` 自固定 origin 枚举已闭卷 cycles、`dynamicParams=true`、`revalidate` 按 period 维度配 — acceptance: 路由单元测试覆盖 generateStaticParams、已知 cycle page 渲染 ordered 列表、数据查库错误渲染骨架;下一 cycle 第一次访问触发 SSR(用 verify 类 hook) (covers: S2.7; depends: T1)
- [x] T7: `apps/wiki/wrangler.jsonc` 添加 `triggers.crons=["1 16 * * 1"]`(per env preview/production,Cloudflare 星期 1-7 且 1 = 周日),`cloudflare-worker.ts` 增加 `scheduled()` 派发到新 cron route handler;新 route handler 遍历版本路径调用 `revalidatePath(versionPath(v),'page')` 与 `revalidatePath('/applause/rankings','layout')`,带来源校验与 `no-store` 响应 — acceptance: scheduled handler unit test 用 mock ctx 与 revalidatePath mock 验证调用次数与各 published version 路径;route handler 拒绝外部 GET (covers: S2.3, S2.8; depends: T5, T6)
- [x] T8: 全量验证:`pnpm --filter @daoyuan/wiki test`、`pnpm --filter @daoyuan/catalog test`、`pnpm --filter @daoyuan/wiki typecheck`、`pnpm --filter @daoyuan/wiki lint`、`pnpm --filter @daoyuan/wiki build:cloudflare`、`pnpm check` 跨 workspace — acceptance: PASS/Fail 与 baseline PRE-EXISTING 标记;failures 处理后跟踪记录;涉及 GalleryClient/client-store/handler/featured-top/ranking-cache 的现存测试逐项校对 (covers: S2.1–S2.9; depends: T1–T7)
