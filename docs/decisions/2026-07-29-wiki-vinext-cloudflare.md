# ADR：Wiki 采用 vinext 与 Cloudflare Workers

> 状态：Accepted
>
> 日期：2026-07-29
>
> 后续修订：第 16 节“V1 禁止 Git 自动部署”与第 17 节中人工 UUID promotion
> 作为唯一发布入口的决策，已由
> [`2026-08-01-cloudflare-workers-builds-github.md`](./2026-08-01-cloudflare-workers-builds-github.md)
> 取代。其余 runtime、数据、路由与 Provider 边界继续有效。
>
> 域名收尾：Cloudflare Preview/Production public origins 收尾为
> `https://preview.daoyuan.mayuworld.com` 与 `https://daoyuan.mayuworld.com`，
> 移除 `cf.` 中间域名（2026-08-06）。
>
> 规格：[`../architecture/wiki-vinext-cloudflare-migration-spec.md`](../architecture/wiki-vinext-cloudflare-migration-spec.md)
>
> 目标架构：[`../architecture/wiki-cloudflare-runtime.md`](../architecture/wiki-cloudflare-runtime.md)

## Context

Wiki 当前是 Next.js 16 App Router 的默认 Multi-Zone 入口，部署在 Vercel。它同时拥有
页面、Route Handlers、Auth authority、Sharing、Applause、Markdown/metadata/OG 输出，
并通过 rewrites 把 Workshop 与 Scripts 组合到同一用户域名。

现有运行时依赖 Vercel Runtime Cache、Analytics、Speed Insights、Vercel 环境变量与
Project 配置，并使用 Upstash Redis 保存短期认证状态、分享、DPoP 安全状态、掌声聚合、
配额和限流。Workshop 的关系数据位于 Neon；Neon 不是本次平台迁移的替换目标。

用户已确认：

- Wiki 迁移到 vinext 和 Cloudflare Workers；
- Wiki 的 Vercel 平台能力迁移到 Cloudflare；
- V1 可以继续使用 Upstash Redis，以避免高成本数据迁移阻塞 runtime 切换；Cloudflare-native
  状态仍是后续目标；
- Neon 保持不变；
- Cloudflare Preview/Production public origins 分别是
  `https://preview.daoyuan.mayuworld.com` 与 `https://daoyuan.mayuworld.com`，
  项目中环境相关域名改由环境配置提供。

vinext 重新实现 Next.js API surface，而不是消费 `next build` 输出。它已经覆盖本项目使用的
主要 App Router 能力，但官方仍将其标记为 active development，因此必须针对真实 Wiki 做
兼容验证，不能仅依据功能矩阵推断生产等价。

## Considered options

### 1. 保持 Next.js 与 Vercel

不接受。它不能实现已确认的 vinext/Cloudflare 平台目标。

### 2. 保持 Next.js，使用 OpenNext 部署到 Cloudflare

不接受作为目标。OpenNext 更成熟且保留 Next 编译链，适合作为风险对照或回退研究，
但不满足迁移到 vinext/Vite 的明确目标。

### 3. vinext 使用 Node/Nitro target

不接受。它只替换构建链，仍需另一套 Node hosting，并放弃 vinext 对 Cloudflare Workers
最完整的原生集成。

### 4. vinext + Cloudflare Workers

接受。Wiki 使用 vinext/Vite 构建，Cloudflare Workers 承载默认 zone runtime，并通过
Worker bindings 接入 Cloudflare cache、state、analytics、observability 与 runtime vars。

## Decision

### 1. 只迁移 Wiki delivery unit

本 ADR 的迁移主体是 `apps/wiki`。Workshop 和 Scripts 继续是独立 delivery unit，
不导入 Wiki source，也不被打包进 Wiki Worker。Wiki Worker 只交付 Wiki-owned routes，
不组合、代理或重定向现有 Workshop/Scripts。

### 2. 保持框架公开契约

应用继续使用 Next.js App Router 的公开文件与模块契约；vinext 是该契约的 runtime/build
实现。迁移不重写产品路由、不降级为 SPA、不删除 Server Components/Actions，也不通过
改变 modal/history、Auth、cache、DOM 或 CSS 规避兼容问题。

### 3. 平台依赖收口到 Wiki composition root

业务模块依赖 provider-neutral ports。Cloudflare bindings、request context、Cache API、
Durable Objects/D1/KV、Analytics 与 runtime variable 的读取只存在于 Wiki-owned adapter 和
composition root。共享 package 不依赖 Cloudflare、vinext 或 Wrangler。

