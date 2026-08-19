# ADR：Workshop 采用 vinext、R2 与 Cloudflare Workflows

> 状态：Accepted；远端执行与 Preview/Production 验收已完成（2026-08-02/03，
> 见 [`../architecture/workshop-cloudflare-runtime.md`](../architecture/workshop-cloudflare-runtime.md)
> §15/§16）
>
> 日期：2026-07-30
>
> Git 部署控制面：
> [`2026-08-01-cloudflare-workers-builds-github.md`](./2026-08-01-cloudflare-workers-builds-github.md)
>
> 迁移规格：
> [`../architecture/workshop-vinext-cloudflare-migration-spec.md`](../architecture/workshop-vinext-cloudflare-migration-spec.md)
>
> 目标运行时：
> [`../architecture/workshop-cloudflare-runtime.md`](../architecture/workshop-cloudflare-runtime.md)

> 2026-08-10 修订：本 ADR 原定的 Production access KV adapter 已由 Cloudflare
> Flagship binding 取代，且门禁扩展到 Preview。provider port、raw Discord ID
> targeting、默认拒绝与 fail-closed 语义见
> [`workshop-cloudflare-flagship-access`](../compose/spec/workshop-cloudflare-flagship-access.md)。
> 下文 KV access 内容保留为历史背景，不再是当前实现要求。

