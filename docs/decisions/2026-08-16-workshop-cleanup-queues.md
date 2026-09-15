# ADR：Workshop cleanup 使用三条领域 Queue 与共享事务 Outbox

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch rebaseline 仅记录当时 cutover；后续持久消息、数据库与 Queue contract 的兼容以 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md) 为准。

> 本 ADR 中的 Asset 过期、Raw 生命周期与 24 小时 GC 策略已由
> [`../compose/spec/workshop-immediate-cleanup-rebaseline.md`](../compose/spec/workshop-immediate-cleanup-rebaseline.md)
> 取代；当前时间与生命周期权威以新规格为准。三条 cleanup Queue 拓扑与 Cron reconciliation
> 角色仍然有效。本文“Registry 不建立第四条 Queue / Cron 直接运行 Registry maintenance”的决定已由
> [`2026-08-27-workshop-registry-metadata-queue.md`](./2026-08-27-workshop-registry-metadata-queue.md)
> 取代；当前只新增一条 Registry metadata lane，且不改变三条 cleanup lane。

> 状态：Implemented（Cloudflare 线随 2026-08-16 `feat(workshop): implement cleanup queues` 落地；Asset 时限与 Registry lane 以头注所列取代文档为准）
>
> 日期：2026-08-16
>
> 工作规格：
> [`../compose/spec/workshop-cleanup-queues.md`](../compose/spec/workshop-cleanup-queues.md)
>
> 相关数据库 ADR：
> [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
>
> 本 ADR 只记录本地设计，不授权创建、purge 或重放 Cloudflare Queue/DLQ，不授权执行
> Preview/Production database/R2 rebaseline、migration、部署、发布或对象删除。

## Context

Workshop 尚未上线，仓库允许 Workshop-only producer、consumer、数据库 schema、内部消息与运行配置
在一次 stop-the-world rebaseline 中切换到直接最终状态。旧数据、旧消息和旧部署不构成兼容目标；
远程破坏性动作仍需单独授权。

当前 Preview 与 Production 各由一个 `10 */2 * * *` Cron 直接运行四类 maintenance：

- upload expiry/raw reconciliation，一轮最多 4 项；
- private-image GC，一轮最多 4 项；
- publication cleanup，一轮最多 claim 4 个 cleanup batch；
- Registry request/drift/snapshot maintenance。

这四类工作已经存在不同的领域边界。尤其前三类：

- Asset expiry 读取 upload intent 的过期、Raw reconciliation 和 cleanup lease；
- Asset GC 读取 private image reference count、24 小时 grace、quiescence 和 delete lease；
- Publication cleanup 读取 detached cleanup batch/items/runs，等待 Workflow 终态，再删除 publication
  asset、artifact 和 Registry ReleaseDocument；其 item 并发、failure taxonomy 和最长 6 小时 retry
  都不同于 Asset。

旧 Cron 的小 batch 限制了吞吐，并让正常到期任务最多等待两小时才开始。单纯增大 Cron batch 会把
积压集中成周期性 Neon/R2 突发，且无法隔离不同领域 backlog。

Cloudflare Queues 的空 push Queue 不调用 consumer，满足 scaling-to-zero；每条 Queue 可独立配置
batch、concurrency、retry 和 DLQ。一个 Worker 可消费多条 Queue，并通过 `MessageBatch.queue` 识别
物理来源。

## Decision drivers

- 直接建立 Workshop 最终状态，不为未上线系统设计 rollout compatibility。
- GC 大量积压不能阻塞 upload expiry 或 publication cleanup。
- 三条 lane 必须能分别观察、调参、暂停、告警和受控处理 DLQ。
- PostgreSQL 当前领域记录继续拥有 eligibility、lease、retry、failure 和 completion。
- Queue 只负责 wake-up、buffering 与有界 delayed redelivery，不能携带删除授权。
- Queue `max_retries` 是当前 wake-up lifecycle 唯一的自动处理预算；不复制领域 retry-budget 状态。
- PostgreSQL transaction 不得包含 Queue、R2、Workflow 或 HTTP I/O。
- commit-to-send gap 必须由一个轻量可靠投递机制关闭，但不得发展成通用 task platform。
- 业务请求只提交清理需求，不等待 consumer 完成；Queue backlog 或暂停不得回滚已经提交的业务结果。
- Cron 只补发表中现存的 Outbox；领域 overdue 只报警，永远不从领域扫描自动创建 wake-up。
- Registry 没有已知吞吐问题，不为对称性创建 Queue。
- 一个 Cron 分支失败不得取消其它 Queue reconciliation 或 Registry maintenance。

## Decision

### 1. 一次性建立三条主 Queue 与三条独立 DLQ

| 领域 | Production Queue | Production DLQ |
| --- | --- | --- |
| Asset expiry | `daoyuan-workshop-asset-expiry` | `daoyuan-workshop-asset-expiry-dlq` |
| Asset GC | `daoyuan-workshop-asset-gc` | `daoyuan-workshop-asset-gc-dlq` |
| Publication cleanup | `daoyuan-workshop-publication-cleanup` | `daoyuan-workshop-publication-cleanup-dlq` |

这些名称沿用仓库现有 `daoyuan-workshop-*` Cloudflare 资源前缀。Preview 在 `workshop` 后插入
`preview`，使用例如 `daoyuan-workshop-preview-asset-expiry` 的对应六条物理资源。每条主 Queue 只连接
一个 consumer，但三条 Queue 可以连接同一个 Workshop Worker。每条 DLQ 独立保留本领域失败证据；
不得汇入共享 DLQ。

Registry maintenance 不建立 Queue 或 DLQ。（这是 2026-08-16 的历史决定；当前拓扑见
[`2026-08-27-workshop-registry-metadata-queue.md`](./2026-08-27-workshop-registry-metadata-queue.md)。）

### 2. 三个窄 message contract，不建立通用 maintenance message

Queue 的物理来源已经表达工作类型。三个 handler 分别从 `unknown` 解码当前版本 Zod envelope：

- Asset expiry：`outboxId + uploadIntentId`；
- Asset GC：`outboxId + privateObjectId`；
- Publication cleanup：`outboxId + cleanupBatchId`。

每个 envelope 都包含当前 literal `schemaVersion: 1`，只存在 V1 writer/reader。未知或未来版本
fail closed，但不实现历史 reader、migration 或 union。使用现有领域 identity 名称，避免含义不清的
通用 `assetId`。

Worker 顶层 `queue()` 只以 `batch.queue` 验证物理来源并委托到三个窄 handler。不得定义跨领域
`WorkshopMaintenanceMessage`，不得让一个 handler 通过 payload `kind` 动态选择领域。

### 3. 一张只负责可靠交接的 cleanup Outbox

引入一张 `workshop_cleanup_outbox`，topic 固定为：

```text
asset_expiry | asset_gc | publication_cleanup
```

Outbox 只保存六个字段：`outboxId`、topic、`aggregateId`、当前版本 payload、`availableAt` 和
`createdAt`。表中存在的 row 就表示 Queue 交接尚未确认完成；`Queue.send()` 成功后删除，不再用
nullable `dispatchedAt` 重复表达同一事实。

物理字段直接映射为 `uuid` primary key、固定三值的 `workshop_cleanup_outbox_topic`、`uuid`
aggregate、`jsonb` payload 和两个 non-null `timestamptz`。`createdAt` 使用数据库 `now()`；
`availableAt` 允许已经到期，publisher 只对未来时间设置 Queue delay。除
`UNIQUE (topic, aggregate_id)` 外，只增加补发所需的
`INDEX (topic, created_at, outbox_id)`。不增加 payload trigger、generated state 或成功记录索引。

Outbox 不保存 Cloudflare Queue name，不保存 pathname/URL/Blob metadata/删除授权，也不拥有领域 cleanup
lease、attempt、failure 或 completion。它同样不保存 dispatch status、lease、token、attempt、failure、
generation 或 worker identity。

领域 transaction 原子写 authority 与 Outbox，并返回本次创建的精确 Outbox ID。commit 就是业务操作
成功边界；commit 后复用现有 `deferWorkshopTask()`，在 request lifecycle 中尽快按这个 ID 发送，不能
扫描其它待发送记录，也不能因发送失败推翻业务结果。发送成功后按精确 ID 删除 Outbox；发送失败只写
结构化日志并保留 row。publisher 发送前用 topic 对应 codec 解码 payload，并核对 payload
`outboxId/领域 ID` 与 row `outboxId/aggregateId`；不一致时 fail closed、保留 row 并报警，不用数据库
trigger 复制同一校验。

已部署 Preview/Production 两小时 Cron 按 topic、`createdAt`、`outboxId` 读取固定上限的一页现存
Outbox，每条本轮最多尝试一次。Cron 与 request-side publisher 都不 claim、不建立 dispatch lease，
也不在一次运行中紧循环重试。两者并发、或 send 成功后数据库删除失败，可能把同一 `outboxId` 发送
多次；这是接受的 at-least-once 重复，由幂等 consumer 和领域 authority 保证安全。

数据库只保留一个便宜的 pending 完整性约束。因为表中没有成功记录，不需要 partial predicate：

```sql
CREATE UNIQUE INDEX workshop_cleanup_outbox_aggregate_unique
ON workshop_cleanup_outbox (topic, aggregate_id);
```

它防止并发 writer 为同一对象留下两条待发送记录，不把 Outbox 变成任务领取系统。

Outbox 只是可靠 transport intent，不是 Asset 或 Publication task。consumer 每次重读当前 authority
并通过原有 lease/fence 才能执行 provider I/O；它不得查询 Outbox row 是否存在，消息中的 `outboxId`
只用于日志、trace、DLQ 排障和审计关联。Outbox 只用于领域 transaction 内的首次 handoff，以及管理员
从管理面板明确触发的 recovery；正常 provider retry、Workflow poll、item wave、lease contention 和
consumer continuation 不创建新 Outbox。

一次性切换后，所有 producer 都必须在同一 transaction 写领域状态与 Outbox；但成功发送后 row 会被
删除，因此 Cron 不再尝试从领域状态推断 writer gap。它只补发表中仍存在的 row，领域 overdue 统一
报警且不自动造消息。

### 4. 保持三个领域状态机独立

Asset expiry consumer 按 `uploadIntentId` 执行 targeted cleanup，复用 upload state、expiry、Raw
reconciliation、cleanup lease、quota 与 delete+HEAD settlement。

Asset GC consumer 按 `privateObjectId` 执行 targeted GC，复用 reference count、`unreferencedAt`、
24 小时 grace、quiescence、delete lease 与重新引用 no-op。旧消息不需要从 Queue 撤回。

Publication cleanup consumer 按 `cleanupBatchId` 执行 targeted batch work，复用 cleanup
batch/items/runs、Workflow 终态检查、object identity freeze/verification、item retry 与 completion。
active Workflow、剩余 item 或未来 retry 只更新领域 non-terminal 状态，并 delayed retry 当前 Queue
message；不会生成新的 publication-cleanup Outbox，也不会把执行状态写入共享 Outbox。

现有扫描式 `runExpiryBatch()`、`runGcBatch()` 和 Cron 调用的
`runCleanupBatch(limit, budget)` 不作为兼容入口保留；实现直接收敛到三种 identity-targeted operation。

### 5. 两小时 Cron 只 reconciliation 前三条 Queue，继续直接运行 Registry

最终 Cron 结构为四个隔离分支：

```ts
await Promise.allSettled([
  reconcileAssetExpiry(),
  reconcileAssetGc(),
  reconcilePublicationCleanup(),
  registry.runMaintenance(),
]);
```

前三个分支共享有界调度外壳，但各自保留领域 predicate：

| Cron 发现的事实 | 动作 |
| --- | --- |
| Outbox row 仍存在 | 按稳定顺序有界补发；每条本轮最多发送一次，成功后删除 |
| cleanup/delete lease 或 Publication stale fence 过期 | 下一次 consumer claim 按现有领域规则接管；Cron 不改写领域 row |
| 领域任务 overdue | 只报警；Cron 不根据领域状态创建 Outbox，也不修复领域状态 |
| 可能 delayed/backlogged、已过 retention 或已进入 DLQ | 只报警，等待管理员调查 |
| 管理员明确选择“重新处理” | 由受保护的管理 mutation 创建 recovery Outbox，不属于 Cron 自动动作 |

Cron 不新增 lease recovery writer。Asset 的现有 claim 已允许在 cleanup/delete lease 过期后接管；
Publication 的 `updatedAt` CAS 和 5 分钟 stale fence 已表达 running batch 的重新领取。Cron 主动清空或
续租会建立第二条领域状态变更路径，并可能与迟到 settlement 竞争。

每个 topic 每轮按 `(createdAt, outboxId)` 读取 101 行，只发送前 100 行，第 101 行仅表示 `hasMore`；
每 topic send concurrency 为 5。本轮不循环第二页、不 claim、不重试同一 row，也不执行无界 count。
send 成功后按精确 ID 删除，失败保留并报告。该预算只恢复异常 handoff；正常 cleanup 吞吐属于 Queue
consumer。

领域异常统一定义为：仍未完成、没有有效 lease/fence，并且当前应处理时间已经落后一个完整两小时
窗口。expiry 读取 `expiresAt/cleanupNextAttemptAt`；GC 读取
`unreferencedAt + 24h`、quiescence 与 `deleteNextAttemptAt`；Publication 读取 waiting 两小时 poll、
pending、5 分钟 stale fence 和 retryable item `nextAttemptAt`。三个分支各自只取最老一条作 lane 级
warning；管理页面继续用三个 cursor query 提供完整列表，不增加共享 `dueAt` 或 task table。

publisher/query/Registry error 复用 `reportWorkshopFailure()` 的 scheduled boundary 和真实 subsystem。
补发后 pending 仍超过两小时、领域 overdue 或 `hasMore` 报一条 warning，不按对象刷屏。Queue backlog、
consumer concurrency、delivery outcome 与 DLQ backlog 使用 Cloudflare 原生 metrics：任一 DLQ 非空或
明确 failed/DLQ delivery 报警；只有 backlog 连续增长 30 分钟且本 lane concurrency 已饱和时才报容量
warning。合法 delayed message 的 oldest age 不单独报警。Cron 不调用 Queue 管理 API，不自动扩容、
replay 或 resurrect，也不建立 metrics table。

前三个分支不得调用 R2 delete/HEAD。Cron 无法可靠区分极端平台丢失、长期 delayed/backlog 与 DLQ；
第一阶段不猜测、不自动恢复。

补发使用与 request-side 相同的 publisher。send 成功后删除 row，失败只写日志并保留；不持久化
dispatch failure，不 claim，不设置发送 lease，也不在本轮再次尝试同一条。send 成功后删除失败或与
request-side 并发造成的重复消息属于 Queue 已有的 at-least-once 模型。

Registry 保留当前 request drain、CardManifest drift、snapshot renewal 和必要 publication 行为。四个
结果分别记录；一个 rejection 不取消另外三个分支。

### 6. 以 pre-launch rebaseline 一次性切换

schema、所有 producer、request-side publisher、三个 consumer、deployed-only reconciler、Queue/DLQ
bindings、Cron 职责、generated types、tests 和运维文档作为一个 final-state change 更新：

- Drizzle schema 加入六字段 Outbox，并在当前不可改写 lineage 后增加要求空 Workshop 数据库的
  `rebaseline_*` migration；不改写已经执行的 migration；
- 不保留旧 direct-Cron cleanup；
- 不双写旧状态与 Outbox；
- 不读取旧 Queue message；
- 不 backfill/adopt 历史 scheduling state；
- 不提供 feature flag、shadow path、canary Queue 或 staged rollout；
- 不部署多个 Worker 来模拟领域隔离。

远程 cutover 可能需要按基础设施依赖先创建 Queue、再部署 Worker，但这些步骤只能存在于一次单独
授权的编排中，不构成应用层并行迁移。Preview/Production database 若 rebaseline，直接建立最终
schema 和当前合同。具体验证、故障证据与 cutover 顺序见第 14 节。

### 7. Development 只生产，已部署 Preview 统一消费和恢复

Development 与 Preview 共享 Preview Neon/R2，但不共享 consumer ownership：

- Development transaction 写领域状态与 Outbox；post-commit request-side publisher 只发送该请求
  返回的精确 Outbox ID；
- Development 的三个 Queue producer binding 使用 `remote: true`，全部指向与部署后 Preview request
  producer 相同的三条 Preview 物理 Queue；
- Development Wrangler 配置省略 `queues.consumers`，也没有 Cron trigger；本地 runtime 不运行
  pending Outbox scanner、自动 Asset cleanup、Publication cleanup 或 Registry maintenance；
- 已部署 Preview Cron 是唯一 Preview Outbox reconciler；已部署 Preview Worker 是唯一 Preview Queue
  consumer；Production 在自己的数据库、R2 和 Queue 上使用相同独占关系；
- request-side publisher 与 Cron 并发发送只会在同一物理 Queue 形成幂等 duplicate，不增加
  `dataPlane`、物理 Queue target、Local takeover 或 exactly-once 协议。

本地 consumer 测试必须使用隔离的 test DB/R2/Queue，或直接构造 message batch 调用窄 handler；禁止
使用 Preview Neon/R2 + local Queue consumer 的混合拓扑。scheduled maintenance runtime 对
development fail closed，防止手工本地 scheduled invocation 扫描 Preview authority。

### 8. 同一 Queue message 承担当前任务的有界 wake-up lifecycle

原 D-009 提案“retryable failure 可靠落账后创建新 Outbox 并 ack 当前 message”被用户于
2026-08-16 拒绝并 supersede。该做法会复制领域 `nextAttemptAt`、让 Outbox 变成第二个 delayed
scheduler，并通过不断创建新 message 重置 `max_retries` budget。

修正后的职责是：

| 机制 | 权威职责 |
| --- | --- |
| PostgreSQL 领域 row | eligibility、业务 attempt/failure、lease、`nextAttemptAt`、completion/terminal |
| cleanup Outbox | 领域 transaction 内的首次 committed task handoff；管理员明确触发的 recovery |
| Queue message | 已进入 Queue 后的唤醒与有界 delayed redelivery |
| 两小时 Cron | 补发表中现存 Outbox并报告 overdue；expired lease/stale fence 由同一 message 的领域 claim 接管 |
| 独立 DLQ | 当前 message 自动处理预算耗尽后的调查与受控恢复证据，不是领域 authority |

consumer 只有三类最终动作：领域已 completed/terminal/ineligible 或 schema-valid identity 已不存在时
ack；领域仍 non-terminal 时按权威
`nextAttemptAt`、lease expiry 或 Publication continuation time delayed retry 同一 message；claim 或
settlement 没有形成可信数据库结论时使用短 infrastructure delay retry。非法 schema、`outboxId` 或
领域 identity 不接触领域/R2，并在有界 retry 后进入对应 DLQ。non-retryable 领域 failure
可靠落账后 ack，并由领域 metrics/alert 处理。

Queue `message.attempts` 只表示该消息的实际交付次数；Asset cleanup/delete attempt 与 Publication
item attempt 继续由 PostgreSQL 单独计数，两者不要求相等。正常 provider failure、Workflow poll、
item wave、lease contention 和 continuation 都不得创建新 Outbox。

三个 identity-targeted service 必须各自返回可区分的窄结果：`completed`、`terminal`、
`retryable + nextAttemptAt`、`not_due + nextAttemptAt`、`lease_held + retryAt`；claim/settlement
不确定必须 throw 或显式标记 `unsettled`。实现时必须删除当前 Asset failure settlement 和 Publication
`recordItemFailure()` 吞掉持久化失败后继续返回普通 provider classification 的歧义，但不得为此建立
跨领域 execution-result framework。

每条 message 只能做一次最终 `ack()` 或 `retry()` 决定。Queue `max_retries` 是唯一自动预算；不新增
领域 attempt/age budget、`needs_attention`、recovery generation 或 operator reopen 状态机。达到
`max_retries` 后进入对应 DLQ；Cron 对任何领域 overdue 都只报警，不依赖成功 Outbox 历史。管理员在
管理面板点击“重新处理”会显式创建一条 recovery Outbox。三个具体 `max_retries`、delay 和 retention
见 D-011；管理入口和恢复流程见 D-012。

### 9. Queue/DLQ 参数只表达 transport lifecycle

三个 lane 首期使用两档 `max_retries`：Asset expiry 32、Asset GC 32、Publication cleanup 100。
Publication 最大 batch 有 102 个 item，而每次 targeted delivery 最多推进 4 个 item；即使没有失败或
Workflow wait，正常完成也最多需要 26 次 delivery，因此不能使用平台默认的低 retry budget。

consumer 不配置全局 `retry_delay`，也不按 `message.attempts` 再计算第二套指数退避。`not_due`、
`lease_held` 和 settled retryable failure 分别使用当前领域 eligibility/`nextAttemptAt`/lease expiry；
Publication immediate continuation 不增加延迟。只有数据库不可用、claim/settlement uncertainty 或
poison message 使用统一 60 秒 fallback。`retryUntil(targetAt)` 只负责把目标时间向上取整并限制到
Cloudflare 允许的 1 秒至 24 小时范围。

所有远程环境的三条主 Queue 与三个独立 DLQ 都配置 14 天（`1209600` 秒）message retention；三个
DLQ 不配置自动 consumer。cutover preflight 必须确认目标账户支持可配置的 14 天 retention，不支持时
fail closed 并重新决策，不能静默降级。retention 到期不会授权 Cron 自动创建第二条 wake-up；已经
overdue 的领域任务始终只报警，等待管理员调查。

### 10. 管理员在现有管理面板重新处理清理异常

在 `/workshop/admin` 现有管理导航增加“清理异常”页面。管理员操作的是上传过期清理、私有资源回收
或发布资源清理，不操作 Outbox、Queue 或 DLQ。页面展示业务对象、关联 MOD/DLC 与发布者、当前状态、
原计划处理时间、延迟、最近尝试和安全的失败摘要；内部 transport identity 只允许出现在折叠的技术
信息中，不能要求管理员填写。

页面只显示领域清理已经到期、没有有效执行 lease，并且超过一个完整两小时 reconciliation 窗口仍未
完成的记录。三个领域各自查询、各自分页并显示为三个区块，不建立统一 task ID、跨领域排序或多态
SQL。已有 Outbox row 的记录显示“正在安排”并禁用按钮；仍在正常 eligibility/backoff
窗口、正在执行或已经完成的记录不进入异常列表。

三个领域分别提供语义化 POST route：

```text
/workshop/api/admin/uploads/{uploadIntentId}/reprocess
/workshop/api/admin/private-objects/{privateObjectId}/reprocess
/workshop/api/admin/publication-cleanups/{cleanupBatchId}/reprocess
```

三个领域资源使用同名 `reprocess` 管理动作。请求只携带当前 V1 Envelope 中由浏览器生成的
`clientRequestId`；网络重试继续使用同一个 UUIDv7，不显示给管理员。route 不接受
通用 kind/topic/aggregate、Queue 名或 action switch。三条 route 共享重新安排、Outbox 写入、提交后
投递和审计 replay 基础设施，但 eligibility、lease、completion 和删除状态机继续属于各自领域。

mutation 复用现有 browser mutation guard、primary-session administration policy、
`withMutationActor()`、确认框和 HTTP failure presenter，并要求新 capability `manage_cleanup`。只有
active admin 拥有该 capability；moderator、普通 publisher、banned profile 与 embed session 均不能
执行。

服务端先按 `clientRequestId` 查询现有审计并严格核对 actor、event type、领域资源；匹配则 replay
`reprocessing_scheduled`，同一 ID 被另一命令使用则返回 conflict。没有 replay 时，事务内锁定并重读
当前领域任务，再检查一次审计和 pending Outbox：任务已完成返回 `completed`；已有 Outbox row 返回
`already_scheduled`；仍需处理且没有 row 时创建 recovery Outbox，返回
`reprocessing_scheduled`，并在同一事务写一条 immutable 审计。这样响应丢失后即使 Outbox 已发送并
删除，同一 `clientRequestId` 仍不会创建第二条消息。`completed` 和 `already_scheduled` 没有副作用，
重试时重新读取当前事实，不写 no-op 审计或单独幂等记录。

只有 `reprocessing_scheduled` 在提交后立即复用共享 publisher 投递新 Outbox；send 成功后删除 row，
失败则保留给两小时 Cron。任何分支都不直接删除 R2，不重置领域 attempt、failure、`nextAttemptAt`、
lease 或 completion。这里不使用 `expectedOutboxId`、latest Outbox、领域 revision 或额外 CAS；安全来自
服务端与 consumer 对当前 authority 的重新检查，以及 pending unique constraint。

审计复用 `workshop_security_audit_events` 这一现有高权限管理审计流，不建立 cleanup audit 表。三个
领域使用独立 event type；`eventId = clientRequestId`，details 保存 `clientRequestId`、对应
`uploadIntentId`/`privateObjectId`/`cleanupBatchId` 和本次创建的 `outboxId`。actor/time 使用现有列，
可确认原发布者时写 subject profile；无可靠归属时保持 null。`outboxId` 不是外键，也不返回普通页面。

不提供 recovery CLI、DLQ replay UI、Cloudflare Queue 管理 API、通用任务中心、自动恢复 scanner 或
第二套 recovery 状态机。

### 11. Outbox 在 Queue 接收成功时结束

先前“成功 Outbox 等待领域终态，再保留到发送满 30 天”的决定被整体撤回。Outbox 只保存尚未确认交给
Queue 的记录：领域 transaction 原子创建 row；publisher 在 `Queue.send()` 成功后删除；发送失败或发送
结果不确定时保留，由两小时 Cron 再次发送。尚未成功交接的 row 永不按年龄删除。

send 成功但删除失败可能让同一 `outboxId` 再次进入 Queue；现有幂等 consumer、领域 authority 和 lease
负责收敛，不增加 dispatch status。成功删除后，Queue 负责 retention、delivery、retry 与 DLQ，领域
记录负责 eligibility、执行和完成。Outbox 不保存成功发送历史，不查询三套领域终态，也不配置成功记录
retention、cutoff、archive 或 cleanup job。

consumer 不查询 Outbox row；它只验证物理 Queue、解码本 Queue 的当前版本 message，并根据领域 ID
重读 authority。`outboxId` 只是 correlation identity，不是外键或执行授权。管理员 recovery 使用
`clientRequestId + audit replay`，不以历史 Outbox ID 作为页面版本或操作前提。

### 12. Publication 等待 active Workflow 时两小时后再检查

现有 `CLEANUP_WAITING_POLL_MS = 60s` 只是旧 batch scan 判断记录能否再次被选中的门槛；实际入口是
两小时 Cron，并不表示每分钟查询一次 Workflow。迁到 Queue 后若把 60 秒直接变成真实 redelivery，
Publication 的 100 次 retry budget 在为最大 26 个 item wave 预留 25 次 retry 后，只能支持约 75 分钟
正常等待。

最终 targeted consumer 复用现有每次最多 4 个 active run、状态查询并发 2 的边界：本页仍有明确
active Workflow 时，同一 message 延迟两小时 retry；本页全部终态但还有下一页 run 时立即 retry；最后
一页终态并使 batch 可清理时立即 retry，下一次 delivery 开始 item wave。状态查询失败或结果未知不能
标为终态，沿用 D-011 的 60 秒 infrastructure retry。

进入 item cleanup 后继续每次最多 4 个 item、并发 2；还有立即可处理的 item 就立即 continuation，未来
才到 `nextAttemptAt` 的 item 按该领域时间 delayed retry。一次 invocation 不循环领取下一波，不新增
`nextPollAt`、poll attempt、Workflow callback、新 Outbox 或 scheduler。按最大 item batch 预留正常 wave
后，两小时轮询仍给 active Workflow 约 6 天的自动等待空间。

### 13. Cron 使用小而固定的恢复预算，领域 lease 仍归 consumer

每个 topic 每轮最多补发 100 条 pending Outbox、send concurrency 5，第 101 条只用于 `hasMore`。选择
这一预算是因为 Outbox 只承接异常 send gap，不是 cleanup backlog；继续加大页数或循环分页只会让
单次 Cron 重新变成长时间批处理。三个 topic 同时执行但各自限流，Registry 始终保留一次执行机会。

Cron 不清理、续租或重置 Asset cleanup/delete lease，也不改 Publication batch fence。现有 targeted
claim 在 lease/stale fence 过期后接管；若对应 Queue message 已耗尽或丢失，Cron 只把超过两小时窗口的
领域记录报为异常，管理员再决定是否点击“重新处理”。这保持了单一写路径：consumer 负责领域状态，
Cron 负责 pending handoff 与观测。

Workshop 复用现有 structured failure reporter 记录数据库能证明的 send/error/pending/overdue；
Cloudflare 原生 Queue metrics 负责 backlog、consumer saturation、delivery outcome 与 DLQ。第一阶段
只有 DLQ 非空、明确 failed/DLQ delivery，以及 backlog 连续增长 30 分钟且本 lane 达到配置并发上限
才报警；不把正常 delayed message 的 oldest age 当作故障。Cron 不调用 Queue 管理 API，也不增加
metrics table、自动 replay 或自动扩容。

平台依据：
[Queue metrics](https://developers.cloudflare.com/queues/observability/metrics/)、
[Consumer concurrency](https://developers.cloudflare.com/queues/configuration/consumer-concurrency/)。

### 14. 复用现有 rebaseline operator 完成单次 final-state cutover

本地实现验收只覆盖真实合同：数据库 fresh/current/second-apply 与 PostgreSQL 17 catalog；领域 mutation
和 Outbox 原子性；publisher 的成功删除、失败保留与 delete-failure duplicate；三个 Workers Queue
handler 的 codec/routing/no-op/delay/settlement；Cron 的 100/5/one-page/all-settled/no-R2；管理员
RBAC、`clientRequestId + audit replay`；Wrangler 的三组 producer/consumer、三个独立 DLQ、retention、
环境隔离与 generated types。最后再运行现有 Workshop typecheck/lint/test、database verifier、
`pnpm check` 和 Cloudflare build，不在多层重复同一断言。

还必须用窄 fault injection 证明：commit 后未 send 可由 pending Outbox 补发；send 成功但 delete 失败
只产生安全 duplicate；provider 成功后 settlement 前中断由领域 fence 收敛；一个 Cron 分支失败不取消
其它分支；message 耗尽 retry 进入正确 DLQ 且 Cron 不复活。无需通用 chaos framework。

Preview 与 Production 分别在一个 stop-the-world 窗口切换，Preview 验收后才处理 Production。每个环境
复用已有固定 `workshop:db:rebaseline:<environment>` 命令的 read-only default、显式 `--apply`、精确
identity preflight、operator lock、persistent write fence、quiescence、完整 R2 分页盘点与清空证明、
R2-before-database、migration/catalog second apply、Worker compatibility checkpoint、Registry rebuild、
runtime smoke 和 idempotent resume。只扩充现有 Cloudflare contract/readback，使其覆盖六条 Queue/DLQ、
bindings、consumer 参数、retention 和唯一 Cron；不新增 cleanup cutover CLI。

实际顺序是：先在明确授权下创建并 readback 该环境六条 Queue/DLQ；保持没有 producer/consumer；建立
write fence 并等待 quiescence；清空并证明精确 R2 namespace 后再 rebaseline 数据库；fence 内部署唯一
final Worker，使 producer、consumer、Outbox、最终 Cron 与 Registry 同时生效；通过 compatibility
checkpoint 后对三条 Queue 各发送一条使用保证不存在领域 ID 的当前 schema no-op smoke，证明正确
routing/ack、无 R2 mutation、主 Queue 收敛且 DLQ 为空；最后才释放 fence。

如果数据库/R2 rebaseline 后部署或验证失败，环境保持冻结并 forward-fix 同一 final-state contract。
不得回滚到旧 schema、旧 message reader、双写或 direct-Cron cleanup。远程 Queue 创建、R2/数据库
清空、部署和 smoke 均是单独的 T0/T1 执行授权；本 ADR 不授权任何这些动作。

## Shared and isolated surfaces

| 共享 | 必须隔离 |
| --- | --- |
| 一张 cleanup Outbox | Queue binding 与 DLQ |
| Outbox transaction writer/publisher | message codec 与 handler |
| topic-to-binding 静态映射 | batch/concurrency/retry |
| correlation 与结构化日志字段规范 | eligibility/lease/attempt/completion |
| pending 数量与最老时间的观测方式 | dashboard/alert/pause/replay |
| Wrangler 配置生成或校验 | 领域 service 与 persistence |

共享实现只能消除可靠投递和观测的重复代码，不能抽象三条领域状态机。

## Amendment to the existing “no generic outbox” decision

2026-08-13 数据库 ADR 拒绝的是为 Validation run 与 Publication attempt 建通用
`outbox_events`，以及用后台 consumer 自动恢复已经接受为“人工重置”的 Workflow dispatch。该决定
继续有效。

本 ADR 增加的是范围受限的 cleanup transport Outbox：

- topic 只有三种 cleanup；
- 它不触发 Validation/Publication Workflow；
- 它不复制三个 cleanup 领域已有 work state；
- 它不接管业务 retry/completion；
- 它不参与正常 retry、poll、item wave 或 continuation 热路径；
- 它不能扩展为任意 event name、任意 payload 或插件式 consumer。

因此这里是对旧 ADR 的窄域补充，不推翻 Workflow dispatch 的人工恢复语义。

## Considered options

### 一个通用 asset-maintenance Queue

拒绝。expiry 与 GC 已有不同 eligibility、delay、安全检查、吞吐形态和调参需求。共享 Queue 会让 GC
backlog 拖延 expiry，并隐藏两条 lane 的独立 backlog。

### Publication cleanup 留在 Cron

拒绝。它已经拥有 durable batch/items/runs 与独立 retry state machine，且单 batch 更重。继续依赖
两小时小批扫描会保留同一吞吐问题，也无法独立观测与调优。

### 三条主 Queue 共用一个 DLQ

拒绝。失败消息最终重新混合，破坏领域告警、排障、暂停和受控处理边界。

### 为 Registry maintenance 建第四条 Queue

历史决定为拒绝；该决定已由
[`2026-08-27-workshop-registry-metadata-queue.md`](./2026-08-27-workshop-registry-metadata-queue.md)
取代。新 Queue 不是为了与 cleanup 对称，也不保存 Registry task state；真实收益是事务提交后立即
wake-up、部署完成后精确触发 CardManifest drift，以及删除 HTTP/relay/CLI 多编排面。既有 Registry
ledger 仍是唯一 durable authority。

### 三个领域各建一张 Outbox

拒绝。commit-to-send 的原子写入、send、成功删除与 Cron 补发语义完全相同，复制三套表和 publisher
只会增加可靠性实现面积。单表 topic 是有限静态枚举，不等于共享领域执行状态。

### 为 Outbox publisher 建立 dispatch lease

拒绝。Cloudflare Queue 和三个 consumer 本来就必须处理 at-least-once 重复。为 request-side publisher
与 Cron 极少量并发发送增加 claim、lease、token fence、attempt 和持久化 failure，会复制领域已有的
任务领取与失败状态，收益只是在少发一条无害重复消息。最终直接 send、成功后删除 Outbox，失败保留
并写日志；删除失败或并发发送造成的重复由幂等 consumer 收敛。

### 通用 task/orchestration framework

拒绝。三个领域已有权威状态机；通用 task 会复制 eligibility、retry 和 completion，形成相互矛盾的
事实源。

### 分阶段、双写或保留旧 Cron cleanup 作为 fallback

拒绝。Workshop 未上线，仓库明确允许 final-state rebaseline。保留旧执行路径只会扩大并发删除与
回滚矩阵，没有兼容收益。两小时 reconciliation 只补发表中仍存在的 Outbox 并报告领域 overdue；
expired lease/stale fence 由同一 message 的领域 claim 接管，不回退到旧 cleanup 或自动创建消息。

## Consequences

### Positive

- 三类 backlog、延迟、failure 和 DLQ 清晰隔离，可分别扩容、暂停和告警。
- GC 突发不会挤占 upload expiry 或 publication cleanup。
- 空闲 Queue 不调用 consumer；两小时 Cron 仍提供轻量 reconciliation 与 Registry 周期维护。
- Outbox 关闭 commit-to-send gap，同时让领域数据库继续拥有删除安全。
- 单 Worker、共享投递 primitive 与当前领域 service 避免了基础设施和代码的无意义复制。
- pre-launch final-state implementation 没有 legacy/dual-path 长期成本。

### Costs and risks

- 每个环境新增三条主 Queue、三条 DLQ、六个 Queue binding 与三组 consumer config。
- 单 Worker 顶层 adapter 必须严格验证物理 Queue 名称，防止跨环境或错误 handler 路由。
- 共享 Outbox 需要 pending 唯一约束和严格的 topic/payload integrity。
- request-side publisher 与 Cron 偶尔会重复发送同一 `outboxId`；这会增加少量 Queue operation，但不会
  改变领域结果。
- send 成功后删除 Outbox 失败会让同一 `outboxId` 再次发送；这是明确接受的 at-least-once 成本。
- Publication cleanup 从周期 batch scan 改为 targeted continuation，需要明确 Workflow polling 与每消息
  work budget。
- 本地 development 与 Preview 共享数据库/R2，因此 Development 的 remote producer binding 与
  deployed-only consumer/reconciler 约束必须由配置门禁和测试证明。
- remote resource provisioning、rebaseline 与部署仍是有风险的外部动作，必须单独授权和验证。

## Decision log

| ID | 问题 | 决策 | 状态 |
| --- | --- | --- | --- |
| D-001 | migration strategy | 一次性 final-state rebaseline；无旧路径、双写、历史兼容或分阶段迁移 | Accepted by user 2026-08-16 |
| D-002 | Queue topology | Asset expiry、Asset GC、Publication cleanup 三条独立 Queue | Accepted by user 2026-08-16 |
| D-003 | DLQ topology | 每条主 Queue 对应独立 DLQ | Accepted by user 2026-08-16 |
| D-004 | shared infrastructure | 一张轻量 cleanup Outbox；其余领域状态和策略隔离 | Accepted by user 2026-08-16 |
| D-005 | messages/handlers | 三个当前版本窄 codec 和 handler；同一 Worker；无通用 message/task framework | Accepted by user 2026-08-16 |
| D-006 | Cron/Registry | 三条 Queue 只补发表中现存 Outbox并告警 overdue；领域 claim 接管 expired lease/stale fence；不从领域 scan 创建消息；Registry 继续直接 maintenance；四分支隔离收集 | Accepted by user 2026-08-16；writer-gap 与 Cron lease writer 均已移除 |
| D-007 | local/Preview dispatch ownership | Development 只 remote-publish 当前请求 Outbox；不消费、不扫描；Preview deployed Cron/Worker 独占恢复与消费 | Accepted by user 2026-08-16 |
| D-008 | per-Queue capacity | expiry 20/2/4、GC 20/4/4、publication 2/2/2，并保留 item concurrency 2 | Accepted by user 2026-08-16 |
| D-009 | wake-up retry ownership | 同一 message delayed retry 整个当前任务 lifecycle；Outbox 只在领域 transaction 或管理员 reprocess 创建；Queue attempts 与领域 attempts 分离 | Accepted by user 2026-08-16；原提案 Rejected / Superseded |
| D-010 | automatic lifecycle budget | Queue `max_retries` 是唯一自动预算；不新增领域 `needs_attention`/age fence；Cron 只补发现存 Outbox，领域 overdue 绝不自动生成 wake-up | Accepted by user 2026-08-16；原 retry-budget 与 writer-gap 方案均 Rejected / Superseded |
| D-011 | Queue/DLQ parameters | `max_retries` 32/32/100；无全局 `retry_delay`，领域 due time 优先，infrastructure/poison 固定 60 秒；主 Queue/DLQ 统一保留 14 天，DLQ 无 consumer | Accepted by user 2026-08-16 |
| D-012 | administrator recovery | 现有管理面板“重新处理”；三个领域资源使用同名 `reprocess` action；`manage_cleanup` + primary session；`clientRequestId + audit replay`；事务后即时 publisher；无 recovery CLI/DLQ replay UI | Accepted by user 2026-08-16；原 CLI 与 `expectedOutboxId` 方案 Rejected / Superseded |
| D-013 | cleanup issue projection | 只显示超过一个两小时 reconciliation 窗口仍未完成的异常；三个领域区块独立分页；现存 Outbox 只表示交接待完成并禁止重复安排 | Accepted by user 2026-08-16 |
| D-014 | Outbox reliable handoff | 六个 pending 字段；普通 `topic + aggregateId` unique；post-commit 精确 send；成功删除、失败保留；Cron 有界补发；接受重复；无 dispatch claim/lease/token/attempt/failure 状态 | Accepted by user 2026-08-16；原 dispatch lease 与 `dispatchedAt` 方案 Rejected / Superseded |
| D-015 | Outbox completion boundary | Outbox 只保存未确认交接的 row；send 成功即删除；pending 永不按年龄删除；无成功历史、领域终态 join 或 retention；consumer 不查 Outbox；管理员使用 `clientRequestId + audit replay` | Accepted by user 2026-08-16；原领域终态 + 30 天方案 Rejected / Superseded |
| D-016 | Publication polling | active Workflow 固定两小时 delayed retry；终态 run 分页与 item wave 立即 continuation；状态查询异常沿用 60 秒 infrastructure retry；不增加 poll 状态或新 Outbox | Resolved under accepted design principles 2026-08-16 |
| D-017 | reconciliation and alerts | 每 topic 每轮 100 条、send concurrency 5、只处理一页；一个两小时窗口后报警；领域 lease 只由 consumer claim 接管；Queue/DLQ 使用 Cloudflare 原生 metrics | Resolved under user-approved T0/T1-only decision policy 2026-08-16 |
| D-018 | verification and cutover | 复用现有固定环境 rebaseline operator/write fence/compatibility checkpoint；单窗口 final-state、Preview 后 Production、失败冻结并 forward-fix；远程动作需独立授权 | Resolved under user-approved T0/T1-only decision policy 2026-08-16 |

## Superseded draft decisions

此前未接受的单 asset Queue 工作稿及其 task/outbox generation、统一 consumer capacity、retry/DLQ
建议全部由本 ADR 替代。原 D-009“每次可靠 retryable failure 创建新 Outbox 并 ack 当前 message”也
由当前同消息 wake-up lifecycle 决策替代。旧文件已删除并改用覆盖三类 cleanup 的当前 Spec/ADR
文件名。原 D-010“领域 attempt/age budget + `needs_attention` + Cron recovery fence + operator reopen”
由 Queue `max_retries` 单一预算和“Cron 不从领域 scan 创建消息”规则替代。不得在实施中引用旧
决策编号或恢复这些前提。原 D-012 recovery CLI 草案也由现有管理面板中的“重新处理”操作替代；实现
不得同时保留 CLI 与页面两条恢复入口；后续 `expectedOutboxId` 草案再由现有
`clientRequestId + audit replay` 模式替代。原 D-014 dispatch lease/token 与 `dispatchedAt` 草案由直接
send、成功删除和接受幂等重复的可靠交接合同替代；实现不得恢复 dispatch claim、lease、attempt、
持久化 failure 或成功 Outbox retention。此前允许 Cron 为领域记录自动补造消息或从 Outbox 历史推断
writer gap 的规则也被移除。
