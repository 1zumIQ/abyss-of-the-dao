# Workshop Cloudflare 目标运行时架构

> 状态：Accepted；Cloudflare Preview/Production compute、R2 Registry 重建、
> Workflow/Images E2E、WAF 可用规则与正式域名切换已完成；Workshop 已发布
>
> 创建日期：2026-07-30
>
> 最近更新：2026-10-12
>
> ADR：
> [`../decisions/2026-07-30-workshop-vinext-cloudflare.md`](../decisions/2026-07-30-workshop-vinext-cloudflare.md)
> 与
> [`../decisions/2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)
> 与
> [`../decisions/2026-08-27-workshop-registry-metadata-queue.md`](../decisions/2026-08-27-workshop-registry-metadata-queue.md)
>
> 迁移规格：
> [`workshop-vinext-cloudflare-migration-spec.md`](./workshop-vinext-cloudflare-migration-spec.md)

本文描述 Workshop 的双 Provider 源码结构，以及 Cloudflare 构建选中的 runtime
ownership 与 dependency direction。Production 已部署在 `daoyuan.mayuworld.com`。

Workshop 已进入发布后生命周期。Runtime、deployment artifact 与跨 Scripts/Tavern contract 的
版本演进以 [`schema-evolution.md`](./schema-evolution.md) 和
[`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)
为准；部署完成不再等同于 producer/consumer 可以无兼容重基线。

当前本地源码、配置、provider tests、WAF Rulesets tooling、vinext/Next 两套
production build 已落地。Cloudflare Preview 与 Production Workers、Flagship binding、各自 R2
bindings、Images、Assets、Cron 与两条 Workflow triggers 已部署；Workflow/Images
真实业务 E2E 已通过，Production Registry/R2 已从空状态重建并通过 readiness。WAF
免费套餐不能承载的规则仍是显式阻碍；正式域名切换已于 2026-08-03 完成（见 §16）。

## 1. 目标拓扑

```text
Browser / SillyTavern
          │
          │ existing Wiki-origin Workshop paths
          ▼
Cloudflare ingress ────────────────┐
          │                        │
          │ /workshop*             │ other Wiki paths
          ▼                        ▼
Workshop vinext Worker        Wiki vinext Worker
          │
          ├── R2 public capability
          ├── R2 private capability
          ├── Cloudflare Images binding
          ├── Validation Workflow binding
          ├── Publication Workflow binding
          ├── Workers Cache + Cloudflare Flagship binding
          ├── cache-disabled Hyperdrive → Neon unpooled PostgreSQL
          ├── Upstash Redis REST
          ├── 3 cleanup Queues + 1 Registry metadata Queue
          └── Cron / WAF / Workers Logs
```

Workshop 与 Wiki 是两个独立 Worker、build graph 与 resource graph。
Workshop 以同一 Preview/Production hostname 上更具体的 path Routes 接管
`/workshop*` 与 `/workshop-static*`，Wiki Custom Domain Worker 继续处理其余路径。
不得通过 Wiki source import、Wiki route implementation 或公开 URL 变化实现分流。

## 2. Ownership

### 2.1 `apps/workshop`

继续拥有：

- `/workshop`、`/workshop/**`、`/workshop/api/**`、`/workshop-static/**`；
- consumer、authoring、review、administration、Registry 与 Tavern UI；
- validation 与 publication orchestration；
- object pathnames、object ledger、upload policy、private artifact capability；
- database composition、maintenance、readiness、cache policy、access gate 和 WAF tooling；
- vinext/Vite/Wrangler config 与 Workshop-only Cloudflare bindings。

`src/app` 仍是 delivery adapter，不直接实现 R2、Workflow、database 或 business
state machine。

### 2.2 `apps/wiki`

继续拥有默认 Wiki routes、Auth issuance 和用户入口。它不导入 Workshop source，
不持有 Workshop R2/Workflow/database bindings，也不成为 Workshop readiness dependency。

最终 ingress 可以在到达两个 app 前分流，但 Wiki Worker 不能通过 application-level
proxy 把 Workshop 重新变成自己的 runtime dependency，除非后续 ADR 明确改变这一点。

### 2.3 `packages/*`

现有共享 Auth、Catalog、Schema、UI、Monitoring 与 Search contracts 保持。只在第二个
独立 delivery unit 真实消费新的稳定 runtime capability 时才提取共享 package；
Cloudflare binding adapter 和 Workshop object/workflow composition 留在
`apps/workshop`。

## 3. Runtime composition

依赖方向固定为：

```text
Route / Server Action
        │
        ▼
Application service / dispatcher port
        │
        ▼
Domain ports and codecs
        ▲
        │
Platform adapters
        ▲
        │
Workshop composition root
        ├── Vercel adapter set
        └── Cloudflare adapter set
```

约束：

- object storage、durable execution、image、cache、background work、access 和
  scheduler 各自定义窄 port；不建立聚合所有平台能力的 service locator；
- Vercel 与 Cloudflare implementations 同时保留在源码中，由 provider-specific
  build entry/conditional import 显式单选；一次 artifact 不得同时装配两组实现；
- Provider 选择是 build/deploy configuration，不从 hostname、binding、token、
  `VERCEL_ENV` 或异常结果自动探测；
- 不做双写、读回退或运行时 provider failover；
- `cloudflare:workers` 只在 composition/platform runtime leaf 中出现；
- `@vercel/*` 与 Workflow DevKit 只在 Vercel adapter leaf 中出现；
- domain、HTTP codec 与 UI 不依赖 `R2Bucket`、`Workflow`、Wrangler types 或
  Vercel/Cloudflare config；
- Provider 返回值先作为 `unknown` 解码或由窄 adapter 归一化；
- Preview/Production identity 在 composition root 严格解码并显式注入；
- 缺少 binding、secret、origin 或 environment 时失败关闭；
- module-level singleton 只缓存无请求身份的 immutable config/adapter，不缓存
  request、execution context、principal 或 Workflow instance。

`apps/workshop/package.json#imports` 为每项 capability 定义
`cloudflare` condition 与默认 Vercel target。Vite 对这些 specifier 使用 exact
Cloudflare aliases，确保 client、RSC、SSR 与 custom Worker environment 选择相同
实现；Next config 则只在显式 Vercel target 下加载 `workflow/next`。构建若未提供
`DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` 或值不匹配就直接失败。Cloudflare source
preparation 只清理 WDK 拥有的 ignored route tree 与互不兼容的 generated route
types，不改业务源码。

