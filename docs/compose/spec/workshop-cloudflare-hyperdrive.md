---
feature: workshop-cloudflare-hyperdrive
status: in-progress
updated: 2026-08-08
branch: compose/workshop-hyperdrive
commits:
---

# Workshop Cloudflare Hyperdrive

## Report

## [S1] Problem

Workshop 在 Cloudflare/Vinext artifact 中复用了模块级 Neon WebSocket Pool。Cloudflare
Worker 的 I/O 对象属于创建它的 invocation，后续请求复用该 Pool 会触发
`Cannot perform I/O on behalf of a different request`，并可能让 readiness 请求悬挂到
Worker 取消。Vercel Node runtime 可以复用进程级连接，但这一生命周期不能进入
Cloudflare artifact。

## [S2] Provider-specific database composition

数据库 composition 通过现有 `#workshop/provider/*` conditional import 边界拆分：

- 共享 database module 只定义基于 `drizzle-orm/node-postgres` 的数据库类型、session
  contract 与确保释放的 executor，不持有连接或请求级状态；
- Cloudflare provider 从 `cloudflare:workers` 读取必需的
  `WORKSHOP_DATABASE: Hyperdrive` binding，每次 `withWorkshopDb` invocation 创建并连接
  一个新的 `pg.Client`，再创建请求级 Drizzle 实例；不缓存 Client、Pool、Promise、
  transaction 或其它 I/O 对象，也不调用 `client.end()`；
- Vercel provider 使用现有环境隔离的 pooled Neon URL，并在 Vercel-only module 内保留
  有界 `pg.Pool` 复用；Cloudflare build 不得包含这个 provider；
- 同一次数据库 operation/transaction 共享一个 Client。Cloudflare Workflow 的每个
  step 重新进入 executor，因此 step 之间不共享连接；现有 repository、transaction、
  schema、URL、API 与错误分类保持不变；
- transaction 继续只承载数据库工作，不新增跨 R2、HTTP 或计算的长事务。

Cloudflare binding 缺失或异常时以不包含连接字符串的
`WorkshopDatabaseConfigurationError` 失败关闭。连接和 operation 异常继续原样向上游
传播，同时 executor 的 lifecycle hook 必须完成。

## [S3] Hyperdrive and deployment contract

Preview 与 Production 各使用一个独立、query-cache-disabled 的 Hyperdrive
configuration，binding 名统一为 `WORKSHOP_DATABASE`。两个 configuration 均连接对应
Neon branch 的非 pooled PostgreSQL endpoint；不得叠加 Neon PgBouncer endpoint 或
`@neondatabase/serverless` runtime driver。

`wrangler.jsonc` 的 top-level、`env.preview` 与 `env.production` 都显式声明 Hyperdrive
binding，因为 bindings 不继承。Cloudflare runtime/deployment variable allowlist 不再
上传 `STORAGE_PREVIEW_DATABASE_URL` 或 `STORAGE_PROD_DATABASE_URL`；这些变量仍保留给
Vercel runtime 与本地 database tooling。Wrangler types 由配置重新生成，
`Cloudflare.Env.WORKSHOP_DATABASE` 必须是必需的 `Hyperdrive`。

本地 `pnpm dev:workshop:cloudflare` 继续使用隔离的 Preview 数据库。开发启动器把未跟踪
配置中的 Preview pooled URL 映射为 Wrangler 官方的
`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_WORKSHOP_DATABASE` process input；它不写入
`.dev.vars`、artifact 或部署变量。Local mode 直接连 Neon，因而不声称验证 Hyperdrive
pooling/query-cache 行为。

## [S4] Documentation and verification

Workshop Cloudflare runtime 文档改为以 Hyperdrive 为唯一 Cloudflare PostgreSQL
transport，并记录 query cache disabled、非 pooled Neon origin、request/invocation client
lifecycle 与本地开发例外。迁移不改 PostgreSQL schema、migration lineage 或业务数据。

回归验证覆盖：

- executor 每次 invocation 获取独立 session，并在成功、operation 失败时完成 lifecycle；
- Cloudflare adapter 每次 session 创建独立并已连接的 `pg.Client`，且不会结束或复用它；
- Vercel adapter 仍只在精确环境/连接配置内复用有界 Pool；
- Cloudflare 部署输入不再要求或 materialize database URL，开发输入只把 Preview URL
  投影到 Wrangler local Hyperdrive system variable；
- 生成 binding 类型、Workshop unit tests、typecheck、lint、Cloudflare build 与 Vercel
  build 通过。

## [S5] Out of Scope

- 不修改数据库 schema、表数据、migration 或 Neon branch 拓扑；
- 不启用 Hyperdrive query cache，也不增加第二个 cached binding；
- 不改变 Better Stack monitor、readiness URL、频率或 incident confirmation policy；
- 不部署 Worker、不切流量、不删除旧 Worker variables；外部资源创建与发布仍需要单独
  授权。

## Tasks

- [ ] T1: 建立 provider-specific database composition 与 request-scoped Cloudflare adapter — acceptance: Cloudflare 每次 operation 使用新的 `pg.Client`/Drizzle，Vercel-only Pool 不进入 Cloudflare provider，现有 database consumers 无需改 API (covers: S2)
- [ ] T2: 配置独立 cache-disabled Hyperdrive bindings 与生成类型 — acceptance: top-level/Preview/Production 都声明 `WORKSHOP_DATABASE`，生成类型把它标为必需 `Hyperdrive`，origin 使用对应 Neon 非 pooled endpoint (covers: S3; depends: T1)
- [ ] T3: 收紧 Cloudflare deployment/local-development input — acceptance: deployed vars 不含 database URL，本地 Preview URL 仅进入 Wrangler local Hyperdrive system variable，Vercel/migration contracts 保持 (covers: S3; depends: T2)
- [ ] T4: 更新 regression tests 与 runtime architecture — acceptance: S4 的 lifecycle、provider isolation、deployment projection 和文档约束均有对应自动或静态证据 (covers: S4; depends: T1, T2, T3)
- [ ] T5: 执行完整相关验证并独立审查 — acceptance: 规格列出的 gates 有新鲜结果，review 对 spec compliance、correctness、codebase consistency 均无 critical finding (covers: S4; depends: T4)
