# Workshop vinext / Cloudflare 迁移规格

> 状态：Accepted；Cloudflare Preview/Production、空 Registry/R2 重建、
> Workflow/Images E2E、WAF 可用规则、正式切换与 Workshop 发布已完成
>
> 创建日期：2026-07-30
>
> 最近更新：2026-08-30
>
> 决策依据：
> [`../decisions/2026-07-30-workshop-vinext-cloudflare.md`](../decisions/2026-07-30-workshop-vinext-cloudflare.md)
> 与
> [`../decisions/2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)
>
> 目标架构：
> [`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)

本文定义 `apps/workshop` 从 Next.js/Vercel 迁移到 vinext/Cloudflare Workers 的
行为保持、Provider 替换和验收边界。平台实现直接采用 Cloudflare/Workers 最佳实践；
Vercel 与 Cloudflare implementations 同时保留，具体 artifact 由构建入口显式单选。

Workshop 发布后的 schema、migration 与历史 reader 生命周期不由本迁移规格中的一次性 cutover
决定，统一遵循 [`schema-evolution.md`](./schema-evolution.md) 与
[`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## 1. 已确认目标

1. `apps/workshop` 保持独立 delivery unit，使用 vinext/Vite 构建并部署到独立
   Cloudflare Worker。
2. Vercel Blob 替换为 R2；应用继续通过 Workshop-owned object storage ports
   使用 public/private 能力。
3. Workflow DevKit 替换为 Cloudflare Workflows；validation 与 release publication
   继续是两条独立 durable execution。
4. Cloudflare Pipelines 不承担发布编排，也不进入 V1。
5. Neon PostgreSQL 与 Upstash Redis 保留。Neon 现有 schema、表、约束、索引和
   migration lineage 冻结；transaction、keyspace、TTL、limiter 与数据 authority
   不变。
6. 现有 Workshop URL、API、Auth/Cookie、RBAC、DPoP、Registry wire、`.dymod`、
   object identity、发布 fencing、DOM/CSS 与公开命令保持。
7. Vercel Runtime Cache、Flags、Cron、Protection、Firewall、平台 header/env 和
   observability 也属于迁移范围。
8. 远端 Cloudflare/Vercel/Neon/Upstash/DNS/monitor 修改不由本地迁移隐式授权。
9. Vercel 作为可构建的历史 Provider 与行为参考；允许停机升级，不设计双写、双轨、
   流量灰度、in-flight Workflow 搬迁或运行时回退到 Vercel。
10. Workshop runtime `sharp` 替换为 Cloudflare Images binding；现有 `sharp-*`
    normalizer values 因 Neon 数据边界冻结而保留为 provider-neutral 兼容标识。
11. 每项平台能力使用独立窄 port，并提供 Vercel/Cloudflare adapters；不建立全局
    大而全 Provider interface、service locator 或运行时自动探测。
12. 历史 Vercel Blob 对象不迁移；Cloudflare R2 从空 buckets 启动，需要的对象只从
    当前权威输入重新生成。

## 2. 当前平台依赖清单

| 责任 | 当前实现 | 迁移要求 |
| :--- | :--- | :--- |
| Framework/build | Next.js、`next build`、Vercel Project | vinext/Vite + Cloudflare Vite plugin + custom Worker entry |
| Object storage | 两个环境各自的 public/private Vercel Blob stores | 每环境独立 public/private R2 buckets |
| Browser upload | `@vercel/blob/client` token + completion callback | exact-key presigned R2 `PUT` + binding `HEAD` completion |
| Public delivery | Blob URL、download URL、public origin | public R2 custom domain；`r2.dev` 关闭 |
| Private delivery | Vercel Blob signed download URL | exact-object short-lived presigned R2 `GET` |
| Mutable pointer | private `current.json` create-if-absent + ETag CAS | R2 conditional put with exact conflict semantics |
| Durable execution | Workflow DevKit + Vercel World | Cloudflare Workflows bindings |
| Build-generated routes | Vercel build 的 `/.well-known/workflow/**` | Cloudflare build 清理 handlers；共享 matcher 仅服务历史 Vercel Provider |
| Image processing | native `sharp` normalization/reverification | Cloudflare Images binding + versioned output profiles |
| Runtime cache | `@vercel/functions#getCache` | provider-neutral port + Workers Cache API |
| Background refresh | `next/server#after` | `cloudflare:workers#waitUntil` adapter |
| Preview/Production access | Flags SDK Vercel adapter | native Cloudflare Flagship binding；同 key、raw Discord ID targeting、fail closed |
| Maintenance | 三条 Vercel Cron，每两小时 | 每环境 Cron Trigger + direct service calls |
| Preview relay | Vercel Protection bypass header | 删除 relay；Preview 自己调度，手动 route 使用独立 secret |
| Artifact edge policy | Vercel Project Firewall + emergency stop | Cloudflare WAF Rulesets/rate limiting |
| Cache response policy | `Vercel-CDN-Cache-Control`、`Vercel-Cache-Tag` | `Cloudflare-CDN-Cache-Control` + `Cache-Tag` |
| Request/deploy identity | `x-vercel-id`、`VERCEL_ENV` | validated `CF-Ray` + `DAOYUAN_ENVIRONMENT` |
| Database | Neon serverless + Drizzle | 保留并验证 workerd runtime |
| Limiter/counts | Upstash Redis REST | 保留现有 HTTP provider 与 contract |

该表是目标 replacement baseline，不授权创建资源或部署。

## 3. 范围

### 3.1 范围内

- `apps/workshop` 的 dev、build、preview/start、Workers artifact 与 Wrangler config。
- `/workshop`、`/workshop/**`、`/workshop/api/**` 与
  `/workshop-static/**` 的完整 route closure。
- Route Handlers、RSC/SSR、metadata、image optimization、proxy/access gate、
  security headers 与 cross-zone navigation。
- public/private object storage、browser uploads、Registry publication、private
  artifact download、cleanup 与 readiness。
- validation 与 release publication Workflows、dispatch、retry、failure persistence、
  status reconciliation、tests 与 observability。
- Images normalization/reverification、Runtime Cache、background refresh、Production
  access、scheduled maintenance、WAF/rate limit、emergency stop 和 environment identity。
- Preview/Production 隔离、空 R2 重建与 verification。

### 3.2 范围外

- 把 Workshop source 合并进 Wiki Worker 或允许 app-to-app source imports。
- 用 D1 替换 Neon，或改变 Workshop database migration lineage。
- 修改任何 Neon schema/table/column/constraint/index，新增平台切换状态表，或生成
  新数据库 migration。
- 用 KV、Durable Objects 或 Queues 替换当前 Upstash business authority。
- 修改 Registry、ReleaseDocument、`.dymod`、Auth、DPoP、Widget 或 HTTP schema。
- 以 Cloudflare Pipelines 代替 durable execution。
- 在本地 build/deploy 中发布 CDN 或写远端 Provider。
- 未经单独授权修改现有 Vercel deployments、domains、environment 或 data。

## 4. 行为保持契约

迁移必须保持：

- route pathname、method、status、body、headers、redirect、canonical 和 asset URL
  语义；
- Workshop disabled 时在任何 Auth、route、database、R2、Workflow、Redis、Flagship 或 Images
  I/O 前失败关闭；
- primary/embed Cookie 分区、Wiki-origin session、RBAC、same-origin mutation guard、
  DPoP、download envelope 和 limiter；
- Draft、Submission、Registry、ReleaseDocument、`.dymod` 与 maintenance transport
  的 schema lineage、Zod decoding、canonical JSON、hash 和签名；
- publication attempt、generation、workflow run fence、request queue、pointer CAS、
  durable finalization、failure record 和 recovery；
- public immutable object identity、private object fact、ETag/version-aware cleanup、
  readback verification 与 readiness fresh-read；
- Registry browser generation pinning、SWR identity、DOM/BEM/CSS、焦点、手势与
  responsive behavior；
- Neon transaction、lease、query budget 与 Upstash key/TTL/atomic limiter 语义；
- 公开 pnpm command 名称；Provider-specific implementation command 可以增加，但不能
  让已有本地验证入口静默失效。

Provider URL、ETag 与 request ID 可以改变物理格式，但进入业务层前必须归一化为现有
contract 可表达的 opaque identity。若持久化形状必须改变，先遵循
[`schema-evolution.md`](./schema-evolution.md) 定义 reader、writer 与 migration。

### 4.1 Provider Pattern 约束

- ports 按 object storage、workflow、image、cache、background work、access、
  scheduler 等真实 capability 拆分；
- Vercel 与 Cloudflare adapters 只依赖各自 SDK/bindings，业务模块不得直接 import；
- Vercel build 只装配 Vercel adapters，Cloudflare build 只装配 Cloudflare adapters；
- provider selection 必须由明确 build condition/entry 完成，配置缺失或冲突时失败；
- 禁止 dual write、read fallback、按 hostname/token/binding 猜测 provider，以及捕获
  Provider 异常后切换实现；
- 共用 domain codecs、services、fencing 和 tests；只对 provider-specific transport
  保留窄 adapter tests。

当前实现使用 package conditional imports 表达 capability 选择，并在 vinext/Vite 的
所有 build environments 上应用 exact Cloudflare aliases；Next build 使用默认
Vercel targets。Cloudflare 构建前只清理 WDK ignored generated routes/types，避免上一次
Vercel build 污染新的 route graph。

## 5. vinext / Workers 兼容验收

| 能力 | 当前使用 | 验收 |
| :--- | :--- | :--- |
| App Router | nested layouts、route groups、dynamic routes | build 与真实导航等价 |
| Route Handlers | public/admin/internal/readiness APIs | method、body、headers、Cookie 等价 |
| Proxy | zone gate、Provider-specific Workflow machine、Preview/Production access | Vercel 保留 WDK 分类；Cloudflare 分类恒 false，其余策略等价 |
| Multi-Zone | `/workshop*` 与独立 asset prefix | hard navigation 与 asset isolation 等价 |
| Images | Registry remote assets、Sharp normalization | Images optimizer/binding；行为等价，bytes 由新 version 标识 |
| Node APIs | crypto、Buffer、ZIP、database clients | `vinext check` + Workers runtime 验证；生产图不含 Sharp |
| Build budgets | route trace、bundle、Workflow routes | 建立 Workers 对应 budgets，不照搬无效指标 |

`vinext check` 成功和 production build 成功都不是完成条件。Workshop 的真实 browser、
upload、publication、download 与 maintenance flow 必须在 local Workers runtime 和
远端 Preview 分层验证。

### 5.1 Image normalization

- `IMAGES` binding 只在 Workshop image adapter 中访问；domain 与 persistence 不依赖
  Cloudflare types。
- source 仍只接受 JPEG、PNG、WebP，并在 transform 前执行 signature、MIME、static-only、
  10 MiB、40 MP 与 8192 edge 检查。
- 主图继续 `fit: scale-down` 到 4096 edge：所有 managed image 统一输出现有
  ordinary-image `quality: 100` WebP；LQIP 输出不超过 10 edge 的 quality 70 WebP。
- Images 对 WebP 丢弃 metadata 并应用源图 orientation；adapter 仍校验输出 MIME、
  dimensions、8 MiB cap、SHA-256、完整可解码性与 bounded blur Data URL。
- Neon schema、check constraints 与 writer/reader 只接受统一的
  `static-lossless-webp-v3` token，上传 intent 不保存图片编码 purpose。该 token
  不能据此推断 Provider engine；不同 Provider 的实际 bytes 由 SHA-256 identity
  区分，未知未来版本失败关闭。
- 低保真本地 Images 实现只用于不持久化输出的快速单元反馈；会写远程 Preview R2 的
  artifact preview 使用 remote binding，输出 profile 与异常输入继续由 high-fidelity
  remote Preview contract test 验证。

## 6. R2 迁移验收

### 6.1 Physical layout

- Preview 与 Production 各有一个 public bucket 和一个 private bucket，共四个 bucket。
- Wrangler 每个环境使用相同 logical binding names 指向不同 bucket；不共享 object、
  API credential、custom domain 或 CORS。
- public bucket 只读公开且使用环境专属 custom domain；`r2.dev` 关闭。
- private bucket 不配置 public custom domain 或 `r2.dev`；authoring source、private
  artifact 与 mutable pointer 全部留在 private bucket。
- R2 S3 access key/secret 只用于 Worker 内通过 `aws4fetch` 生成 presigned URL，按
  bucket 最小授权并存入 Worker secret；普通 server I/O 一律用 binding。

### 6.2 Server binding

- R2 binding 只在 platform composition root 访问。
- `get`、`head`、`put`、`delete`、fresh read 与 Registry pointer operations 继续
  实现现有 Workshop ports。
- bounded bodies、deadline、AbortSignal、content type/disposition/cache metadata、
  ETag/version 与 readback hash 继续验证。
- immutable write 仍是 create-or-verify；lost response 只能在 exact object readback
  成功时视为成功。
- `current.json` bootstrap 必须是 create-if-absent，更新必须是 exact ETag CAS；
  conflict 返回业务可识别结果，不能 last-write-wins。
- immutable object key 的所有 create path 都必须拒绝覆盖。cleanup 先 `HEAD` 校验
  expected ETag，再删除该 write-once key；mutable pointer 不进入通用 delete path。

### 6.3 Public objects

- Production 不使用 `r2.dev`。
- public objects 使用受控 custom domain；canonical origin 必须按
  环境显式配置，不能从 binding、bucket 或 request hostname 猜测。
- public bucket CORS 只允许对应环境的 canonical Workshop origin 和 `GET`；浏览器
  直接读取 content-addressed Index/公开对象不得依赖通配 origin。preview bucket 额外
  允许本地同源组合预览的 `http://127.0.0.1:3000`，以及 workshop dev 的
  `http://127.0.0.1:3001` 与 `http://localhost:3001`，
  production bucket 保持仅 canonical origin。
- immutable release objects 与 mutable pointer/route 使用不同缓存策略；JSON、`.dymod`
  和其它非默认 cacheable 类型必须有显式 Cloudflare Cache Rule。
- public custom domain 不得暴露 private bucket、private prefix 或可列举入口。

### 6.4 Browser upload

`@vercel/blob/client` protocol 不保留。Worker 使用 `aws4fetch` 生成 R2 S3
presigned `PUT`。Provider capability 必须固定：

- exact server-chosen pathname；
- `PUT` method；
- signed `Content-Type`；
- short expiry；
- signed `If-None-Match: *` write-once precondition。

application upload intent 继续绑定 authenticated Workshop principal、draft/revision、
purpose、declared type 与 maximum bytes。Presigned URL 是 bearer capability，bucket
CORS 只允许 canonical Workshop origins、private download 的 `GET`、upload 的 `PUT` 与所需
headers，并只暴露客户端完成协议读取的 `ETag`；同一 URL 可在过期前
重放，因此 completion 必须通过 private binding `HEAD` 校验 exact pathname、ETag、
实际 bytes/type、ledger 与 intent，再执行 idempotent normalized-image state transition。
失败或超限 object 只按 write-once key 清理。

### 6.5 Private download

private `.dymod` 继续由 Workshop 签发短期 download envelope。private bucket 不配置
public custom domain 或 `r2.dev`，也不提供 bucket listing。Envelope 中的 capability
是 S3 API hostname 上的 exact-object presigned `GET`，必须保持现有无
Cookie/Auth/DPoP 的第二跳语义、短 TTL 与 limiter。

### 6.6 Data continuity

升级前停止历史 Vercel Workshop，不再接受新的上传、验证或发布。Cloudflare R2 buckets
从空状态启动，不读取、inventory 或复制历史 Vercel Blob：

- 仍需提供的对象从当前权威输入按现有确定性流程重新生成；
- Registry pointer 与 signed descriptor 在重建完成后生成并 fresh-read 验证；
- 无法重建的历史 object 接受丢弃；Neon schema 与表内容不为此改写；
- 未完成的 Workflow DevKit instance 不迁移到 Cloudflare Workflows；由现有 Neon
  业务状态决定废弃、失败记录或在新 Workflow 中重新发起。

不实现一次性复制工具、增量复制、双写、Provider reconciliation daemon 或 Vercel
fallback。

## 7. Cloudflare Workflows 迁移验收

### 7.1 Workflow classes

至少保留两个独立 binding/class：

- `WorkshopValidationWorkflow`；
- `WorkshopReleasePublicationWorkflow`。

Route/application service 通过 provider-neutral dispatcher port 创建实例，不直接把
Cloudflare binding 传入 domain。dispatcher 使用现有数据库生成并已验证的 run ID
作为 Cloudflare instance ID（满足 Provider 100-character cap），把 duplicate create
或 create-response-lost 归一化为对同一实例的查询，不生成新 run。

### 7.2 Durable steps

- 每个当前 `use step` operation 映射为 deterministic `step.do()`；
- step name 是稳定 replay key，不能包含时间、随机数或 deploy hash；
- 所有数据库、R2、crypto、build、validation 与 failure persistence side effects
  留在 steps 内；
- orchestration 只依赖 event payload 与已持久化 step output；
- dynamic asset batches 保持确定性顺序和现有 concurrency cap；
- step input/output 继续使用当前 versioned codecs，从 `unknown` decode；
- 单步与总实例 state 必须满足 Cloudflare limits，binary artifact 留在 R2。

### 7.3 Retry 与 failure

- 当前 transient classifier、`retryAfterMs` 与 max-attempt 语义必须显式映射到
  Cloudflare retry config；
- permanent input/schema/fence failure 使用 non-retryable failure；
- Provider retry 不能绕过 domain claim、lease、generation 或 object idempotency；
- 业务 failure 已成功持久化后，Workflow engine 的终态不能覆盖数据库记录；
- duplicate dispatch、create response lost、step response lost、instance restart、
  retry exhausted 与 cleanup status query 都有 regression coverage。

### 7.4 Instance lifecycle

数据库继续是长期状态与审计事实源。Cloudflare completed instance state 的有限 retention
只用于短期诊断；application UI、cleanup 和 recovery 不能要求 Provider 永久保留 run。

Provider status 只映射为短期 operational state；任何实现都不删除现有 database
fence，也不把 Provider status 扩张为业务状态机。deployment version changes 不触发
Provider rollback；兼容性只由 versioned event/step codecs、Neon fence 与当前 writer
contract 负责。

### 7.5 Testing

- 纯 step/domain behavior 继续在最窄单元层验证；
- Cloudflare entrypoint 使用 Node fallback runner + `WorkflowStep` harness 验证真实入口类
  的步骤顺序、retry limit/delay 与 `NonRetryableError` 映射；当前 Miniflare pool 不支持用
  synthetic `ExecutionContext` 直接构造 `WorkflowEntrypoint`，因此不把该组测试表述为
  durable lifecycle integration。Vercel Provider 继续使用 `@workflow/vitest` 验证其
  adapter；
- 真实 Preview 验证 instance create、retry、fatal failure、status、logs 与 deploy
  后行为，并承担 Cloudflare binding/durable lifecycle 门禁；
- 不重复测试已由 database/provider integration 覆盖的同一不变量。

## 8. 其它平台能力迁移门禁

| 能力 | 目标约束 |
| :--- | :--- |
| Cache | rankings 的 provider-neutral port 使用 `caches.default`、canonical synthetic Request、versioned JSON Response 与现有短 TTL；Cache API 每 colo 且非 authority |
| Background | `waitUntil()` 只执行已有 best-effort rankings cache write，并保留 deadline/observability；关键写入不得脱离响应 |
| Access flag | Preview/Production 使用 `WORKSHOP_ACCESS_FLAGS` 原生 Flagship binding；共享 app 与兼容 key `workshop-production-access`，以 verified raw Discord ID 作为 `userId`；代码 fallback 为 false，details error/异常失败关闭；2026-09-11 核验生产控制面默认 `on=true`、无定向规则，已全量放行有效 Discord 会话，证据见[准入规格 §0](./workshop-production-access-gate.md#0-当前线上状态与核验依据)；Development 无 I/O 放行 |
| Scheduler | Preview/Production 各配置 `10 */2 * * *` maintenance Cron 与 `*/10 * * * *` Workflow recovery Cron；前者补发 cleanup/Registry reconciliation，后者只恢复带持久 fence 的过期 Publication/Validation Workflow |
| Manual maintenance | 保留精确 route 与公开命令；每环境使用独立应用 secret，命令显式选环境；删除 Production-to-Preview relay 和 Protection bypass |
| WAF | Rulesets API 管理 exact artifact route/method、50/10s rate limit 和默认关闭的 emergency block；JA4 可用时与 IP 组合，否则使用 IP，应用 subject limiter 保持 |
| Cache headers | `Cloudflare-CDN-Cache-Control` 与 `Cache-Tag` 取代 Vercel-only headers；private/no-store 继续使用标准 `Cache-Control` |
| Request identity | 校验并 bounded copy `CF-Ray` 作为 operational label；不记录 token、presigned URL 或正文 |
| Environment | `DAOYUAN_ENVIRONMENT=development|preview|production`；未知值失败关闭，不读取 `VERCEL_ENV` |
| Observability | Workers Logs + 现有 structured monitoring + Better Stack；Workflow dashboard 只负责短期 instance 诊断 |

## 9. Build、部署与路由

- Cloudflare Worker 是 Workshop runtime origin；Wiki 与 Workshop 仍独立 build/deploy。
- 最终用户 pathname 与 canonical origin 不改变。
- `/workshop-static/**` 必须保持独立 asset namespace。
- Workshop Wrangler 使用 custom Worker entry：同一 module 导出 `fetch`/`scheduled`
  handlers 与两个 `WorkflowEntrypoint` classes；普通 HTTP 委托
  `vinext/server/fetch-handler`。
- Production 在 `daoyuan.mayuworld.com`、Preview 在
  `preview.daoyuan.mayuworld.com` 使用更具体的 Worker Routes 接管
  `/workshop*` 与 `/workshop-static*`；Routes 优先于 Wiki Custom Domain Worker。
  Workshop 自身仍执行 exact pathname ownership 与 zone flag fail-closed，不能把
  edge route 当唯一防线。
- Preview/Production 使用独立 Worker、Workflow bindings、R2 data、runtime vars 和
  environment identity。
- static assets 使用 Workers Assets binding；Next image optimization 使用 Images
  binding。Workers cache 在 Wrangler 中显式启用。
- bindings、vars、routes、Cron 与 resource names 在每个 Wrangler env 显式声明；所有
  runtime 值从未跟踪的 dotenv 输入读取并作为 Dashboard 可见的 Text/JSON `vars` 上传，
  不使用 Worker Secret。
- V1 使用 Wrangler-owned configuration；远端 provisioning 与 deployment 只通过
  显式、target-scoped 的 Provider deployment command 执行。
- 任何 build/deploy 不得写 R2 业务对象、迁移数据、修改 WAF 或切换域名。

## 10. 停机升级门禁

升级按单向、离线顺序执行：

1. 先完成 deterministic local build、local Workers/R2 tests 与 Workflow entrypoint
   orchestration tests。
2. Preview 资源与 Production 完全隔离。
3. 停止历史 Vercel Workshop 的写入和任务创建。
4. 处理或明确废弃未完成的 Workflow DevKit instance。
5. 使用空 R2 buckets，从当前权威输入重建仍需提供的对象。
6. 验证 R2 pointer、signed Registry 与可重建 Neon facts 一致；不改 Neon schema
   或表内容来掩盖缺失历史 object。
7. 部署并验证 Cloudflare Workshop；不建立 Vercel fallback。
8. 每个远端步骤需要独立授权，并在写入后 readback。

## 11. 完成定义

- Cloudflare application source/build graph 不依赖 `@vercel/blob`、
  `@vercel/functions`、`@flags-sdk/vercel`、Workflow DevKit、Vercel Cron、
  Protection bypass、Vercel cache headers 或 Vercel Firewall tooling；Workshop
  application/provider code 只读取 `DAOYUAN_ENVIRONMENT`。vinext 自身的 Next
  compatibility internals 不作为 Provider 选择边界。Vercel Provider 源码与独立
  build 保留。
- Vercel build graph 不包含 Cloudflare bindings/adapters；两个 artifact 都只装配
  一组 Provider。
- Cloudflare build 不生成 `/.well-known/workflow/**` handlers，也不把它们列入 route
  inventory/build trace；共享 proxy matcher 与 Vercel classification 继续支持历史
  Vercel build。
- R2、Cloudflare Workflows、cache/background、access、scheduler、WAF、environment 与
  observability 均有 owning adapter、配置和验收证据。
- 所有行为保持契约与本地门禁通过。
- Cloudflare Preview/Production 端到端通过；正式 ingress 已切换并完成验证。
- 当前事实源同步更新；没有待定历史数据迁移问题。

### 11.1 本地实现证据（2026-07-30）

- `pnpm check`、`pnpm build` 与独立 `build:vercel` 通过；
- Turbo workspace build 以 `DAOYUAN_WORKSHOP_PLATFORM_PROVIDER` 严格单选；deployment
  lifecycle 的公开命令和 CLI 参数显式包含 Provider 与 Preview/Production target；
- Vercel deployment 使用 `pull → build → deploy --prebuilt`，Cloudflare deployment
  使用 target-aware Turbo/vinext build → generated Wrangler artifact → 权限为 `0600`
  的 dotenv/materialized Wrangler config；两端都支持 prepare/publish 分阶段和一体化 deploy；
- Turbo hash 纳入 Provider、target 与 Cloudflare environment identity，Vercel
  build command 恢复 `@daoyuan/workshop...` dependency graph；不同 artifact 不共享
  cache identity；
- `vinext check` 为 98% compatible、0 issues，唯一 partial 是已由 Cloudflare
  Images optimizer/binding 承接的 Next image optimization；
- Cloudflare artifact 不含 `@vercel/blob`、`@vercel/functions`、
  `@flags-sdk/vercel`、`x-vercel-id` 或 WDK route handlers；Vercel artifact 不含
  `cloudflare:workers` 或 `cloudflare:workflows`；
- 本地 Wrangler production artifact 已装载 R2、Flagship、Images 与两条 Workflows
  bindings；`/workshop/api/healthz` 返回 `204` 和
  `Cloudflare-CDN-Cache-Control`，`/workshop` 返回 `200`；
- `apps/workshop/drizzle/**` 与 `apps/workshop/src/platform/database/schema/**`
  没有变更。

2026-08-02 已部署 Cloudflare Preview Worker 与其当时所需的 runtime bindings、Images、Assets、
Cron、Workflow triggers、secrets 和两条 path Routes；基础 HTTP readback 通过。
Preview 核心业务表与两只 R2 bucket 经精确核对均为空后，受保护的 Preview-only
运维命令在事务锁内清理旧空 Registry 派生账本、重置两条 Registry 序列，再由已部署
maintenance 从 Neon 当前权威事实生成 generation `1`。最终 R2 对象闭包严格为一个
public Index 与一个 private pointer，Index `packages` 为 `0`；Neon 严格为一组
succeeded request、verified object、current snapshot 与 head，重复 maintenance
幂等返回 `descriptor_fresh`。没有修改 Neon schema/migration lineage 或核心业务数据，
没有复制历史 Blob、停止或部署 Vercel、修改 WAF/DNS。

2026-08-03 已在 `daoyuan.mayuworld.com` 完成 Cloudflare Production 正式部署，
Production Workshop 业务数据经空状态门禁后归零，保留 schema/migration lineage；
Production R2 重新生成一个 signed Index 与一个 private pointer，公开 Registry origin
固定到 `workshop-objects.daoyuan.mayuworld.com`。真实 Workflow/Images E2E 已通过，
三项 readiness 为 `204`，三项 maintenance 为 `200`，Registry 重复维护返回
`descriptor_fresh`。Vercel Production deployment 版本未修改；正式 DNS/Worker ingress
已切换。Workshop 的 3 条 custom WAF 与单条 artifact rate-limit 已生效；Free 套餐不允许
同一 zone 增加更多 rate-limit rules，Wiki 继续以应用层 Redis limiter 作为权威限流。
正式切换后的 `2026-08-03T04:10:28Z` Cron invocation 为 `outcome: ok`、无 exception，
并完成三项 maintenance composition；旧部署因 shell/env 链路截断 JSON/keyring 而失败，
当前 dotenv 读取链路已消除该错误。

## 12. 决策日志

| ID | 决策 | 状态 | 当前推荐 |
| :--- | :--- | :--- | :--- |
| WCF-001 | 目标 compute/storage/orchestration | Accepted | vinext Worker + R2 + Cloudflare Workflows |
| WCF-002 | Cloudflare Pipelines 是否参与 V1 | Accepted | 不参与 |
| WCF-003 | Neon/Upstash 是否随 V1 迁移 | Accepted | 保留现有 Provider |
| WCF-004 | 迁移与运行时替换拓扑 | Accepted | 停机直接替换；无双写、并行运行、线上任务搬迁或 Vercel fallback |
| WCF-005 | 历史 Blob 数据保留范围 | Accepted | 不迁移；R2 从空状态开始并按权威输入重建 |
| WCF-006 | R2 物理布局与 capability transport | Accepted | 每环境 public/private buckets；binding I/O + presigned PUT/GET |
| WCF-007 | Workflow identity/retry/versioning | Accepted | database run ID + stable steps + explicit retry/non-retryable failure |
| WCF-008 | 同源 ingress 与 Worker composition | Accepted | path Routes + custom Worker entry |
| WCF-009 | Cache/access/scheduler/security | Accepted / amended 2026-08-10 | Cache API + waitUntil + Flagship + Cron + WAF |
| WCF-010 | Runtime image processing | Accepted | Cloudflare Images + 冻结的 normalizer 兼容标识 |
| WCF-011 | Provider composition | Accepted | 每项 capability 双 adapter；构建显式单选，无双写/自动探测/fallback |
| WCF-012 | Neon 数据边界 | Accepted | schema、表、约束、索引和 migration lineage 全部冻结 |

后续只询问无法由代码和平台最佳实践决定的产品或数据取舍；R2 物理布局、Workflow
identity/versioning、ingress、cache/security 与 environment 配置直接按最佳实践收敛。

## 13. 外部依据

- [vinext](https://github.com/cloudflare/vinext)
- [Cloudflare Workers routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)
- [Cloudflare R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/)
- [Cloudflare R2 public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/)
- [Cloudflare R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)
- [Cloudflare R2 S3 compatibility](https://developers.cloudflare.com/r2/api/s3/api/)
- [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/)
- [Cloudflare Images features](https://developers.cloudflare.com/images/optimization/features/)
- [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)
- [Cloudflare Workflows rules](https://developers.cloudflare.com/workflows/build/rules-of-workflows/)
- [Cloudflare Workflows limits](https://developers.cloudflare.com/workflows/reference/limits/)
- [Cloudflare Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/)
- [Cloudflare `waitUntil`](https://developers.cloudflare.com/workers/runtime-apis/context/)
- [Cloudflare Flagship binding](https://developers.cloudflare.com/flagship/binding/)
- [Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [Cloudflare WAF rate limiting](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- [Cloudflare environment variables and secrets](https://developers.cloudflare.com/workers/configuration/environment-variables/)
- [Cloudflare Pipelines](https://developers.cloudflare.com/pipelines/)
