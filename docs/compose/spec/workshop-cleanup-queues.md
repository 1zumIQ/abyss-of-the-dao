---
feature: workshop-cleanup-queues
status: delivered
updated: 2026-08-17
branch: dev-cf
commits: 86944974c652a3bce095303e8210c125560c02fe..c4fc56f0c1239c53923c660d503cf0e17b1e723a
---

# Workshop Cleanup Queues

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> Historical delivery record. Its Asset timing, Raw lifecycle, and 24-hour GC
> policy are superseded by
> [`workshop-immediate-cleanup-rebaseline.md`](./workshop-immediate-cleanup-rebaseline.md),
> which is the current authority. The three-Queue topology and Cron
> reconciliation role remain current.

## Report

### Built

- 建立一张六字段事务 Outbox 与三份严格隔离的 current-only V1 message codec；业务 transaction 只记录
  首次交接，commit 后按精确 Outbox ID 发布，发送成功才删除 pending row。
- 将 Asset expiry、Asset GC 与 Publication cleanup 分别接入独立 Queue/DLQ；consumer 每次只按领域 ID
  推进原有 authority、lease、fence 与 retry state machine，不把生命周期重新建模到 Queue 或 Outbox。
- 将 Cron 收敛为既有 Outbox reconciliation、Registry maintenance 与三条只读 overdue warning；旧的
  direct-Cron cleanup 入口返回 `410`，不再构成第二条执行面。
- 提供 `/workshop/admin` 三条独立异常 lane 与受 `manage_cleanup` 保护的重新处理入口；恢复操作只创建
  recovery Outbox，并在 Publication 路径先校验 canonical failure envelope/hash。
- 扩充 Workshop pre-launch rebaseline、Wrangler/provider contract 与只读配置 readback，覆盖三条主
  Queue、三个独立 DLQ、14 天 retention、容量、binding、consumer、Cron 与环境隔离。

### Verification

- 评审前聚焦验证覆盖 26 个文件 / 231 个测试；评审修复后管理域 6 个文件 / 20 个测试通过，其中包含
  2 个 PGlite 数据完整性与权威到期时间回归测试。
- Workshop 四套 TypeScript 配置、定向 ESLint、数据库检查、PGlite、PostgreSQL 17.10 catalog verifier、
  migration second apply 与 3,388 个 production source 的模块边界验证通过。
- 根级 `pnpm check` 43/43 通过；Workshop 常规套件 469 个文件 / 3,575 个测试、Workflow 8/8、
  Worker 5 个文件 / 12 个测试通过。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` 均 5/5 通过。
- 独立交付评审发现 1 个 medium 与 1 个 low，均完成根因修复；复审未发现 blocking、high、medium 或
  其它可执行 correctness 问题。本地交付检查点没有调用 Cloudflare account API、修改远端 Queue、执行
  数据库/R2 rebaseline、部署或目标环境 smoke；后续 Preview 执行使用独立用户授权，证据见下节。

### Preview execution（2026-08-17）

- 用户确认 Preview 部署与 rebaseline 授权，并说明 final Worker 已部署；本次没有重复部署 Worker，也没有
  push。实时 readback 验证 deployment `5fc95adf-57d3-4d45-9353-a5b0e4a5af3f` 的 100% version
  `f3798034-819c-4d30-a81c-9a4d2b12d00d` 携带目标 compatibility tag
  `workshop-db-3cdb8118c649837a9f38a7980cc9656e`。
- 首次 fixed Preview dry-run 发现 Cloudflare live Queue consumer 使用 `script` 暴露 Worker identity，而
  [官方 API 文档](https://developers.cloudflare.com/api/resources/queues/subresources/consumers/methods/get/)
  记录为 `script_name`。follow-up commit `3058d6547adfc14572ff0c81cf1c03ac09ebf075`
  允许这两个已知别名、要求至少一个存在，并在两者不一致时 fail closed；修复后四套 Workshop
  typecheck、21 个 provider focused tests、定向 ESLint、diff check 与完整提交钩子通过。
- 同一 dry-run 随后精确发现三条主 Queue 与三个 DLQ 仍为 Cloudflare 默认 4 天 retention。使用
  Wrangler 4.115.0 只把六条 `daoyuan-workshop-preview-*` Queue 更新为 `1209600` 秒；最终 readback
  证明三条 lane 的主 Queue/DLQ retention 均为 14 天、每条主 Queue 恰有一个目标 Worker consumer、
  每个 DLQ 无 consumer，batch/concurrency/retry、binding、Cron 与 Preview/Production identity 隔离
  全部 exact。
- 最终只读预检于 `2026-08-17 01:44 +08:00` 返回 `rebaseline-plan-ready`、`blockers=[]`：active
  Workflow、非终态领域任务、非空闲连接与打开事务均为 0；精确 R2 inventory 只有一个 641,890-byte
  public Registry index 和一个 593-byte private current pointer。
- `pnpm workshop:db:rebaseline:preview --apply` 完成 operation
  `6c77a7c3-17f8-42f0-baef-a26d856123d5`：按清单删除 public/private R2 各一个对象并证明 namespace
  为空；破坏性重置 Preview Neon 后首次应用 4 条 migration、second apply 为 0，最终 45 张 Workshop
  表、journal fingerprint `5a64a4a766d5894edfa16d46d84cca14d3c0f0bbee92a02df4c5de88734af1cf`
  与 runtime catalog manifest `16dd27e6c9538c7b4e0b425f4dec16d6cb7fe18e0cc185a709fe8991629f6354`
  通过验证；空 Registry 重建为一个 public index 与一个 private pointer，health 为 204、current pointer
  与 Registry 均为 200，write fence 已释放。
- 独立 post-apply dry-run 于 `2026-08-17 01:50 +08:00` 返回 `state=complete`、
  `disposition=idempotent-verify-only`、`blockers=[]`、`mutationPerformed=false`，并再次证明 Queue/provider
  exact、Worker compatible、active Workflow 为 0、current target lineage、Registry durable/physical
  identity 一致以及数据库 write fence/control 已清除。
- 本轮没有执行三条当前 schema no-op Queue smoke，也没有读取/清空/重放 Queue 或 DLQ message；该 smoke
  在本规格中是独立远程写入授权。Production Worker、Queue/DLQ、Neon、R2 与 Registry 均未触碰。

### Journey

- 用一个 Workshop-only final-state contract 取代旧 Cron 批量执行路径，不保留双写、旧 reader 或回退面。
- 共享 Outbox 只承担事务交接；三个消息沿用三个领域已有状态机，Queue 只负责解耦、延迟唤醒与削峰。
- 为最终门禁同步修复 server-only 边界、数据库 compatibility hash 与失效 fixture，没有引入通用 task 框架。
- 独立评审识别 Publication failure hash 与 ready-upload due-time 两处 read-model 缺口，复用 canonical decoder
  和数据库权威时间完成有限修复，并增加最窄 PGlite 回归证明。
- 首轮根级检查遇到一个与本功能无关的 Wiki 并行测试波动；该文件单独运行 27/27，通过后第二次完整
  `pnpm check` 43/43 通过。

## Design baseline

### Corrected design baseline

Workshop 尚未上线。本规格遵循仓库的 pre-launch rebaseline 原则：实现最终状态时一次性更新所有
Workshop-only producer、consumer、数据库 schema/状态、Worker bindings、Cron 职责和验证基线。
不保留旧 Cron cleanup 执行路径，不双写，不增加 feature flag 切换，不读取旧消息版本，不为旧数据
设计 adoption/backfill，也不安排 reader-first 或分阶段 rollout。

此前工作稿提出的“一个 asset-maintenance Queue + asset-owned task/outbox + publication cleanup 留在
Cron”已被用户于 2026-08-16 明确否决，原因有三项：

1. 它错误套用了已上线系统的渐进迁移思路；
2. 它把吞吐、资格、保留期和重试语义不同的 Asset expiry 与 Asset GC 合并；
3. 它没有把已有独立 durable state machine 的 Publication cleanup 迁入 Queue。

本规格以“三条领域 Queue、三条独立 DLQ、一张轻量事务 Outbox、一个 Workshop Worker、一个两小时
Cron”的最终架构替代旧方案。

### Current code baseline

- Preview 与 Production 当前各有一个 `10 */2 * * *` Cron Trigger。`scheduled()` 直接并发执行
  `runExpiryBatch(4)`、`runGcBatch(4)`、`runCleanupBatch(4, budget)` 与 Registry maintenance。
- Asset expiry 与 Asset GC 已经是两个独立 service entrypoint、两个 eligibility predicate 和两套
  lease/retry authority：
  - expiry 以 upload intent 的 `expiresAt`、`cleanupNextAttemptAt`、5 分钟 cleanup lease 为准；
  - GC 以 private object 的引用数、`unreferencedAt`、24 小时 grace、3 分钟 quiescence、
    `deleteNextAttemptAt` 和 5 分钟 delete lease 为准。
- Publication cleanup 已经拥有独立的 `workshop_blob_cleanup_batches/items/runs`：
  - batch 会等待相关 Workflow 进入终态；
  - item 删除前冻结并再次核验 publication object identity；
  - 单 item timeout 45 秒、item concurrency 2、每次 claim 4 个 item；
  - retryable item failure 使用指数退避并在 6 小时封顶；
  - cleanup 内容包含 publication asset、artifact 与 Registry ReleaseDocument。
- Registry maintenance 负责 pending Registry publication request drain、CardManifest drift 和 snapshot
  renewal；当前没有已知吞吐瓶颈，也没有与前三类 cleanup 相同的对象级 durable work。
- 当前 `wrangler.jsonc` 尚无 Queue producer、consumer 或 DLQ；Worker 尚无 `queue()` handler；数据库
  尚无 cleanup Outbox。
- 本地 `DAOYUAN_ENVIRONMENT=development` 当前解析到 Preview 的 Neon/Hyperdrive 与 R2 资源。Queue
  最终状态因此必须把 Development 限定为业务请求 producer：transaction 写 Preview Outbox，commit
  后的 request-side publisher 将该请求刚创建的消息发送到远程 Preview Queue；本地不消费 Queue、
  不扫描 Outbox、不执行自动 GC/publication cleanup，也不运行 Registry maintenance。

### Platform facts used by this design

- Cloudflare Queues 是 at-least-once delivery；message 可以重复、延迟或重放，PostgreSQL 领域记录与
  lease/fence 必须继续拥有删除授权和完成事实。
- 单消息当前最多 delay 24 小时，恰好覆盖 private-image GC 的 24 小时 grace。consumer 仍必须重新
  读取数据库资格，Queue 到达时间不是删除授权。
- 空 Queue 不调用 push consumer，符合 scaling-to-zero；两小时 Cron 每环境仍只运行 12 次/日。
- 一个 Worker 可以作为多个 Queue 的 consumer；`MessageBatch.queue` 提供物理来源。顶层 adapter
  可以按来源选择窄 handler，而不需要跨领域 message union。
- 每条 Queue 可以独立配置 batch、timeout、retry、DLQ 和 `max_concurrency`；这正是分离三条 lane 的
  主要收益。
- Wrangler 4.115.0 虽接受 Queue producer 的 `remote: true`，Miniflare 实际会忽略该 remote proxy
  connection 并连接本地 broker。Development 因而不声明 Queue binding，改由仅 Development 构建可达的
  HTTP provider 写 Preview Queue；三个 handler 的本地验证仍属于隔离测试，不是共享 Preview Outbox 的
  第二个执行面。详见
  [`workshop-development-queue-transport-isolation.md`](./workshop-development-queue-transport-isolation.md)。

官方事实源：
[How Queues works](https://developers.cloudflare.com/queues/reference/how-queues-works/)、
[Delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/)、
[Configure Queues](https://developers.cloudflare.com/queues/configuration/configure-queues/)、
[Batching, retries and delays](https://developers.cloudflare.com/queues/configuration/batching-retries/)、
[Supported bindings per development mode](https://developers.cloudflare.com/workers/local-development/bindings-per-env/)、
[Publish directly via HTTP](https://developers.cloudflare.com/queues/examples/publish-to-a-queue-via-http/) 与
[workers-sdk #13727](https://github.com/cloudflare/workers-sdk/issues/13727)。

## [S1] Outcome

正常路径改为：

```text
domain transaction
  -> current domain authority + current-version Outbox row
  -> commit
  -> business request succeeds
  -> deferWorkshopTask(publish the exact committed Outbox)
  -> Queue.send() succeeds -> delete the Outbox row
  -> dedicated delayed Queue
  -> narrow consumer
  -> re-read domain authority + claim lease/fence
  -> provider I/O outside transaction
  -> settle domain result