### 4. V1 保留 Upstash，Cloudflare-native 状态迁移后置

代码盘点已经证明直接迁移成本高：Applause 使用一个 Lua 事务同时裁决 quota、source/global
limiter 与多周期计数；Auth 另有 external/DPoP attempt、一次性 grant、replay 与 limiter；
Sharing 依赖并发安全的 `SET NX EX`。V1 Cloudflare Worker 因此继续通过 Upstash REST API
使用现有 Redis provider，保持 Lua、keyspace、TTL、schema、readiness 与 provider contract。

Cloudflare-native state 仍是目标，但作为 V1 稳定后的独立 ADR/里程碑。届时 Redis Lua 和
key layout 可以被新实现取代；它们承载的原子裁决、一次消费、TTL、数据版本、历史读取、
故障关闭与公开 HTTP 语义不能退出。Workers KV 不直接承担需要事务或原子
read-modify-write 的状态。

### 5. Neon 保留

Neon 继续拥有现有 PostgreSQL 数据和 migration lineage。本 ADR 不迁移到 D1，不改变
Workshop database ownership。Wiki 当前不访问 Neon，因此 V1 Wiki Worker 不增加 Neon
直连、database secret 或 Hyperdrive binding。

### 6. 外部写入单独授权

本地代码、文档、测试与 dry-run 配置属于本次工作。Cloudflare resource creation、
Text/JSON variable 写入、Preview/Production deploy、DNS/route 更新、Redis 数据复制和
生产切换均需单独授权。

### 7. 临时双轨不修改线上 Vercel

双轨定义为保持不变的线上 Vercel 与独立新增的 Cloudflare 线路暂时并存。`dev-cf` 只用于
Cloudflare，不触发 Vercel Git integration 或 CLI deploy，也不修改现有 Vercel
Preview/Production deployment、domain、environment、canonical、redirect 或线上代码。

同 revision 的 Next/vinext 对照只在本地 build/route/browser 基线中使用；本地 Next build
不构成 Vercel deploy。Cloudflare Preview 通过等价门禁后，`dev-cf` 的 Wiki 命令可以只保留
vinext 路径；现有 Vercel 线路的后续生命周期不由本分支决定。

只要现有 Vercel 仍是线上 authority，同一源码 revision 就必须通过
`DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel|cloudflare` 显式单选完整构建闭包。Vercel 选择
`next build`、Multi-Zone rewrites、既有 asset origin、Vercel cache headers 与
Analytics；Cloudflare 选择 vinext artifact、zone 404、Cloudflare asset/cache/analytics
adapter。选择器缺失或非法时失败关闭；任何一次构建都不能同时启用两组平台实现。

### 8. V1 共用现有 Upstash environment

Cloudflare Preview/Production 与现有 Vercel deployments 分别连接同一 Preview/Production
Upstash database 和逻辑 namespace。development 保持隔离，不能回退到远端环境。

V1 不创建 Cloudflare 专用 Redis 副本、不双写、不运行同步任务。REST URL/token 由
Workers Text variables 注入。共用 authority 让 Cloudflare 与保持不变的 Vercel 看到同一
Applause、Share、Auth attempt/grant 和 limiter 状态；它不授权两个不同业务 revision
无限期演进不兼容 writer。Cloudflare 上线门禁要求与当前线上 Vercel writer 的 key、Lua、
TTL 和 schema 完全兼容。

### 9. V1 使用 Upstash materialization 与平台 CDN cache

Vercel Runtime Cache adapter 退出。Weekly/full 的版本化 materialized snapshot 改由
对应环境的共用 Upstash Redis 保存，继续使用现有 codec、cache key fingerprint、
best-effort 读写、实例 single-flight、自然周期边界和 15 秒传播预算。

Cloudflare CDN 只缓存可重建的公开 GET/HEAD 响应，最多使用剩余 11 秒共享 TTL，并保留
4 秒 cache miss/前台请求余量。Provider-neutral response policy 由构建时单选的 adapter
输出定向 header：Vercel 保留 `Vercel-CDN-Cache-Control` / `Vercel-Cache-Tag`，
Cloudflare 输出 `Cloudflare-CDN-Cache-Control` / `Cache-Tag`；不得同时发送或把一方私有
header 假装成另一方能力。浏览器 cache contract、origin age 与 CDN Age 合并语义不变。
V1 不为该短期 cache 引入 KV、D1、Durable Objects 或 Cache API materialization。

