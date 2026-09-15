# Wiki vinext / Cloudflare 迁移规格

> 状态：Production 已切换；Preview Workers Builds projects 已连接 `dev-cf`，Production projects 与 `main-cf` triggers 尚未配置
>
> 创建日期：2026-07-29
>
> 最近更新：2026-08-03
>
> 决策依据：[`2026-07-29-wiki-vinext-cloudflare.md`](../decisions/2026-07-29-wiki-vinext-cloudflare.md)、[`2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)
>
> 目标架构：[`wiki-cloudflare-runtime.md`](./wiki-cloudflare-runtime.md)

本文定义 `apps/wiki` 从 Next.js/Vercel 迁移到 vinext/Cloudflare Workers 的产品与
工程验收契约，并记录已完成的 Cloudflare Production 切换事实。

## 1. 已确认目标

1. `apps/wiki` 使用 vinext 的 App Router 兼容面和 Vite 构建链，部署到
   Cloudflare Workers。
2. Wiki 当前依赖的 Vercel Runtime Cache、Analytics、Speed Insights、环境变量注入
   与部署配置迁移到 Cloudflare 对应能力。
3. V1 Cloudflare Worker 继续使用现有 Upstash Redis REST API，避免把框架/runtime
   切换与高风险数据重写绑定在同一次上线。Upstash 退出生产运行时仍是后续目标，
   但不是 V1 上线门禁。
4. Neon 继续作为现有 PostgreSQL provider；本迁移不把 Neon 数据搬到 D1，也不改变
   Workshop 数据模型、migration lineage 或事务语义。
5. 迁移只改变平台 adapter、构建与部署实现，不借机改变产品行为、公开协议或数据语义。
6. Cloudflare Preview 使用 `preview.daoyuan.mayuworld.com`，Production 使用
   `daoyuan.mayuworld.com`；环境相关域名由环境配置提供，应用和构建逻辑不得用硬编码
   DaoYuan host 作为 fallback。
7. Cloudflare 是独立新线路：`dev-cf` 不用于 Vercel deploy，不修改现有 Vercel
   Preview/Production deployment、domain、environment variable、canonical 或 redirect，
   也不主动执行旧域名/用户偏好迁移。现有迁移实现保留，供其它分支复用。
8. Cloudflare 只交付 Wiki，不组合现有 Workshop 或 Scripts：不配置 Workshop zone upstream，
   不 proxy、redirect 或改写 Workshop 请求；`/workshop/**` 与 `/workshop-static/**`
   在 CF Wiki 失败关闭。Scripts 保持 Vercel-only，不部署 CF Worker；仅当显式设置
   `DAOYUAN_SCRIPTS_ZONE_ENABLED=true` 与合法 `SCRIPTS_ZONE_ORIGIN` 时，CF Wiki 匿名
   proxy `/scripts/**` 与 `/scripts-static/**` 到该 Vercel origin，否则失败关闭 404。
9. V1 不声明 KV、D1 或 Durable Objects state binding，不实现 Redis 双写、导入、
   cutover 或 migration tooling；后续状态迁移必须由独立 ADR 重新立项。

## 2. 范围

### 2.1 范围内

- `apps/wiki` 的 dev、build、preview/start 与 Cloudflare Worker 产物。
- vinext/Vite/Wrangler 配置和 Wiki-owning Cloudflare bindings。
- Wiki 默认 zone、静态资产、RSC、SSR、SSG/ISR、Route Handlers、Server Actions、
  metadata、图片与 OG image 行为。
- Wiki-owned routes；Workshop prefixes 的显式 404 边界，以及 Scripts prefixes 的可选匿名
  proxy/失败关闭边界。
- Wiki 的 Auth、Sharing、Applause、DPoP 与短期 attempt/grant 状态 provider。
- Wiki 的公开响应缓存、Runtime Cache replacement、浏览器分析、性能观测、
  Worker logs、readiness 与运行时环境配置。
- Preview、Production 与本地开发的隔离、回滚和迁移验收。

### 2.2 范围外

- 把 Workshop 或 Scripts 的框架迁移到 vinext。
- 把 Workshop 或 Scripts 的部署单元合并进 Wiki Worker。
- 代理、重定向、迁移、重新部署或修改现有 Workshop/Scripts；CF Wiki 不依赖它们才能
  启动、ready 或提供 Wiki 页面/API。
- 用 D1 或其它 Cloudflare 数据库替换 Neon。
- 改变 Catalog、Auth、Applause、Sharing、Widget 或 Workshop 的公开 schema。
- 发布 CDN、写远端 Provider、切换生产域名或执行生产数据迁移；这些仍需要单独授权。
- 对现有 Wiki Vercel Project 执行 build/deploy/promote/rollback，或修改其域名、环境变量、
  Git integration、canonical、redirect 和线上代码。
- 把 `preview.daoyuan.mayuworld.com` / `daoyuan.mayuworld.com` 迁移或重定向到 Cloudflare，
  以及跨旧站/新站迁移浏览器本地偏好、session 或 Cookie。

## 3. 行为保持契约

迁移必须保持：

- 所有 Wiki-owned 页面与 API URL、method、status、response body、headers、redirect 和
  canonical URL。现有 Workshop/Scripts-owned prefixes 明确不属于 CF Wiki 行为保持范围。
- App Router 的 route params、metadata、SSG/ISR、loading/not-found、route-modal 局部 parallel
  modal slot 与 intercepted modal navigation/history。
- Auth session、Cookie attributes、OAuth/PKCE、embed probe、external attempt、
  DPoP grant/token/proof 和来源校验语义。
- Applause 的永久计数、北京时间周期、账户/角色额度、来源与全站 limiter、整批原子性、
  `RateLimit`、`Retry-After` 和失败关闭语义。
- Share ID 不冲突创建、30 天 TTL、历史 payload 读取与过期表现。
- 跨进程 JSON 从 `unknown` 经 Zod decoder 进入领域层；writer 只输出当前 schema，
  未知未来版本失败关闭。
- DOM、BEM class、CSS、焦点、手势、响应式、客户端缓存 identity 和公开 pnpm 命令名称。

现有 Redis key 名与 Lua 源码是当前 provider 的物理实现，不要求在 Cloudflare 中逐字复制。
目标 provider 必须保留由它们承载的逻辑 namespace、数据版本、TTL、原子裁决和兼容读取；
任何持久化形状变化都必须遵循
[`schema-evolution.md`](./schema-evolution.md)，并提供显式迁移或双读边界。

## 4. vinext 兼容验收

| 能力 | 当前使用 | 迁移验收 |
| :--- | :--- | :--- |
| App Router | nested layout、route group、dynamic/catch-all routes | production build 与真实导航等价 |
| Parallel / intercepted routes | `(route-modal)` 局部 `@modal` 与 `(.)` 路由 | soft navigation、refresh、back/forward 与 close path 等价 |
| Route Handlers | 29 个 `route.ts` | method、body、headers、Cookie、静态/动态语义等价 |
| Server Actions | Sharing action | action、错误、redirect 与重渲染等价 |
| Static generation | `generateStaticParams`、`force-static` Markdown routes | 路由闭包与构建产物完整 |
| Dynamic rendering | Auth、Sharing 等动态页面/API | 不被错误预渲染或跨用户缓存 |
| Metadata / OG | metadata files、`generateMetadata`、`next/og` | URL、内容类型、字体与图片字节语义可接受 |
| Next modules | `next/navigation`、`headers`、`image`、`link`、`server` 等 | `vinext check` 无未评审 blocker，关键路径 E2E 通过 |
| Config | rewrites、headers、images、自定义 inline assets | 改写为 vinext/Vite/Worker 等价配置 |

vinext 官方仍把项目标为 active development，并明确要求对实际应用做兼容评估。
因此 “build 成功” 不是完成条件；必须保留精确的行为和浏览器验证证据。

`dev-cf` 当前 `vinext check` 得分为 96%，没有 blocker，保留两个已评审的 partial：

- `next/font/google` 由 vinext 生成 Google Fonts stylesheet link；V1 为保持字体视觉行为
  接受该外部依赖，真实 Preview 的 CSP、可用性与字节差异仍需浏览器验收；
- vinext 对 `next.config` 的 `images` 选项仍报告 partial；图片交付改由构建期
  `Image Provider` 单选：Vercel adapter 继续委托 `next/image`；
  Cloudflare adapter 使用 Unpic 生成响应式私有 `/_next/image` URL，由自定义 Worker entry
  严格校验 immutable Catalog path、宽度与质量后，从精确配置的 asset origin 匿名读取，
  再经 `IMAGES` binding 输出 WebP。Cloudflare 不再注册 vinext `imagesOptimizer()` 并行路径；
  真实 Images 转换与 Workers Cache 命中仍需 Preview 验收。

## 5. Cloudflare 平台验收

### 5.1 Compute 与路由

- Cloudflare Worker 是 Wiki 唯一目标 runtime；业务模块不直接依赖 Wrangler 配置对象。
- Worker 使用 Cloudflare Custom Domains：

  | 环境 | Worker | public origin |
  | :--- | :--- | :--- |
  | Preview | `daoyuan-wiki-preview` | `https://preview.daoyuan.mayuworld.com` |
  | Production | `daoyuan-wiki` | `https://daoyuan.mayuworld.com` |

- Wrangler 顶层配置代表 Production Worker `daoyuan-wiki`，`env.preview` 代表独立的
  Preview Worker `daoyuan-wiki-preview`；不得把 Preview vars/bindings 部署为
  Production Worker 的 traffic split。
- Cloudflare bindings 只在 Wiki composition root 解码并注入 provider adapters。
- `/workshop/**` 与 `/workshop-static/**` 不注册 upstream、proxy 或 redirect，按未命中
  Wiki route 返回 404。`/scripts/**` 与 `/scripts-static/**` 仅在
  `DAOYUAN_SCRIPTS_ZONE_ENABLED=true` 且 `SCRIPTS_ZONE_ORIGIN` 为合法 bare origin 时匿名
  proxy `GET`/`HEAD` 到该 Vercel origin，非只读 method 不触达上游并返回 404；Worker
  bindings/config 不包含 `WORKSHOP_ZONE_ORIGIN` 或对应 enable flag；
  `SCRIPTS_ZONE_ORIGIN` 是可选 vars，readiness 也不探测这些 delivery units。
- 现有 Workshop/Vercel/Neon 与 Scripts/Vercel/CDN 完全位于 CF Wiki runtime graph
  之外；不得用 header/HTML rewrite、service binding 或隐式 fallback 重新引入。

### 5.2 数据

当前 Upstash Redis 责任不能机械落入同一种存储：

| 责任 | 必须保持的语义 | V1 provider | 后续目标 |
| :--- | :--- | :--- | :--- |
| Share | create-if-absent、30 天 TTL、并发 ID 碰撞安全 | Upstash Redis | 独立 ADR |
| Embed grant | 短 TTL、一次消费、并发安全 | Upstash Redis | 独立 ADR |
| External / DPoP attempt | 版本化状态迁移、claim/complete 原子状态机、一次结果读取 | Upstash Redis | 独立 ADR |
| DPoP replay / limiter | 原子首次写、短 TTL、窗口计数 | Upstash Redis | 独立 ADR |
| Applause | 同一批次内 quota、limiter 与多周期计数全有或全无 | Upstash Redis | 独立 ADR |
| Rankings cache | single-flight、stale-if-error、tag/revision invalidation | Upstash authority + 新 cache adapter | 独立 ADR |

V1 必须使用 Upstash 官方的 connectionless HTTP/REST client path；不能从 Workers 打开
传统 Redis TCP 连接。现有 Redis command、Lua、keyspace、TTL、schema、readiness 和
provider tests 保持权威，只允许为 Workers runtime 做窄 client/config adapter 调整。

Cloudflare 与保持不变的现有 Vercel deployments 按环境共用现有 Upstash authority：

- Cloudflare Preview 与 Vercel Preview 使用同一 Preview database 和 namespace；
- Cloudflare Production 与 Vercel Production 使用同一 Production database 和 namespace；
- development 继续使用 development namespace，不回退到 Preview/Production；
- 不创建 Cloudflare 专用 Redis 副本，不双写，不增加数据同步任务；
- Upstash REST URL/token 在 Cloudflare 侧通过 Workers Text variables 注入，不使用
  Cloudflare Secret 类型；Vercel 侧配置保持不变；
- 不修改 Vercel 的 credentials、environment 或 deployment。

共用 Redis 只表示共享持久化 authority，不表示两个公开 deployment 可以使用不同业务版本
无限期演进不同 writer。临时双轨期间 Cloudflare writer 必须保持当前线上 Vercel writer 的
key、Lua、TTL、schema 与兼容读取范围；任何不兼容数据变更都阻断 Cloudflare 上线。

后续迁移中，Workers KV 仍不能直接承担需要原子 read-modify-write、一次消费或事务的状态。
强一致状态的目标拓扑必须在 Durable Objects、D1 或二者组合中明确选择，并说明分片、
热点、备份、迁移与回滚策略；该工作单独写 ADR、实施和上线。V1 不为它增加 binding、
schema、adapter interface、migration command 或占位实现。

### 5.3 Cache

- Vercel Runtime Cache adapter 退出，业务 cache policy 继续使用 provider-neutral port。
- 浏览器 `Cache-Control`、CDN freshness、stale-if-error、Age/来源年龄与
  `Vercel-Cache-Tag` 当前承载的失效语义必须逐项映射；不兼容的 Vercel 私有 header
  不得假装在 Cloudflare 生效。
- 用户、Cookie、Auth、quota、mutation 与错误响应不得进入共享缓存。
- V1 weekly/full materialized snapshot 使用对应环境的共用 Upstash Redis，继续复用
  当前 HTTP 榜单 codec、cache key version、schema/environment/registry/period fingerprint、
  best-effort 读写和实例内 single-flight。
- V1 materialization 与 Cloudflare CDN 共用从 `asOf` 起算的 15 秒传播预算：最多 11 秒
  共享缓存，最后 4 秒留给 cache miss 与前台请求；自然周期边界继续提前截断。
- 构建时选择的 response-cache adapter 输出精确平台 header：Vercel 保留
  `Vercel-CDN-Cache-Control` / `Vercel-Cache-Tag`，Cloudflare 输出
  `Cloudflare-CDN-Cache-Control` / `Cache-Tag`；两组 header 不得同时发送。浏览器
  `Cache-Control: public, max-age=0, must-revalidate` 保持不变。
- 客户端继续把 snapshot 的 `X-Daoyuan-Applause-Origin-Age` 与 CDN `Age` 相加，
  执行现有新鲜度裁决。
- V1 不使用 KV、D1、Durable Objects 或 data-center-local Cache API 保存
  weekly/full materialization。Cloudflare HTTP cache 只保存可重建公开响应。
- Cloudflare 图片变体只接受 hash-versioned Catalog 图片路径，并以完整变体 URL
  （source + 规范化 width + quality）作为 identity。成功响应使用一年 immutable 浏览器/CDN
  策略并由 Workers Cache 保存；非法请求、origin/转换失败响应全部 `no-store`。
- 当前写入路径不主动 purge rankings；短 TTL、period/key fingerprint 与部署版本共同完成
  失效。`Cache-Tag` 保留精确手动/运维 purge 能力，但业务请求不持有 purge API token。

### 5.4 Analytics 与可观测性

- Cloudflare artifact 不包含 `@vercel/analytics` 或 `@vercel/speed-insights`；
  Vercel Provider 继续保留这两项能力。
- Cloudflare V1 只使用 Cloudflare Web Analytics，保留页面访问、SPA navigation 与
  Core Web Vitals 等 RUM；不引入 Analytics Engine、事件 ingestion API 或第二套
  analytics dataset。
- `modal_open_sampled` 及其 10% 客户端采样只存在于 Vercel Provider。Cloudflare Modal
  soft navigation 可以作为普通 SPA pageview 进入 Web Analytics，这是明确接受的内部
  统计差异，不是产品路由或页面行为变化。
- 使用手动 Cloudflare Web Analytics beacon，由
  `CLOUDFLARE_WEB_ANALYTICS_TOKEN` Text variable 注入 token；Cloudflare Automatic Setup
  必须关闭，同一页面不得注入两份 beacon。
- 不因迁移新增聊天正文、Discord ID、Cookie、HMAC identifier、DPoP proof 或 runtime
  variable value 日志。
- `healthz`/`readyz` 的公开契约保持不变；底层探针改为目标 Cloudflare binding。

### 5.5 环境与变量

- Cloudflare 按环境复用现有 Discord Application：Preview 使用现有非生产 Application，
  Production 使用现有 Production Application。用户已在 2026-07-29 添加并保留以下精确
  callback：

  ```text
  https://preview.daoyuan.mayuworld.com/api/auth/discord/callback
  https://daoyuan.mayuworld.com/api/auth/discord/callback
  ```

- callback 继续由对应 `DAOYUAN_AUTH_ORIGIN` 加固定 path 派生；不得从 request host 拼接。
  现有 Vercel/本地 callbacks 不删除。真实 Preview/Production OAuth round trip 仍是发布
  门禁，因为仓库无法独立证明 Discord Portal 当前配置。
- 本地、Preview 与 Production 使用独立 bindings、namespace/database ID、变量集合与
  canonical origin；禁止跨环境 fallback。
- Cloudflare Wiki 只使用
  `DAOYUAN_ENVIRONMENT=development|preview|production` 表示平台无关环境身份，不配置、
  读取或伪造 `VERCEL_ENV`。composition root 先解码该值，再把规范化 environment 传给
  Auth、Applause、Redis/cache 与其它 provider configuration。
- 共享 domain/config parser 不把 `process.env` 或平台变量当作 authority；Vercel-owned
  Workshop/Scripts adapter 可以继续把真实 `VERCEL_ENV` 映射为相同规范化 environment，
  不改变现有线上部署；CF Wiki 不消费 Workshop adapter。
- canonical Wiki origin、CDN/asset origin 与其它随部署环境变化的 origin 必须从集中、
  类型化的环境配置读取；缺失或非法时失败关闭。
- origin decoder 只接受规范的绝对 `http(s)` origin，不接受 credentials、path、query 或
  fragment；Preview/Production 只接受 `https`，本地开发可以显式允许 loopback `http`。
- 可执行代码和 build/release tooling 不得保留 `daoyuan.mayuworld.com`、`*.vercel.app`
  或 `*.workers.dev` 的业务 fallback。Vercel 自动 URL 只属于临时 rollback adapter，
  不能进入最终 Cloudflare 配置解析链。
- 环境变量化只覆盖随环境变化、由 DaoYuan 控制的部署 origin。Discord OAuth/API、
  Cloudflare API 等固定第三方协议端点继续作为受审计代码常量；只用于相对 URL 解析或
  测试的 `.invalid`/`.example` base 继续作为无网络语义 fixture；架构和运维文档可以
  明确记录真实 public URL。
- public/browser 所需值由 server composition 显式传入，或使用经同一 schema 验证的
  public build variable；不得让 server/public 两份 canonical origin 静默分叉。
- `/migrate`、preference migration codecs、`DomainMigrationBanner` 与
  `NEXT_PUBLIC_LEGACY_ORIGINS` 配置契约保留，避免破坏其它分支复用。Cloudflare 环境把
  legacy origins 留空，因此不主动渲染旧域名迁移横幅，也不接受 Vercel public origin
  作为 canonical fallback。现有 Vercel canonical 和用户数据保持原样。
- Cloudflare Worker 不使用 Cloudflare Secret 类型或 Secrets Store。全部 runtime
  configuration 以未加密的 Workers Text/JSON variables 提供；应用仍按内容语义验证
  credential/HMAC/key 的形状，不因为平台把它标记为非 sensitive 而降低协议校验。
- 同一环境与现有 Vercel 共用 Discord Client Secret、Upstash URL/token 与
  `APPLAUSE_IP_HMAC_SECRET`，保持 OAuth Application、Redis authority、匿名身份和限额
  一致。Cloudflare 的 `DAOYUAN_AUTH_SESSION_SECRET` 与 readiness credential 独立生成；
  Preview 和 Production 的所有此类值彼此隔离。
- `BLOB_READ_WRITE_TOKEN` 不进入 Worker bindings；字体上传继续是显式 tooling operation。
  OG 分享图片的字体读取侧已接入 provider pattern：Cloudflare 选择
  `DAOYUAN_FONT_ORIGIN`、Vercel 选择 `NEXT_PUBLIC_FONT_CDN_BASE_URL`（两者都是
  必填的 bare HTTPS origin，字体字节继续留存在 Vercel Blob，直到 R2 侧提供等价物），
  `og-render` 不再内置任何平台字体 URL。
- Text/JSON variables 在 Cloudflare dashboard/API 中可读且不加密。这是用户明确接受的
  威胁模型偏离；任何日志、错误、build artifact 与审计摘要仍不得输出变量值。
- Text/JSON variable 的实际 credential/HMAC/key 值不进入 Git。按环境区分、被 Git
  忽略的本地 deploy input 提供值；显式部署 tooling 先以 Zod 校验精确 key set、类型、
  environment 与值形状，再生成临时 Wrangler config 并调用 Wrangler。临时文件不得位于
  workspace、不得被 Turbo 缓存，并在命令结束时删除；命令、日志和错误不得打印值。
- `apps/wiki/wrangler.jsonc` 保存 Worker、Custom Domain、bindings、compatibility 与
  Worker 配置 shape；`run-wrangler.ts` 的严格 schema 保存 plaintext runtime variable
  key shape。deploy input 只提供未提交的环境值，不是第二套 IaC，也不能通过 Dashboard
  手工配置替代。
- V1 采用 Wrangler-only IaC：`apps/wiki/wrangler.jsonc` 与其 Wiki-owned
  `run-wrangler.ts` 是 Cloudflare 配置和发布流程的单一仓库事实源；不引入 Terraform、
  Pulumi 或第二份 Cloudflare resource declaration。
- Custom Domain host 可以作为环境专属 `routes` 声明明确写入 Wrangler 配置；这是部署期
  IaC 事实，不是应用 runtime fallback。应用、构建和 release 逻辑仍不得复制这些 host
  literal 来推断 canonical origin。
- Wrangler 不继承的 environment 配置必须在 Preview/Production 显式声明并由校验脚本比较
  shape；resource ID/value 可以不同，binding 名和配置契约必须一致。
- 构建不得读取生产 credential/HMAC/key 或访问真实 provider；provider migration 与 deploy 都是
  显式、不可缓存、需单独授权的 operation。

## 6. Neon 保留约束

- Neon 的数据库 schema、migration、branch/environment、连接凭据、事务、RBAC、
  Registry publication 与 maintenance 语义不变。
- 本阶段不以 “Cloudflare 全家桶” 为理由迁移 Neon 数据。
- 代码事实表明 Wiki 不访问 Neon；Neon 只位于独立 Workshop delivery unit 后面。
- V1 Wiki Worker 不配置 Neon URL、database secret 或 Hyperdrive binding，也不通过 Wiki
  增加 database proxy。Workshop 继续使用现有 Neon serverless/Drizzle composition。

## 7. 迁移与回滚门禁

迁移采用临时双轨，但双轨是“保持不变的线上 Vercel”与“独立新增的 Cloudflare”并存：

- `dev-cf` 及其产物只部署到 Cloudflare；不得触发 Vercel Git integration、CLI deploy、
  promote、domain/env 修改或 redirect。
- Cloudflare Workers Builds 连接现有 GitHub 仓库：`dev-cf` 成功 push 自动更新活动 Preview，
  `main-cf` 成功 push 自动更新活动 Production；两条 branch 都不得触发 Vercel deployment。
- 其它 branch/PR 只在 Wiki Preview Worker 项目执行 non-production build，以 version upload
  生成独立 Preview URL，不更新活动 Preview 或 Production，也不进入 Production secret/
  binding plane。
- Workers Builds API 支持按 branch/commit 手动触发云端 build；现有显式 Wrangler
  build/upload/deploy/rollback command 在职责重新评审前保留为本地诊断与应急入口。
- 自动 Preview/Production deploy 都保持单版本活动 deployment，不使用 gradual deployment、
  traffic split 或 version affinity。
- 每个上传版本记录 Git branch/commit/message，Production 只激活成功完成目标
  build/deploy command 的精确版本。
- 回滚通过 `wrangler rollback <VERSION_ID>` 把对应 Worker 恢复为单版本 100% deployment。
  回滚不恢复 Upstash 数据、vars、Custom Domain、trigger 或其它非 versioned resource；
  这些变更必须有独立兼容/回退步骤。
- 现有 Vercel Preview/Production 继续运行其当前 deployment，不从 `dev-cf` 更新，也不为
  新 Cloudflare canonical 修改旧站。
- 同一 Git revision、Catalog 生成物和无 credential/HMAC/key build 输入可以在本地分别产生 Next 与
  vinext 基线，用于差异分析；本地 Next build 不授权远端 Vercel deploy。

跨 Wiki/Workshop 的 trigger、secret、手动 build 和 branch lifecycle 只见
[`cloudflare-git-deployment-spec.md`](./cloudflare-git-deployment-spec.md) 与
[`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)。
- Wiki workspace build 必须显式选择
  `DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel|cloudflare`；Vercel 组合 `next build`、
  Multi-Zone、既有 assets/cache/analytics，Cloudflare 组合 vinext、Workshop zone 404、
  可选 Scripts zone proxy 与对应 Cloudflare adapters。选择器缺失或非法时失败关闭。
- Cloudflare Preview 完成 route、headers、Auth、共享数据、cache 与浏览器
  验收后，`dev-cf` 的公开 Wiki 命令可以切换到 vinext；Vercel 线上生命周期仍在本 ADR
  范围外。
- 双轨期间不在 Next 与 vinext 中复制业务实现；差异只允许存在于窄平台 capability
  adapters。现有 Vercel 仍在线时不得删除其可构建闭包，后续下线需独立决策。

迁移至少分为：

1. **兼容性基线**：运行 `vinext check`，建立 Next 与 vinext 的 build、route、HTML/headers
   和浏览器行为差异清单。
2. **本地双运行时验证**：Cloudflare bindings 使用本地资源或 fixture；不访问生产数据。
3. **Upstash on Workers 验证**：验证 REST client、Lua、deadline、readiness、环境隔离和
   真实 provider contract；V1 不改写 Redis 数据模型。
4. **Preview 验收**：真实 Cloudflare Preview 上验证 Wiki routes、Auth、Applause、Sharing、
   cache、observability，Workshop prefixes 的 404 边界，以及 Scripts prefixes 的
   proxy/失败关闭边界。
5. **Cloudflare 显式部署**：获得单独授权后只创建/更新 Cloudflare resource、Custom
   Domain 或 deployment；不得借此修改现有 Vercel 线路或迁移生产数据。

任何阶段若 vinext 兼容、数据完整性、Auth、路由或缓存语义无法证明等价，迁移停止；
不得通过删除功能、放宽安全策略或改变公开契约来使验证通过。

## 8. 完成定义

- Wiki 的 Cloudflare production-equivalent build 可复现完成。
- `pnpm check`、相关 provider contract tests 与 Wiki E2E 通过。
- vinext compatibility report 中每个 warning 都有修复、接受理由或阻断结论。
- Cloudflare artifact 不依赖 Wiki Vercel runtime/config；Vercel compatibility path
  继续可构建且不能包含 deploy side effect。
- V1 Upstash Worker adapter 通过真实 provider contract；REST URL/token 由 Workers Text
  variables 注入，Lua、keyspace、TTL 和 readiness 语义不变。
- Preview 与 Production build/deploy 分别注入已验证的
  `https://preview.daoyuan.mayuworld.com` 和 `https://daoyuan.mayuworld.com`；
  运行时代码不存在旧 Vercel 或 DaoYuan production host fallback。
- Preview 环境证明 Wiki URL/API/Auth/Redis-derived state/cache/analytics 行为等价，并
  证明 Workshop prefixes 404；Scripts prefixes 未启用 proxy 时 404，启用后只访问已配置的
  Scripts Vercel origin，不访问其它 Vercel deployment 或 CDN。
- 没有创建、修改或推广任何 Vercel deployment；旧 Vercel domains、env、canonical、
  redirects 与线上代码保持不变。迁移兼容代码仍可构建，但 Cloudflare 配置不激活 legacy
  origin 或迁移横幅。
- Production deploy、DNS/route 切换与远端数据重建均已获得用户授权并完成；后续外部写入
  仍需独立授权。

截至 2026-07-31，本地已完成 production-equivalent vinext build、Wrangler dry-run、
Workers runtime 冒烟、Cloudflare Analytics beacon、Cloudflare no-store headers 以及
Workshop/Scripts 六个代表路径 404 验证。未执行任何 Cloudflare/Vercel 远端写入；真实
Preview OAuth、Upstash provider、Cloudflare Images、Cache 和浏览器 E2E 仍是发布门禁。
其中 Scripts 404 是历史证据，已由 2026-07-30 的可选匿名 proxy 决策取代；当前本地测试
覆盖 disabled/misconfigured 404、严格 origin egress 与敏感 header 剥离。2026-07-31
新增 Image Provider 后，Cloudflare/Vercel 根级构建、Wiki 全量 unit/integration tests、
双 tsconfig、lint 与模块边界均通过；Cloudflare 产物已确认使用自定义 Worker entry、
`IMAGES`/Workers Cache 且不包含 vinext `imagesOptimizer()`。

2026-08-03，`daoyuan-wiki` 版本 `dc5e25ed-019f-4fa3-9966-737742fe76c4`
已通过 Custom Domain 接管 `daoyuan.mayuworld.com`；Workshop 的更具体 path Routes
继续优先。DNS 从原 Vercel CNAME 切到 Cloudflare edge，但没有部署、提升或替换 Vercel
Production。正式 edge 上 Wiki 与 Workshop health 均为 `204`，真实 DPoP attempt 为
`201` 且 start URL 使用正式 origin。Wiki 当前 18 个 runtime 字符串均为 `plain_text`
binding，`secret_text` 为 `0`；3 条 custom WAF 已生效。Free 套餐唯一的 zone 级
rate-limit rule 已由 Workshop artifact 使用，Wiki 两条 WAF rate-limit 无法创建，继续由
现有 Redis application limiter 提供权威限流。

## 9. 未决问题

V1 范围内无未决架构问题。Cloudflare-native state migration 是独立后续项目，不在本文
预先选择拓扑或 cutover 协议。

## 10. 外部依据

- [vinext 官方仓库与兼容矩阵](https://github.com/cloudflare/vinext)
- [Cloudflare Images binding](https://developers.cloudflare.com/images/optimization/binding/)
- [Cloudflare Workers Caching 配置](https://developers.cloudflare.com/workers/cache/configuration/)
- [Cloudflare Workers KV 一致性](https://developers.cloudflare.com/kv/concepts/how-kv-works/)
- [Cloudflare Durable Objects SQLite Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)
- [Upstash Redis Cloudflare Workers 连接方式](https://upstash.com/docs/redis/howto/connect-with-upstash-redis)