```

异常路径改为：

```text
Outbox row still exists
  -> 10 */2 * * * reconciliation -> resend the same Outbox

expired lease
  -> the same Queue message is redelivered
  -> the owning domain claim takes over the expired lease/fence

overdue domain task
  -> 10 */2 * * * reconciliation reports it
  -> alert only -> Cron never creates a wake-up from a domain scan

administrator clicks “重新处理”
  -> protected admin mutation re-checks current task
  -> create one recovery Outbox and commit
  -> publish that Outbox immediately; Cron resends it if publish fails
```

Cron 不再直接删除前三类 R2 对象；Registry maintenance 继续在 Cron 中直接执行。

这里的解耦边界是：生产者只提交“产生了清理需求”，不等待清理完成，不调用 R2 delete，不知道
consumer 如何重试，也不会因为 consumer 暂停或 backlog 增长而回滚业务请求。Outbox 只保证数据库
已经提交后，这条清理需求不会因为当次 Queue 发送没有发生而永久丢失；它不是第二套任务系统。

## [S2] Fixed architecture

### Queue and DLQ topology

| 领域 | 主 Queue | 独立 DLQ | 当前 authority | 隔离理由 |
| --- | --- | --- | --- | --- |
| Asset expiry | `daoyuan-workshop-asset-expiry` | `daoyuan-workshop-asset-expiry-dlq` | upload intent | 到期/废弃上传与 Raw/隔离对象清理，单任务短，不应被 GC backlog 阻塞 |
| Asset GC | `daoyuan-workshop-asset-gc` | `daoyuan-workshop-asset-gc-dlq` | private image object + references | 吞吐最大，24 小时 grace 与零引用复核独立，需要单独扩缩容 |
| Publication cleanup | `daoyuan-workshop-publication-cleanup` | `daoyuan-workshop-publication-cleanup-dlq` | cleanup batch/items/runs | 等待 Workflow 终态，删除对象更多更重，失败与退避语义不同 |
| Registry maintenance | 无 Queue | 无 DLQ | Registry request/head/snapshot ledger | 无已知吞吐瓶颈，继续由两小时 Cron 直接维护 |

表中名称是沿用仓库 `daoyuan-workshop-*` 资源命名的 Production physical name。Preview 在
`workshop` 后插入 `preview`，形成例如 `daoyuan-workshop-preview-asset-expiry` 的对应六条物理资源；
任何环境都不得消费或补发另一个环境的消息。数据库只保存逻辑 topic，不保存 Cloudflare Queue 名称。

### Shared versus isolated responsibilities

三条 Queue 共享且只共享：

- 一张轻量 cleanup Outbox 表；
- transaction 内 Outbox writer；
- transaction 外按精确 Outbox ID 或有界待发送页执行的 publisher primitive；
- topic 到当前环境 Queue binding 的静态映射；
- 安全的结构化日志字段与 trace/correlation identity；
- 管理员重新处理时创建 recovery Outbox 的窄 primitive；
- Wrangler Queue/DLQ 配置的生成或校验门禁。

三条 Queue 必须保持隔离：

- producer binding、consumer configuration 与 DLQ；
- 严格的当前版本 message codec；
- consumer handler 与领域 service；
- batch、concurrency、provider backpressure 与 retry policy；
- eligibility、lease、attempt、failure 和 completion；
- backlog/oldest-age dashboard、告警、暂停与受控重放。

不得新增通用 maintenance task framework、跨领域状态机、动态 Queue routing、priority scheduler 或
跨领域 consumer switch。共享 Outbox 只解决 commit-to-send gap，不接管任务执行状态。

### One Worker, three narrow consumers

同一个 Workshop Worker 继续承载 HTTP、Cron、Workflows 与三条 Queue 的消费代码。Cloudflare 只有一个
顶层 `queue(batch, env, ctx)` entrypoint，因此 provider adapter 只根据 `batch.queue` 验证当前环境允许
的物理来源，再委托给以下三个 handler：

- `handleAssetExpiryBatch()`；
- `handleAssetGcBatch()`；
- `handlePublicationCleanupBatch()`。

handler 各自从 `unknown` 解码自己的 schema；不导出或持久化统一的
`WorkshopMaintenanceMessage` union。未知 Queue 来源必须 fail closed，并且不能把消息猜成任一领域
格式。

只有已部署的 Preview/Production Worker 配置 Queue producer binding 与 consumer。Development 顶层
配置完全省略 `queues`，并在构建期解析到独立 HTTP producer；它不能把 Development 运行时当作 Preview
Queue 的第二个 consumer。

### Runtime ownership

| 能力 | Local Development | Preview deployment | Production deployment |
| --- | --- | --- | --- |
| 业务 transaction 写 Outbox | 是，写 Preview Neon | 是，写 Preview Neon | 是，写 Production Neon |
| commit 后发布当前请求的 Outbox | 是，HTTP Push Preview Queue | 是，native binding send Preview Queue | 是，native binding send Production Queue |
| 周期扫描/补发表中现存 Outbox | 否 | 是，仅 Preview Cron | 是，仅 Production Cron |
| Queue consumer | 否 | 是，仅部署后的 Preview Worker | 是，仅部署后的 Production Worker |
| 自动 R2 cleanup/publication cleanup | 否 | 是 | 是 |
| Registry maintenance | 否 | 是，仅 Preview Cron | 是，仅 Production Cron |

Development 顶层 Wrangler 配置不声明 `queues`。业务代码仍只导入同一个 provider specifier，但 Vite
在 `DAOYUAN_ENVIRONMENT=development` 时把它解析到只调用 Cloudflare Queue HTTP Push API 的开发实现；
Preview/Production 则解析到只调用原生 `Queue.send()` 的实现。非 Development 构建以模块图门禁拒绝
任何 Development provider 进入输出 chunk。Preview/Production named environment 继续各自声明三组
producer 与三组 consumer，并把每个 consumer 指向本环境独立 DLQ。Development 没有 Cron trigger；
scheduled maintenance runtime 也必须对 development fail closed，防止手工触发本地 `scheduled()` 后
扫描共享 Preview Outbox。

本地验证 consumer 时使用单独隔离的 test DB、test R2 和本地 Queue/consumer 配置，或直接构造
`MessageBatch` 调用窄 handler。测试配置不得组合 Preview Neon/R2 与本地 Queue consumer。

## [S3] Shared transactional Outbox

### Table responsibility

目标表暂称 `workshop_cleanup_outbox`，仅表达“一次已经与领域 transaction 同时提交、尚需可靠发送的
当前版本唤醒”。它只服务首次 handoff，以及管理员在管理面板明确触发的 recovery；正常业务 retry、
Workflow poll、item wave、lease contention 和 consumer continuation 都不得创建新 Outbox。最终字段
保持为：

- `outboxId`：UUIDv7 primary key；
- `topic`：`asset_expiry | asset_gc | publication_cleanup`；
- `aggregateId`：对应当前领域 authority identity；
- `payload`：由 topic 对应的当前版本 Zod codec 写入的窄 JSON envelope；
- `availableAt`：发送时转换为 Queue delay，consumer 到达后仍重查领域时间；
- `createdAt`：待发送时长、稳定分页和排障所需的创建时间。

Outbox 不保存：

- Cloudflare Queue name 或 binding name；
- pathname、URL、Blob metadata、引用快照或删除授权；
- cleanup/delete lease、业务 attempt、业务 failure 或业务 completion；
- consumer status、Workflow orchestration status 或跨领域 `kind` payload；
- dispatch lease/token、dispatch attempt、持久化 dispatch failure、`status`、generation 或 worker identity。

`topic + aggregateId` 只用于可靠路由和诊断。表中存在的 row 就表示 Queue 交接尚未确认完成；send
成功并删除后，不再保留一条“已发送”记录。consumer 的安全资格完全来自当前领域 authority，不能
查询 Outbox row 是否仍存在，更不能把 `outboxId` 当成外键或执行授权。Outbox row 不是
Asset/Publication work row，也不替代现有 cleanup batch/items/runs。

物理 schema 使用直接、可读的类型与索引，不再增加状态列：

| column | PostgreSQL | 约束与用途 |
| --- | --- | --- |
| `outbox_id` | `uuid` | primary key，UUIDv7 |
| `topic` | `workshop_cleanup_outbox_topic` | non-null，只有三个固定值 |
| `aggregate_id` | `uuid` | non-null，UUIDv7；当前领域 authority identity |
| `payload` | `jsonb` | non-null；writer 写入前由 topic 对应的当前 codec 编码 |
| `available_at` | `timestamptz` | non-null；允许等于或早于发送时刻，publisher 只把未来时间换算成 delay |
| `created_at` | `timestamptz` | non-null，数据库 `now()`；只用于 pending age 与稳定分页 |

除 primary key 与 `UNIQUE (topic, aggregate_id)` 外，只增加补发查询需要的
`INDEX (topic, created_at, outbox_id)`。不为 payload/Queue 状态建立 trigger、generated column 或第二套
关系投影；writer 和 consumer 的当前 Zod codec 负责 payload 契约，consumer 的领域读取负责执行安全。

### Current-only message contracts

仓库要求持久化与跨进程 JSON 从 `unknown` 经 Zod 解码，因此即使不兼容任何历史消息，每条 Queue
仍写一个仅支持当前 literal version 的 Envelope。当前 authority 的真实 identity 不叫通用
`assetId`，所以消息使用现有领域名称：

```ts
const assetExpiryMessageSchemaV1 = createEnvelopeSchema(1, z.object({
  outboxId: z.uuidv7(),
  uploadIntentId: z.uuidv7(),
}));