写入路径不主动 purge rankings。TTL、period/key fingerprint 与部署版本负责正常失效；
`Cache-Tag` 仅保留手工/运维 purge，不把 Cloudflare API token 带入业务请求。

### 10. Cloudflare V1 只使用 Cloudflare Web Analytics

Cloudflare artifact 不包含 `@vercel/analytics`、`@vercel/speed-insights` 或当前唯一
自定义事件 `modal_open_sampled`；它只使用 Cloudflare Web Analytics 收集页面访问、
SPA navigation 与 Core Web Vitals，不增加 Analytics Engine binding、公开 ingestion
endpoint 或第二套 dataset。Vercel Provider 继续挂载原有 Analytics、Speed Insights 与
采样事件，直到该线上线路通过独立决策下线。

Modal soft navigation 可以作为普通 SPA pageview 被统计。该变化只影响内部分析口径；
不改变 modal URL、history 或产品行为。Analytics 不记录 query、用户正文、Discord ID、
Cookie、HMAC identifier、Auth/DPoP 材料或稳定个人标识。

### 11. Wiki 不连接 Neon

仓库 import/runtime graph 已证明 Neon client、Drizzle persistence 与 database environment
只属于 `apps/workshop`。V1 Wiki Worker 不增加 Neon secret、serverless driver 或 Hyperdrive
binding，也不成为 Workshop database proxy。Workshop/Neon 的现有部署与数据边界保持不变。

### 12. Custom Domains 与环境化 origin

Cloudflare Preview 使用 `preview.daoyuan.mayuworld.com`，Production 使用
`daoyuan.mayuworld.com`，均通过 Custom Domain 绑定到各自 Worker environment。两个环境
使用相同配置契约和不同值；不得从 request host、Vercel 自动变量或代码内默认域名推断环境。
Wrangler 顶层配置部署 Production Worker `daoyuan-wiki`，`env.preview` 部署独立 Worker
`daoyuan-wiki-preview`。Preview 不是 Production Worker 的 traffic split，二者的
Custom Domain、bindings、vars 与 deployment/rollback history 分离。

canonical Wiki origin、CDN/asset origin 及其它部署相关 origin 统一经 composition root
的 Zod schema 解码。Preview/Production 要求
无 credentials/path/query/fragment 的绝对 HTTPS origin；缺失、跨环境或非法值失败关闭。
浏览器需要的 origin 由 server composition 传入，或由同一 schema 约束的 public build
variable 提供，避免 server/public 配置分叉。

代码盘点发现现有硬编码至少分为三类：DaoYuan 部署 origin、Discord/Cloudflare 等第三方
固定协议端点，以及只用于 URL 解析的 `.invalid`/`.example` synthetic base。环境变量化
确认只覆盖第一类。固定第三方端点保留为受审计代码常量，避免环境配置扩大 OAuth/SSRF
信任面；synthetic base 保持无网络语义 fixture；文档继续明确记录真实 public URL。

### 13. Cloudflare Wiki 不组合 Workshop 或 Scripts

此前“Workshop/Scripts upstream 严格按环境配对”的决策被后续用户决策取代。
Cloudflare 只迁移并交付 Wiki；`/workshop/**`、`/workshop-static/**`、`/scripts/**`
与 `/scripts-static/**` 不注册 upstream、proxy 或 redirect，按未命中 Wiki route
返回 404。

CF Wiki 不配置 `WORKSHOP_ZONE_ORIGIN`、`SCRIPTS_ZONE_ORIGIN`、对应 enable flag、
service binding 或 readiness probe，也不依赖现有 Workshop/Scripts 才能启动。现有
Workshop/Vercel/Neon 与 Scripts/Vercel/CDN 完全保持在目标 runtime graph 之外。

**2026-07-30 补充**：Scripts 边界按后续用户决策放宽为可选的匿名 proxy。CF Wiki 仅在
`DAOYUAN_SCRIPTS_ZONE_ENABLED=true` 且 `SCRIPTS_ZONE_ORIGIN` 配置为合法 bare origin 时，
把 `/scripts/**` 与 `/scripts-static/**` 的 `GET`/`HEAD` 匿名转发到 Vercel Scripts
zone，不转发 request body；其它 method、未启用或配置缺失、非法时仍失败关闭 404。
Scripts 不迁移、不部署 CF Worker，继续保持 Vercel-only；`/workshop/**` 与
`/workshop-static/**` 的 404 边界不变。