平台图片也遵守该边界：Workshop UI 只依赖 `#workshop/image`，与 Wiki 共享
`@daoyuan/ui/image` 的中性 contract，由 `#workshop/provider/image` 选择实现。
Vercel 保留原生 `next/image` 的图片优化；Cloudflare 复用 Wiki 已使用的
`@daoyuan/ui/image/client` 适配器，等待新加载或缓存命中的图片完成解码后再清除占位图、
通知消费者就绪，并忽略卸载或换图后的旧解码结果。Cloudflare 保持公开资源 URL 直出，
不复用 Wiki 私有 Catalog source endpoint，也不在卡片中另设重绘或加载逻辑。

部署 composition root 复用同一个严格 schema，不再维护第二套平台判断：

- Turbo workspace `build` 由 `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel|cloudflare`
  选择且只选择一个 Provider；
- 独立 build 命令显式传入 Provider；`prepare`、`publish`、`verify` 与 `deploy` 必须
  同时显式传入 Provider 和 `preview|production` target；
- 缺失、空值、`auto`、`development` 或其它未知值都失败关闭，不检测 hostname、
  token、binding 或 CI vendor。

## 4. Request 与 route plane

Workshop Worker 收到请求后依次执行：

```text
ingress route
   ↓
exact Workshop pathname classification
   ↓
DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"
   ↓
security headers / Preview-or-Production access classification
   ↓
Auth / origin / RBAC / DPoP
   ↓
route adapter
   ↓
service + provider I/O
```

Vercel Provider 继续识别 WDK 生成的 `/.well-known/workflow/**`，因此共享静态
matcher 保留。Cloudflare Provider 对该分类恒为 false，Cloudflare source preparation
删除 WDK generated handlers，vinext route inventory/build trace 不包含这些路由。
Cloudflare Workflow classes 只由 binding 触发，不作为匿名 public HTTP routes 暴露。

Workshop 仍对 `/workshop/admin/**` 发送 `frame-ancestors 'none'` 与
`X-Frame-Options: DENY`，并保持现有 CSP、no-store 和 anti-indexing 语义。

## 5. Object plane

### 5.1 Logical capabilities

```text
WorkshopBlobPlatformPort
├── publicStore
│   └── immutable Registry/Release/assets
├── privateStore
│   ├── authoring canonical images
│   └── private release artifacts
├── currentPointerStore
│   └── private mutable current.json CAS
└── readinessStore
    └── cache-bypassing pointer + public Index reads
```

这些 logical capabilities 保留，并分别由 Vercel Blob adapter 与 R2 adapter 实现。
Cloudflare 物理布局固定为每环境一个 public bucket 与一个 private bucket，共四个
bucket。两个环境使用相同 logical binding names，但指向不同资源。

private bucket 固定为 Preview `daoyuan-workshop-preview-private`、Production
`daoyuan-workshop-private`；本地 Development 使用 Preview 资源。Worker 内对象 I/O 只通过
`WORKSHOP_PRIVATE_OBJECTS`，运行时不支持 private bucket alias、fallback 或第二 binding。

### 5.2 Public delivery

public immutable objects 通过 environment-specific canonical HTTPS origin 对外。
public bucket 使用 R2 custom domain，不使用 `r2.dev`。private bucket 不配置任何
public endpoint。public bucket CORS 仅允许同环境 canonical Workshop origin 的
`GET`，用于浏览器直接读取 content-addressed Index 与公开对象。preview bucket 额外
允许本地同源组合预览的 `http://127.0.0.1:3000`，以及 workshop dev 的
`http://127.0.0.1:3001` 与 `http://localhost:3001`，
production bucket 保持仅 canonical origin。

公开不可变 JSON 使用现有 zone 的 `http_request_cache_settings` ruleset。规则请求体
保存在 [`public-bucket-cache-rule.json`](../../apps/workshop/tooling/storage/public-bucket-cache-rule.json)，
以 `daoyuan_workshop_immutable_json_respect_origin` 为稳定 ref；通过现有 Cloudflare
Rulesets API 做 dry-run、按 ref 查重、添加或更新单条规则，并回读核对，不替换其它规则。
规则同时覆盖 Preview/Production 对象域名的 `GET`/`HEAD`，仅匹配 Index、Opening
Directory 和已发布 ReleaseDocument 的不可变 JSON 路径。它显式启用 cache eligibility，
Edge TTL 与 Browser TTL 均设为 `respect_origin`，沿用对象自身的一年缓存响应头。
不能将该规则扩展到可变 `current.json`、Workshop API 或私有对象。

Registry `current.json` 的稳定公开 path 继续由 Workshop Route Handler 拥有；它读取
private pointer、验证 descriptor，再返回受控 cache headers。不能直接把 private
pointer bucket 暴露为 public origin。该响应的 strong ETag 是 canonical bytes identity，
因此使用 `no-transform` 禁止 CDN 压缩或其它 representation 转换将其弱化。

### 5.3 Browser upload

```text
Browser
  │ 1. authenticated begin request (clientRequestId + exact source metadata)
  ▼
Workshop API
  │ 2. one DB transaction validates principal/draft/quota,
  │    reserves declared bytes + 8 MiB, and fixes a 3-minute deadline
  │ 3. response carries only intent ID, same-origin endpoint, and public limits
  ▼
same-origin binary normalize request
  │ 4. authenticate, verify exact length/type/deadline, bounded-read full body
  │ 5. atomically claim processing and release declared source reservation
  ▼
in-memory normalizer
  │ 6. freeze deterministic canonical plan and exact allocation
  │ 7. write/readback only the canonical private object
  └── finalize short-lived ready owner; client then attaches
```

begin 不创建 provider capability，也不暴露 private pathname。相同 `clientRequestId` 只有在
package、source byte length 与 media type 完全相同时才能幂等复用同一个未到期 intent；旧 intent
到期后必须新建，运行时没有旧 grant、callback 或 `uploaded` shape 的兼容 reader。

binary endpoint 在认证与 owner 校验后才读取 body。`Content-Encoding` 只允许 identity，
`Content-Length` 必须是安全整数且精确等于 intent 声明；stream reader 同时按实际 bytes 与绝对
deadline 截断，超限、短读、断线或超时都会 cancel reader，在完整 EOF 与二次原子 claim 之前不调用
normalizer 或 R2。source 最大 10 MiB，只在当前 invocation 内存中存在，private bucket CORS 因而不再
允许浏览器 `PUT` 或 upload headers。