const assetGcMessageSchemaV1 = createEnvelopeSchema(1, z.object({
  outboxId: z.uuidv7(),
  privateObjectId: z.uuidv7(),
}));

const publicationCleanupMessageSchemaV1 = createEnvelopeSchema(1, z.object({
  outboxId: z.uuidv7(),
  cleanupBatchId: z.uuidv7(),
}));
```

只存在 V1 writer 与 V1 reader；未知、缺失或未来版本 fail closed。这里的 `schemaVersion: 1` 是当前
协议身份，不代表保留 V0 reader、多版本兼容或阶段性升级路径。Envelope 与 data 使用仓库统一的
`createEnvelopeSchema()`，不会另行建立 strict-object 例外。

### 可靠交接边界

1. 领域 transaction 同时提交 authority mutation 与对应 Outbox row；事务内不得调用 Queue、R2、
   Workflow 或 HTTP。
2. transaction result 返回本请求刚创建的精确 `outboxId`。commit 后复用仓库已有
   `deferWorkshopTask()`，在 request lifecycle 中尽快发布这一个 ID；不能扫描其它
   Outbox row，也不能让 Queue 发送结果改变已经提交的业务结果。
3. publisher 读取该 Outbox，按编译期穷尽的 topic-to-binding map 选择当前环境 Queue，使用
   `availableAt` 计算首次 delivery delay，并在数据库事务外发送当前 payload。发送前必须用该 topic 的
   codec 解码 payload，并核对 payload 的 `outboxId` 等于 row `outboxId`、领域 ID 等于
   `aggregateId`；不一致时 fail closed、保留 row 并报警。数据库内容不能指定任意 Queue 名称。
4. Queue `send()` 成功后按精确 ID 删除该 row：

   ```sql
   DELETE FROM workshop_cleanup_outbox
   WHERE outbox_id = $1
   RETURNING outbox_id;
   ```

   Queue 接收成功就是 Outbox 的完成边界。后续 delivery、retry、DLQ 与领域完成均不再属于 Outbox。
5. send 失败时只写带 `outboxId`、topic 和安全错误分类的结构化日志，不新增持久化失败状态，也不推翻
   领域 transaction。该 row 继续存在，等待两小时 Cron 补发。
6. send 已成功但数据库删除失败，或 request-side publisher 与 Cron 并发发送时，可能把同一个
   `outboxId` 发入 Queue 多次。这是明确接受的 at-least-once 重复；consumer 每次重读领域 authority，
   不为消除它增加 dispatch claim、lease、token fence 或 exactly-once 协议。
7. 周期 pending scan 只存在于已部署 Preview/Production Cron。Development 不在启动时、请求后、
   定时器或后台 task 中调用该 scanner。
8. Cron 永远不从领域 overdue scan 创建 Outbox。它只发送表中仍存在的 row；因此不需要保存成功发送
   历史，也不需要区分 writer gap、Queue backlog、DLQ 或已经消费完成。

数据库继续用一个便宜的完整性约束，阻止并发 writer 为同一对象留下两条待发送记录。由于表中只有
pending row，不需要 partial predicate：

```sql
CREATE UNIQUE INDEX workshop_cleanup_outbox_aggregate_unique
ON workshop_cleanup_outbox (topic, aggregate_id);
```

首次 producer 和管理员 `reprocess` 都先按各自领域规则读取并锁定 authority；该唯一约束只是并发兜底，
不承担任务调度职责。Cron 只发送已经存在的 pending row，不创建记录。

## [S4] Domain producers and consumers

### Asset expiry

- upload 创建或状态推进第一次建立 cleanup lifecycle 时，在同一 transaction 中计算初始
  `availableAt` 并写一条 `asset_expiry` Outbox。
- consumer 以 `uploadIntentId` 读取 upload intent，重新验证 state、`expiresAt`、
  `cleanupNextAttemptAt` 与 cleanup lease；不再调用扫描式 `runExpiryBatch()`。
- 领域 service 收敛为按 identity 执行的窄 operation，并复用当前事务外 delete+HEAD、5 分钟 lease、
  quota/reconciliation 和 settlement 逻辑。
- 已完成、终态或不再 eligible 时 ack；尚未到期、lease held、Raw reconciliation continuation 或
  retryable failure 已可靠落账时，当前 message 按领域权威时间 delayed retry。正常 continuation 不写
  新 Outbox。

### Asset GC

- reference count 从正数变成零、第一次建立该零引用 lifecycle 时，在同一 transaction 写
  `availableAt = unreferencedAt + 24h` 的 `asset_gc` Outbox；abandoning/quiescence 和 failure retry
  使用当前 message 按各自权威时间 delayed retry。
- consumer 以 `privateObjectId` 重读 reference count、`unreferencedAt`、state、quota release、
  `deleteNextAttemptAt` 与 delete lease；不再调用扫描式 `runGcBatch()`。
- 重新引用无需撤回 Queue message：到达时 no-op。以后再次连续零引用会产生新的 Outbox identity；
  lease/fence 保证重复旧消息不能并行误删。
- R2 pathname 与删除 authorization 只从 private object authority 读取，不进入 message/Outbox。

### Publication cleanup

- `persistPublicationCleanupHandoff()` 创建 cleanup batch/items/runs 的同一 transaction 同时写
  `publication_cleanup` Outbox；package aggregate 删除后 detached cleanup ledger 独立保留，Outbox 在
  Queue 接收成功后即可删除。
- consumer 以 `cleanupBatchId` 运行单 batch targeted operation，而不是扫描式
  `runCleanupBatch(limit, budget)`。它继续检查 Workflow run 终态、冻结/核验 object identity、按 item
  lease/fence 删除，并复用现有 retryable/non-retryable failure 分类。
- 仍有 active Workflow、剩余 items 或未来 `nextAttemptAt` 时，领域 transaction 只写当前 non-terminal
  状态，当前 message 按 continuation 时间 delayed retry；不为 poll、item wave 或业务 retry 写新
  Outbox。Queue message 也不持有 batch/item 状态。
- cleanup batch 的 asset、artifact 与 Registry ReleaseDocument 仍作为同一 publication handoff
  inventory 处理；这不等于给 Registry maintenance 建 Queue。

## [S5] Two-hour Cron final state

保留唯一 `10 */2 * * *` Trigger，使用隔离结果收集：

```ts
await Promise.allSettled([
  reconcileAssetExpiry(),
  reconcileAssetGc(),
  reconcilePublicationCleanup(),
  registry.runMaintenance(),
]);
```

前三个 reconciliation 使用同一个有界外壳，但不共享领域 predicate：

| Cron 发现的事实 | 动作 |
| --- | --- |
| Outbox row 仍存在 | 分 topic 按稳定顺序有界补发；每条本轮最多发送一次，成功后删除 |
| cleanup/delete lease 或 Publication stale fence 已过期 | 由下一次 consumer claim 按现有领域规则接管；Cron 不清空、不续租、不改写领域 row |
| 领域任务 overdue | 只输出领域告警；Cron 不根据领域状态创建 Outbox，也不修复领域状态 |
| 消息可能积压、过期或已进入 DLQ | 只输出 Queue/DLQ 告警，等待管理员调查 |
| 管理员明确选择“重新处理” | 由受保护的管理 mutation 创建 recovery Outbox；不属于 Cron 自动动作 |

关键不变量更简单：Cron 只补发表中现存的 Outbox，永远不根据领域任务是否 overdue、是否可能丢失或
是否可能已经进入 DLQ 自动创建新消息。它无需依赖成功 Outbox 历史证明“过去发过”；领域 overdue
统一报警，显式恢复只能来自管理员操作。

这里不再新增“lease reconciliation writer”。现有 Asset claim 已允许在 cleanup/delete lease 过期后
直接接管；Publication 已用 `updatedAt` CAS 和 5 分钟 stale fence 重新领取 running batch。让 Cron
主动清 lease 会形成第二条领域状态变更路径，并可能与迟到 settlement 竞争。Cron 只把过期 lease 当作
“当前没有有效执行者”的观测事实；真正 takeover 仍属于收到同一 message 的 targeted consumer。

它们禁止直接调用 R2 delete/HEAD，不得在一次 Cron 内退化为无界 cleanup loop，也不得把 GC backlog
借道 expiry/publication Queue。

### Bounded resend budget

每个 topic 每轮读取最多 101 行，处理前 100 行，第 101 行只用于判断 `hasMore`：

```sql
SELECT outbox_id, topic, aggregate_id, payload, available_at, created_at
FROM workshop_cleanup_outbox
WHERE topic = $1
ORDER BY created_at, outbox_id
LIMIT 101;
```

三个 topic 各自最多 5 个 send 并发；每条本轮只调用一次共享 publisher。该并发只覆盖廉价的 Queue
handoff，不改变三条 consumer 的并发，也不形成通用 worker pool。send 成功按精确 `outboxId` 删除，
失败记录后保留；本轮不循环第二页、不重试同一 row、不 claim。100 是异常恢复预算，不是 cleanup
吞吐预算：正常 request-side publisher 已经发送，实际清理吞吐由三条 Queue consumer 独立承担。

不执行无界 `COUNT(*)`。branch 只需要本页行数、最老 `createdAt`、`hasMore` 和发送失败结果。若第 101
行存在，本次仍停止并报警；下一次两小时 Cron 再处理下一页，避免异常 Outbox backlog 把 Registry 或
其它 lane 的一次执行机会吃掉。

### One overdue definition, three domain queries

“异常”统一定义为：当前领域仍未完成、没有有效执行 lease/fence，并且当前应处理时间已经落后至少一个
完整两小时窗口。三条 query 保留各自真实字段：

| 领域 | 当前应处理时间 |
| --- | --- |
| Asset expiry | 当前 lifecycle 适用的 `expiresAt` 或 `cleanupNextAttemptAt` |
| Asset GC | active 零引用对象为 `unreferencedAt + 24h`；abandoning 为 `max(pendingDeleteAt + 3m, deleteNextAttemptAt)`；其它可重试删除为 `deleteNextAttemptAt` |
| Publication cleanup | waiting 为 `updatedAt + 2h`；pending 为 `updatedAt`；running 为现有 `updatedAt + 5m` stale fence；retryable failed batch 继续使用现有 batch/item due predicate 与 item `nextAttemptAt` |

每个分支只读取最老一条异常用于报警；完整列表仍由管理页面的三个独立 cursor query 提供。Cron 不把
这些时间复制到共享 `dueAt` 列，也不建立跨领域 SQL、统一 task ID 或 `needs_attention` 状态。

### Observability and alerts

- publisher send、Outbox delete、领域异常查询或 Registry maintenance 抛错：复用现有
  `reportWorkshopFailure()`，`boundary = scheduled`，按真实 assets/publication/registry subsystem
  报 error；一个分支失败不取消其它分支；
- 补发后最老 pending Outbox 仍超过 2 小时、领域任务超过上述 overdue cutoff，或本页存在第 101 行：
  同一 failure pipeline 报一条 lane 级 warning，不按对象刷屏，不新增 metrics table 或通用事件总线；
- 任一 DLQ backlog 大于 0，或主 Queue 出现明确的 failed/DLQ delivery：使用 Cloudflare Queues 原生
  metrics 和环境独立告警；
- 主 Queue 只有在 backlog 连续增长 30 分钟且 consumer 已达到本 lane 的 `max_concurrency` 时才报容量
  warning。正常 delayed message、单次 retry 或 oldest age 本身不报警，因为它们包含合法的 GC grace、
  Workflow wait 和领域 backoff；
- Cron 不调用 Cloudflare Queue 管理 API，不自动扩容、不自动 replay DLQ，也不因告警创建 Outbox。

Queue backlog、consumer concurrency、delivery outcome 和 DLQ backlog 由 Cloudflare dashboard/metrics
负责；数据库能证明的 pending handoff 与领域 overdue 由现有 Workshop structured failure pipeline
负责。四个分支结果继续隔离记录，不再搭建第二套监控存储。

Cron 与 request-side publisher 偶尔重复发送，或 send 成功后删除失败导致下次 Cron 再发，都是可接受
结果。不存在成功 Outbox cleanup，也不存在领域 terminal join、固定 retention、archive 或 tombstone。

Registry 分支保留当前直接行为：drain pending publication requests、检查 CardManifest drift、检查
snapshot renewal，并在需要时执行 Registry publication。Registry 失败不取消前三个 reconciliation，
任一 Queue reconciliation 失败也不取消 Registry。

## [S6] Pre-launch rebaseline and cutover contract

最终实现必须作为一个 Workshop-only final-state change 交付：

- Drizzle schema 直接表达共享 Outbox 和最终约束；在当前不可改写 migration lineage 后增加一条
  `rebaseline_*` migration，要求 Workshop 业务表为空并直接建立最终状态，不改写已经执行的 migration；
- 所有 Asset/Publication producer 在各自原 transaction 写 Outbox；不存在旧 writer；
- request-side publisher、三个 narrow consumer、deployed-only reconciler、bindings、三主 Queue/三
  DLQ 配置同时进入 Worker final state；
- Cron 同时删除三条 direct cleanup path，只保留 reconciliation + Registry；
- fixtures、generated Worker types、local integration harness 与运维文档只描述当前合同；
- Preview/Production 若执行数据库 rebaseline，直接建立最终 schema，不 adopt 旧 Outbox、旧 Queue
  message 或旧 cleanup scheduling state；
- 不提供兼容 flag、shadow consumer、dual dispatch、canary Queue、legacy decoder 或回退到旧 Cron
  cleanup 的运行路径。

基础设施命令即使存在先创建 Queue、再部署 Worker的物理顺序，也只能属于一次明确授权的 cutover
编排，不能成为应用层双运行阶段。任何远程 Queue 创建、Queue purge、数据库/R2 rebaseline、部署或
删除仍需单独授权；本规格本身不授权这些动作。

### Verification before remote work

只保留能证明真实边界的验证：

1. database/migration：fresh/current lineage、PGlite 与 PostgreSQL 17 catalog、second apply、Outbox
   primary/unique/scan index 以及领域 mutation + Outbox 原子提交；
2. publisher：send 成功删除、send 失败保留、send 成功但 delete 失败会安全重复，以及 Development
   不能启动 scanner/consumer；
3. 三个 consumer：当前 codec/物理 Queue 校验、duplicate/no-op、not-due/lease-held delay、成功结算、
   settlement uncertainty retry，以及达到 `max_retries` 后进入本 lane DLQ；
4. scheduled composition：每 topic 最多 100、并发 5、只处理一页、`Promise.allSettled` 隔离、无 R2
   调用、无领域 Outbox 再生，Development fail closed；
5. admin：现有 browser mutation guard、primary session、`manage_cleanup`、三个 `reprocess` route、
   `clientRequestId + audit replay` 和 pending unique 收敛；
6. Wrangler/deployment contract：Development 只有三个 remote producer；Preview/Production 各有三组
   producer、三组 consumer、三个独立 DLQ、14 天 retention、正确 batch/concurrency/retry、单一 Cron
   和严格环境隔离；generated Cloudflare types 随配置更新；
7. 最后运行 Workshop typecheck/lint/focused tests、`db:check`、current/rebaseline PG17 verifier、
   Cloudflare Worker tests、`pnpm check`、`pnpm build:cloudflare` 与配置 readback gate。

不为同一个行为复制 unit/integration/e2e 断言；数据库原子性在 integration 层证明，Queue adapter 在
Workers harness 证明，管理页面只用浏览器可见行为证明。

### Required fault evidence

实现完成前必须用确定性边界注入证明五件事：DB commit 后首次 send 未发生会留下 Outbox 并由下一轮
补发；send 成功但 Outbox delete 失败只产生安全 duplicate；consumer 在 provider 成功后、settlement
前中断会由领域 lease/fence 收敛；一个 reconciliation 分支失败时其余三支仍执行；message 耗尽 retry
后进入正确 DLQ 且 Cron 不自动复活。除此之外不建立通用 chaos framework。

### One maintenance-window cutover per environment

Preview 与 Production 各自在一个 stop-the-world 窗口完成，顺序为 Preview 通过后再处理 Production；
这属于环境隔离，不是应用分阶段迁移：

1. 以现有固定环境命令做 fresh dry-run/preflight，核对 Neon、R2、Worker、Workflow、Cron 和六条
   Queue/DLQ identity；14 天 retention、binding、consumer 与环境隔离任一不匹配即 fail closed；
2. 在明确授权后创建该环境六条 Queue/DLQ，并完成 readback；此时没有 producer/consumer，不能形成
   旧新双路径；
3. 复用现有 rebaseline operator 获取唯一 operator lock、建立数据库 write fence，并等待请求、upload
   grant、Workflow、connection 和 transaction quiesce；
4. 仍按现有完整性顺序先分页盘点并清空精确 R2 namespace、证明为空，再清空/rebaseline 数据库并应用
   当前 migration；不得先重置数据库后猜测 R2 归属；
5. write fence 保持期间部署唯一 final Worker：所有 producer、三个 consumer、Outbox publisher、最终
   Cron 和 Registry maintenance 同时切换；旧 direct-Cron cleanup 不保留；
6. 复用 Worker compatibility checkpoint 和同一 operator 的幂等续跑，验证 migration second apply、
   catalog、Queue/DLQ/binding/trigger readback、空 Registry rebuild、health/readiness 与无异常日志；
7. 对三条 Queue 各做一条明确授权的当前 schema no-op smoke（使用保证不存在的领域 ID），证明物理
   routing、decode、domain no-op 和 ack，确认没有 R2 mutation、主 Queue 收敛且三个 DLQ 仍为空；
8. 所有门禁通过后才释放 write fence。若 rebaseline 后失败，保持 Workshop 冻结并向前修复 final-state
   Worker；不得回滚到旧 schema、旧 consumer 或 direct-Cron cleanup。

现有 `workshop:db:rebaseline:preview|production` 的 read-only default、精确 `--apply`、persistent
control/fence、R2-before-database、Worker compatibility 和 idempotent resume 均直接复用。只扩充它对
Queue/DLQ final contract 的 preflight/readback，不创建第二个 cleanup cutover CLI 或通用编排平台。
远程写入、R2/数据库清空、部署和 smoke 都是独立 T0/T1 执行授权；本文只定义验收合同。

## [S7] Accepted decisions

| ID | 决策 | 状态 |
| --- | --- | --- |
| A-001 | Workshop 使用一次性 final-state rebaseline；无旧路径、双写、历史消息兼容或分阶段迁移 | Accepted by user 2026-08-16 |
| A-002 | Asset expiry、Asset GC、Publication cleanup 分别使用独立 Queue | Accepted by user 2026-08-16 |
| A-003 | 三条主 Queue 各自使用独立 DLQ | Accepted by user 2026-08-16 |
| A-004 | 三个领域共享一张轻量事务 Outbox，但领域状态、消息、consumer、并发、重试与告警隔离 | Accepted by user 2026-08-16 |
| A-005 | 同一 Workshop Worker 承载三个 narrow handler；无跨领域 message union 或通用任务框架 | Accepted by user 2026-08-16 |
| A-006 | Registry maintenance 不进入 Queue，继续由两小时 Cron 直接运行 | Accepted by user 2026-08-16 |
| A-007 | Cron 对前三条 lane 只 reconciliation，不直接删除 R2；四分支使用隔离结果收集 | Accepted by user 2026-08-16 |
| A-008 | Development 只 remote-publish 当前请求的 Preview Outbox；不消费、不扫描、不执行后台 cleanup/Registry | Accepted by user 2026-08-16 |
| A-009 | 一条 Queue message 拥有当前任务的有界 wake-up lifecycle；正常 retry/continuation delayed retry 同一消息，Outbox 只做事务内首次 handoff 与管理员明确恢复 | Accepted by user 2026-08-16 |
| A-010 | Queue `max_retries` 是唯一自动处理预算；不新增领域 `needs_attention`/age fence；Cron 只补发表中现存 Outbox，绝不从领域 overdue scan 自动创建 wake-up | Accepted by user 2026-08-16；自动 writer-gap repair 与成功历史判断均已移除 |
| A-011 | 首期 `max_retries`：Asset expiry 32、Asset GC 32、Publication cleanup 100 | Accepted by user 2026-08-16 |
| A-012 | 不配置 consumer-wide `retry_delay`；领域 due time/lease/nextAttemptAt 决定延迟，infrastructure/poison 共用 60 秒 fallback | Accepted by user 2026-08-16 |
| A-013 | 三条主 Queue 与三个独立 DLQ 在所有远程环境统一保留 14 天；DLQ 不配置自动 consumer；不支持 14 天配置时 cutover fail closed | Accepted by user 2026-08-16 |
| A-014 | 管理员从现有管理面板对业务清理任务点击“重新处理”；三个领域资源使用同名 `reprocess` action，复用 `manage_cleanup`、`clientRequestId + audit replay` 与 Outbox publisher；不提供 recovery CLI 或 DLQ replay UI | Accepted by user 2026-08-16；原 CLI 与 `expectedOutboxId` 方案 Rejected / Superseded |
| A-015 | “清理异常”只显示超过一个两小时 reconciliation 窗口仍未完成的任务；三个领域区块独立分页；现存 Outbox 只表示交接待完成，显示“正在安排”并禁止重复安排 | Accepted by user 2026-08-16 |
| A-016 | Outbox 只保存六个 pending 交接字段；`topic + aggregateId` 普通 unique；request-side 与 Cron 直接 send，成功后删除 row；接受幂等重复，不建立 dispatch claim/lease/token/attempt/failure 状态 | Accepted by user 2026-08-16；原 dispatch lease 与 `dispatchedAt` 方案 Rejected / Superseded |
| A-017 | Outbox 没有成功记录 retention：row 存在即交接未确认，pending 永不按年龄删除；Queue `send()` 成功即删除；consumer 不查询 Outbox，管理员 recovery 使用 `clientRequestId + audit replay` | Accepted by user 2026-08-16；原领域终态 + 30 天方案 Rejected / Superseded |
| A-018 | Publication 等待 active Workflow 时，同一 message 两小时后再检查；终态 run 分页与 item wave 立即 continuation；状态查询异常使用 60 秒 infrastructure retry；不新增 poll state 或 Outbox | Resolved under accepted design principles 2026-08-16 |
| A-019 | Cron 每 topic 每轮最多补发 100 条、send concurrency 5；不改领域 lease/fence；一个窗口后的 pending/overdue 报警；Queue/DLQ 使用 Cloudflare 原生 metrics | Resolved under user-approved T0/T1-only decision policy 2026-08-16 |
| A-020 | 复用现有固定环境 rebaseline operator 与 write fence，在单一维护窗口部署 final state；Preview 后 Production；失败保持冻结并 forward-fix；所有远程动作仍需独立授权 | Resolved under user-approved T0/T1-only decision policy 2026-08-16 |

## [S8] Resolved decision record

当前没有未决的 T0/T1 架构问题。实现和本地验证可以按本规格直接推进。创建远程 Queue、清空
Preview/Production R2/数据库、部署和执行远程 smoke 属于执行授权，不由本规格推断；真正执行到这些
边界时必须逐环境重新取得明确授权。

### Q1 — Local/Preview dispatch ownership (resolved)

当前本地 development 复用 Preview Neon/R2。如果本地 producer 把消息发到本地模拟 Queue，并在 send
成功后删除共享 Outbox row，已部署 Preview reconciliation 就再也看不到这条待交接记录；本地进程退出
后，延迟消息可能随本地 Queue 消失。

决定：development 的三个 producer binding 使用 `remote: true` 指向 Preview 三条主 Queue。Local
request-side publisher 只发布当前业务 transaction 返回的精确 Outbox ID；不扫描其它 pending
Outbox。已部署 Preview Cron 是唯一 Preview Outbox reconciler，已部署 Preview Worker 是唯一 Preview
Queue consumer。Local 不执行自动 GC、publication cleanup 或 Registry maintenance。

Local request-side publisher 与 Preview Cron 可能同时发送同一个 Outbox，但两者进入同一个 Preview
物理 Queue；最坏结果只是 at-least-once 模型内的幂等重复，不需要 `dataPlane`、Local Queue takeover
或 exactly-once transport。

状态：Accepted by user（2026-08-16）。

### Q2 — Initial per-Queue capacity (resolved)

三条 Queue 已经隔离，首期应分别限制 provider/database backpressure。推荐初值：

| Queue | `max_batch_size` | `max_batch_timeout` | `max_concurrency` | invocation 内并发 |
| --- | ---: | ---: | ---: | ---: |
| Asset expiry | 20 | 5s | 2 | 4 messages |
| Asset GC | 20 | 5s | 4 | 4 messages |
| Publication cleanup | 2 | 5s | 2 | 2 batch messages；每 batch 最多 2 items 并发 |

Asset expiry 与 GC 的单项 timeout 都是 45 秒、lease 都是 5 分钟。20 条按并发 4 为 5 波，最坏
provider timeout 边界为 225 秒，仍给 settlement 留约 75 秒。expiry 全局最多约 8 个 R2 operation
同时在途；GC 为吞吐主 lane，最多约 16 个。

Publication message 代表一个 cleanup batch，而不是一个对象。每个 targeted execution 首期继续只
推进最多 4 个 item、item concurrency 2；两条 message/invocation、两个 invocation 的最大全局 R2
并发约为 8，并保持单 batch work 在现有 5 分钟 stale fence 内可结算。三条 Queue 后续只根据各自
backlog、oldest age、consumer lag、Neon/Hyperdrive 压力和 R2 failure rate 独立扩容。

状态：Accepted by user（2026-08-16）。

### Q3 — Queue wake-up lifecycle ownership (resolved)

原提案“可靠落账 retryable failure 后 ack 当前 message，并为 `nextAttemptAt` 创建新 Outbox”被用户于
2026-08-16 明确拒绝并 supersede。它会把 Outbox 变成第二个 delayed scheduler、复制领域
`nextAttemptAt`，重置每条新消息的 `max_retries` budget，并掩盖长期 stuck work。

修正后的核心规则是：一条 Queue message 表示一个领域任务的当前 wake-up lifecycle，而不是一次
provider attempt。PostgreSQL 继续拥有 eligibility、业务 attempt/failure、lease、`nextAttemptAt`、
completion 和 terminal；正常 continuation delayed retry 同一条 message，不创建新 Outbox。

| consumer 得到的结果 | PostgreSQL authority | 当前 Queue message |
| --- | --- | --- |
| completed、cancelled、terminal、当前已不再 eligible，或 schema-valid 领域 ID 已不存在 | 保持当前事实 | `ack()` |
| message 提前到达，任务尚未 due | 不 claim；读取权威 `nextAttemptAt` | delayed `retry()` 到 `nextAttemptAt` |
| lease 正由另一执行者持有 | 不抢占；读取 lease expiry | delayed `retry()` 到 lease expiry；只有能证明已有其它 durable wake-up 才可 ack |
| provider 成功且 completion settlement 成功 | 写完成事实 | `ack()` |
| retryable provider failure 已可靠 settlement | 写 failure、业务 attempt、`nextAttemptAt` | 同一 message delayed `retry()` 到 `nextAttemptAt` |
| Publication 仍等待 Workflow、仍有 item 或需要后续 reconciliation | 写当前 non-terminal state/continuation time | 同一 message delayed `retry()` 到 continuation time |
| non-retryable 领域 failure 已可靠 settlement | 写终态 failure | `ack()`；由领域 metrics/alert 报警 |
| PostgreSQL 不可用、claim/settlement 不确定，或 R2 已删除但 completion 未落账 | 不声称形成新领域结论；保留 lease/fence | 使用短 infrastructure delay `retry()` |
| message schema/version、`outboxId` 或领域 identity 非法 | 不接触领域 authority 或 R2 | 有界 `retry()`；耗尽后进入对应 DLQ |

Queue `message.attempts` 只按 Cloudflare 原义解释为消息实际交付次数；Asset
`cleanupAttemptCount`/`deleteAttemptCount` 和 Publication item `attemptCount` 仍是业务执行次数。两个
维度不要求相等。DLQ 表示该 wake-up 的自动处理预算耗尽，不是领域状态 authority。

Outbox 只在以下边界创建：领域 transaction 内的首次 handoff，以及管理员明确点击“重新处理”的受控
recovery。首次 send gap 只补发同一 Outbox，不创建记录。所有 final-state producer 都必须用 transaction
与测试保证领域 mutation 和 Outbox 原子写入；成功发送后 row 会被删除，所以 Cron 不从领域状态推断
writer gap，也不因为 overdue 再生 wake-up。R2 暂态失败、Workflow poll、item wave、lease contention
和普通 consumer continuation 都不进入 Outbox 热路径。

三个 targeted service 必须返回各自的窄 execution result，至少可区分 `completed`、`terminal`、
`retryable + nextAttemptAt`、`not_due + nextAttemptAt` 与 `lease_held + retryAt`。claim 或 settlement
不确定必须抛出或显式返回 `unsettled`，不能吞掉后伪装成普通 provider failure。当前 Asset failure
settlement 的 nested catch 与 Publication `recordItemFailure(...).catch(() => false)` 必须在实现时收敛，
否则 Queue adapter 无法选择领域 due-time delay 或短 infrastructure delay。这里不建立跨领域通用
execution-result framework。

每条 message 的 adapter 只能做一次最终 `ack()` 或 `retry()` 决定；Cloudflare 当前是 first-call
wins，后续相反调用会被忽略。不得依赖 batch throw 重放已经成功的其它 message。

状态：Accepted by user（2026-08-16）；原 Q3 提案 Rejected / Superseded。

官方事实源：
[Batching, retries and delays](https://developers.cloudflare.com/queues/configuration/batching-retries/)、
[Dead Letter Queues](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/)、
[Queues limits](https://developers.cloudflare.com/queues/platform/limits/)。

### Q4 — Single automatic retry budget and no Cron resurrection (resolved)

前一版提议同时建立领域 attempt 上限、wall-clock age 上限、三个 `needs_attention` durable fence、
Queue `max_retries`、Cron recovery fence 和 operator reopen transaction。用户于 2026-08-16 明确拒绝
该方案；它为同一个停止条件建立了 PostgreSQL 与 Queue 两套熔断系统，超出 Workshop 第一阶段证据。

修正后的规则只有一套：

- Queue `max_retries` 是当前 wake-up message 的唯一自动处理预算；耗尽后进入本 lane DLQ；
- PostgreSQL 保留现有业务 attempt、failure、lease 与 `nextAttemptAt`，但不新增 `needs_attention`、
  automatic-age fence、recovery generation 或通用 retry-budget 状态；
- 领域 attempt 只用于 backoff、实际 provider execution 计数、dashboard/排障，以及把已知 failure
  分类为 retryable/non-retryable；它不形成第二套 lifecycle budget；
- Cron 只补发表中仍存在的 Outbox，并观察 overdue/expired lease；真正 lease/fence takeover 由同一
  message 的领域 consumer 完成；Cron 从不根据领域记录自动创建消息；
- 领域任务 overdue 时只报警，不需要用成功 Outbox 历史证明是否曾经发送；
- 自动预算耗尽后只能由管理员在管理面板明确触发一条 recovery Outbox；不需要“重新开放领域预算”的状态机。

因此极端平台丢失、retention expiry、长期 delayed/backlog 与 DLQ 不再由 Cron 猜测区分。第一阶段把
领域 overdue 统一视为待调查异常；未来只有生产证据证明需要时，才考虑加入有界自动恢复。

状态：Accepted by user（2026-08-16）；原 Q4 recommendation Rejected / Superseded。

### Q5 — Initial `max_retries` per Queue (resolved)

三条 Queue 首期各配置多少 `max_retries`？这里不能直接使用 Cloudflare 默认 3：Publication cleanup
一个合法 batch 最多有 102 个 item，而 D-008 已限定每次 targeted delivery 最多推进 4 个 item；即使
没有失败和 Workflow wait，最大 batch 也至少需要 26 次 delivery，也就是至少 25 次 retry。

首期只使用两档：

| Queue | `max_retries` | 理由 |
| --- | ---: | --- |
| Asset expiry | 32 | 一条 message 对应一个 upload intent；给现有 1 分钟到 1 小时 backoff 足够空间，同时保持明确上界 |
| Asset GC | 32 | 一条 message 对应一个 private object；与 expiry 使用同一简单预算，后续只按实际 backlog/failure 调整 |
| Publication cleanup | 100 | 最大 batch 的正常推进已占 25 次 retry；剩余预算还要覆盖 Workflow poll、lease contention、item failure 和 settlement uncertainty |

Publication 使用平台允许的上限不是为了建立特殊状态，而是避免正常的 26-wave 最大 batch 被误送
DLQ；它仍然是有限 message lifecycle。

状态：Accepted by user（2026-08-16）。

### Q6 — Outcome-specific retry delay (resolved)

Queue consumer 不再配置一套统一或分 lane 的静态 `retry_delay`。当前领域 authority
已经拥有绝大多数正确时间，再增加静态 backoff 会与 `nextAttemptAt`、lease expiry 和 continuation
语义叠加。

只保留一个机械的 `retryUntil(targetAt)` helper，把 `targetAt - now` 向上取整并限制到 Cloudflare
允许的 `1..86400` 秒；超过 24 小时时先 delayed retry 24 小时，到达后重新读取 authority。每类 outcome
直接映射：

| outcome | delay 来源 |
| --- | --- |
| `not_due` | 当前领域 eligibility/`nextAttemptAt` |
| `lease_held` | 当前 lease expiry |
| settled retryable Asset failure | 现有 Asset `nextAttemptAt`，即 1 分钟指数退避、1 小时封顶 |
| settled retryable Publication item failure | 现有 item `nextAttemptAt`，即 1 分钟指数退避、6 小时封顶，并尊重 `Retry-After` |
| Publication 还有立即可处理的 items | `retry()`，不额外延迟；下一 delivery 继续最多 4 个 item |
| Publication 等待 active Workflow | 使用 D-016 后续决定的单一 poll interval |
| claim/settlement uncertainty 或数据库不可用 | 固定 60 秒短 retry |
| 非法 schema/`outboxId`/领域 identity | 固定 60 秒 retry，耗尽本 Queue budget 后进入 DLQ |

因此不使用 Queue `message.attempts` 再计算第二套指数退避，不设置 Wrangler consumer-wide
`retry_delay`，也不为三条 lane 新增 retry policy 对象。领域已有 due time 优先；只有没有可信领域
时间的 infrastructure/poison outcome 使用同一个 60 秒 fallback。

状态：Accepted by user（2026-08-16）。

### Q7 — Main Queue and DLQ retention (resolved)

六条物理 Queue 首期保留多久，DLQ 是否挂自动 consumer？Cloudflare 当前默认 message retention 是 4
天，Paid 计划可配置到 14 天；没有 consumer 的 DLQ 默认同样只保留 4 天。retention 到期会直接删除
message，不会转入另一层存储。

决定所有远程环境统一配置：

| 资源 | `message_retention_period` | consumer |
| --- | ---: | --- |
| 三条主 Queue | 14 天（`1209600` 秒） | Workshop Queue consumer |
| 三条独立 DLQ | 14 天（`1209600` 秒） | 无自动 consumer |

不按 lane 拆 retention。统一 14 天的理由只是尽量让已经接受的 `max_retries` 和最长 6 小时领域退避有
时间运行，并给管理员足够调查窗口；它不引入新的业务期限。DLQ 不挂 consumer，避免自动重放或
误处理；dashboard/alert 只提示管理员在 14 天内处理。

remote cutover preflight 必须验证账户支持可配置的 14 天 retention；如果目标账户只能使用 Free 计划
固定 24 小时，直接阻止 cutover 并重新决策，不暗中降级。即使设置 14 天，主 Queue retention 仍可能
先于极端长生命周期耗尽；按照 D-010，领域 overdue 仍然只报警，不会由 Cron 自动复活。

状态：Accepted by user（2026-08-16）。

### Q8 — 管理员如何重新处理清理异常 (resolved)

上一版要求运维人员运行 CLI 并填写 Outbox ID。用户于 2026-08-16 明确拒绝该入口：Workshop 已有
管理面板、管理员 RBAC、只允许同源浏览器请求的 mutation guard、primary-session 管理边界、高风险
确认框、事务内审计和“页面登记后提交、再启动后台工作”的同类实现。再建 CLI 会形成平行入口，也把
Outbox 这种内部投递细节错误地变成管理员的操作对象。

决定在现有 `/workshop/admin` 管理导航增加“清理异常”页面。它不是 Queue 控制台或通用后台任务中心。
管理员看到：

- 清理类型：上传过期清理、私有资源回收或发布资源清理；
- 人能识别的对象名称，以及关联的 MOD/DLC 和发布者信息；业务名称已经不存在时使用明确的业务
  fallback，不拿 UUID 充当标题；
- 当前状态、原计划处理时间、延迟时长、最近尝试时间和最近一次可安全展示的失败原因；
- 对当前仍允许人工恢复的任务显示“重新处理”按钮。

Queue/DLQ 名称、topic、Outbox ID、aggregate ID、Cloudflare message ID 和 transport delivery count
不出现在普通界面。排障确有需要时可放入折叠的“技术信息”，但管理员不填写这些值。

三个领域继续使用各自入口：

```text
POST /workshop/api/admin/uploads/{uploadIntentId}/reprocess
POST /workshop/api/admin/private-objects/{privateObjectId}/reprocess
POST /workshop/api/admin/publication-cleanups/{cleanupBatchId}/reprocess
```

三个领域资源使用同一个管理员动作 `reprocess`，页面不需要理解不同的 retry 名称。每条 route 仍使用
自己的参数 schema、当前任务读取和领域 persistence，不接受通用 `kind`、topic、aggregate ID、Queue
名称或 action switch。三条 route 共享重新安排、Outbox 写入、提交后投递和审计 primitive；不共享
eligibility、lease、completion 或删除状态机。三个 request body 共用的只有当前版本 Envelope 形状：

```ts
const cleanupReprocessCommandSchemaV1 = createEnvelopeSchema(1, z.object({
  clientRequestId: z.uuidv7(),
}));
```

`clientRequestId` 由浏览器在一次按钮操作开始时生成，网络重试继续使用同一个值；管理员看不到也不
填写。它复用 Validation manual restart、Publication retry 和现有管理审计的 mutation identity 模式，
不再把 transport `outboxId` 当作页面版本。首版不增加 recovery token、generation，也不要求领域为
这个安全唤醒新增 revision/CAS：服务端和 consumer 都会重新读取当前 authority。

三条 mutation 都直接复用现有管理安全边界：先执行 Workshop browser mutation guard，再要求 verified
primary session；通过 `withMutationActor()` 读取当前 actor，并要求新 capability `manage_cleanup`。
现有 RBAC 规则自然得到：active admin 拥有，moderator 与普通 publisher 不拥有，banned profile 即使
保留 admin role 也不能执行，embed session 不能调用管理恢复接口。

服务端按以下顺序工作：

1. 先按 `clientRequestId` 查询现有管理审计；若已存在，必须验证 actor、event type、领域资源与请求
   完全一致，然后 replay `reprocessing_scheduled`；同一 ID 被另一命令使用时返回稳定 conflict；
2. 没有 replay 时，在事务中锁定并重新读取当前领域任务，再检查一次 audit replay 和当前 pending
   Outbox；
3. 任务已完成时结果为 `completed`；当前已经有 Outbox row 时结果为 `already_scheduled`；
4. 任务仍需处理且没有 Outbox row 时，创建一条当前版本 recovery Outbox，结果为
   `reprocessing_scheduled`，并在同一事务写一条 immutable 管理审计；
5. `reprocessing_scheduled` 在提交后调用共享 publisher 发送本次新建的精确 `outboxId`；send
   成功后删除 row，失败则保留给两小时 Cron；
6. mutation 不直接调用 R2，不改写领域 attempt、failure、`nextAttemptAt`、lease 或 completion。

只有真正创建 recovery Outbox 的结果需要审计 replay：它关闭了“事务已提交、HTTP 响应丢失、随后
Outbox 又已发送删除”时的重复创建缺口。`completed` 和 `already_scheduled` 没有产生副作用，网络重试
直接重新读取当前事实即可；不为 no-op 再写一条审计或建立通用 idempotency table。

响应使用业务结果 `completed | already_scheduled | reprocessing_scheduled` 和最新页面 view；创建新
Outbox 返回 201，其余幂等结果返回 200。页面分别显示“已经完成”“已经重新安排”或“已安排重新处理”，
不展示“Recover Outbox”“Replay DLQ”等实现词。

审计不新建 cleanup audit 系统。该动作是 active admin 发起的高权限管理请求，写入现有
`workshop_security_audit_events` 管理审计流；`eventId = clientRequestId`，不依赖可能已被硬删除的
package FK。三个领域分别使用清楚的 event type，并在各自当前版本 details envelope 中保存真实字段：

```text
workshop.upload_expiry_reprocess_requested
  -> clientRequestId + uploadIntentId + outboxId

