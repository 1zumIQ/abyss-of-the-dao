# ADR：Registry Index wire 直接 rebaseline 为 v3-only，删除 v1/v2 历史 reader 与 legacy 组装路径

> 状态：Proposed
>
> 日期：2026-08-21
>
> 依据：[`../../AGENTS.md`](../../AGENTS.md) 的 Workshop pre-launch versioning 政策、
> [`../architecture/schema-evolution.md`](../architecture/schema-evolution.md) 第 2.1/3 节、
> [`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
> 确立的先例（其明确排除项即本 ADR 的标的）、
> [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 已授权的 Preview/Production cutover 路径

## Context

[`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
退役了 D1–D10 十组历史兼容路径，但明确把 "Registry signed wire 三条 lineage（RegistrySnapshot
descriptor、Registry Index v1/v2→v3、`.dymod` 历史 strict schema 机制）" 列为不触碰项。
本 ADR 处理其中 Registry Index 一条：它同样满足该 ADR 自己确立的删除标准——唯一可能的
数据源在当前代码下已经不可能存在——因此该排除项的 rationale 在新证据下不再成立。

事实链：

1. 最后一个 v1/v2 Index writer 已于 2026-07-20（local preview / registry index 决策）
   从代码中移除；当前唯一 producer 是 publication service / index-composer，只写 strict
   canonical v3。
2. Cloudflare Preview 已于 2026-08-14 完成 drop/recreate、R2 purge 与空 Registry 重建，
   不再存在 v1/v2 字节。
3. Production 数据库对旧 lineage fail closed（`legacy-lineage-rebuild-required`），且
   [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
   已授权的 cutover 路径是先 R2 purge 再 drop/recreate。cutover 后 Production 同样不可能
   合法出现 v1/v2 Index 字节；cutover 前的 Production 本来就拒绝服务。
4. Reader 全部在仓内：server snapshot verification
   （`apps/workshop/src/modules/registry/server/snapshot-verification.ts`，materialized
   public reader 与 publication service 共用）与浏览器 pinned-Index 验证共用
   `apps/workshop/src/modules/registry/domain/snapshot-index.ts`。无任何 app 外消费者
   （Wiki 只 proxy `/workshop-static/*` 字节）。

当前为 v1/v2 保留的实现面（本次逐条 `rg` + call-site 复核）：

- `apps/workshop/src/modules/registry/domain/snapshot-index.ts`（754 行，其中约 290–300
  行为 v1/v2 专属）：`registryIndexPersistedWireSchema` 三版本 union（:561）、v1/v2 schema
  树（:105–137、:161–226、:351–359、:420–434、:546–554）、四个 `migrateRegistryAvailablePackage*V1/V2ToCurrent`
  纯迁移函数（:606–653）、`decodeRegistryAvailablePackage` 三级 fallback（:655–665）、
  `migrateRegistryIndexWireToCurrent` / `...V2ToCurrent`（:720–748）及 v1/v2 类型导出。
- `apps/workshop/src/modules/registry/server/publication/index-composer.ts`（841 行）：
  `overlayLegacyReleasePublished`（:352–390）等 legacy `release_published`（无 `targetPackage`）
  mutation 组装路径、`parseBootstrapPackages` V1 parse、`migrate*ProjectionToIndexV3` V1
  fallback（:178–217）、`overlayPublisherProfile` 的不可达 V1 分支（:652）。该路径不可达的
  证明：唯一 decode 入口 `registrySnapshotPublicationSourceCodec` 的 persisted schema 是
  V3-only union（`snapshot-publication.ts:476–503`，`targetPackage` 为必填），所有 decode
  call site（`service.ts:1094`、`drizzle-governance-producer.ts:97`、
  `drizzle-persistence-records.ts:313`）共用它；bootstrap 恒传 `packages: []`
  （`service.ts:1225–1228`）。
- `apps/workshop/src/modules/registry/domain/snapshot-publication.ts`（585 行）：
  `registryReleasePublishedMutationSchemaV1/V2`、`registryReleaseYankedMutationSchemaV1`、
  `registryReleaseRestoredMutationSchemaV1`、`registryPackageWithdrawnMutationSchemaV1`、
  `registryPackageRestoredMutationSchemaV1/V2`、`registryPublisherProfileChangedMutationSchemaV1`
  等历史 variant 及约 15 个 V1/V2 命名类型导出。当前 persisted union 只含当前 variant；
  历史 schema 仅作为 shape base 被展开，全仓 `rg` 无文件外引用。
- 测试面：`snapshot-protocol.test.ts`（12 处）、`index-composer.test.ts:713–740`
  （"renews historical V1 bytes…"）、`object-publisher.test.ts:338`、`maintenance.test.ts:273`、
  `snapshot-publication.test.ts:82`、`release-document-closure.test.ts`、
  `card-manifest-binding.test.ts`、`installed-package-recognition.test.ts`、
  `LocalPreviewWorkspace.test.tsx` 等 8+ 文件的 v1/v2 fixture 与断言。

## Decision

按 pre-launch 政策把 Registry Index wire 原子 rebaseline 为 v3-only，并修订
[`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
的排除项（该排除项收窄为 RegistrySnapshot descriptor 与 `.dymod` 两条）：

1. `snapshot-index.ts`：`registryIndexPersistedWireSchema` 收敛为 v3 单版本；删除 v1/v2
   schema 树、四个 `migrateRegistryAvailablePackage*V1/V2ToCurrent`、
   `migrateRegistryIndexWireToCurrent`/`...V2ToCurrent` 及 v1/v2 类型导出；
   `decodeRegistryAvailablePackage` 退化为 `registryAvailablePackageSchemaV3.parse`（或内联）；
   `decodeRegistryIndexVersionedWire` 退化为 V3-only decode。
2. `index-composer.ts`：删除 `overlayLegacyReleasePublished`、`assertPublisherProjectionIsCurrent`
   /`assertExistingPackageIdentity`/`createPackageProjection` 等 legacy 组装辅助、
   `'targetPackage' in mutation` 分支、V1 fallback migration 与 bootstrap V1 parse；mutation
   处理只保留当前 V3 形状。
3. `snapshot-publication.ts`：把当前 variant 引用的历史 shape base 内联，删除全部 V1/V2
   mutation schema 与命名类型导出。
4. 测试：删除 v1/v2 fixture、"historical bytes" 断言与对应 `describe`/`it`；保留
   "未知未来版本失败关闭" 与 strict canonical identity 断言。测试名随行为更新。
5. 文档：改写 `../architecture/schema-evolution.md` 第 3 节 Registry Index 行（reader 兼容
   范围改为 current-only）与 `../architecture/workshop-registry-wire-v1.md` 对应段落；在
   `2026-08-19-workshop-prelaunch-historical-compat-sweep.md` 排除项处加一行指针指向本 ADR。

### Rejected alternatives

- **保留 v1/v2 reader 直到 Production cutover 完成**：cutover 前 Production 本就
  fail closed，读不到任何 Index；cutover 路径是 purge+重建而非迁移，reader 在任何时刻都
  没有合法输入。保留只增加维护面。
- **保留 strict canonical v1/v2 identity 验证、只删迁移**：identity 验证存在的唯一目的
  是区分"合法历史字节→迁移"与"损坏字节→拒绝"；没有迁移对象后它没有语义。
- **连 RegistrySnapshot descriptor / `.dymod` 历史机制一起删**：超出本 ADR 范围。两者
  是否满足同样的不可达标准需要单独审计（descriptor 涉及 trust-root composition，`.dymod`
  是登记的密码学例外），不在本提案内主张。

## What we give up

- 对"某个尚未发生的部署形态里仍残留 v1/v2 Index 字节"的防御能力。当前与已授权的
  cutover 路径下该形态不存在；若未来出现（例如引入新的远端导入通道），需要按
  schema-evolution 规则先登记混合生命周期，再决定是否恢复历史 reader——届时是显式
  决策而非默认兼容。
- 测试对 v1/v2 wire 形状的回归保护。这些形状已无 writer，保护的是已删除的实现。

## Acceptance criteria

- `rg -n "V1ToCurrent|V2ToCurrent|migrateRegistryIndexWire" apps/workshop/src` 无 Registry
  Index 相关命中；`registryIndexPersistedWireSchema` 只接受 v3。
- `rg -n "overlayLegacyReleasePublished|'targetPackage' in mutation" apps/workshop/src` 无命中。
- `snapshot-publication.ts` 无 `MutationSchemaV1`/`MutationSchemaV2` 命名导出。
- 相关测试套件（registry unit、snapshot-protocol、index-composer、publication、workflow
  integration）全绿；`pnpm validate:module-boundaries` 通过。
- `schema-evolution.md` 第 3 节与 `workshop-registry-wire-v1.md` 与实现一致；
  2026-08-19 ADR 排除项有指向本 ADR 的修订说明。

## Risks

- **政策面**：本 ADR 修订一个已 Implemented ADR 的显式排除项。依据是同一 ADR 自己援引的
  先例（2026-08-18 Worker ADR：§3 登记表是现状描述，不是永久 reader 承诺）与不可达证明。
  若用户认为 Production cutover 前应保持冻结，本 ADR 应保持 Proposed。
- **执行面**：删除面横跨 domain/server/test 三层，需一次性原子提交，避免留下半删除状态；
  `decodeRegistryAvailablePackage` 签名变化会影响 8+ 测试文件，属机械改写。
- **回滚**：git revert 即可恢复，无持久化数据依赖（v3 字节不受影响）。
