# 过度设计审查报告（2026-08-05）

结论：生产代码（约 35 万行，含 `apps/{wiki,workshop,scripts,check-ip}/src` 与 `packages/*`，不含测试、校验工具、生成代码、`.tmp`、发布脚本）存在可安全削减约 1-1.5 万行的过度设计。首要根因是**公共逻辑提取的颗粒度不足**：平台差异原语与公共逻辑没有被正确分层，导致公共逻辑在多个 port/provider 实现中被重复书写（详见核心框架章节）。

审查全程只读，工作区保持干净。

## 核心框架：provider 的正确分层

Provider/port 抽象本身没有错——错的是**提取位置**。正确的心智模型：

> provider 契约只暴露**平台差异原语**（每侧 10-30 行：读 env、读 ASSETS、fetch 静态资源、rewrite 等）；公共编排/解码/错误处理逻辑全部提取到共享层，各 provider 调用它，**不重写**。

现状恰好相反：大多数 provider 文件是"公共逻辑副本 + 内联在中间的平台差异"，提取颗粒度停在了函数级而非原语级。按实际 diff 结果分三种形态：

### 形态 A：同函数体、仅常量差异（外壳层重复包装）

| 位置 | 规模 | 证据 |
| --- | --- | --- |
| `apps/workshop/src/platform/providers/{cloudflare,vercel}/runtime-environment.ts` | 37×2 行 | 三个函数体**逐字一致**，唯一差异是 `'DAOYUAN_ENVIRONMENT'` vs `'VERCEL_ENV'`（cloudflare:9-37 / vercel:9-36）。底层公共函数 `readWorkshopRuntimeEnvironmentVariable(environment, variable)` 已提取到 `@/platform/runtime-environment`，provider 又用完全相同的外壳包了一层只为绑定常量 |
| `apps/workshop/src/platform/providers/{cloudflare,vercel}/cache-headers.ts` | 13×2 行 | 函数体一致，仅 `'Cloudflare-CDN-Cache-Control'`/`'Cache-Tag'` vs `'Vercel-CDN-Cache-Control'`/`'Vercel-Cache-Tag'` 四个头名字符串（cloudflare:5-13 / vercel:5-13） |
| `apps/wiki/src/platform/providers/{cloudflare,vercel}/cache-headers.ts` | 15×2 行 | 同上，仅头名前缀与 `Cache-Tag`/`Vercel-Cache-Tag` 差异 |
| `apps/wiki/src/platform/providers/{cloudflare,vercel}/assets.ts` | 11/14 行 | 唯一差异是 env 变量名 `'DAOYUAN_ASSET_ORIGIN'` vs `'NEXT_PUBLIC_ASSET_CDN_BASE_URL'`，底层 `parseAssetOriginConfig` 已共享 |

处方：provider 退化为一行常量导出，共享模块内用 `BY_PROVIDER` 映射（如 `WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE_BY_PROVIDER`）。每对文件约 70 行 → 2 行，无行为变化。

### 形态 B：公共逻辑被压在 provider 内部，不向共享层提取（最严重）

| 位置 | 规模 | 证据 |
| --- | --- | --- |
| `apps/wiki/src/platform/providers/{cloudflare,vercel}/catalog-search.ts` | CF 71 行 vs vercel 31 行 | 真实平台差异只有 cloudflare 的 `readCatalogSearchAsset`（`env.ASSETS.fetch`，cloudflare:23-34，约 10 行）；其余约 60 行（manifest/artifact 解码、`catalogSearchAssetPath`、版本/scope/kind 编排）是公共逻辑，且**公共实现已存在**——vercel 版第 21 行直接调用 `@daoyuan/catalog-data/server` 的 `loadNodeCatalogSearchManifest/Artifact`，cloudflare 版却把 decode/编排重新内联了一份 |
| `apps/workshop/src/platform/providers/{cloudflare,vercel}/maintenance-targets.ts` | 各约 30 行 | vercel 版有真实差异逻辑（非 production 短路 + `Promise.allSettled` 双跑），但 cloudflare 版把整个函数复制一遍后删除 relay 分支——公共骨架（runLocal 执行、失败处理）被复制 |

处方：形态 B 是最典型的"该复用不复用"。catalog-search 的 CF 版应复用共享编排（provider 只保留 `readAsset(pathname)` 一个平台原语），零行为风险。

### 形态 C：no-op 哨兵伪装成实现