workshop.private_object_gc_reprocess_requested
  -> clientRequestId + privateObjectId + outboxId

workshop.publication_cleanup_reprocess_requested
  -> clientRequestId + cleanupBatchId + outboxId
```

`actorProfileId` 和 `occurredAt` 复用审计表列；当前能确定原发布者时写入 `subjectProfileId`，不能确定时
保持 null，不伪造归属。`outboxId` 是这次实际创建的 recovery handoff identity，只用于技术关联，不是
外键，也不返回普通页面。`completed` 和 `already_scheduled` 不写审计，管理员不填写原因。

第一阶段不提供 recovery CLI，不保留面板与 CLI 两条入口，不调用 Cloudflare Queue 管理 API，不在
页面浏览或 replay DLQ，不建立 Queue 控制台、通用后台任务中心、自动 recovery scanner 或 recovery
状态机，也不允许管理员选择 Queue、retry 次数或 delay。

状态：Accepted by user（2026-08-16）；原 Q8 CLI 与后续 `expectedOutboxId` recommendation 均
Rejected / Superseded。

### Q9 — “清理异常”页面显示哪些任务 (resolved)

页面如果展示所有正常清理任务，就会悄悄变成通用任务中心；如果只依赖 Queue/DLQ 状态，又会把
Cloudflare transport 误当成业务事实源。决定继续从三个领域分别查询、分别分页，只把真正需要人看的
记录投影到同一个管理页面：

- 当前领域清理尚未完成；
- 当前可信 eligibility/`nextAttemptAt` 已经过期；
- 没有仍然有效的执行 lease；
- 已经超过一个完整的两小时 reconciliation 窗口；
- 是否存在 Outbox row 只用于解释“交接正在等待完成”还是“可以重新处理”；最近失败来自各领域已有的
  安全 failure 摘要，不从 Outbox 构造，也不生成新的 `needs_attention` 状态。

页面分成“上传过期清理”“私有资源回收”“发布资源清理”三个区块，各区块使用本领域 cursor 和上限；
不做跨领域全局排序、统一 task ID 或一套多态 SQL。待投递 Outbox 超过两小时的记录可以显示为
“正在安排”，但按钮禁用；没有 Outbox row、仍 overdue 且没有有效 lease 的记录显示“重新处理”。
页面不声称知道消息仍在主 Queue、retry、DLQ 或已经丢失；已完成任务和仍在正常等待
eligibility/backoff 的任务不进入异常列表。

状态：Accepted by user（2026-08-16）。

### Q10 — Outbox 只负责可靠交接 (resolved)

原 Q10 为 request-side publisher、管理员 `reprocess` 与 Cron 可能并发发送的情况增加了 dispatch
lease、token fence、attempt、failure code、claim 与 takeover。用户于 2026-08-16 明确拒绝这套方案：
Queue 和 consumer 本来就按 at-least-once 设计，为了避免极少量无害重复再建立一套发送占用协议，会把
Outbox 变成第二个任务领取系统。

最终 Outbox 只有六个字段：

```text
outboxId
topic
aggregateId
payload
availableAt
createdAt
```

它只回答一个问题：哪些已经提交的清理需求尚未确认交给对应领域 Queue。row 存在就是 pending，send
成功后 row 消失；不再用 nullable 字段重复表达同一事实。不增加 `dispatchedAt`、`status`、dispatch
lease/token、dispatch attempt、持久化 dispatch failure、generation、worker ID 或 Queue 名称。发送
异常写结构化日志；对账只需要按 topic 查看现存 row 数、最老 age 和发送日志。

数据库保留唯一的发送前完整性约束：

```sql
CREATE UNIQUE INDEX workshop_cleanup_outbox_aggregate_unique
ON workshop_cleanup_outbox (topic, aggregate_id);
```

它防止并发 producer 为同一对象留下两条待发送 Outbox，不保证 Queue exactly-once，也不承担任务执行
状态。领域 writer 仍先读取并锁定自己的 authority，唯一约束只做最后一道并发兜底。

正常请求在业务 transaction 中原子写领域状态与 Outbox。commit 就是业务操作成功边界；commit 后
复用现有 `deferWorkshopTask()` 尽快 send 本请求创建的精确 `outboxId`。send 成功后删除该 row；send
失败只记日志并保留 row 等待 Cron，不回滚业务结果。

Cron 按 topic、`createdAt`、`outboxId` 读取固定上限的一页现存 row，每条本轮最多 send 一次；成功
删除，失败记录日志后继续或结束当前分支。它不 claim、不建立 lease，也不在同一次运行中
反复重试同一条。

如果 request-side 与 Cron 同时 send，或 send 成功后数据库删除失败，同一 `outboxId` 可能进入
Queue 多次。consumer 每次重读领域 authority、使用领域 lease，并在删除前重新检查 eligibility 与引用，
所以重复只多一次 Queue operation，不改变业务结果。这个结果与 Cloudflare Queue 自身可能重复投递的
保证一致，不增加 exactly-once transport。consumer 不查询 Outbox；消息里的 `outboxId` 只用于日志、
trace、DLQ 排障和审计关联。

状态：Accepted by user（2026-08-16）；原 Q10 dispatch lease 和后续 `dispatchedAt` recommendation 均
Rejected / Superseded。

### Q11 — Outbox 的交接完成边界 (resolved)

先前 Q11 把成功 Outbox 保留到领域结束后 30 天，用户于 2026-08-16 整体撤回该方案。它让 transport
表重新依赖三套领域终态，把 Queue 已经拆开的生产者和 consumer 生命周期再次耦合；“主 Queue 14 天 +
DLQ 14 天”也不能推出数据库需要 30 天，因为 Outbox 并不知道消息当前位于 Queue、retry、DLQ、已经
ack 还是已经过期。

修正后的完成边界只有 Queue handoff：

```text
领域 transaction 提交 Outbox
  -> Queue.send() 成功
  -> DELETE Outbox

