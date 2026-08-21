# ADR：Wiki 死代码与重复实现清理（modal route 辅助、character 查询、applause 缓存类与 Redis 构造去重）

> 状态：Proposed
>
> 日期：2026-08-21
>
> 依据：[`../../AGENTS.md`](../../AGENTS.md) 的 implementation quality 规则、
> [`../reports/2026-08-05-over-engineering-report.md`](../reports/2026-08-05-over-engineering-report.md)
> B10（`BoundedExpiryMap` 死代码，至今未处理）、
> [`2026-08-06-gallery-canonical-intercepted-modal-routes.md`](./2026-08-06-gallery-canonical-intercepted-modal-routes.md)
> （受保护的是 intercepted route 架构，不是本 ADR 标的的死辅助函数）

## Context

对 `apps/wiki/src` 全量导出扫描（940+ 符号逐个对照非测试消费者）确认以下死代码与重复
实现。所有条目均经 `rg` 全仓复核（含 packages、tooling、e2e、docs）。

**死代码（零生产引用，仅测试引用）**

1. Modal route 辅助函数族：`modules/catalog/modal/routes/index.ts:27–49` 的
   `encodeRouteKeyPart`（私有）、`routeModalTargetPath`、`routeModalTargetKey`、
   `routeModalTargetLabel`、`resolveModalTarget`。唯一消费者是同目录 `index.test.ts`
   （87 行）。生产 prefetch 路径使用同文件的 `resolveModalRoutePrefetchTarget` 等
   存活导出。`routeModalTargetLabel` 返回的文案（"正在打开人物详情"）无任何组件渲染。
   同文件 `resolveModalTarget` 的返回类型 `ScopedModalRouteTarget` 经 `modal/contracts`
   存活，不受影响。这不触及受保护的 intercepted modal route 架构（coordinator/session
   机制不动）。
2. Character 查询函数：`modules/catalog/character/query/index.ts:78–85`
   （`getCharacterByCanonicalName`）、:87–100（`getCharacterById`）及其私有辅助
   `parseCharacterId`（:250–260）。仅 `character/query/index.test.ts:57,62–67` 引用；
   生产路由全部走 `resolveCharacterRouteName`/`getCharacterRouteContext`/
   `findDatasetCharacterByName`。turborepo 迁移（`8d13b4eeb`）引入后从未接线。
3. `BoundedExpiryMap<T>`：`modules/catalog/applause/server/expiry-cache.ts:35–70`。
   泛型变体从未被采用（B10 已指出）；同文件 `BoundedExpiryCache` 是生产存活的另一个类。
4. 三个一行包装：`fortune/query/index.ts:49–53`（`getFortuneDescriptionsData`，生产 API
   是 `getFortuneDescriptionsResource`）、`applause/client/quota.ts:352–357`
   （`parseApplauseQuotaHeaders`，生产 API 是 `parseApplauseQuotaAuthorities`）、
   `preferences/migration/preference-migration.ts:338–342`
   （`hasMeaningfulStoredDefaultVersion`）。各自仅测试引用。
5. Applause Redis key 便捷包装：`applause/server/redis/storage-keys.ts:28–30`
   （`getApplauseCountsKey`）、:53–63（`getApplauseWriteKeys`）。生产一律使用
   keyspace 形式（`runtime.ts:87`、`repository.ts:272,316`）；两包装仅
   `repository.test.ts` 作 key 拼写器。纯 TS 侧拼写，不触及受保护的 Lua ABI。
6. `decodeVinextPatchManifest`：`tooling/platform/verify-vinext-patches.ts:28–30`。
   生产路径（`verifyVinextPatches`，:59）内联 `safeParse` 而不走该包装；同一 74 行文件
   存在两条等价 decode 路径。schema-evolution 第 3 节登记的是 manifest 格式本身，
   不是该包装。
7. 零引用类型别名：`StoredPortraitPreference`
   （`preferences/domain/preference-storage-codecs.ts:87`）、
   `ApplauseGlobalLimiterState`/`ApplauseSourceLimiterState`
   （`redis/scripts/state-codecs.ts:79–80`）。全仓（含测试）零引用。

**重复实现（全部逐字节核对一致）**

8. `requireServerVersion` 守卫 ×4 份私有拷贝 + 3 处内联：
   `fortune/query/index.ts:77–81`、`lore/query/index.ts:168–172`、
   `character/query/index.ts:244–248`、`gallery/server/gallery-data.ts:102–106`；
   `modal/server/character-projection.ts:52–53`、`modal/server/character-asset-projection.ts:19–20`、
   `sharing/server/create-share.ts:52–53`。共约 32 行同逻辑。