| 位置 | 规模 | 证据 |
| --- | --- | --- |
| `apps/wiki/src/platform/providers/{cloudflare,vercel}/request-identity.ts` | 16/38 行 | CF 版 `resolveProviderRequestOrigin` 返回 `null`、`readProviderDeploymentOrigins` 返回 `[]`（cloudflare:5-16，零逻辑）；vercel 版才有真实逻辑（vercel:7-38）。平台能力缺失被表现为返回值，调用方被迫写 `if (origin)` 分支，认知负担泄漏到消费端 |
| `apps/wiki/src/platform/providers/cloudflare/ranking-cache.ts` | 22 行 | 整文件纯 no-op（get/set 返回 undefined）——平台能力缺失被包装成"Provider 实现" |

处方：平台能力缺失应表达为共享代码中的默认行为（或显式能力声明），而不是每侧手写哨兵让调用方分支。

### 对照组：真实平台差异（保留，不在重构范围）

- `production-access.ts`（KV + SHA-256 键 vs Vercel Flags SDK，实现完全不同）
- `zone-proxy.ts`（CF 124 行手写代理 vs vercel 10 行 `NextResponse.rewrite`）
- `artifact-signer.ts`（49 vs 128 行）、`image.ts`（CF 唯一真实实现，vercel 8 行 re-export）
- catalog-search 的 `readAsset` 原语本身

这些是 provider 该有的样子：平台差异真实存在，且没有被复制。

## A 级：最值得优先处理

### A1. Workshop 发布工作流被完整双写两遍（约 1400 行）

`apps/workshop/src/modules/publication/workflow/`
- `steps.ts`（457 行）与 `operations.ts`（438 行）是孪生文件：同 8 个 step 函数、同 `executeOperation`/`fence`/`safeStepLog` 内部结构，唯一实质差异是 `steps.ts` 从 Vercel Workflow SDK import
- `release-publication.ts`（263 行，Vercel 路径）与 `orchestration.ts`（263 行，Cloudflare 路径）是同一段线性状态机（claim → plan → assets → artifact → prepareRegistry → publishRegistry → recordFailure）的两份拷贝，连失败恢复函数都逐行重复
- `release-publication.ts:104-107` 注释自认 "WDK requires statically visible step calls... while this historical adapter stays direct"——历史遗留的第二份实现

任何 step 改动要改两处、维护两套测试。建议：`orchestration.ts` 为唯一控制流，`steps.ts` 退化为薄适配层。这与核心框架同源：平台差异（SDK 调用方式）与公共逻辑（状态机）分层，而不是整段复制。

### A2. 版本化信封机制空转：多数 codec 的 migrate 是恒等函数

`packages/schema/src/versioned-envelope.ts`（131 行框架）在全库有 111 处 `createVersionedEnvelopeCodec` 调用，其中 **62 个文件**的 migrate 是 `(persisted) => persisted.data`——从未有过任何真实迁移逻辑。典型误用：
- `modules/registry/server/publication/cursor.ts:53-58` 把版本化信封用在 **URL 查询参数里的内存游标** 上——不落库、不跨版本存活，信封+codec+SchemaVersion 全是仪式
- `attempt.ts:64-68`、`download-rankings.ts:41-45` 同理
- `cursor.ts:85-127` 还手写 base64url（btoa/atob + padEnd）+ canonical-JSON 往返校验约 40 行（node 下 `Buffer.toString('base64url')` 一行可替代）
- 后果：`registry/domain/contracts.ts` 的 `packageListResponseEnvelopeSchemaV1`/`Codec` 引用为 0——实际响应根本没套信封

建议：仅对确有 V1→V2 迁移的持久化边界保留 codec，HTTP 响应/游标/执行期中间结构改裸 zod schema。

### A3. `WorkshopRegistryPublicationBusinessPort` 纯透传门面

`apps/workshop/src/modules/registry/server/publication/service.ts:112-132` 通过构造参数注入 7 方法业务端口，实现（`apps/workshop/src/modules/publication/server/registry-publication-business-port.ts:22-55`）是 55 行 `Object.freeze`，其中 6 个方法是一行 zod 透传。三重否定证据：
- `service.ts` 已直接从 publication 模块 import（无循环风险）
- `service.test.ts:1074` 注入的是真实对象——端口从未被替换
- 全库仅此一个实现、一个调用方

删除后行为完全不变，是安全的首个重构试点。

### A4. Workshop 每个模块各自重写一套 PersistenceResult 错误码包装（8 份）

`modules/validation/server/persistence.ts:15-28`、`assets`、`authoring`、`moderation`、`review`、`publication`、`content-diff` 各模块的 persistence 端口都用 `{ok:true;value}|{ok:false;code;retryAfterSeconds?}` 判别联合，各自定义 `failure()`/`success()` 辅助函数（逐字雷同，如 `validation/server/drizzle-persistence.ts:103-114` vs `assets/server/drizzle-persistence.ts:85-90`）与专属错误码枚举。建议只抽共享包装层（`PersistenceResult<T, ErrorCode>`），各模块保留自己的枚举。