> 2026-08-14 修订：§5“migration lineage 全部冻结、不生成 migration”的数据库
> 基线已被 [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 取代（consolidation 决策；远端 cutover 前仍保持冻结）。

## Context

`apps/wiki` 已在 `dev-cf` 完成本地 vinext / Cloudflare Workers 迁移，但
`apps/workshop` 仍是独立的 Next.js / Vercel delivery unit。Workshop 当前不仅依赖
Vercel 部署，还直接或间接使用：

- Vercel Blob 的 public/private object store、browser direct upload、private signed
  download、public download URL 与 mutable Registry pointer CAS；
- Workflow DevKit 的 Next.js build transform、内部 machine routes、durable steps、
  retry、fatal failure、run ID、status 查询与本地 Workflow 测试；
- Vercel Runtime Cache、`after()`、Flags adapter、Cron、Preview Protection bypass、
  Project Firewall、平台缓存头、`x-vercel-id` 与 `VERCEL_ENV`。

Workshop 的发布系统已经把数据库 fencing、对象 identity、签名、readback、失败记录、
恢复与 Registry pointer CAS 明确定义为业务契约。迁移不能把这些保证降级为普通异步
请求，也不能把 Provider 的“请求已返回”误当成业务发布完成。

2026-07-30 已确认继续迁移 Workshop，并接受以下目标组合：

```text
vinext / Cloudflare Worker
├── R2 Object Storage
├── Cloudflare Images
├── Cloudflare Workflows
└── Workers Cache / KV / Cron / WAF
```

Cloudflare Pipelines 不属于该组合。Pipelines 是面向事件流、SQL transform 与 R2 sink
的 ETL 产品，不能提供 Workshop 所需的 durable multi-step orchestration。

Vercel 作为可构建的历史 Provider 与行为契约参考，不作为迁移期间仍需服务的运行环境。
本次允许停机升级，不设计双写、双轨运行、流量灰度、in-flight Workflow 搬迁或运行时
回退到 Vercel。

本 ADR 对应的本地双 Provider composition、R2/Images/Workflows/Cache/KV/Cron
adapters、vinext custom Worker、两套 production build 与显式单选的 deployment
lifecycle 与 provider-aware WAF Rulesets tooling 已实现。Cloudflare 远端 resource
provisioning、Preview/WAF contract、DNS/route 和 deployment 执行仍待单独授权。

## Decision drivers

- 保持 Workshop 独立构建、部署与失败关闭。
- 保持现有 URL、API、Cookie/Auth、RBAC、DPoP、Registry wire、数据库 lineage、
  object identity、Workflow fencing、DOM/CSS 和公开命令。
- 用 Provider Pattern 同时保留 Vercel/Cloudflare adapters，Cloudflare artifact
  只装配原生 Cloudflare 能力，不保留隐藏的跨云运行时依赖。
- 平台替换与 Neon/Upstash 数据重写分离，避免一次迁移同时改变框架、compute、
  durable execution、object storage 与业务 authority。
- Provider 暂态、重试、并发和故障恢复必须继续由已有业务状态机约束。
- 远端资源、数据复制、部署、路由、域名和 WAF 修改仍是独立外部写入。

## Considered options

### 1. 保持 Next.js / Vercel

风险最低，但不能完成既定的 vinext / Cloudflare 迁移目标，也继续保留 Blob、
Workflow、Runtime Cache、Flags、Cron 与 Project Firewall 的平台耦合。

### 2. vinext / Cloudflare Worker，继续远程调用 Vercel Blob 与 Workflow

可以缩小首轮代码改动，但 Workshop 的关键写路径仍依赖 Vercel token、Vercel World、
内部 Workflow handlers、Preview Protection 与部署生命周期。该方案不是平台迁移，
故不采用。

### 3. vinext + R2 + Cloudflare Pipelines

R2 能承接对象存储，但 Pipelines 只提供流式 ingestion、SQL transform 与 sink，
不提供当前发布流程依赖的 durable step、逐步 retry、non-retryable failure、
instance lifecycle 与断点恢复。该方案语义不等价，故不采用。

### 4. vinext + R2 + Cloudflare Workflows

R2 提供 Workers binding、strongly consistent object operations、conditional writes、
multipart 与 S3-compatible presigned request；Cloudflare Workflows 提供 durable
multi-step execution、step retry、instance identity/status 和恢复。两者均可通过
Cloudflare bindings 注入独立 Workshop Worker，故采用。

## Decision

### 0. 所有平台迁移采用 Provider Pattern

每项平台能力定义自己的最小 port，并同时保留 Vercel 与 Cloudflare implementations。
object storage、durable execution、image、cache、background work、access 与 scheduler
不得合并为大而全的 `PlatformProvider` 或 service locator。

provider-specific build entry/conditional import 显式选择一组 adapters。Cloudflare
artifact 不包含 Vercel runtime adapters，Vercel artifact 不包含 Cloudflare bindings。
业务代码不能从 hostname、token、binding、`VERCEL_ENV` 或异常结果推断 Provider，
也不能双写、read fallback 或运行时 failover。

### 1. Workshop 保持独立 delivery unit

`apps/workshop` 独立使用 vinext/Vite 构建并部署为独立 Cloudflare Worker。它不并入
Wiki source graph，不从 `apps/wiki` 导入代码，也不把 Workshop business routes
实现到 Wiki Worker 中。

最终用户入口仍必须保持现有 Workshop pathname 与 Wiki-origin canonical 语义。
Workshop Worker 通过同一 Preview/Production hostname 上更具体的 Worker Routes
接管 `/workshop*` 与 `/workshop-static*`；现有 Wiki Custom Domain Worker 继续作为
其余 pathname 的 origin。Route 优先级只负责分发，Workshop 自身仍用 exact pathname
classifier 拒绝相似但不属于本 zone 的路径。

### 2. R2 取代 Vercel Blob

R2 同时承接现有 public 与 private object responsibilities。Preview 与 Production
各使用一个 public bucket 和一个 private bucket，共四个 bucket；环境之间不共享
数据或 credential。public bucket 只通过 environment-specific custom domain 公开，
`r2.dev` 关闭；private bucket 不配置任何 public endpoint。

应用内继续暴露最小 capability ports，并分别由 Vercel Blob 与 R2 adapters 实现：

- immutable public objects；
- private source/artifact objects；
- private mutable Registry `current.json` conditional create/CAS；
- fresh readiness reads；
- browser upload grant/completion；
- private download capability。

业务模块不得直接依赖 `R2Bucket`、S3 client、Wrangler config 或 R2 credential。
`cloudflare:workers` binding 只在 Workshop platform composition root 解码并注入
R2 adapter。

服务端 object I/O 使用 R2 bindings。Worker 使用 `aws4fetch` 和 bucket-scoped secret
签发短期、精确 pathname 的 S3 presigned `PUT`；签名固定 `Content-Type` 与
`If-None-Match: *`，防止覆盖 immutable pathname。authenticated completion path 再
通过 private binding `HEAD` 校验 ETag、大小、类型和 database intent。private artifact
第二跳使用精确对象、短 TTL 的 presigned `GET`。presigned URL 只使用 S3 API hostname，
作为 bearer capability 处理，不能记录到日志。

public object key 与 private upload/artifact key 均为 write-once identity。R2 delete
不提供 conditional delete 时，cleanup 先按 ETag 验真，再只删除从未允许覆盖的精确
key；mutable `current.json` 独立使用 binding conditional `put` 完成 create/CAS。

### 3. Cloudflare Images 取代 Workshop runtime `sharp`

Workshop Worker 不携带 native `sharp`。图片签名、静态图片限制、输入 bytes/pixels/edge
上限先在 Workshop-owned validation boundary 检查，再把 private R2 bytes 直接流入
Images binding，生成主 WebP 与 LQIP WebP。输出仍执行大小、尺寸、MIME、完整 decode、
SHA-256 与 readback 校验。

Cloudflare Images 与 Sharp 不保证产出相同 bytes。由于 Neon schema、check
constraints 与表内容冻结，本次不新增 normalizer version；现有 `sharp-*` values
降格为 purpose-specific 兼容标识，不能用于推断实际 Provider engine。对象仍以
SHA-256、尺寸、MIME 与完整解码区分，未知 version 失败关闭。

> 后续 D-030 在 Workshop 上线前 rebaseline 此边界：所有 managed image 统一使用
> `sharp-static-lossless-webp-v2`，不再保留 purpose-specific token。

### 4. Cloudflare Workflows 取代 Workflow DevKit

现有两条 durable execution 保持独立：

- validation execution；
- release publication。

Cloudflare build 删除 `workflow/next`、`workflow/api`、`"use workflow"`、
`"use step"`、`@workflow/vitest` 与 `/.well-known/workflow/**` 的运行依赖，改为
显式 `WorkflowEntrypoint`、binding dispatcher 与 `step.do()`。Vercel Workflow
adapter、WDK generated handlers、共享 proxy matcher 与其测试仍作为历史 Provider
保留；Cloudflare Provider 不把该路径分类为 Workflow machine route。

当前 domain codecs、attempt identity、generation、workflow run fence、失败分类、
恢复和数据库终态继续是事实源。Cloudflare Workflow instance state 只负责 durable
execution，不成为新的业务 authority；completed instance retention 也不能替代数据库
历史。

dispatcher 使用现有数据库生成并已验证的 run ID 作为 Cloudflare instance ID。
duplicate create 或 create response lost 时按同一 ID 查询实例，并继续服从数据库
fence；不生成第二个业务 run。Workflow event 在入口从 `unknown` 通过当前 Zod codec
解码，所有副作用只在稳定命名的 `step.do()` 内发生。现有 transient classifier 映射
到显式 retry policy，永久 schema/fence/input failure 使用 `NonRetryableError`。
版本兼容由现有 versioned step codecs 与数据库状态承担，不依赖 Provider deployment
rollback。

Cloudflare Pipelines 不进入 V1。未来只有出现独立的 analytics/telemetry ETL 需求时，
才可单独评估 Pipelines，且不能参与发布正确性。

### 5. V1 保留 Neon 与 Upstash

Neon PostgreSQL 继续承载 Workshop durable business state、事务、leases、fencing、
ledger 与 migration lineage。现有 schema、表、列、约束、索引和 migration lineage
全部冻结：不生成 migration、不新增 provider discriminator 或平台切换状态表，也不
改写表内容来适配 R2。Upstash Redis 继续承载下载计数、limiter 和相关短期 authority。
本次不迁移到 D1、Durable Objects、Queues 或 KV business state。
Workers KV 仅承载 Production beta allowlist 这一非权威配置；它不替代 Auth、RBAC
或 Upstash。

这不允许直接把 Node-only database client 带入 Workers；实现必须验证当前
`@neondatabase/serverless`、Drizzle 和 Upstash HTTP path 在 workerd 下的真实行为，
并维持现有 deadline、transaction 与失败关闭语义。

### 6. 其余 Vercel 能力采用 Cloudflare 原生替代

完成条件不是“Blob 与 Workflow 已替换”。以下能力也必须拥有独立 port 以及
Vercel/Cloudflare adapters；Cloudflare artifact 必须消除 Vercel runtime 依赖：

- rankings 派生缓存使用 Workers Cache API；canonical synthetic request 作为 key，
  cache body 继续版本化解码，`Cache-Tag` 用于失效；
- `after()` 由 `cloudflare:workers` 的 `waitUntil()` 取代，只承载已有的 best-effort
  refresh，不承载发布 finalization 或安全审计；
- Production beta allowlist 使用独立 Workers KV namespace，key 为版本化 subject
  digest；KV 缺失、无效或读取失败均拒绝。KV 的短暂旧读只影响 beta gate，紧急全局
  关闭使用 WAF emergency stop；
- Preview 与 Production 各自使用 Cron Triggers，`scheduled()` 直接调用三项
  maintenance services；删除 Production-to-Preview relay 与 Protection bypass；
- 保留现有手动 maintenance route/公开命令，但改用每环境独立的应用 secret，并只
  允许命令显式调用对应环境；
- artifact exact route/method、50 次/10 秒 rate limit 与默认关闭的 emergency stop
  使用 Cloudflare WAF Rulesets；当前 characteristics 固定为
  `cf.colo.id + ip.src`，只有账号具备 Bot Management/JA4 entitlement 并经独立评审后
  才加入 JA4，应用内 subject limiter 仍是权威防线；
- `Cloudflare-CDN-Cache-Control`、`Cache-Tag`、经过校验的 `CF-Ray` 和
  `DAOYUAN_ENVIRONMENT` 分别取代 Vercel cache headers、request ID 与环境判断；
- Workers Logs、现有 structured monitoring 与 Better Stack 继续分层负责 runtime、
  application event 和 external availability。

**2026-07-31 实施注记**：Workshop-owned WAF tooling 已同时保留 Vercel
draft/publish 路径并实现 Cloudflare Rulesets plan/apply/readback 与 stable-ref
emergency update。Cloudflare API 的默认 IP-only key 显式编码为强制的
`cf.colo.id` + `ip.src`；JA4 仍只在账号 entitlement 已确认后加入。该注记只说明本地
工具已就绪，不表示任何远端 WAF 规则已经写入。

### 7. 平台身份必须 provider-neutral

业务代码不得继续以 `VERCEL_ENV` 判断 Preview/Production。Cloudflare composition
root 使用显式、严格解码的 deployment identity，并向现有 domain/service 注入
`development | preview | production`。环境不明时失败关闭，不从 hostname、bucket、
token、branch 或 Provider URL 猜测。

### 8. 远端修改继续单独授权

本 ADR 和本地实现不授权创建或修改 Cloudflare Worker、Workflow、R2 bucket、
custom domain、route、WAF、Cron、secret、DNS、远端数据或 deployment。每个环境的
外部写入在本地门禁通过后单独执行并验证。仓库提供显式
`Provider + Preview/Production` deployment command 不等于已经授权运行该命令；
普通 build、prepare 和 dry-run 仍不得产生远端写入。

### 9. 采用停机直接替换

迁移不建立 Vercel 与 Cloudflare 并行写入或并行服务能力。升级时停止历史 Vercel
Workshop，处理或明确废弃未完成任务，以空 R2 buckets 启动并仅从当前权威输入重建
仍需对象，然后部署 Cloudflare 目标实现。历史 Vercel Blob 不 inventory、不复制；
新实现上线后，Vercel Provider 不承担运行时回滚。

这一决定不削弱新运行时自身必须具备的 retry、idempotency、fencing、recovery 与
失败关闭；它只删除为跨 Provider 并存而产生的迁移复杂度。

## Consequences

### Positive

- Workshop compute、object storage、durable execution 与边缘安全可以归一到
  Cloudflare。
- 现有 Blob port 与发布 fencing 为 R2/Workflows adapter 提供了清晰的替换边界。
- Neon/Upstash 保留，使首轮迁移不同时承担数据库重写与 Redis 合约迁移。
- Cloudflare build 清理 Workflow SDK generated handlers 后，vinext route inventory
  与 build trace 只包含 Cloudflare 应用实际拥有的 routes；Vercel build 仍可生成并
  分类历史 WDK routes。

### Costs and risks

- R2 browser upload、public download URL、private signed download 与 Vercel Blob
  protocol 不同，需要重新定义 adapter 和 transport，不能只替换 import。
- Cloudflare Workflows 与 Workflow DevKit 的 retry、metadata、instance lifecycle
  和测试 API 不同，需要逐项证明业务状态机等价。
- Workshop 还含 Runtime Cache、Flags、Cron、Protection 与 Firewall 等平台面，
  工作量明显大于 Wiki 迁移。
- vinext 仍处于 active development；Workshop 的 Route Handlers、large server
  bundles、Images binding 与 multi-zone assets 必须以真实 Workers runtime 验收。

## Closed subordinate decisions

- 历史 Vercel Blob 不保留；R2 从空状态开始并按权威输入重建。
- Neon schema、表、约束、索引和 migration lineage 不变。
- Vercel/Cloudflare implementations 同时保留，但每次构建/部署只显式装配一组。

## Validation

- `vinext check` 必须没有未评审 blocker。
- production build、local Workers runtime、route inventory、module boundaries、
  typecheck、lint、unit/integration tests 与现有 Workshop build budgets 全部通过。
- R2 adapter 必须证明 conditional create/CAS、fresh read、bounded body、immutable
  create/readback、expected-ETag write-once delete、browser upload completion 与
  private download。
- Workflows 必须证明 transient retry、fatal failure、duplicate dispatch、lost response、
  recovery、parallel asset batches 与 cleanup status。
- Images adapter 必须证明静态图片限制、尺寸/像素/bytes 上限、统一 WebP profile、
  LQIP、完整 decode、hash 与当前 normalizer 标识。
- Preview/Production 远端资源、route 与 WAF 验收必须分环境执行；R2 从空 buckets
  验证确定性重建，不执行历史对象复制。

## External basis

- [vinext](https://github.com/cloudflare/vinext)
- [Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/)
- [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)
- [Cloudflare Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Cloudflare Workers KV](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- [Cloudflare Workers routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)
- [Cloudflare WAF rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- [Cloudflare Pipelines](https://developers.cloudflare.com/pipelines/)