9. Upstash store 构造块 ×5：`auth/dpop-consumer/server/redis/redis-dpop-security-repository.ts:133–139`、
   `redis-dpop-attempt-repository.ts:204–210`、`auth/external-embed/server/redis/redis-external-attempt-repository.ts:142–148`、
   `auth/embed-session/server/redis/redis-embed-grant-repository.ts:67–73`、
   `catalog/applause/server/runtime.ts:79–85`。均为同一
   `{ ...redis, operationDeadlineMs, retry: { retries: 0 }, enableAutoPipelining: false, enableTelemetry: false }`
   + `new XxxRepository(store, { environment })` 尾部。仅构造选项重复；DPoP attempt
   机制、Lua ABI、fail-closed flag 均不动（deadline 常量保留在唯一 helper 内）。
10. Modal 与 character-detail 服务端投影重复：
    `modal/server/character-projection.ts` 与 `character-detail/server/character-detail-projection.ts`
    的 `toLoreLinkEntry` mapper、同构 link-entry 类型（两个名字一个类型）与
    `Promise.all([getCharacterRouteContext, getLoreIndexData])` 组装逻辑相同；
    modal 仅多 `found`/`missing-in-version` 包装分支。

## Decision

1. 删除第 1–7 项死代码及其专属测试块（`index.test.ts` 中仅覆盖死函数的部分、
   `BoundedExpiryMap` describe、各一行包装的测试块、零引用别名）；测试名随行为更新，
   存活行为的断言保留。
2. 第 8 项：在 wiki 内提取单一版本守卫（如 `modules/catalog/version/server` 或复用
   `@daoyuan/catalog/versioning` 若其已导出等价物），7 处改为一处。
3. 第 9 项：在 `src/platform/redis` 现有 `createUpstashRedisStore` 旁增加
   `createWikiRedisStore(redis, deadlineMs)`，5 处 repository 构造改走该入口。
4. 第 10 项：提取共享 `getCharacterRouteDataWithLoreLinks(version, name)` 与单一
   `CharacterLoreLinkEntry` 类型（放 `character/query` 或共享 server 模块），modal 在其上
   叠加 `missing-in-version` 分支。
5. 不动项（明确排除）：浏览器 storage 历史 reader（schema-evolution 保护，且无法证明
   legacy 版本不再出现——`7210552ea` 证明 pre-Envelope writer 确实发布过）、
   Auth OAuth state v2/v3 reader（滚动部署窗口）、share payload flat v1（30 天 Redis TTL）、
   applause 协议/Lua ABI/`write-admission-model.ts` oracle（政策背书）、
   `legacy-global-limiter.ts` 退役模块（运行中的滚动部署安全路径，退役需先逐环境
   dry-run 验证 fence 状态，另行操作）。

### Rejected alternatives

- **逐条开独立 ADR**：单项均为 5–40 行的机械删除，合并为一个 sweep 与仓库既有的
  sweep 先例（2026-08-19）一致。
- **把 `BoundedExpiryMap` 移入测试目录**（B10 的备选）：泛型变体无任何测试外语义，
  删除优于搬迁。
- **顺带退役 `legacy-global-limiter.ts`**：需要三个 Redis 环境的 fence 状态验证，
  属运维前置条件，不与本次纯代码清理捆绑。

## What we give up

- `getCharacterById` 等查询入口的"未来可能有用性"；需要时从 git 历史恢复。
- `routeModalTargetLabel` 的预留文案。
- 7 处守卫/构造的局部自治；统一后修改共享 helper 影响所有调用点（这正是目的）。

## Acceptance criteria

- `rg -n "routeModalTargetPath|routeModalTargetKey|routeModalTargetLabel|resolveModalTarget\b|getCharacterByCanonicalName|getCharacterById|BoundedExpiryMap|getFortuneDescriptionsData|parseApplauseQuotaHeaders|hasMeaningfulStoredDefaultVersion|getApplauseCountsKey|decodeVinextPatchManifest" apps/wiki` 零命中（定义与测试同删）。
- `rg -c "normalizeVersionKey" apps/wiki/src` 中守卫实现只剩 1 处定义；
  Upstash 构造块 `enableAutoPipelining: false` 生产出现次数从 6 降到 ≤2（share-repository
  形状不同者除外）。
- wiki unit 套件全绿；`pnpm validate:module-boundaries` 通过；`git grep` 确认无残留 import。

## Risks

- 第 10 项的提取若处理不当会改变 modal 的 `missing-in-version` 行为；实现时以现有
  modal 测试为准，提取仅移动组装逻辑。
- 删除 `getApplauseWriteKeys` 后 `repository.test.ts` 的 key 断言改用
  `createApplauseStorageKeyspace(...)`（生产 key builder，是更强的 oracle）。