claim 立即从 intent/profile reservation 释放 declared source bytes，只留下 8 MiB processing
headroom。canonical plan 首次冻结输出时把这份 headroom 转成 exact object allocation；plan replay、
write replay 与 ready finalize 都不能再次移动额度。plan 前失败或取消立即释放未转换 headroom；
plan 后任一失败统一把该 exact object 标记为 `pending_delete` 并写入 Asset GC Outbox。Queue consumer
幂等执行 `DELETE + HEAD`，确认对象不存在后才把状态置为 `deleted` 并释放 exact allocation；provider
失败重试当前 Queue 消息，不依赖固定等待门限。`uploadDeadlineAt = createdAt + 3 minutes` 是 processing、
ready 与成功 finalize 的唯一时间边界；normalization lease ID 只做并发 fence，不保存第二个 expiry，也不
滚动续租。deadline 到达后 Queue 可以接管；底层 R2 PUT 若无法取消并更晚完成，作为已接受的极端残余风险
如实保留，不为它增加 heartbeat、状态机或存储 generation。页面关闭或响应丢失由该 deadline 与三条 cleanup
Queue 收敛；两小时 Cron 只补发 pending Outbox 并观测逾期。

### 5.4 Private download

```text
Authenticated canonical request
  → Workshop capability envelope
  → cookie-less exact-object presigned R2 GET
```

第二跳只持有短期 exact-object capability；private object 不存在 public alternate
origin。下载计数、subject limiter、DPoP 与 emergency stop 仍在 capability 首跳裁决。

### 5.5 Pointer CAS

R2 binding conditional writes 实现：

- first pointer：`etagDoesNotMatch: "*"` 等价 create-if-absent；
- update pointer：exact `etagMatches`；
- condition failure：归一化为 `conflict`，不是 exception-driven success；
- post-write：fresh exact readback 与 descriptor/ETag verification。

具体 API spelling 以 implementation 时的 Wrangler-generated types 与 Cloudflare
最新文档为准；domain port 不暴露 Provider conditional type。

generic delete 只接受 write-once key：先 `HEAD` 验证 expected ETag，再删除该 key。
所有 create path 都必须拒绝覆盖，因此并发流程不能用同一 key 替换对象。mutable
`current.json` 不进入 generic delete。

### 5.6 Image processing

Workshop runtime 不加载 native `sharp`：

```text
bounded in-memory source
  → bounded signature/static/source info validation
  → parallel T1: source → 4096-edge lossless WebP
           T2: source → 10-edge LQIP WebP
  → bounded bytes/exact container/profile/frame/hash validation
  → private R2 normalized object + Neon metadata
```

所有主图统一使用现有 ordinary-image quality 100 WebP provider profile，LQIP 使用
quality 70；两个 transformation 都直接读取同一份原图并并行执行，主图最长边不超过
4096，且不放大小图。上传边界分别本地验证两份输出，并比较它们的完整画幅投影；不在写入前
追加 Images re-decode。publication 边界会重新读取持久化主图与 LQIP，并分别要求 provider
完整解码。Neon schema 与 release contract 只接受 `static-lossless-webp-v3` 当前 token；
它描述规范化 profile，不用于推断
实际 Provider engine。Cloudflare 与 Sharp bytes 可以不同，实际对象 identity
继续由 SHA-256、尺寸、MIME 与完整解码共同确定；未知 version 仍失败关闭。

## 6. Durable execution plane

### 6.1 Bindings

```text
WORKSHOP_VALIDATION_WORKFLOW
  → WorkshopValidationWorkflow

WORKSHOP_PUBLICATION_WORKFLOW
  → WorkshopReleasePublicationWorkflow
```

每个环境拥有独立 binding/resource namespace。Route service 只依赖：

```ts
type DurableExecutionDispatcher = {
  startValidation(input: unknown): Promise<{ runId: string }>;
  startPublication(input: unknown): Promise<{ runId: string }>;
  status(runId: string): Promise<unknown>;
};
```

该示意只表达 capability shape，不冻结最终 TypeScript API。输入、输出与 status 仍由
owning domain codec 定义。

dispatcher 先让 Neon 创建并持久化 run ID，再把该 ID 作为 Cloudflare instance ID。
duplicate create 或 create-response-lost 通过同一 ID 查询既有 instance；数据库 fence
仍决定是否可以执行业务。Workflow event 即使有 TypeScript generic，也必须从
`unknown` 经现有 Zod codec 解码。

### 6.2 Validation

```text
create instance
  → claim validation run
  → execute validation
  → persist report / terminal failure
```

claim、generation、lease、report hash 与 submission projection 继续由 Neon state
machine 决定。Workflow retry 不得创建第二份业务结果。

### 6.3 Publication

```text
create instance
  → register/claim attempt
  → seal object plan
  → list unverified assets
  → publish deterministic asset batches
  → build and publish private artifact
  → prepare Registry request/fence
  → compose, verify and seal immutable Registry snapshot
  → CAS current pointer and finalize signed snapshot
  → durable finalization or recorded recovery
```

每个箭头对应一个或一组 deterministic `step.do()`。现有 versioned step codecs、
failure classifier、attempt/generation/run fence、Registry request queue 与 recovery
保持；Cloudflare engine 只负责 durable scheduling。

publication 业务 operation 只有一份中立实现。Cloudflare entrypoint 通过中立 orchestration
适配 `step.do()`、event/context attempt、`NonRetryableError` 与 reporting；历史 Vercel/WDK
step adapter 保留稳定 step 名、directive、metadata 和 Fatal/RetryableError 映射并调用同一
operation。WDK 编译器要求 `use workflow` graph 中的具名 step call 静态可见，因此 WDK entry
保留直接 durable call graph，不能把 step function 当 callback 传给 generic orchestration；这段
平台编排不复制数据库、Blob、artifact 或 Registry 业务实现。Workflow 启动统一由
`platform/workflow-dispatch` 的 claim/ack/fail lease owner 完成；平台 provider 只负责各自真实的
instance 生命周期。

step name 稳定且不含时间、随机数或 deployment hash。所有副作用只在 `step.do()`
中发生；transient classifier 映射为显式 retry config，永久 schema/input/fence failure
抛出 `NonRetryableError`。不使用 Cloudflare deployment rollback 承担业务兼容。

### 6.4 Provider state versus business state

| 状态 | Authority |
| :--- | :--- |
| Workflow queued/running/waiting/errored/complete | Cloudflare Workflows，短期运行诊断 |
| validation/publication attempt、generation、lease、failure、terminal result | Neon |
| object existence/version/hash | R2 + Neon ledger 交叉验证 |
| current public generation | private R2 pointer + signed descriptor + Neon finalization |

Provider retention 到期不能删除业务历史，也不能让 cleanup 把未知 Provider 状态当作
成功。status 不可用时遵循现有保守 recovery/failure policy。

## 7. Data plane

### 7.1 Neon