### 14. 不激活旧域名迁移，不修改 Vercel deployment

Cloudflare 使用全新的 `preview.cf` / `cf` Custom Domains，不接管、不重定向也不修改
`preview.daoyuan.mayuworld.com`、`daoyuan.mayuworld.com` 或 Vercel 自动域名。Cloudflare
配置把 legacy origins 留空，不主动提供跨站 preference/session/Cookie migration，也不
要求旧站把 canonical 指向 Cloudflare。

现有 `/migrate` route、preference migration codecs、`DomainMigrationBanner` 与
`NEXT_PUBLIC_LEGACY_ORIGINS` 配置契约保留，供其它分支迁移或复用。本分支不得因当前
Cloudflare 环境不激活该能力而删除它；保留实现也不授权修改 Vercel 线上配置。

该约束同时适用于实施和发布：`dev-cf` 不用于 Vercel deployment。删除本分支中的 Vercel
runtime/config 只影响 Cloudflare branch 的源码形态，不能伴随任何远端 Vercel mutation。

### 15. V1 使用 Wrangler-only IaC

`apps/wiki/wrangler.jsonc` 与 Wiki-owned `run-wrangler.ts` 分别声明 V1 Cloudflare
Worker/Custom Domain/binding 配置和 plaintext runtime variable/release schema，共同构成
单一 Wrangler-only 仓库事实源。不引入 Terraform、Pulumi 或另一份 Cloudflare resource
declaration。

Custom Domain host 是部署期路由事实，可以在对应 Wrangler environment 的 `routes` 中明确
声明；它不构成应用 runtime 的硬编码 fallback。应用 canonical/upstream/asset origins 仍由
类型化环境配置提供。Wrangler environment 间不继承的配置显式重复，并通过本地校验保证
binding/config shape 对齐。Text/JSON variable 的实际 credential/HMAC/key 值不进入
Wrangler 配置文件或 Git。

### 16. V1 禁止 Git 自动部署

Cloudflare Workers Builds/Git integration 不连接或保持禁用。Push `dev-cf`、PR、普通 CI、
`pnpm build` 与 `pnpm check` 只能产生本地验证结果，不能上传 Worker version、更新 triggers、
创建 deployment、写 variable 或修改 Custom Domain。

所有 Preview/Production deploy、version upload/promotion、rollback 与基础设施变更均通过
独立显式 Wrangler command 执行，命令不可被 Turbo 缓存，也不得进入 build/install
lifecycle。执行这些外部写入仍需要单独授权。该策略同时避免 `dev-cf` 触发任何 Vercel
deployment。

### 17. V1 统一使用 100% deployment

Preview 与 Production 都先使用 `wrangler versions upload --strict` 上传候选 version，
通过 candidate version preview smoke test 后，再把精确 version UUID 以
`wrangler versions deploy <UUID>@100% --yes` 发布。

V1 不使用 gradual deployment、traffic split 或 version affinity。每个 version 记录 Git
SHA/tag/message。回滚使用 `wrangler rollback <VERSION_ID>` 恢复单版本 100% deployment；
Upstash 数据、vars、routes/triggers 和其它非代码状态不随代码版本回滚，
必须保持向后兼容或独立回退。

### 18. Cloudflare 使用平台无关环境身份

Wiki Worker 使用
`DAOYUAN_ENVIRONMENT=development|preview|production`，不配置、读取或伪造
`VERCEL_ENV`。Wiki composition root 先把 binding 解码成规范化 environment，再传给 Auth、
Applause、Redis/cache 与其它 provider configuration。

共享 domain/config parser 改为接收规范化 environment，不直接依赖平台环境变量。
Workshop/Scripts 的 Vercel adapter 继续从真实 `VERCEL_ENV` 产生同一领域值，因此不要求
修改现有 Vercel deployment 或线上配置。

### 19. Cloudflare 按环境复用 Discord Application

Cloudflare Production 复用现有 Production Discord Application；Cloudflare Preview 复用
现有非生产 Application。Production 与非生产仍隔离，不创建 Cloudflare 专用 Application，
也不删除现有 Vercel/本地 callback。

用户已于 2026-07-29 报告在对应 Application 添加：

```text
https://preview.daoyuan.mayuworld.com/api/auth/discord/callback
https://daoyuan.mayuworld.com/api/auth/discord/callback
```

