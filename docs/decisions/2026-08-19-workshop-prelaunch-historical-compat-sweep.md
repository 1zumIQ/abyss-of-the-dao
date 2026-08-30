# ADR：退役 Workshop 未上线阶段的历史兼容读取路径

> 发布状态修订（2026-08-30）：Workshop 已发布，本文已被 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md) 取代为现行策略。下文保留发布前清理历史，不再授权删除任何已发布 reader、重用版本号或重基线 Production lineage。

> 状态：Implemented
>
> 日期：2026-08-19
>
> Registry D6 修订（2026-08-27）：D6 当时只删除旧 Envelope reader，仍保留 maintenance HTTP
> 控制面；该 route、transport、relay 与 CLI 现已整体删除并迁移到单一 Registry metadata Queue，见
> [`2026-08-27-workshop-registry-metadata-queue.md`](./2026-08-27-workshop-registry-metadata-queue.md)。
>
> 依据：[`../../AGENTS.md`](../../AGENTS.md) 的 Workshop pre-launch versioning 政策、
> [`../architecture/schema-evolution.md`](../architecture/schema-evolution.md)、
> [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 第 7/10 节、
> [`2026-08-18-rebaseline-local-preview-worker-protocol.md`](./2026-08-18-rebaseline-local-preview-worker-protocol.md)
> 确立的先例
>
> 配套提案（数据库 catalog 面）：
> [`2026-08-19-workshop-integrity-orphan-functions.md`](./2026-08-19-workshop-integrity-orphan-functions.md)
>
> 2026-08-29 supersession：本 ADR 的 current-only reader 清理继续有效；数据库 lineage 与
> checkout-specific catalog 数字以
> [`../compose/spec/workshop-database-single-baseline.md`](../compose/spec/workshop-database-single-baseline.md)
> 的最终两步基线为准，下文旧环境状态和数量仅是当时证据。

## Context

Workshop 尚未上线。仓库政策规定：Workshop-only 的版本化契约（数据库 schema、持久化
payload、消息/事件、内部 API）应原子 rebaseline 为单一最终态，不保留历史 reader、
migration、双版本路径或 legacy backfill。2026-08-18 的 Local Preview Worker ADR 已确立
先例：schema-evolution 第 3 节登记表固化的是当时实现现状，不构成必须永久保留历史
reader 的上线兼容承诺。

本次对 `apps/workshop` 全量排查（wire codec、数据库持久化、local-preview/Tavern、
配置/路由/provider、tooling/测试面五路并行，随后逐条 `rg` 与 call-site 复核）发现一批
仍存活的历史兼容读取路径。它们的共同特征是：**唯一可能的数据源在当前代码下已经不可能
存在**：

1. Cloudflare Preview 已于 2026-08-14 完成数据库 drop/recreate、R2 purge 与空 Registry
   重建（见 2026-08-13 ADR 的 Completion evidence）；
2. Production 数据库仍是旧 15-entry lineage，但当前 migration runner 对其 fail closed
   （`legacy-lineage-rebuild-required`），且已授权的 cutover 路径是先 R2 purge 再
   drop/recreate——当前代码不可能在任何环境读到旧行；
3. 旧本地开发数据库同样被 runner 拒绝，不存在"旧本地库平滑过渡"场景；
4. Workshop 未上线且 access gate fail closed，HTTP/SWR/RSC 边界不存在旧客户端或第三方
   消费者；同部署原子切换意味着响应 codec 的历史分支只服务已被替换的旧部署；
5. Workflow provider 的 run state 租约 15 分钟，V1 流程（2026-07-27 之前）的实例早已
   终结。

各历史形状的最后一个 writer 均已用 git 核实消亡于 2026-07-20 至 2026-08-14 之间，
早于 Preview 重置。下表汇总证据；"登记"列指 schema-evolution 第 3 节是否登记该边界。

| 组 | 位置 | 历史读取面 | 最后 writer | 登记 |
|---|---|---|---|---|
| D1 | `moderation/domain/contracts.ts:51-198,354-466,771-874`、`moderation/domain/governance.ts:180-246` | V1 命令 / HTTP 响应 / 审计 / governance reader + migrate | 2026-07-21（ad9ac21c4） | 否 |
| D2 | `publication/domain/execution.ts:71-87,137,201-252,430-465,560-663,845-848` | Workflow V0 tuple / V1 failure / `legacy_publication` phase / `@deprecated` finalize codec 与 port 方法 | 2026-07-27（b6157dea9） | 否 |
| D3 | `publication/domain/release.ts:159-167,560-662`、`object-ledger.ts:109-452`、`cleanup.ts:237-263,831-840`、`release-publication-input.ts:45-55` | object ledger V1、package release V1/V2 与 `legacy_public`、cleanup batch V1 / item V1-V2 的 envelope 接受面与 migrate | 随 2026-08-13 consolidation 失去持久化目标 | 否 |
| D4 | `resolution/domain/contracts.ts:446-543`、`validation/domain/contracts.ts:106`、`publication/domain/build-plan.ts:67`、`dymod/server/archive-closure.ts:69-115`、`platform/database/schema/publication.ts:131` | TrustedCatalogSnapshot V1→V2 persisted union、migrate、decode/normalize 双入口、dymod verification context V1、数据库 CHECK 仍放行 `'1'` | 2026-07-20（bc7161439） | 否 |
| D5 | `administration/domain/contracts.ts:91-106` | CardManifest 管理响应的 flat view v1 union 分支 | 2026-07-24（672d706eb） | 是 |
| D6 | `registry/domain/maintenance-transport.ts:47-132` | Registry maintenance HTTP / Preview relay / CLI 的 Envelope v1 + `migrateExecutionV1` | 2026-07-21 至 07-27 的旧部署 | 是 |
| D7 | `registry/domain/contracts.ts:387-399,454-466,693-702,894-908,961-973`、`public-index-query.ts:758-790` | 五个 Registry 公共查询响应与两个 consumer page projection 的 V1 接受分支 | 未上线前的旧部署 | 否 |
| D8 | `identity/server/drizzle-publisher-administration.ts:55-60,899-951,988-1071`、`identity/server/rbac-service.ts:73-111` | `workshop.profile_status_changed` / `role_granted` / `role_revoked` 三种 legacy 审计事件的读取分支；生产无消费者的 legacy RBAC mutation service | 2026-07-21/22（ad9ac21c4、94aec9246） | 否 |
| D9 | `platform/workflow-dispatch/contract.ts:11-30` | 只读 legacy 的 4 个 dispatch failure code 与 2 个 classification；注释自述"Preview may already contain V1 failure envelopes"，该理由随 2026-08-14 Preview 重置当天失效 | 2026-08-14（9f0094070） | 否 |

另有一批迁移残留小项（D10），单列于 Decision 末节。

消费者分类（全仓 `rg`，含 `.name(` 与 `name(` 两种形式）：上述历史分支的生产 reader
均为 Workshop 自身的服务端/浏览器 decode 点（HTTP 响应、RSC props、数据库行、Workflow
provider state），writer 全部只写当前版本；历史形状的构造只出现在测试 fixture 中。
D3 中三个 codec 的 envelope 层在生产代码中已无任何消费者（consolidation 改为扁平关系列
存储后），本次只删除其历史接受面与 migrate，整 codec 是否死代码另见
[`../reports/2026-08-05-over-engineering-report.md`](../reports/2026-08-05-over-engineering-report.md)
B8，不在本提案范围。

## Decision

若接受本 ADR，按 pre-launch 政策把以下契约原子 rebaseline 为单一当前版本：writer 不变
（本来就只写当前版本），reader 删除历史接受分支，persisted union 收敛为当前 Envelope，
migrate 收敛为恒等或删除。所有变更是一个原子本地变更，不授权任何远端动作。

### D1：Moderation V1 族

- 删除 `moderation/domain/contracts.ts` 的 legacy 命令 schema 族（:51-66）、legacy read
  data 与 input union（:96-140）、两个带 migrate 的 command reader（:142-198）、V1 HTTP
  read schema 与 union 分支（:383-391,430-466）、V1 审计 legacy schema 与 reader migrate
  （:771-852,874）；
- 删除 `moderation/domain/governance.ts:180-246` 的 legacy governance read；
- `moderation/server/drizzle-persistence.ts` 中服务 V1 的 decode-then-reject 分支
  （:198,239-246,310,327-330,388,443,455,492,536）收敛为当前版本解码；无法解码的旧形状
  统一走入既有的通用失败（4xx/conflict），不再保留分类迁移；
- 同步删除只 pin 这些迁移的测试块（`contracts.test.ts`、`service.test.ts`、
  `drizzle-persistence.integration.test.ts`、`handlers.test.ts`、
  `moderation-mutation-outcome.test.ts` 中的 legacy 用例），遵守测试规则：逐条 assertion
  清理，不删除 test file 或 `describe`。

### D2：Publication Workflow V0/V1 durable step codec 与 finalize 路径

- 删除 `publication/domain/execution.ts` 的 `createUnversionedLegacySchema` tuple reader
  （:71-87,:223-252）、legacy step outcome helper（:452-465）、failure-record V0 +
  Envelope V1（:593-611）、workflow result V0（:634-663）、`legacy_publication` phase
  literal 及其在 V2 superRefine 中的迁移值（:137,201-208,243-249）、`@deprecated`
  finalize result schema 与 codec（:430-434,560-566）、port 方法 `finalizePublication`
  （:845-848）；
- 删除 `publication/server/service.ts:650-666` 的 finalize 实现与 :247 的 phase 映射、
  `publication/server/persistence.ts:368` 的 `@deprecated` compat wrapper；
- `publication/workflow/steps.ts:81,359` 与 release publication 入口（Vercel
  `workflow/release-publication.ts`、Cloudflare `workflow/orchestration.ts`）的 persisted
  step input 解码改为当前版本单入口；
- 自查述为 "Temporary pre-Registry compatibility path" 的
  `drizzle-persistence/release-finalization.ts:1189-1201` 一并核查删除；
- 2026-08-13 ADR 第 9 节 amendment 中"现有 dispatch 字段继续承载
  claim/acknowledgement/failure 与兼容解码"一句保留的是 dispatch 字段本身，不是 V0 step
  payload reader；且该句与 Preview 重置同日，重置后不存在可 drain 的 V1 run。

### D3：Publication 域历史 envelope 接受面与 `legacy_public`

- `release.ts`：删除 V1/V2 envelope 接受分支、`access: 'legacy_public'` 迁移（:159-167、
  :608-625 的 union 与 migrate）；当前私有 V3 data schema 直接验证自身闭包，不再借用
  V1/V2 数据模型或构造当前模型中不存在的公开 artifact locator；
- `object-ledger.ts`：删除 envelope V1 接受面与 `migratePublicationObjectLedgerV1`
  （:414-438）；保留被 `.shape` spread 复用的 data schema；:386-390 自述保留历史公开
  ledger 的注释随分支一并删除；
- `cleanup.ts`：删除 batch V1 与 item V1/V2 接受分支及 `migrateCleanupItemToV3`
  （:237-263,816-828,831-840）；
- `release-publication-input.ts:45-55` 的 V1 envelope/codec 及
  `review/domain/contracts.ts:25-29,53-58,511` 的 re-export 链整体删除（生产零消费者）；
  保留被 `build-plan.ts:48` spread 复用的 `releasePublicationInputDataSchemaV1`；
- `registry/server/service.ts:734-764` 只为历史 public artifact 存在的 compatibility
  redirect 与 `app/workshop/api/registry/_lib/contracts.ts:65-75` 的 legacy projection
  容忍一并删除——Preview R2 已 purge，Production cutover 同样先 purge R2，不存在
  `legacy_public` 对象的数据源。

### D4：TrustedCatalogSnapshot V1→V2 全链

- `resolution/domain/contracts.ts`：persisted union 收敛为当前 V2 envelope（:464-470），
  删除 `migrateTrustedCatalogSnapshotDataV1`、`decode/normalizeTrustedCatalogSnapshotData`
  双入口（:472-520），codec migrate 收敛为恒等（:522-543）；读侧统一为当前 schema 的
  单入口解码；
- 写侧同时收口：`validation/server/catalog.ts:33,61`、`resolution/domain/solver.ts:1226`、
  `pre-publication-candidate.ts:332`、`publication/server/artifact-builder.ts:159,165`、
  `drizzle-persistence/object-planning.ts:296`、`review/server/current-publication-policy.ts:18,46`
  的参数与 port 类型从 `V1 | V2` union 改为仅 V2；
- 嵌套 persisted union 同步收敛：`validation/domain/contracts.ts:106`、
  `publication/domain/build-plan.ts:67`；
- 数据库 CHECK 收紧：`platform/database/schema/publication.ts:131` 的
  `approvalCatalog schemaVersion in ('1','2')` 改为 `= '2'`，并将
  `platform/database/schema/validation.ts` 中内嵌 trustedCatalog 的同款检查一并收紧；
  按 pre-launch 最终态直接 rebaseline baseline + integrity 两条 migration，不新增 forward
  migration，并过 `db:check`、`db:verify-rebaseline`、`db:verify-current-lineage`、
  `db:verify:pg17`；
- `dymod/server/archive-closure.ts:69-115`：删除 V1 verification context schema、union
  与 migrate；该 context 是纯进程内参数、从不持久化，唯一生产 writer 现构 V2，V1 分支
  无真实输入源；`dymod/server/index.ts` 对应导出同步删除；
- 以 V1 形状构造"当前" catalog 的测试 fixture（`validation/server/test-fixtures.ts:110`、
  `review/server/test-fixtures.ts:111`、`authoring/server/draft-resolution-preview.test.ts:54`、
  `publication/server/drizzle-persistence.integration.test.ts:180`、
  `authoring/server/drizzle-read-model.integration.test.ts:195` 等）机械改写为 V2 形状。

### D5：CardManifest 管理响应 flat view v1

- `administration/domain/contracts.ts:91-106`：persisted union 收敛为当前 Envelope，
  migrate 收敛为恒等；保留 `cardManifestAdministrationViewSchemaV1`（它是当前 data
  schema）；
- 唯一生产 reader 是浏览器端 `administration/ui/data/client.ts:200-208` 的
  `decodedSchema`；pre-SWR RSC 边界已不存在（`CardManifestCatalog` 唯一渲染路径是 SWR
  客户端组件），Workshop 未上线，无携带 flat 响应的浏览器缓存；
- 同步修改 schema-evolution 第 3 节登记行（见"文档同步"）。

### D6：Registry maintenance transport Envelope v1

- `registry/domain/maintenance-transport.ts:47-132`：删除 v1 action/execution/summary
  schema、`migrateExecutionV1` 与 union，persisted schema 收敛为当前 Envelope v2；
- 消费者全部属 Workshop app 与非部署 tooling：本地 route writer 只写 v2、Preview relay
  reader、CLI `tooling/registry/publish-registry.ts:155`；summary 是每次请求现算的
  HTTP 响应，无持久化；
- 同步修改 schema-evolution 第 3 节登记行。

### D7：Registry 公共查询响应与 consumer page projection 的 V1 分支

- `registry/domain/contracts.ts` 的 packageList、releaseHistory、exactReleaseDetail、
  releaseRelations、packageDetail 五个响应 codec（:387-399,454-466,693-702,894-908,
  961-973）与 `public-index-query.ts:758-790` 的 consumerDirectoryPage /
  consumerPublisherPage projection codec：删除 V1 envelope 接受分支与 migrate，
  收敛为当前 V2；`:640` 的 `@deprecated publicExactReleaseDetailSchemaV1` 内部别名一并
  删除；
- 这些边界未在 schema-evolution 第 3 节登记，删除后无需补登记；
- 附带观察（不在本提案执行）：其中五个 HTTP 响应 codec 的整个 decode 侧在仓库内无生产
  消费者，是否保留 reader 作为契约测试工具是另一个死代码问题，留待 B8 类报告跟进。

### D8：Identity legacy 审计读取与 legacy RBAC mutation 死代码

- 删除 `drizzle-publisher-administration.ts` 的 `LEGACY_STATUS_EVENT_TYPE`（:55）与
  `LEGACY_ROLE_EVENT_TYPES`（:56-60）及其读取分支（:899-951,:988-1071）中服务
  `workshop.profile_status_changed` / `role_granted` / `role_revoked` 三种事件的部分；
- **保留 `workshop.bootstrap_admin` 的 legacy 读取与写入路径**：bootstrap CLI 仍以 legacy
  格式经 `drizzle-rbac-persistence.ts:401-444` 写入该事件，Production 尚未 bootstrap，
  这是活路径；role 分支因此是收窄而非整段删除；
- 删除 `identity/server/rbac-service.ts:73-111` 的 `grantRole` / `revokeRole` /
  `setProfileStatus` 及 `drizzle-rbac-persistence.ts` 中仅为它们服务的分支：admin 路由
  走 `publisher-administration-request-service`，operator CLI 走 `operator-role-grant`，
  这些方法只有测试消费者；注意与 bootstrap 共享的 persistence 代码必须保留，实施时逐个
  核对归属；
- 附带观察（不在本提案执行）：若未来把 bootstrap 迁移到新审计格式，
  `identity/domain/audit.ts`（47 行）可一并退役。

### D9：Workflow dispatch legacy failure 枚举

- `platform/workflow-dispatch/contract.ts:11-30`：code 枚举收窄为当前写入的
  `provider_temporarily_unavailable`、`provider_contract_invalid`，classification 收窄为
  `transient_provider`、`terminal_contract`；删除自述已过期的 reconciliation 注释；
- 收窄后携带旧 code 的持久化 failure 解码 fail closed；此类行在 Preview 重置后不存在，
  Production 旧行随 cutover 消失。

### D10：迁移残留小项

以下小项随本 ADR 一并清理（每项都附验证前提，实施时先 `rg` 复核再删）：

- `app/workshop/api/submissions/[submissionId]/{diff,rejection,revisions}/route.ts` 三条
  legacy 路径及 `review/_lib/routes.test.ts:22-24` 的 pin；其中 rejection GET 的当前 authoring
  UI consumer 原子迁至 `/workshop/api/authoring/submissions/[submissionId]/rejection`，其余两条
  是无消费者别名；Workshop-only 内部 API 未上线，无外部书签；
- `content/server/draft-storage.ts:41-75` 的 `persistedSchemaVersion`/`migrated` 元数据，并同步
  从 current loaded-draft projection 删除 `migrated`：`authoringDraftCodec` 只接受 v1，
  `migrated: true` 运行时不可达；
- `local-preview/worker/protocol.ts:248-256` 的 `workerAnalysisReasonSchemaV1`：唯一派生处
  （:363）已 `.omit({ analysis: true })`，约 14 行永不参与校验的死 schema；
- `local-preview/domain/resolver/wire.ts:242-246`
  `migrateLocalPreviewSolverOutputV1ToCurrent` 与
  `local-preview/domain/resolution-reason.ts:55`
  `migrateLocalPreviewResolutionReasonV1ToCurrent`：零调用者的恒等函数，命名暗示存在
  历史迁移管线；
- `review/ui/publication-http.ts:1-7`、`review/ui/contracts.ts:1-12`、
  `identity/server/profile-persistence.ts:120`、`authoring/server/persistence.ts:66`、
  `assets/domain/contracts.ts:41,64` 的内部兼容别名 / `@deprecated` 常量；
- `app/workshop/(consumer)/configurations/[configurationId]/route.ts` 的 307 书签兼容路由
  及其测试与 `tooling/http/verify-public-route-semantics.ts:222` 的
  `legacy-probe-bookmark` 探针：只服务内部测试者的旧书签，Workshop 未上线。

## 文档同步

实施本 ADR 的同一变更必须完成：

1. schema-evolution 第 3 节两行改写：
   - "Workshop CardManifest 管理响应"：历史读取改为"首版无历史版本；未知未来版本失败
     关闭"；
   - "Workshop Registry maintenance HTTP / Preview relay / CLI"：历史读取改为"不读取
     v1；未知未来版本失败关闭"；
2. D1-D4、D7-D9 删除的边界原本未登记，删除后无需补登记；
3. 修正 `workshop-content-platform.md` 三处已与实施脱节的事实：
   - :683 "数据库新写入只接受 `retentionPolicyVersion = 2`……历史 V1 行继续按原 24 小时
     上限读取"——该列已随 2026-08-13 consolidation 删除，现行约束是 `expiresAt` 的
     6 小时 CHECK；
   - :685 "当前 V1 public writer 只保留到逐环境迁移完成"——该 writer 已不存在；
   - :965 "现有配置表与数据属于待退役实现"——`workshop_configurations` 表已删除，只剩
     明确保留的退役路由。

## Contract boundary

必须保持不变：

- 所有当前版本 wire/persistence 形状、公开 URL、请求/响应语义与错误映射（除 D1 旧形状
  不再被分类迁移而落入通用失败外）；
- Registry signed wire 三条 lineage（RegistrySnapshot descriptor、Registry Index v1/v2→v3
  历史读取、ReleaseDocument）与 `.dymod` 签名格式：受登记的 durable/public 契约保护，
  本 ADR 不触碰；
- Tavern session codec、durable ledger、Worldbook Image 当前契约：已 rebaseline，无残留
  待删；
- `@daoyuan/auth` 的 legacy session channel（Wiki 已上线共享契约）、上传 grant 兼容
  route 与客户端 fallback（`workshop-precommit-upload-grant.md` 明确保留）、
  deployment manifest v1 stale 检测（`workshop-registry-admin-recovery.md` 登记）、
  `/workshop/api/configurations/**` 固定退役响应（2026-08-13 F1 明确保留）；
- Vercel/Cloudflare 双 provider fork 与 access gate 设计；
- `apps/workshop/tooling/**` 的 rebaseline/verify/adoption 工具链：Production cutover 未
  执行，全部现役。

允许改变：上表 D1-D10 列出的历史接受分支、migrate、死路径与对应测试块。

## Implementation and verification

1. 按 D1-D10 分组实施为一个原子变更；每组先用排除测试的 `rg` 复核消费者清单，再删除；
2. 测试清理遵守仓库规则：逐条删除只 pin 历史形状的 assertion/case，把仍有价值的行为
   （损坏输入拒绝、未知未来版本拒绝、当前 round-trip）在其真实 owning boundary 保留一次，
   不删除 test file 或 `describe`，保持测试名准确；
3. D4 的 CHECK 与配套 orphan-functions ADR 一起 direct rebaseline 到 baseline + integrity
   两条最终 migration，折叠并删除现有两条 `2026-08-16 rebaseline_*` entry，运行
   `pnpm --filter @daoyuan/workshop db:check`、`db:verify-rebaseline`、
   `db:verify-current-lineage`、`db:verify:pg17`；
4. 运行 Workshop typecheck/lint/test、`pnpm validate:module-boundaries`（导出面变化）、
   `pnpm check`；路由与导出变化再跑 `pnpm build:cloudflare` 与 `pnpm build:vercel`；
5. 用 `rg` 终扫：`legacy_publication`、`legacy_public`、`migrateExecutionV1`、
   `migrateTrustedCatalogSnapshotDataV1`、`finalizePublication`、各被删 schema 名在
   生产与测试代码中零命中；
6. 完成"文档同步"三节，并验证文档相对链接。

本 ADR 不授权任何远端写入、数据库/R2 处置、部署或发布。migration lineage 改写后，任何
Preview/Production 数据库重置、部署或 cutover 都必须另行授权并按新基线执行。

## Consequences

### 正面

- 删除十个契约族的历史状态空间：生产代码净删估计 1,500 行以上，另有相当规模的迁移
  测试与 fixture；
- 每个 Workshop-only 边界回到"writer 只写当前版本、reader 只读当前版本、未知输入
  fail closed"的最终态，与 Tavern/Local Preview/Worldbook Image 的既有 rebaseline
  一致；
- 新增字段演进时不再需要推理多代 reader；
- schema-evolution 登记表与代码重新一致。

### 让渡

- 旧形状输入不再被分类迁移，而是落入通用解码失败；由于此类输入已不可能存在，可观察
  差异为零，但错误文本粒度下降；
- 若未来出现意料外的历史数据（例如手工构造），恢复手段是刷新页面或重建环境，而不是
  reader 兼容；
- D3 只删除历史接受面，三个 codec 的 envelope 层是否整体死代码留待后续决策。

## Rejected alternatives

### 等 Workshop 上线后再清理

拒绝。上线会把没有真实部署价值的历史形状变成永久兼容负担，正是 pre-launch 政策要避免
的结果；且 cutover 完成后这些 reader 永远失去数据源，拖延没有收益。

### 保留 decode-then-reject 分支以获得更好的错误分类

拒绝。 moderation 持久化侧的 V1 分支存在的意义是对不可能再出现的旧行给出分类失败；
为不存在的输入维护分类机器是投机性通用性。通用 fail-closed 失败已足够诊断。

### 按模块拆成多份 ADR

拒绝。十组候选共享同一政策依据、同一环境事实与同一验证门禁；拆分只增加文档 churn。
数据库 catalog 面的孤儿函数因涉及 pinned catalog 证据刷新，单独成文（见配套 ADR）。

### 借机删除受登记保护的历史读取

拒绝。Registry Index v1/v2→v3、`.dymod` 历史 strict schema 机制、Auth legacy channel
等服务已上线或公开/持久契约，明确不在本提案范围；本 ADR 也不削弱任何 fail-closed
门禁。

## Risks

- 删除面横跨十个模块，消费者分类若有遗漏会导致编译或测试失败——由第 5 步 `rg` 终扫与
  全量门禁兜底；
- D4 的 CHECK 收紧随 Workshop pre-launch database direct rebaseline 折叠进最终两条 migration；
  已存在的 Preview/Production 旧 lineage 不能普通 migrate 到该目标，必须在另行授权后通过现役
  rebaseline/cutover 流程重置，并重新验证 current-lineage 与部署兼容身份；
- D8 与 bootstrap 共享 persistence 代码，误删会破坏 Production 首次 bootstrap——实施时
  逐个核对调用归属，并保留 bootstrap 行为测试。