本次迁移冻结现有 Postgres schema、表、列、约束、索引和 migration lineage：不生成
migration，不改 Drizzle schema，不新增 provider discriminator，也不为平台切换增加
状态表。Drizzle repositories、transactions 与 leases 原样保留。

Cloudflare runtime 只通过每环境独立的 `WORKSHOP_DATABASE` Hyperdrive binding 连接
对应 Neon branch 的非 pooled endpoint。每次 request、scheduled invocation 或 Workflow
step 内的 database operation 都创建并连接新的 `pg.Client` 与请求级 Drizzle 实例；
不在 module scope 缓存 Client、Pool、Promise 或 transaction，也不在 Workflow step 间
共享连接。Worker invocation 结束时由 runtime 清理到 Hyperdrive 的 edge connection，
Hyperdrive 继续复用到 Neon 的 origin pool，因此应用不调用 `client.end()`。

Workshop 鉴权、权限、lease、fence、创作和发布状态要求 fresh read/read-after-write；
Hyperdrive configuration 必须关闭 query caching。Hyperdrive origin 不使用 Neon pooled
endpoint，也不叠加 `@neondatabase/serverless`。Vercel Node artifact 仍可在其 provider
leaf 内使用有界 Pool，但该 Pool 不得进入 Cloudflare build graph。

### 7.2 Upstash

保留 REST client、keyspace、TTL、Lua/atomic semantics 与 environment namespace。
Cloudflare Worker 不创建传统 Redis TCP connection。

### 7.3 Cross-provider consistency

Neon、R2 与 Cloudflare Workflows 不组成分布式事务。正确性继续来自：

- immutable object identity；
- exact ETag/version readback；
- database fence 与 idempotency；
- signed descriptor；
- pointer CAS；
- durable finalization；
- retry/reconciliation。

不得新增“最终一致即可”的泛化补偿框架绕过这些现有边界。

## 8. Cache 与 background plane

vinext 1.1.0 使用官方 self-contained Response Store，与 Wiki 复用相同框架 adapter，
但缓存资源和部署完全独立。默认入口逐次执行 Workshop enable/access gate；只有生成的
`ResponseStoreBinding` 入口启用 Workers Cache。R2 `CACHE_BODIES` 保存可重建响应，
SQLite `CACHE_METADATA` 协调 revision 和失效；不创建额外缓存 Worker、分片或业务服务层。
公开目录、作品／版本详情、作者页和 `/workshop/configurations` 外壳沿用现有匿名放行、
一年 revalidate 与 consumer layout tags。私有配置、Tavern 会话、artifact 授权仍按原边界
读取；非 GET/HEAD、创作、审核、embed 与受控 API 不因响应缓存放宽访问。
1.1 的 request/response-stage 分离已取代 beta9 的 middleware pass-through 本地补丁；
Proxy 不再附加 public Cache-Control，避免覆盖页面最终的私有/错误策略。公开读取路由
使用默认 `dynamic = auto`，TTL/tag 仍由既有响应 owner 声明，MISS 才执行实际读取；
私有 artifact、维护和写入路径保持 force-dynamic。

Registry pointer 继续保留 GET/HEAD/If-None-Match、canonical bytes、strong ETag、
`no-transform` 和普通读取的 60 秒共享策略；条件/Range 请求绕过 Response Store，
304/206 不进入完整响应 key。公开 API 保留既有 tag 和 TTL，Cloudflare header provider
使用上游 tag encoder，与失效 adapter 保持同一身份。数据/页面失效由
Response Store 的 data adapter 一并提交到持久存储与边缘缓存。边缘失效未获接受必须
抛错，交给既有 Queue/Workflow 重试，不能提前 ack。仅针对这一上游缺陷保留小补丁。

