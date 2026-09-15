# ADR：Workshop Registry metadata 迁移到单一 Queue

> 发布状态修订（2026-08-30）：Workshop 已发布。本文引用的 pre-launch 历史清理政策不再授权新的重基线；Queue message 与 Registry persistence 后续遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented（本地实现及 Cloudflare Preview 于 2026-08-27 交付；Production 随 2026-08-30 发布交付，production bindings 含 producer、consumer 与 DLQ）
>
> 日期：2026-08-27
>
> 交付规格：
> [`../compose/spec/workshop-registry-metadata-queue.md`](../compose/spec/workshop-registry-metadata-queue.md)

## Context

Workshop 已经用三条领域 Queue 执行 Asset expiry、Asset GC 与 Publication cleanup。两小时 Cron
对这三条 lane 只补偿 transaction-to-send 的 cleanup Outbox 缝隙并观测 overdue；领域删除工作
不再由 Cron 扫描或执行。这部分 Cron 是必要的可靠性交接。

Registry metadata 的旧拓扑却保留了另一套控制面：同一个持久 Registry publication request ledger
由 Cron 经内部 HTTP route 排空，同时存在 Vercel Cron、Production-to-Preview relay、Cloudflare
synthetic self-request 与 `registry:publish:*` CLI。它们既不增加 Registry 的持久可靠性，也不符合
当前 Preview/Production 各自独立的 Cloudflare Worker 拓扑。

此外，CardManifest 来源是随应用 deployment 改变的 Git artifact。仅按两小时轮询发现 drift，会让
Registry 是否更新取决于部署后恰好何时遇到 Cron；而 Workshop 的主要 active deployment 编排是
Cloudflare Workers Builds + GitHub integration，不能只在本地 `workshop:deploy:*` 命令上补 hook。

Workshop 未上线。本次直接切换为唯一当前态，不保留旧消息 reader、HTTP alias、dual write、relay、
Vercel fallback 或 migration。

## Cron inventory

| 工作 | 结论 | 当前 owner |
| --- | --- | --- |
| Asset expiry cleanup Outbox 补发 + overdue observation | 必须保留 | 两小时 Cron 只做 reconciliation/observation；Queue consumer 执行领域工作 |
| Asset GC cleanup Outbox 补发 + overdue observation | 必须保留 | 同上 |
| Publication cleanup Outbox 补发 + overdue observation | 必须保留 | 同上 |
| Registry pending request 补偿 + descriptor 续期检查 | 必须保留周期触发，但 Cron 不执行工作 | Cron 只发送一条 `scheduled_reconciliation`；Registry Queue consumer 执行 |
| 正常 Registry metadata request 排空 | 历史遗留 | 事务提交后 Queue wake-up + 有界 consumer |
| CardManifest drift 轮询 | 历史遗留 | active Cloudflare deployment completion hook |
| Vercel Registry Cron | 历史遗留 | 删除 |
| Production-to-Preview relay / protection bypass | 历史遗留 | 删除；两环境各自 Queue、ledger 与存储 |
| 内部 Registry maintenance HTTP route / synthetic self-request | 历史遗留 | 删除 |
| `registry:publish:*` 手工 HTTP CLI | 历史遗留 | 删除 |

## Decision

### 1. 只增加一条 Registry metadata Queue

Preview 与 Production 分别配置一条同职责、资源隔离的主 Queue 与 DLQ：

| 环境 | Queue | DLQ |
| --- | --- | --- |
| Preview | `daoyuan-workshop-preview-registry-metadata` | `daoyuan-workshop-preview-registry-metadata-dlq` |
| Production | `daoyuan-workshop-registry-metadata` | `daoyuan-workshop-registry-metadata-dlq` |

这里的“一条”指一个新领域 lane；不是把 Preview 与 Production 连接到同一物理资源。binding 固定为
`WORKSHOP_REGISTRY_METADATA_QUEUE`。consumer 使用 `max_batch_size = 1`、`max_concurrency = 1`，
数据库 writer lock/CAS 仍是最终并发安全边界。

消息只有一个严格 current-only v1 envelope 和四种事实：

- `request_committed { requestId }`：业务事务已经提交精确 Registry request；
- `card_manifest_reconciliation`：需要把当前 CardManifest 收敛到 Registry；
- `scheduled_reconciliation`：周期补偿 pending request，并在必要时检查 descriptor 续期；
- `continuation`：本次有界执行后 ledger 仍有后续 request。

Queue 不是第二份 task state。请求 FIFO、eligibility、lease、writer fence、failure lineage、immutable
source、generation 分配、R2 pointer CAS 与最终提交继续全部由现有 Registry ledger/publisher 拥有。
不新增表、Queue repository、通用 task framework 或独立 retry budget。

### 2. 事务提交后交接，Cron 关闭 send gap

package withdraw/restore、release yank/restore 与 publisher public profile 变化继续在 owning transaction
内冻结并 prepare Registry request。transaction 成功返回后，request lifecycle defer 才发送精确
`request_committed`；rollback 不发送，公开 API 不暴露 request ID。Queue API 失败只记录安全诊断，
已提交的 ledger pending fact 保留，下一次 scheduled reconciliation 会再次唤醒同一个 drainer。