仓库把这视为用户完成的外部前置条件，而不是本次代码变更已独立验证的事实。发布前仍需在
真实环境完成 OAuth start/callback/state/session round trip。Callback 由环境化
`DAOYUAN_AUTH_ORIGIN` 与固定 path 派生，不能读取不可信 request host。

### 20. Cloudflare 使用非 sensitive Text/JSON variables

Cloudflare Worker 不使用 Cloudflare Secret 类型、`wrangler secret` 或 Secrets Store。
所有 runtime configuration 均使用未加密的 Workers Text/JSON variables。Cloudflare 官方
文档说明这类值会以明文保存并可在 dashboard/API 中读取；用户明确接受这一威胁模型偏离。
应用仍按内容语义校验 credential、HMAC 与 key，且 logs、errors、build artifacts 与审计
摘要不得输出其值。

临时双轨期间，同一环境与现有 Vercel 共用 Discord Client Secret、Upstash URL/token
和 `APPLAUSE_IP_HMAC_SECRET`；Cloudflare 的 `DAOYUAN_AUTH_SESSION_SECRET` 与 readiness
credential 独立生成。Preview 与 Production 的所有值隔离，不允许跨环境 fallback。
`BLOB_READ_WRITE_TOKEN` 不注入 Worker。

实际 credential/HMAC/key 值不提交到 `apps/wiki/wrangler.jsonc` 或 Git。它们由按环境
区分、被 Git 忽略的本地 deploy input 提供；显式 deploy tooling 以 Zod 验证精确 key set、
类型、environment 与内容形状，生成 workspace 外的临时 Wrangler config，再调用 Wrangler
上传普通 Text/JSON variables。命令、日志、错误与 build artifact 不得输出值，临时文件
在命令结束时删除。

该 deploy input 不是第二套 IaC；Worker names、routes 与 bindings 由
`apps/wiki/wrangler.jsonc` 声明，runtime variable key/value contract 由 Wiki-owned
deploy tooling 的严格 schema 声明。不得以 Dashboard 手工变量作为缺失配置的隐式 fallback。

### 21. V1 不预建 Cloudflare-native state

V1 不声明 KV、D1 或 Durable Objects state binding，不实现 Redis 双写、数据导入、
cutover command、目标 schema、占位 adapter 或 migration hook。Wiki 的持久与协调状态
继续只使用按环境共用的 Upstash Redis REST authority；Cloudflare Cache API 只服务可重建
公开响应，不成为状态 authority。

Cloudflare-native state migration 是独立后续项目。届时必须先写 ADR，从现有原子域、
热点、TTL、备份、验证与回滚需求推导 KV/D1/Durable Objects 的实际组合；本 ADR 不提前
选择拓扑或协议。

## Consequences

### Positive

- Wiki 的运行时与 Vite/vinext 对齐，并获得 Cloudflare-native bindings。
- Vercel 的生产耦合从 Cloudflare artifact 退出；双轨能力收口在窄 provider adapter 后。
- 平台能力经窄 adapter 隔离，后续 vinext 或 Cloudflare API 变化不会扩散到领域层。
- Neon 与 Workshop 数据边界保持稳定，避免把框架迁移扩大为数据库重建。

### Costs and risks

- vinext 尚非所有生产 workload 的完全 drop-in replacement，需要精确兼容门禁。
- Wiki 迁移会同时触及 RSC、Auth、cache 和数据一致性，切换风险高。
- V1 仍有 Cloudflare Worker 到 Upstash 的外部网络延迟、可用性和 credential 运维依赖。
- credential/HMAC/key 作为未加密 Text/JSON variable 在 Cloudflare 控制面可读，泄露面
  大于 Cloudflare Secret 类型。
- 后续 Redis 迁移仍不能把 Lua 原子事务机械翻译为 KV；Applause 和 Auth 需要重新证明并发正确性。
- Cloudflare Worker 仍依赖外部 Upstash 与 Discord，跨 provider 运维和观测更复杂。
- Vercel 私有 cache headers、Runtime Cache tags、Analytics event 与 Speed Insights 没有
  必然一对一的 Cloudflare 等价物。

## Open subordinate decisions

V1 范围内无未决从属决策。Cloudflare-native state migration 是独立后续项目。

## Validation

验收以迁移规格为准。最低门禁包括 `vinext check`、Next/vinext 差异基线、production
build、route/headers 快照、provider contract tests 与 Wiki browser E2E。
任何安全或数据完整性契约只能等价或收紧，不能为迁移放宽。