2026-10-12 经授权创建 Production/Preview 的 `daoyuan-workshop-response-cache` 与
`daoyuan-workshop-preview-response-cache`；Development 使用本地
`daoyuan-workshop-local-response-cache` 模拟存储。缓存与业务 R2 bucket 分离。
保留 Wrangler、既有发布命令及独立交付方式。版本隔离、存留、冷启动、回滚与本地验证
边界与 [Wiki Cache plane](./wiki-cloudflare-runtime.md#6-cache-plane) 相同。

2026-10-12 Preview 最终活动版本为 `2c65cc6b-3496-4a55-811a-e20cc6c845d4`，
源码为 `4cc292b29`。真实 Preview 发现目录与发布者页面的 nuqs URL state 缺少静态渲染
所需的 Suspense，已在两个页面的 Client Component 入口补上，并复用既有
`ConsumerMissingContent checking`。初始 projection、metadata、权限与 ISR 生命周期
保持；没有把公共页改为 force-dynamic。修复经过独立复审、提交门禁和真实浏览器验证。

NRT 验收确认：公开目录、配置页、Registry API 的 MISS → HIT；不同 `limit` 查询
保持独立内容；pointer 的 If-None-Match 返回 304/BYPASS，随后普通 GET 仍为完整
200/HIT。授权维护请求 204 后，公开 API 的 HIT → MISS → HIT 同时把存储 revision
从 1 推进至 3。既有 `workshop:smoke:revalidation:preview` 也证明 Queue → consumer →
失效 → 重填完整链路：`a494ae78ffead5dc-NRT`（HIT）、`a494aec5bb45d5dc-NRT`
（MISS）、`a494aed91cb5d5dc-NRT`（HIT）。验收工具优先读取 X-Vinext-Cache，
保留旧部署的 CF-Cache-Status 读取；默认入口不缓存时不能把外层 DYNAMIC 当作存储失效。

未登录和无效 session 的私有 API 均为 401/no-store。使用仅内存、三分钟内到期的
Preview 合成会话对同一 `/workshop/create` 做匿名 → 有效会话 → 匿名验证：匿名
只见门禁 shell，已认证两次均为 BYPASS/no-store 且显示创建页，移除会话后回到门禁。
只读身份查询不创建测试账号或业务数据。静态门禁 shell 的内部 HIT 不代表私有页面被缓存；
每次默认入口的鉴权和 rewrite 仍执行，rewrite 目标与真实私有页面具有不同存储身份。
Production Workshop 保持 `8ba739df-a4b2-4d34-b0a6-35c33355d3b6`，未在本次发布。


1.1 流式页面遵循 Next.js 的 not-found 状态语义：若 loading shell 已发送，后续
`notFound()` 的 HTTP 状态为 200，页面仍显示不可访问内容并返回 no-store；尚未开始
流式输出的拒绝仍可返回 404。浏览器回归验证未授权 `/workshop/create` 的不可访问
界面与 no-store，以及 Authoring API 的 401，不把流式页面状态当作授权成功。

download rankings 等派生 cache 通过 provider-neutral port 使用
`caches.default`。adapter 以 canonical synthetic `Request` 为 key，以 versioned
JSON `Response` 保存 value，并保留现有短 TTL 与 `Cache-Tag`。Cache API 是 per-colo
disposable cache，不是 authority；miss/error 时回源 Upstash/Registry，不能跨环境、
principal 或 revision 污染。

Registry HTTP 缓存按数据用途区分，完整契约见
[Registry API 缓存规格](../compose/spec/workshop-registry-api-cache.md)：

- 已发布元数据的目录、详情、历史、README、条目、资源、关系、发布者与 targets 为匿名 GET/HEAD，
  CDN TTL 一年，浏览器每次重验证；所有查询和分页共用环境隔离的
  `workshop-registry-public:v1:<preview|production>` 标签。精确版本 API 仍受当前可见性控制，
  不能等同于永久可见的不可变对象。
- 现有 consumer cache 维护操作同时失效页面和该 API 标签，发布、撤回、恢复、资料与候选内容
  变更复用既有 Workflow/Queue 重试。纯续期和无内容变化保留缓存；任一必要 purge 失败不能返回
  成功或 ack。Cloudflare 调用已配置的 Response Store data adapter，沿用默认 Worker entrypoint 并检查
  `edgePurgeAccepted`；历史 Vercel provider 用 Functions SDK 删除 CDN tag。
- Queue 和 Publication Workflow 都通过 `ctx.exports.default.fetch()` 进入默认入口的维护请求，
  由接收 fetch invocation 提供缓存上下文；不在 Queue 事件中直接调用框架 fetch handler，
  维护请求不走具名缓存入口或公网回环。维护请求仍严格鉴权并使用 `no-store` 响应。
- 下载排行、批量和单包下载量同为匿名读取，但保留 authority `asOf` 和最长 11 秒的剩余缓存预算。
  不将统计放进一年缓存，也不因每次下载 purge 元数据。
- 所有 API 的非法、关闭、未找到、拒绝与失败响应不缓存。`opening-directory` 和 artifact 下载
  保持独立鉴权及私有 `no-store`；`dymod-keys` GET/HEAD 保持 provider no-store，OPTIONS 一天
  时长主要服务浏览器 CORS preflight。
- public R2 的不可变 Index、OpeningDirectory、ReleaseDocument 保持原有一年对象缓存。

现有 rankings best-effort cache write 通过显式 adapter 调用
`cloudflare:workers#waitUntil()`，并保留 deadline 与 structured failure event。
关键 publication、upload normalization、security audit 与 database finalization
不能 fire-and-forget。

## 9. Access、scheduler 与 security plane

- Preview 与 Production access gate 都通过 `WORKSHOP_ACCESS_FLAGS` 原生 Flagship binding
  评估 `workshop-production-access`。adapter 把 verified raw Discord ID 只作为
  `{ userId }` evaluation context，调用 `getBooleanDetails(key, false, context)`；合法
  `false` 拒绝，任意 `errorCode` 或异常进入 `unavailable` 并失败关闭。两环境共享
  `daoyuan-workshop-access` app；Development 在 session/Flagship I/O 前短路放行。
  2026-09-11 只读核验确认生产 Worker 绑定该 app，控制面为 enabled、默认 `on=true`、
  无 targeting rule，已全量放行有效 Discord 会话；调用参数 `false` 仅为代码侧失败
  兜底，不代表线上默认拒绝。核验范围与证据见下述准入规格第 0 节。
  Flagship 不替代 Auth/RBAC；紧急全局停服继续走 zone/WAF emergency stop，不能把
  target 删除当同步 kill switch。完整隐私与 HTTP 契约见
  [`workshop-production-access-gate.md`](./workshop-production-access-gate.md)。
- Preview 与 Production 各配置 `10 */2 * * *` maintenance Cron 和 `*/10 * * * *`
  Workflow recovery Cron。前者并发、有界地补发三个 cleanup topic 中已提交但未成功交接的
  Outbox、观测 overdue，并向 Registry metadata Queue 发送 `scheduled_reconciliation`；它不加载
  CardManifest、不直接发布 Registry，也不执行 Asset/Publication provider cleanup。后者只读取
  租约已过期的 release-owned Registry 队首与有界批次的过期 Validation run，核对原 Workflow
  状态与持久 fence 后按冷却时间和次数上限重启已停止的实例。Validation 的恢复预算耗尽后，
  通过原有 claim/report owner 落终态失败报告；两条 Cron 都不直接组成或发布业务对象。
- Asset、Publication 与 Registry 的 retired direct-maintenance routes 均已删除。只保留 Publication
  Workflow 实际调用的 consumer-cache revalidation route；没有 HTTP self-fetch、跨环境 relay 或
  `registry:publish:*` CLI。
- artifact route/method、`50/10s` network rate limit 与 emergency stop 迁移到 Cloudflare
  WAF Rulesets，并继续由 Workshop-owned tooling dry-run/apply/readback。当前
  characteristics 固定为 `cf.colo.id + ip.src`；只有账号具备 Bot Management/JA4
  entitlement 并经独立评审后才加入 JA4。现有 Upstash subject limiter 保持最终应用防线。
- R2 public custom domain 的 WAF/cache rules 与 Workshop Worker WAF 分开管理，但必须
  进入同一迁移验收。

本地 tooling 已按 `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` 单选 Vercel Project Firewall
或 Cloudflare Rulesets。Cloudflare 普通同步和 emergency stop 都通过稳定 `ref` 定位；
rate-limit API characteristics 显式包含强制的 `cf.colo.id` 与 `ip.src`。所有命令默认
dry-run，`--apply` 才写入远端：

```bash
DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm --filter @daoyuan/workshop sync:artifact:waf
DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm --filter @daoyuan/workshop sync:artifact:waf --apply
```

紧急开关继续使用 `set:artifact:waf-emergency` 并显式传
`--environment preview|production --active|--inactive`；Cloudflare 不接受 Vercel
`--rule-id`。任何 `--apply` 都是外部 WAF 写入，仍需单独授权并在完成后 readback。

## 10. Observability

业务 structured events 保持现有 safe labels：

- release publication ID；
- attempt/run ID；
- generation；
- operation phase；
- failure code；
- environment。

Vercel request ID 改为经过校验且 bounded 的 `CF-Ray` label，但它只用于
关联一次 HTTP execution，不替代 Workflow instance ID。日志不得包含 Cookie、token、
presigned URL、R2 credential、object body、signature、private pathname 或 Provider
异常原文。

Workflow dashboard/CLI、Workers logs、existing monitoring package 与 Better Stack
分别承担 durable instance、runtime execution、application event 与 external
availability；不能把其中一层当作其它层的长期 authority。

## 11. Build and deploy

Workshop 的 `limits.cpu_ms` 显式设为 60,000，Preview 与 Production 继承同一执行预算。
Registry metadata Queue 需要在一次 invocation 中校验、发布并切换完整快照；2026-09-09
生产七份 CardManifest、17 个 package、41 个 release 的协调两次触及默认 30 秒 CPU 上限，
留下已校验但尚未切换的第 61 代快照。离线校验与求解未发现兼容错误或异常计算增长，
因此为既有有界发布流程提供 60 秒预算，不改变快照身份、事务、CAS、租约或重试机制。
这个预算也适用于该 Worker 的其它 invocation，后续以实际 Queue CPU 指标判断余量；
重试须等待原租约过期，不手工清除持久发布状态。
配置依据：[Cloudflare Queue Consumer CPU limits](https://developers.cloudflare.com/queues/platform/limits/#increasing-queue-consumer-worker-cpu-limits)。

目标本地命令保持用户意图：

```text
dev:workshop:cloudflare → local vinext/Workers runtime
dev:workshop:vercel     → local Vercel runtime
preview:workshop:vinext-auth → Wiki vinext 同源入口 + Workshop vinext artifact
build            → deterministic Cloudflare build（根命令显式选择 cloudflare）
preview          → local production artifact
verify:local     → existing Workshop gates + Workers/R2/Workflow verification
```

Workshop 部署生命周期由一个 Provider contract 和两个实现组成：

| 阶段 | Vercel Provider | Cloudflare Provider |
| :--- | :--- | :--- |
| workspace `build` | `next build` | target-aware `vinext build` |
| `deploy:prepare:<provider>:<target>` | `vercel pull` + `vercel build` | Turbo dependency graph + target-aware `vinext build` |
| `deploy:publish:<provider>:<target>` | `vercel deploy --prebuilt` | generated Wrangler config + `wrangler deploy` |
| `deploy:check:<provider>:<target>` | 完整 Vercel prebuilt build | 完整 build + `wrangler deploy --dry-run` |
| `deploy:<provider>:<target>` | `prepare` 后 `publish` | `prepare` 后 `publish` |

统一手动入口示例：

```bash
pnpm workshop:deploy:check:cloudflare:preview
pnpm workshop:deploy:cloudflare:preview
pnpm workshop:deploy:check:vercel:preview
```

公开命令名和底层 CLI 参数都显式携带 Provider 与 target；终端中残留的另一个平台变量
不会改变选择。Turbo 的 workspace `build` 是唯一保留环境变量选择的平台生命周期任务，
只能由已经显式选择 Provider 的根 `build:cloudflare` / `build:vercel` 或平台 Build
Command 调用。

Cloudflare Builds 的 Preview project 监听 `dev-cf` 和其它 branch/PR，Production project
只监听 `main-cf`。Preview/Production project 的 Build command 分别使用
workspace 入口 `pnpm deploy:prepare:cloudflare:preview` 与
`pnpm deploy:prepare:cloudflare:production`，Deploy command 分别使用
`pnpm deploy:publish:cloudflare:preview` 与
`pnpm deploy:publish:cloudflare:production`；最终 root、commands 与 watch paths 由
[`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md) 收敛并验证。
Vercel Git deployment 由
`apps/workshop/vercel.json` 固定注入 `vercel`，并通过 Turbo
`--filter=@daoyuan/workshop...` 恢复完整依赖构建图。两边都不依赖运行时自动探测。

Cloudflare target input 只从部署进程环境或未跟踪的
`.env.cloudflare.preview` / `.env.cloudflare.production` 读取。Wrangler config
声明每个环境的 runtime variable allowlist；编排器只把当前 target 的白名单投影到权限为
`0600` 的临时 Wrangler config，并与目标代码版本一起上传为 Text/JSON `vars`。Cloudflare
API token 只用于 Wrangler authentication，绝不进入 Worker binding。构建产物写入无值的
Provider/target manifest，发布前同时核对 manifest、Worker name、runtime identity、
runtime variable names 与 artifact paths，防止跨 Provider 或跨环境发布旧产物。
PostgreSQL credential 不作为 Worker var 上传；Wrangler 在 top-level、Preview 与
Production 显式声明 `WORKSHOP_DATABASE` binding，分别指向对应的 cache-disabled
Hyperdrive configuration。

普通 `build`、`workshop:deploy:prepare:*` 和 `workshop:deploy:check:*` 不发布远端
deployment；`workshop:deploy:publish:*` 与 `workshop:deploy:<provider>:<target>` 是仅有的
应用部署外部写入口。任何阶段都不运行 Neon
migration、不改 schema/table、不写 R2 业务对象，也不隐式执行停机切流、WAF 或 DNS
变更。

R2 CORS 是独立于应用 deployment 的资源策略。仓库为 public/private bucket 提供 target-explicit
的 `workshop:sync:{public,private}-cors:{preview,production}` 命令，共用 Wrangler 调用、严格输出
解码、凭据隔离和 exact readback core；命令默认只读报告 `CURRENT|DRIFT`，只有调用方另行追加
`--apply` 且已取得对应环境远程写入授权时才更新 policy。普通 build/dev/check/deploy 不隐式调用。

Workshop 使用 custom Worker module 作为 Wrangler `main`。它导出：

- `fetch`：委托 `vinext/server/fetch-handler`；
- `scheduled`：补偿 cleanup Outbox 并发送 Registry scheduled wake-up；
- `queue`：按物理 Queue 路由三条 cleanup lane 与一条 Registry metadata lane；
- `WorkshopValidationWorkflow`；
- `WorkshopReleasePublicationWorkflow`。

Vite 使用 vinext、Cloudflare Vite plugin、CDN adapter 与 Images optimizer；Wrangler
启用 Workers Assets、Images 和 Cache。Production 在
`daoyuan.mayuworld.com`、Preview 在
`preview.daoyuan.mayuworld.com` 配置 `/workshop*` 与
`/workshop-static*` Routes；这些 Route 比 Wiki Custom Domain 更具体。Workshop
request plane 仍 exact-classify pathname，拒绝 `/workshop-evil` 等误匹配。

Preview/Production 至少隔离：

- Worker；
- Workflow resources；
- cache-disabled Hyperdrive configuration 与 Neon branch；
- public/private R2 data；
- canonical public object origin；
- Neon/Upstash credentials and namespaces；
- signing/encryption/HMAC keys；
- Queue resources、scheduler、WAF 与 consumer-cache transport secrets。

bindings、vars、routes、Cron 与 resource names 必须在每个 Wrangler env 重复显式声明。
部署输入从被 Git 忽略且权限为 `0600` 的 dotenv 文件读取；HMAC、keyring 与
public-key registry 等现有运行时值继续以 Dashboard 可见的 Text/JSON `vars` 上传，
不使用 Worker Secret，也不进入 Git 或日志。Neon credential 只由 Hyperdrive
configuration 持有，不进入该 runtime variable projection。

本地 `pnpm dev:workshop:cloudflare` 使用 Wrangler 官方
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE` process input，把未跟踪
Preview pooled URL 作为 local direct connection。它不进入 `.dev.vars`、artifact 或
部署变量；local mode 不经过 Hyperdrive，也不验证远端 pooling/query-cache 行为。
本地运行时的数据库、R2、密钥和信任根继续来自 `.env.cloudflare.preview`；被 Git 忽略的
`.env.cloudflare.development` 只允许声明相同的 `DAOYUAN_AUTH_ORIGIN` 与
`PUBLIC_SITE_ORIGIN`，用于把浏览器可见边界切换到规范 loopback origin。登录组合命令
先使用该隔离环境生成 Workshop vinext artifact，再由 Wrangler 在
`127.0.0.1:3001` 运行；Wiki vinext development server 作为
`127.0.0.1:3000` OAuth authority 和 Multi-Zone 入口，将 `/workshop/**` 与
`/workshop-static/**` rewrite 到 artifact upstream。该模式一次构建且没有 HMR，端口
占用时失败而不自动漂移；浏览器不得直接用 Workshop upstream origin 验证主会话。
由于该模式会把 normalized bytes 写入远程 Preview R2，根开发配置同时把 `IMAGES`
声明为 remote binding，确保 `/normalize` 使用与线上相同的 high-fidelity Images
实现；低保真本地 Images 只允许用于不持久化输出的隔离测试。

## 12. Offline replacement

Vercel 是历史实现，不是迁移期间的并行运行时。升级只采用以下单向流程：

```text
verify Cloudflare target locally and in isolated Preview
        ↓
stop historical Vercel Workshop
        ↓
resolve or discard unfinished historical Workflow runs
        ↓
start Cloudflare R2 buckets empty
        ↓
rebuild only objects required by current authoritative inputs
        ↓
verify R2 objects, pointer, signed Registry and Neon facts
        ↓
deploy and enable the Cloudflare Workshop
```

不读取、inventory 或复制历史 Vercel Blob；不能重建的历史对象接受丢弃，Neon 内容
保持原样。不实现 copy tooling、dual-write、online delta copy、traffic splitting、
Workflow instance migration 或 Vercel fallback。新运行时内部仍完整保留
idempotency、fencing、retry、recovery 与失败关闭。

## 13. Verification

- `vinext check`、typecheck、lint、module boundaries 和 deterministic build。
- local Workers route/browser tests。
- R2 adapter contract tests 与 remote Preview canary。
- Images adapter local behavior tests 与 high-fidelity remote Preview contract tests。
- Cloudflare Workflow entrypoint 使用 Node fallback runner 执行真实入口与编排代码，
  仅替换 Cloudflare 运行时边界；该套件不声称 workerd/durable lifecycle integration，
  真实 binding、持久化与 instance lifecycle 由 remote Preview canary 验证。
- Hyperdrive request-scoped Client lifecycle、Vercel Pool isolation 与 Upstash Workers
  runtime provider tests。
- upload、validation、publication、Registry browse、private download、maintenance、
  readiness 与 WAF end-to-end。
- Preview/Production resource inventory、binding/readback 与 secret isolation。
- Cloudflare application build graph 不含 Vercel adapters、`@vercel/*` production
  dependencies 或 generated Workflow machine handlers；共享 matcher 只为历史
  Vercel build 保留，Cloudflare Provider 不分类该路径。Vercel build artifact 不含
  Cloudflare bindings/adapters。

## 14. 决策日志

| 日期 | 决策 | 状态 |
| :--- | :--- | :--- |
| 2026-07-30 | Workshop 保持独立 delivery unit 并迁移到 vinext/Workers | Accepted |
| 2026-07-30 | Vercel Blob 由 R2 取代 | Accepted |
| 2026-07-30 | Workflow DevKit 由 Cloudflare Workflows 取代 | Accepted |
| 2026-07-30 | Cloudflare Pipelines 不进入 V1 | Accepted |
| 2026-07-30 | V1 保留 Neon 与 Upstash | Accepted |
| 2026-07-30 | Neon schema、表、约束和 migration lineage 全部冻结 | Accepted |
| 2026-07-30 | 每项 capability 同时保留 Vercel/Cloudflare adapters，构建显式单选 | Accepted |
| 2026-07-30 | 停机直接替换；不做双写、并行运行、任务搬迁或 Vercel fallback | Accepted |
| 2026-07-30 | 每环境独立 public/private R2 buckets；binding I/O + private presigned GET | Browser source upload 于 2026-08-26 改为 same-origin bounded body |
| 2026-07-30 | database run ID 作为 Workflow instance ID | Accepted |
| 2026-07-30 | path Routes + custom Worker entry 组成同源 ingress/runtime | Accepted |
| 2026-07-30 | Cache API + waitUntil + KV + Cron + WAF 取代其余 Vercel 能力 | Access 部分于 2026-08-10 被取代 |
| 2026-07-30 | Cloudflare Images 取代 Workshop runtime Sharp | Accepted |
| 2026-07-30 | 不复制历史 Blob；R2 从空存储启动并按权威输入重建 | Accepted |
| 2026-08-08 | Cloudflare PostgreSQL 改用 request-scoped `pg.Client` + cache-disabled Hyperdrive + Neon unpooled endpoint | Accepted |
| 2026-08-10 | Preview/Production access KV 由共享 Cloudflare Flagship app/binding 取代 | Accepted |
| 2026-08-14 | rebaseline 以持久化数据库 fence、精确 R2 purge、兼容 Worker checkpoint 和可恢复 state machine 执行 | Accepted |
| 2026-08-26 | Browser source upload 改为 3 分钟 same-origin bounded body，只由 Worker binding 写 canonical；cleanup normal path 使用 Queue immediate continuation，Cron 只 reconciliation | Local implementation；远端 cutover/deploy 尚未授权 |

## 15. Preview 部署事实（2026-08-02）

- `daoyuan-workshop-preview` 版本
  `336772fc-ba0d-4a91-8c41-121fb544739e` 已部署；部署回读两条 path Route、
  `10 */2 * * *` Cron 与 validation/publication Workflow triggers。
- 匿名 HTTP readback：`/workshop` 为 `200`、`/workshop/api/healthz` 为 `204`、
  Worker static asset 为 `200`；未授权 maintenance 为 `401`，Preview `readyz` 按契约
  为 `404`。
- Preview 核心业务表经逐表核对均为 `0` 行，两只 Preview R2 bucket 均为 `0` 对象；
  当时使用、现已退役的 standalone empty-Registry operator 只在这些条件成立且没有 active
  Registry work/non-bootstrap history 时，事务锁内清理 5 张 Registry 派生表并重置
  generation/queue 序列。执行结果为旧派生账本 `7 -> 0`，没有修改 schema、migration
  lineage 或核心业务数据。
- Cloudflare maintenance 随后从当前 Neon 权威事实生成 generation `1`：public R2 仅有
  一个 641890-byte Index，private R2 仅有一个 596-byte `current.json`；Neon 仅有一组
  succeeded request、verified object、current snapshot 与 revision `0` head。公开
  `current.json`、Index 和 `/workshop` 均为 `200`，Index `packages` 为 `0`；重复
  maintenance 返回 `descriptor_fresh`，没有产生重复对象或账本。
- 本轮没有复制历史 Blob、停止或部署 Vercel、修改 WAF/DNS 或部署 Production。

当前实现不再保留这个 reset-only operator；空 Registry 初始化由 database rebaseline 在只读 fence
内通过 Registry metadata Queue 发布并完成精确认证，不能从上述历史事实推断旧命令仍受支持。

## 16. Production 正式部署事实（2026-08-03）

本节只记录 2026-08-03 的历史 readback。自 2026-08-26 的本地 current-only 实现起，Asset 与 Publication cleanup
HTTP maintenance routes 已退役；正常清理由三条 Queue 拥有，两小时 scheduled handler 只做 Outbox reconciliation、
overdue observation 与既有 Registry maintenance。该变更尚未部署，远端事实仍需在另行授权后更新。

- `daoyuan-workshop` 已部署到 `daoyuan.mayuworld.com/workshop*` 与
  `/workshop-static*`，当前验证版本为
  `47528c15-0d9e-443b-9917-b6c16f7174f5`；Vercel Production deployment 未部署、
  提升或替换。
- Production Workshop 业务表在确认无 package/release/publication/active work 后归零，
  schema 与 Drizzle migration lineage 保留；public/private R2 从空状态重建为一个
  641890-byte Index 与一个 `current.json`，descriptor `contentBaseUrl` 固定为
  `https://workshop-objects.daoyuan.mayuworld.com/`。
- `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` 是公开 R2 信任边界；private R2 不存在 public
  origin 变量或 custom domain，只通过 `WORKSHOP_PRIVATE_OBJECTS` binding 与 exact-object
  S3 presigned capability 访问。
- Registry、Authoring、Downloads 三项受保护 Production readiness 均为 `204`；assets、
  publication-cleanup 与 registry 三条真实 maintenance route 均为 `200`，重复 Registry
  maintenance 返回 `descriptor_fresh`。Cron Trigger 仍为 `10 */2 * * *`，scheduled
  handler 复用同一组 service composition。
- Production R2 私有对象 URL 带 provider namespace/bucket 前缀；readiness 复用统一
  provider-neutral canonical private URL 校验，不再假设 Vercel Blob 的 pathname 形态。
- Worker 当前 20 个运行时字符串均为 `plain_text` binding，`secret_text` 为 `0`；四个
  JSON/keyring 值由 dotenv 原样解析，未经过 shell `source`/`eval`。Workshop 的 3 条
  custom WAF 与 1 条 artifact rate-limit 已生效；Free 套餐的 zone 级 rate-limit 数量
  上限不允许再增加 Wiki rate-limit，应用层 Redis limiter 仍是权威限流。
- 正式切换后的首个真实 Cron 在 `2026-08-03T04:10:28Z` 执行，Cloudflare invocation
  `outcome` 为 `ok`、无 exception，并记录 `workshop-maintenance completed`；空库下 assets
  expiry、GC 与 publication cleanup 均领取 `0` 项。旧部署的连续 Cron 错误来自 shell/env
  链路截断 JSON/keyring 后，scheduled composition 无法加载 Registry 签名配置。

## 17. Preview rebaseline 与兼容部署事实（2026-08-14）

- 固定 Preview operator 对 Neon project `polished-frog-76125629`、Worker
  `daoyuan-workshop-preview`、Hyperdrive `6b1b4100c5ed44729f85372639074d42`、两条 Preview
  Workflow 和两只 Preview R2 bucket 做 provider readback，并核对 Production counterpart
  不碰撞。执行前 active Workflow、non-idle database client、open transaction 和非终态 work
  全部为 `0`。
- operation `938019e5-bcd4-4eb3-894e-f58f7d77671c` 先完整分页固定并清空 public/private R2，
  回读为空后才 reset 旧 15-entry/46-table database lineage、应用 2-entry/42-table target。
  database default read-only、fresh-connection probe、版本化 control record 和 advisory lock 共同
  形成跨进程恢复 fence；首次运行在 Worker compatibility checkpoint 安全停止。
- 部署 `e8b20381-5598-457c-8f65-a7125da1077f` 的 version
  `d48f354c-e6d1-4abf-8b6a-aa59470e48aa` 接管 100% traffic，并带精确
  `workshop-db-01da66d04d6e157207cb21e39d67ba2a` tag。operator 随后从 checkpoint 恢复，
  没有重复 purge/reset/migration；受限 Registry write window 复用唯一 publisher 重建合法空
  Registry。
- 完成态 public R2 只有一个 641890-byte Index，private R2 只有一个 593-byte
  `current.json`；Neon head/snapshot/descriptor/index object/publication request 各 1，状态分别
  满足 current/published/verified/succeeded 契约，不存在 missing ledger 或 unledgered object。
- health 为 `204`、Preview readiness 按匿名契约为 `404`、公开 Registry pointer 与 packages API
  均为 `200`。绑定到该 Worker version 的实时 tail 捕获上述公开请求，全部
  `outcome=ok`、无 exception/log error。用户明确把本轮验收收敛为正常验收，因此不执行需要
  Discord 身份的 create/upload/publish 集成烟测。
- 完成后的只读 operator 结果是 `complete/idempotent-verify-only`、无 blocker；control schema、
  临时 guard 和 database default read-only 均已恢复。Production Worker、database、Hyperdrive
  与 R2 未执行 rebaseline 或 deployment。