ReleasePublication Workflow 继续直接拥有 `release_published`：它必须让 core publication 与 Registry
ledger 在同一事务提交，metadata Queue consumer 不夺取这个 writer。consumer 遇到 active writer 时按
ledger lease delayed retry。

### 3. Consumer 只路由唤醒事实

`request_committed` 与 `continuation` 每次通过既有 drainer 认领一条 FIFO metadata request；成功且
`hasMore` 时发送下一条 `continuation`。terminal failure 已写入 Registry failure lineage 后确认 Queue
消息；它不能依赖 Cloudflare redelivery 把同一领域失败改写成第二条历史。active writer 与 post-CAS
reconciliation 分别按 lease 或固定基础设施间隔 retry。generation 变化后复用既有 consumer-page
cache refresh。

`card_manifest_reconciliation` 先有界 drain 最多四条 request，再只检查/发布 CardManifest drift，不执行
descriptor 续期。`scheduled_reconciliation` 同样先 drain，再只检查 7 天 descriptor 的 24 小时续期窗，
不加载或轮询 CardManifest。两者复用同一 Registry maintenance/publisher owner，没有第二套构建器。

### 4. Active deployment 是 CardManifest drift owner

以下两条真实 active Cloudflare deployment 路径共用一个小型 ordering primitive：

1. 本地 `workshop:deploy:publish:cloudflare:*` 与 `workshop:deploy:cloudflare:*` 的非 dry-run
   `wrangler deploy`；
2. Cloudflare Workers Builds + GitHub integration 的 `cloudflare-builds:deploy`。

流程固定为：部署前用当前 account/token 只读解析目标名称的唯一 Queue ID，执行 active deploy，成功后
向刚解析的 Queue ID Push `card_manifest_reconciliation`。preflight、deploy 或 push 任一步失败都使命令失败；
重复部署/消息由 Registry drift identity 幂等收敛。

`cloudflare-builds:upload` 只上传隔离 version，不改变活动 Worker，不发送消息。prepare/build、check/dry-run、
Vercel historical build 与普通 version upload 同样不触发。hook 不调用 Workshop HTTP route，不复制
maintenance secret，也不引入 Queue ID 配置。

### 5. 删除旧控制面

原子删除以下 current source surface 及 owning tests/config/docs：

- `/workshop/api/internal/maintenance/registry`；
- Registry maintenance summary transport 与历史 envelope；
- Preview relay、maintenance target/relay providers 与 protection-bypass 配置；
- Cloudflare synthetic Registry request 与 Vercel Cron；
- `registry:publish:*` workspace/root scripts 和 HTTP CLI；
- 对应 access allowlist、route budget 与 module-boundary registrations。

Publication Workflow 需要的 consumer-cache revalidation route 保留；它不是 Registry maintenance
入口。空 Registry 初始化只由现有 database rebaseline 拥有：在持久只读 fence 内向同一 Registry Queue
发送 reconciliation message，等待并精确认证新的 Registry 状态后才释放 fence。旧的 reset-only
`registry:rebuild-empty:*` operator 一并删除，不能恢复旧 HTTP 控制面或第二条 destructive 入口。

## Complexity assessment

新增运行时概念严格限制为：一个消息 codec、一个 producer、一个 consumer 路由和一个 deployment
hook；物理上只增加一个领域 Queue lane。Development producer 与 deployment hook 复用同一个严格
Cloudflare Queue List/Push HTTP helper，deployed runtime 使用 native binding。两条 active deploy
编排共享的 helper 只表达 `preflight → deploy → post-push` 顺序，不承担部署状态机。

这份复杂度是合理的，因为四类真实触发需要同一个 at-least-once wake-up 边界，而既有 Registry ledger
已经拥有全部持久状态与幂等语义。把 Queue 也做成任务 repository、把四种消息拆成 handler/factory
层级、合并三条 cleanup lane、或保留 Cron/HTTP fallback 都会制造第二事实源，明确拒绝。

## Consequences and external boundary

- 正常 metadata request 不再等待最多两小时才开始；Cron 退回可靠性补偿和 descriptor 周期语义。
- CardManifest drift 与实际 active deployment 对齐；隔离 version upload 不污染共享 Preview Registry。
- deploy command 的“成功”现在包含 Queue handoff；Preview 已通过真实 Queue/DLQ、active deployment
  与消费读回闭合该语义。Production 仍取决于对应 Queue/DLQ 和 Build token 权限的独立实施。
- 后续明确授权只覆盖 Cloudflare Preview：已完成 Queue/DLQ 创建、database rebaseline、active deploy
  与 Registry 读回。Production、Git push 和 Workers Builds Dashboard 写入均未授权、未执行。

## Supersession

本 ADR 取代：

- [`2026-07-20-workshop-local-preview-and-registry-index.md`](./2026-07-20-workshop-local-preview-and-registry-index.md)
  中 Vercel Cron、Registry maintenance HTTP CLI 与 Production relay Preview 的调度决定；
- [`2026-08-16-workshop-cleanup-queues.md`](./2026-08-16-workshop-cleanup-queues.md)
  中“Registry 不建立 Queue/DLQ”和 Cron 直接运行 Registry maintenance 的决定；
- [`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
  中只收敛 Registry maintenance envelope、仍保留 HTTP 控制面的 D6 结论。

三条 cleanup Queue/Outbox 的领域所有权与安全语义不变。