### A5. 平台 provider 双目录的公共逻辑重复

问题不在 provider 抽象本身，而是**公共逻辑提取颗粒度不足**：见核心框架章节的形态 A（4 对文件，每对约 70 行纯重复外壳）、形态 B（catalog-search 约 60 行公共逻辑未复用已存在的共享实现）、形态 C（2 个 no-op 哨兵）。配套的 package.json 条件导出（`#wiki/provider/*`、`#workshop/provider/*`）与 Vitest alias（wiki `tooling/platform/cloudflare-provider-aliases.ts`）机制应随形态 A 的合并而收缩。

## B 级：高价值清理

| # | 位置 | 问题 | 证据 |
| --- | --- | --- | --- |
| B1 | `apps/workshop/src/modules/moderation/domain/contracts.ts`（954 行） | 53 个导出中 **33 个生产引用为 0**；整套 V1 模式族 + legacy V2 分支连测试都不引用；实际生产只用了 3 个导出 | 同模块 governance 14/24 未用、release-contracts 19/38 未用 |
| B2 | `packages/auth/src/browser/ports.ts:67-213` | 9 端口架构，每端口仅一份实现（约 1100 行），`options.ports` 在生产代码零调用，仅 `facade.test.ts` 使用；`AuthClockPort` 把 `Date.now`/`setTimeout` 包成接口是典型"为测试造抽象" | 保留 http、dpopStorage 两个真实边界即可 |
| B3 | `packages/auth/src/browser/facade.ts:131-159`+`:264`+`:2506-2510` | 接口 + 类 + 工厂三层透传，工厂函数体只有 `return new DefaultBrowserAuthFacade(options)` | 直接导出类 |
| B4 | `packages/auth/src/browser/facade.ts` 四路重复登录流程 | `#runConsumerLogin`/`#startWorkshopEmbedLogin`/`#startPopupOrRedirect`/`#runExternalLogin` 共享"探测→选路→开窗→轮询"骨架，三份近乎逐行拷贝 | 提取组合步骤可砍数百行 |
| B5 | `apps/scripts/src/modules/catalog/terms/widget/highlighting/scan-rules.ts`（296 行） | 声明式扫描规则引擎 + `usesDefaultAutoInstallSkipPolicy` 签名比对 + 手写 CSS 选择器语义副本（`matchesDefaultAutoInstallSkip`）；生产唯一规则集是 `DEFAULT_AUTO_INSTALL_SCAN_RULES`，自定义 `scanRules` 参数生产零调用 | `element.matches()` 浏览器已提供；15 行直接常量可替代 |
| B6 | `apps/wiki/src/modules/auth/dpop-consumer/` 与 `external-embed/` 的 attempt 状态机 | `dpop-attempt.ts` vs `external-attempt.ts` 逐段复制（sha256 摘要、timingSafeEqual、近乎相同的 Redis Lua claim/complete），repository 接口签名相同 | 泛型 attempt-store 可合并约 700 行 |
| B7 | wiki 六处重复 Upstash store 构造块 | `redis-dpop-attempt-repository.ts:203-211` 等 6 处同样的 `createUpstashRedisStore({...retry:{retries:0}, enableAutoPipelining:false, enableTelemetry:false})` + `createRuntimeXRepository` 工厂 | 提取 `createWikiRedisStore(deadlineMs)` |
| B8 | workshop domain 层大面积未使用导出 | `resolution/domain/contracts.ts` 44/78 未用、`registry/domain/contracts.ts` 47/131、`publication/domain/execution.ts` 65/130、`object-ledger.ts` 15/25…… | 纯减法，建议上 knip 死代码门禁 |
| B9 | `packages/catalog/src/versioning/`（4 文件） | 4 层类型别名矩阵：`VERSION_KEYS = PUBLISHED_VERSION_KEYS`（自称 "Compatibility name"）、`CONCRETE_VERSION_KEYS = REGISTERED_VERSION_KEYS`、`resolveConcreteVersionKey` 恒等函数；7 个导出零生产调用 | 收缩为 1 文件约 30 行 |
| B10 | wiki `modules/catalog/applause` 死代码 | `expiry-cache.ts` 的 `BoundedExpiryMap` 唯一引用在测试；`legacy-global-limiter.ts`（74 行）唯一生产调用在 provider.test；`redis/scripts/write-admission-model.ts`（638 行，文件头自述 "used by unit tests" 的语义预言机）无任何生产导入 | 删除或移入测试目录 |
| B11 | `apps/wiki/src/modules/catalog/applause/client/client-store-contract.ts`（162 行接口）+ 手写 146 行 no-op stub | 30 个 NOOP 方法手工复制（`inert-client-store.ts:55-145`），只为 SSR 首屏 | Proxy 生成 stub 或 context 默认 undefined |
| B12 | scripts 5 处测试专用注入缝 | `streaming-highlight-controller.ts:74` `applySpans?`、`artifact-verifier.ts:37` `verifyDymod?`（注释承诺的调用方不存在）、`loader-core.ts:60-88` `TermWidgetLoaderDependencies` 6 项 DI（生产调用者均不传）、`controller.ts:64-65` `createOpaqueId?`/`createInstallationId?` | 公共 API 上的 test seam |