Queue.send() 失败或结果未确认
  -> 保留 Outbox
  -> 两小时 Cron 再发送
```

尚未成功交接的 row 不能按年龄删除。send 成功但删除失败时，row 会保留并可能被重复发送；该结果由
既有幂等 consumer、领域 authority 与 lease 收敛，不增加第二套发送状态。send 成功并删除后，Queue
负责后续 retention、delivery、retry 和 DLQ，领域记录负责 eligibility、执行与完成；Outbox 不观察
任何一边的后续生命周期。

因此没有“成功 Outbox retention”这个配置项，也没有 `dispatchedAt`、领域 terminal join、30 天 cutoff、
成功记录 cleanup 分支、archive 或 tombstone。consumer 只验证物理 Queue 与本 Queue 的当前 Zod
message，再按领域 ID 读取 authority；`outboxId` 只是消息中的 correlation identity，不要求数据库 row
继续存在。

管理员“重新处理”同样不依赖历史 Outbox。请求使用浏览器生成的 `clientRequestId`，服务端复用现有
immutable audit replay 做 HTTP 幂等；当前有 Outbox row 时返回 `already_scheduled`，否则在领域仍需
处理时创建新的 recovery Outbox。Cron 只发送当前仍存在的 row，领域 overdue 只报警，不需要证明过去
是否有成功 Outbox。

这个边界与 Cloudflare 在 Queue 接收成功后负责消息保存和交付的职责一致：
[How Queues works](https://developers.cloudflare.com/queues/reference/how-queues-works/)、
[Configure Queues](https://developers.cloudflare.com/queues/configuration/configure-queues/)、
[Dead Letter Queues](https://developers.cloudflare.com/queues/configuration/dead-letter-queues/)。

状态：Accepted by user（2026-08-16）；原“领域终态 + 30 天”方案 Rejected / Superseded。

### Q12 — Publication 等待 Workflow 时多久再检查一次 (resolved)

当前代码虽然定义了 `CLEANUP_WAITING_POLL_MS = 60s`，但它只是旧批量扫描判断 batch 能否再次被
选中的时间门槛；实际扫描入口是两小时 Cron，并没有每分钟查询一次 Workflow 状态。迁到 Queue 后，
如果直接把 60 秒变成同一 message 的真实 delayed retry，一次仍然正常运行的 Workflow 就会每分钟消耗
一次 Queue retry。Publication 的 100 次预算还要为最多 26 个 item wave 留出 25 次 retry，剩余预算
只能支撑大约 75 分钟的正常等待，这会把“仍在运行”误判成自动处理耗尽。

推荐继续复用现有两小时节奏，但把它变成当前 Publication message 自己的 delayed retry，而不是由
Cron 扫描 cleanup：

```text
本次检查仍有 active Workflow
  -> 当前 message 延迟 2 小时 retry

本次检查的 Workflow 都已终态，但还有下一页 run
  -> 当前 message 立即 retry，继续检查下一页

最后一页 Workflow 全部终态，batch 已可清理
  -> 当前 message 立即 retry，下一次 delivery 开始处理 items
```

每次 delivery 继续复用现有限额：最多读取 4 个 active Workflow run，状态查询并发 2；已确认的终态
立即写回现有 cleanup runs/batch。只要本页仍有一个明确的 active run，就不需要紧接着查询后面的 run，
因为整个 batch 本来就必须等待全部 Workflow 终态。Workflow 状态查询失败或返回未知值时，不伪装成
终态，按 A-012 已接受的 infrastructure 规则在 60 秒后重试。

进入 item cleanup 后仍保持每次最多 4 个 item、并发 2；还有立即可处理的 item 就立即 retry，未来才
到 `nextAttemptAt` 的 item 则按该权威时间 delayed retry。这样一条 delivery 要么检查 Workflow，要么
推进一波 items，不在一次 invocation 中循环抢下一轮工作。

这个方案不增加 `nextPollAt`、poll attempt、Workflow callback、第二条 Outbox 或新的 scheduler。
两小时只是 Queue message 的下一次唤醒时间；Cron 仍只做 pending Outbox 补发和 overdue 告警，不参与
正常 Publication polling。按最大 item batch 粗略预留 25 次 retry 后，两小时轮询仍可给正常 Workflow
约 6 天的自动等待空间；再长则按已经接受的单一 Queue budget 进入 DLQ，等待管理员调查和“重新处理”。

决定采用这个最简规则：active Workflow 固定两小时后再检查；终态分页和 item wave 只做同一 message
的立即 continuation；状态查询异常沿用 60 秒 infrastructure retry。

状态：Resolved under user-approved T0/T1-only decision policy（2026-08-16）。

### Q13 — Cron 分页、overdue 与告警边界 (resolved)

该分支属于可由现有负载和职责直接推出的 T2/T3 设计，不再向用户询问。最终选择每 topic 每轮最多补发
100 条 pending Outbox、send concurrency 5，并用第 101 行判断 `hasMore`；不执行全表 count、不循环
第二页、不在本轮重试同一 row。该预算只处理异常 commit-to-send gap，正常 cleanup 吞吐继续由三条
Queue consumer 负责。

Cron 不恢复或清空领域 lease。Asset 的 expired cleanup/delete lease 已能由现有 claim 直接接管，
Publication 的 `updatedAt` CAS/stale fence 也已具备同样能力。Cron 再写这些字段会制造第二条状态变更
路径。领域当前应处理时间落后完整两小时、且没有有效 lease/fence 时，只报一条 lane warning；完整异常
列表由管理页面各领域 query 提供。

数据库 pending/overdue 复用现有 structured failure pipeline；Queue backlog、consumer concurrency、
delivery outcome 和独立 DLQ backlog 使用 Cloudflare 原生 metrics。DLQ 非空或明确 failed/DLQ delivery
报警；容量告警只看 backlog 连续增长 30 分钟且 consumer 达到本 lane 上限，不把合法 delayed message
的 oldest age 当故障。Cron 不调用 Queue 管理 API，也不因告警扩容、重放或创建 Outbox。

状态：Resolved under user-approved T0/T1-only decision policy（2026-08-16）。

### Q14 — final-state 验证与 cutover (resolved)

该分支同样不需要新增架构选择。实现复用现有 fixed Preview/Production rebaseline command、read-only
default、显式 `--apply`、operator lock、persistent write fence、R2-before-database、Worker compatibility
checkpoint 和 idempotent resume；只扩充 Queue/DLQ identity/config readback，不创建新的 cutover CLI。

每个环境在一个 stop-the-world 窗口内完成 final Worker、数据库、producer、consumer、Queue/DLQ 和
Cron 职责切换；先 Preview 验收，再独立处理 Production。rebaseline 后若失败，保持该环境冻结并
forward-fix 当前合同，不能恢复旧 direct-Cron cleanup、旧 schema、双写或历史 reader。远程创建、
清空、部署和 smoke 仍是 T0/T1 执行授权，本文没有授权。

状态：Resolved under user-approved T0/T1-only decision policy（2026-08-16）。

## [S9] Out of scope

- 不改变 Validation/Publication Workflow 启动失败后人工重置的既有语义；cleanup Outbox 不用于
  Workflow dispatch。
- 不新增 Registry Queue、通用 event bus、通用 task runner、多 Worker 部署或 priority scheduler。
- 不改变公开 URL/API/Auth/session、quota、retention duration、R2 object identity 或 Registry wire。
- 不在本规格阶段创建、purge 或重放远端 Queue/DLQ，不执行数据库/R2 rebaseline，不部署 Worker。

## Tasks

- [x] T1: 建立共享事务 Outbox 与三份 current-only message codec — acceptance: 领域 transaction 可原子写入按 topic + aggregate 去重的 Outbox；精确 `outboxId` 在 commit 后发送，只有 `Queue.send()` 成功才删除 row；两小时 reconciliation 仅分页补发既有 row 并报告 overdue，不扫描领域创建任务或执行对象清理 (covers: S1, S2, S3, S5, S6)
- [x] T2: 将 Asset expiry 与 Asset GC 改为两条定向 Queue 生命周期 — acceptance: 产生清理需求的现有事务分别写入独立 topic；两个 consumer 只按消息中的领域 ID 重读 authority、获取各自 lease、执行并结算一个目标，批量扫描入口被移除且 retry delay 由领域结果决定 (covers: S1, S2, S4, S6, S7, S8; depends: T1)
- [x] T3: 将 Publication cleanup 改为单消息推进的定向 Queue 生命周期 — acceptance: cleanup handoff 与 Outbox 在同一事务提交；每次 delivery 只处理该 batch 的一页 Workflow 或一波 items，并以同一 message 做两小时等待、立即 continuation、权威时间等待或 60 秒基础设施重试，不再由 Cron 批量 claim 其他 batch (covers: S1, S2, S4, S6, S7, S8; depends: T1)
- [x] T4: 接入一个 Workshop Worker 的三 Queue router、独立容量配置与环境 readback — acceptance: `MessageBatch.queue` 只路由到对应窄 codec/consumer；Preview/Production 配置具有三组 producer/consumer/DLQ 策略且 Development 只 remote-produce；生成 binding 类型与 rebaseline 预检可核对 Queue/DLQ identity、retention、consumer 与 Cron 最终职责，不执行远端变更 (covers: S2, S5, S6, S8; depends: T1, T2, T3)
- [x] T5: 提供三领域清理异常查询与管理员重新处理 — acceptance: `/workshop/admin` 仅向具备 `manage_cleanup` 的管理员显示三份独立 overdue 列表；三个 POST route 以 `{ clientRequestId }`、既有 actor/audit replay 和事务内 re-check 安排 recovery Outbox，返回 `completed`、`already_scheduled` 或 `reprocessing_scheduled`，且不直接改领域状态或 R2 (covers: S1, S2, S5, S6, S7, S8; depends: T1)
- [x] T6: 证明 final-state 合同与故障边界 — acceptance: 窄层测试覆盖三份 codec/route/targeted consumer、重复消息与 lease fence、send 成功/失败的 Outbox 边界、Publication continuation 和 settlement 不确定性；相关 typecheck/lint/unit/integration/build 通过，且在本地交付检查点没有执行远端创建、rebaseline、部署或 smoke (covers: S3, S4, S5, S6, S9; depends: T1, T2, T3, T4, T5)