## C 级：低优先级/结构性

- **modal vs character-detail 投影层互相复制**（wiki）：`modules/catalog/modal/server/character-projection.ts:37-68` 与 `modules/catalog/character-detail/server/character-detail-projection.ts:24-44` 前半段逐行相同（Promise.all 结构、`toLoreLinkEntry` 私有函数、同构类型）
- **scripts 同逻辑多份副本**：`runtime.ts:1537-1557` `bridgeFromWindow` 与 `tavern-window-bridge.ts:6-27` `createTavernBridgeFromWindow` 逐行相同；3 份"向上找含 `#chat` 父窗口"拷贝；`randomToken`/`bytesToHex` 各两份；`runtime.ts:139-143` 重新声明已有常量
- **check-ip 4 跳透传链**：`app/cloudflare-worker.ts` → `app/route.ts` → `modules/ip-badge/server/index.ts`（纯 re-export）→ `response.ts`，每层只做转发
- **preview-diagnostics 调试面板**（1359 行，model/controller/view 三层 MVU）——调试工具分层收益与代码量不成比例
- **widget 版本策略对象多余多态**（scripts）：`ApplauseWidgetVersionPolicy` 与 `configureTermWidgetRuntime({defaultVersion})` 各自发明互不相同的版本注入方式，唯一值来自同一 package；`configureDaoyuanApplauseVersionPolicy` 还做"normalize 后必须等于原文"的往返校验
- **catalog-data `image-provider` 迷你插件注册表**：`images/image-provider.ts` 注册表 + 3 个 provider 文件，其中 `daoyuan-cdn.ts`（13 行）与 `free-img.ts`（9 行）是同一恒等函数仅 hostname 不同，95 行做 3 个 hostname 分支
- **零散别名/死代码**：`packages/schema/src/canonical-json.ts:192-194` `requireCanonicalJson` 纯别名；`packages/ui/src/components/field.tsx:118-129`、`:146-174` `FieldTitle`/`FieldSeparator` 零引用；`packages/catalog/src/search/substring-search.ts:1-3` 本地 `normalizeSearchQuery` 与 `@daoyuan/search/query.ts` 已有版本语义不一致（缺 NFKC）
- **workshop `registry/server/publication/service.ts`（2302 行）**：god-factory，14 项 options 中 `generateId`/`now` 可注入项全库无调用方注入（6 个调用点全用默认值）；maintenance 相关方法（990-1203、2074-2147）可拆出
- **workshop provider 空目录**：`platform/http/server/`、`platform/markdown/` 无文件、零引用，可直接删除

## 明确不算过度（已核实）

- 数据库连接池/事务管理、blob 双适配器（R2/Vercel Blob 两个真实实现且行为不同）、大容量 drizzle-persistence 文件本身（多为真实 SQL/投影逻辑）
- catalog-data 多版本转换管线（真实数据源 + lineage + 哈希证明）、`extraction-config.ts`（数据驱动配置而非插件框架）
- workshop controller 的 apply 状态机、durable-state 版本化信封、highlighting 快照差分管线（真实流式 DOM 与跨进程持久化复杂度）
- schema 版本化 codec 中确有迁移的部分、embed 协议签名/哈希校验、catalog-search/zone-proxy/production-access/artifact-signer 的平台差异实现

## 根因模式与实施顺序

三个根因模式（按影响排序）：

1. **公共逻辑提取颗粒度不足**（核心框架，A5、A1、B6）：平台差异与公共逻辑没有分层，公共逻辑在多个实现中被重复书写。方向：provider 只留原语，共享层拥有编排。
2. **版本化仪式空转**（A2、B1、B9）：版本化信封、双版本 schema 族、别名矩阵在无历史数据处空转。
3. **单实现抽象服务测试注入**（A3、A4、B2、B3、B12）：端口/接口/工厂三层只服务测试替身，且测试经常注入真实对象。

建议实施顺序：A3（零风险纯删除）→ A4/A2/B1/B9（纯减法，预计 3000+ 行零行为变化）→ 核心框架形态 A（provider 外壳收敛，预计约 300 行）→ 形态 B（catalog-search 复用共享实现，零行为风险）→ A1（双写收敛）→ B 级其余各项。全部完成预计削减 1-1.5 万行，其中无行为变化风险最高的约 4000 行。
