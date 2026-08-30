---
feature: workshop-consumer-isr-revalidation
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: 5341ea611366cd1ed1fe5d70959da64405030c27..543f8052ec64ed58b3eb93950fc62453e5a173c3
---

# Workshop 公开目录 ISR 与 Registry Generation 刷新

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Workshop 公开目录现在由 Cloudflare 以 24 小时 TTL 的 ISR 文档交付，
Registry 权威卡片直接进入首屏 HTML/RSC；现有下载量 SWR 保持独立异步补齐。历史 Vercel
provider 只在目录 Registry 读取前调用 `connection()`，继续规避 build-time Registry I/O，页面
业务实现没有分叉。Registry owner 新增唯一 consumer layout 失效操作；Cloudflare publication
Workflow 与 Registry metadata Queue consumer 均在 generation durable finalization 后，通过现有
environment-scoped maintenance 鉴权和真实 Vinext Route Handler request context 调用它。Release
normal/recovery/terminal-succeeded 与全部 metadata source 均覆盖，刷新步骤独立、幂等、可重试，
不依据 `changed`，也不进入 Registry CAS/数据库事务或 publication failure 状态机。Maintenance
HTTP current-v1 Envelope 从 `unknown` 严格解码，顶层、`data` 与 execution/action 的未知字段全部
失败关闭；没有新增 secret、事件总线、缓存 ledger、兼容 reader、手写 Cloudflare purge 或第二套
目录 authority。

**Verification** — 改动前对线上 Preview 连续三次只读探测均得到 `CF-Cache-Status: BYPASS`、
`Cache-Control: private, no-store`，TTFB 为 0.706s、0.683s、0.883s，确认部署版本仍在逐请求执行
动态目录链。实现后的聚焦行为回归 9 文件/67 测试、Cloudflare publication Workers 9/9、完整
Workflow 8/8、Cloudflare Workers 23/23 均通过；审查修复后的 domain/provider 14 项测试再次通过。
Workshop 四套 TypeScript 配置、全量 lint、3501 个 production sources 的 module-boundary validation、
Next build budgets、HTTP semantics 与 `git diff --check` 全部通过。Cloudflare production build 明确
把 `/workshop` 标为 `ISR (86400s)`；历史 Vercel production build 成功完成静态生成且把同一路由
标为 Dynamic。实现提交的 pre-commit 通过 41/41 tasks（Workshop 517 文件/3899 测试）；审查修复
提交再次通过 33/33 affected tasks（109 文件/1148 测试）。Fresh reviewer 最初只发现 maintenance
Envelope 未拒绝未知字段这一项 Low，修复后复核确认 critical/high/medium/low 全部为零。本次没有
部署、push、调用私有 maintenance route、清理 Cloudflare cache、发布 Registry 或修改任何远端数据；
新代码部署后的真实 MISS→HIT、edge tag purge 与 TTFB 仍需单独授权后验收。

**Journey log** —

1. 线上 Preview 基线先证明慢点不是下载量 SWR，而是当前部署对整个目录响应使用 `BYPASS` 与
   `private, no-store`；空目录也需要约 0.68–0.88 秒 TTFB。
2. 历史 Vercel 的固定 ISR build-time Registry 读取被收敛为 provider-owned、directory-only
   `connection()` fence；Cloudflare 因而可以使用 ISR，而旧构建线不再反向决定当前平台性能。
3. Vinext Cloudflare CDN adapter 只有在默认 Worker 的真实 fetch request context 中才能执行 tag purge。
   具名 Publication Workflow 先通过 `ctx.exports.default.fetch()` 进入默认 Worker；默认 Worker 自己的
   Queue handler 则直接调用 Vinext fetch handler。两者最终进入同一个鉴权 Route Handler，并使用
   `/workshop/(consumer)` layout 而不是浏览器 URL。
4. Release publication 和 Registry metadata Queue 分别保留一个窄调用点，共用同一 consumer cache
   operation。恢复成功与 `changed: false` 不会漏刷新；Queue 重投即使看到 current/empty 仍在 ack 前
   重试刷新，以闭合上一次 delivery 已提交 generation、但 cache refresh 失败的窗口。
5. 独立审查发现共享 Envelope helper 的普通 `z.object` 会静默 strip 顶层未知字段；最终只在
   Workshop current-only maintenance transport 内收紧 strict schema，保持 wire shape 不变，没有
   扩大到共享 codec 或增加历史迁移。

## [S1] Problem

Workshop 公开目录的主体完全来自低频、可枚举提交事件驱动的 signed Registry generation，
但固定路由 `/workshop` 仍声明 `force-dynamic`。每次 HTML/RSC 请求因此都要重新读取 private
current pointer、不可变 Index，完成边界校验、验签与公开目录投影；页面只有在整条链路完成后
才能输出 package 卡片。下载量虽然已经由独立 SWR 请求异步补齐，却不能抵消目录主体的
request-time Registry 成本。

既有 `workshop-page-cache-prefetch` 规格把目录保持动态，是因为历史 Vercel Next.js build 会在
构建阶段预渲染声明有限 `revalidate` 的固定路由，而构建环境没有运行时 Registry。Cloudflare
现已成为正式交付平台，Vinext CDN adapter 能为惰性 ISR HTML/RSC 提供边缘缓存与路径标签；
历史 Vercel 构建约束不应继续决定当前 Cloudflare 线上目录的首屏性能。

## [S2] Directory cache contract

- `/workshop` 的默认目录投影删除 `force-dynamic`，声明 `revalidate = 86400`。Cloudflare 首次
  MISS 或失效后的首次访问读取并验证一次 Registry，随后完整 HTML/RSC 由边缘 ISR 缓存复用。
  24 小时只是漏刷新时的最终兜底，日常新鲜度由 generation 提交后的 on-demand revalidation
  保证。
- package 名称、版本、类型、发布者、摘要、依赖与其他 Registry 权威字段随 ISR 文档直接输出。
  下载量、近期排行等高频且非权威的数据继续使用现有客户端 SWR；不进入 ISR 投影、不缩短页面
  TTL，其失败也不阻塞目录主体。
- 不采用“纯静态空壳 + 浏览器再拉完整 Registry”作为最终形态。该方案只保留为未来无法隔离
  provider 构建约束时的退路，本次不实现第二套页面或客户端目录 authority。
- 历史 Vercel provider 在目录 Registry 读取之前调用 `connection()`，使该固定页继续在真实请求
  时渲染并避免 build-time Registry I/O；Cloudflare provider 对同一 capability 为 no-op。页面
  业务实现、公开投影与 URL 保持唯一，平台差异只存在于现有 provider import boundary。

## [S3] Request-context revalidation boundary

- Registry owner 提供唯一的 `revalidateWorkshopConsumerPages()` 操作，并且只执行
  `revalidatePath('/workshop/(consumer)', 'layout')`。参数使用真实 App Router 文件结构，保留
  route group；失效 consumer layout 下的目录、package、exact release、publisher、曾缓存的
  not-found 以及撤回/恢复结果，不维护多条可遗漏的可见 URL 列表，也不调用 Cloudflare 全站 purge
  API。
- 新增 `/workshop/api/internal/maintenance/consumer-cache` 私有 Route Handler。它复用现有
  environment-scoped maintenance Bearer 鉴权、zone enable、secret isolation、无 query/body 与
  no-store 契约；鉴权成功后调用上述唯一操作，等待 Vinext request-scoped pending revalidation
  完成，再返回精确 `204`。
- Cloudflare handler 不在无 Vinext request context 的执行类中直接调用 `revalidatePath()`。具名
  Publication Workflow 通过 `ctx.exports.default.fetch()` 进入默认 Worker；默认 Worker 中实际触发
  revalidation 的 Queue/Scheduled handler 使用当前 invocation 的 `env`、`ctx` 直接调用
  `vinext/server/fetch-handler`。两条路径都必须等待、禁止自动 redirect，且只接受未重定向的精确
  `204`，不把无上下文 no-op 或错误响应当作成功。
- 不新增 secret、显式 service binding 配置、事件总线、缓存状态表、手写 Cache API 或独立 purge 框架。
  Preview 继续只使用 Preview maintenance secret，Production 继续只使用 production Cron secret；
  Development 不执行远端/边缘刷新。

## [S4] Release publication refresh step

- Cloudflare release publication Workflow 在 immutable Registry 对象发布、current pointer CAS、
  Registry ledger、release materialization 与 publication durable finalization 全部成功后，运行
  独立命名的 `refresh workshop consumer pages` step。该具名 Workflow 通过
  `this.ctx.exports.default.fetch()` 把 maintenance request 交给默认 Worker，完成 route-owned
  revalidation 后才返回 Workflow `succeeded`。
- 正常 publish 与 post-CAS failure reconciliation 的 `recovered_succeeded` 先收敛到同一个成功
  结果，再无条件刷新；不能依据 `publication.changed`。若 pointer 已切换但响应丢失，重放可能
  返回 `changed: false`，仍必须失效旧页面。
- 已经持久化为 `succeeded` 的 terminal claim 也执行同一刷新 step，保证 Workflow restart 即使
  从头读取 terminal publication 也不会绕过尚未完成的 cache refresh；terminated publication
  不刷新。
- refresh step 复用现有 Cloudflare Workflow step retry policy。重复 route-group purge 天然幂等；
  refresh 失败不会回写或伪造 Registry/publication failure，不进入数据库事务，也不撤销已经提交
  的 generation。重试耗尽时 Workflow 保持 errored 而不是谎报 succeeded。
- 历史 Vercel public Registry 页面由 provider fence 保持 request-time dynamic，因此不为旧 WDK
  workflow 增加无效的 ISR refresh step。

## [S5] Metadata maintenance refresh

- `release_yanked`、`release_restored`、`package_withdrawn`、`package_restored`、
  `publisher_profile_changed`、CardManifest drift 与 `snapshot_renewal` 继续由现有 Registry ledger/
  metadata Queue owner 提交；不在各 mutation producer 旁复制缓存调用。
- Registry metadata Queue consumer 在一次 ledger drain 或 maintenance reconciliation 完成后、确认消息
  之前调用一次 consumer layout revalidation。重投即使已看到 empty/current，也仍重试 refresh，覆盖
  generation 已提交但上一次 delivery 在 cache refresh 阶段失败的窗口；blocked/reconciliation-required
  则按现有 lease/infrastructure retry，不伪造 cache 成功。
- Cloudflare `scheduled()` 只发送 `scheduled_reconciliation`，不再进入 Registry HTTP maintenance
  控制面。Queue handler 作为默认 Worker handler，使用当前 invocation 的 `env`、`ctx` 直接把鉴权
  consumer-cache Request 交给 Vinext fetch handler；Vercel Cron、manual maintenance 与
  Production-to-Preview relay 已由 Registry metadata Queue 迁移删除。
- 本功能不为极端“generation 已提交、进程在 refresh 前终止”新增 durable cache outbox；24 小时
  ISR TTL 是该漏刷新窗口的明确兜底。maintenance 的 partial batch failure 仍由既有 queue retry/
  reconciliation 处理，不把 revalidation 混入 Registry CAS/finalization 状态机。

## [S6] Verification and operational boundary

- 先用行为回归固定：目录 ISR 声明与 provider fence 顺序；私有 route 的鉴权、精确 route-group
  layout pattern、204/no-store；release publish/recovery/terminal-success 后的独立 refresh step 与
  bounded retry；metadata succeeded/failed/empty 与 blocked/reconciliation retry 的刷新判断；Workshop
  Scheduled 只发送 Registry reconciliation wake-up，随后 Registry Queue delivery 经当前 Vinext handler
  dispatch authenticated consumer-cache Request，而其他 cleanup lanes 仍独立 settle。
- 运行聚焦 Vitest、Workshop Workflow/Workers suites、typecheck、lint、module-boundary validation，
  并分别完成 Cloudflare 与历史 Vercel production build。Cloudflare 产物需证明目录为有限 ISR；
  Vercel build 需证明固定目录不在构建期读取 Registry。
- 本地构建与测试不得调用 Preview/Production maintenance route、不得触发真实 cache purge、不得
  发布 Registry、启动真实 Workflow、部署或 push。远端 Preview 的 `CF-Cache-Status`、首次 MISS
  与后续 HIT/TTFB 验收只在用户另行授权部署后进行。

## [S7] Out of Scope

- 不改变 Registry Index、ReleaseDocument、CardManifest、publication/maintenance Envelope 或数据库
  schema，不添加兼容 reader、alias、双写、migration 或 schema-version bump。
- 不改变目录搜索、类型筛选、keyset pagination、浏览器固定 generation、Local Preview、安装流程、
  package/release/publisher UI 或下载量 API/SWR 刷新周期。
- 不为 package/publisher 单独维护 path 列表，不增加 custom cache tag、Cloudflare purge API、预热
  请求、后台 scanner、缓存 generation ledger 或第二套状态机。
- 不部署 Preview/Production，不修改 Neon、R2、Registry、Workflow、Cron、secret 或 Cloudflare
  cache，不 push。

## Tasks

- [x] T1: 将目录改为 Cloudflare 长 TTL ISR 并隔离 Vercel 构建约束 — acceptance: `/workshop` 导出 `revalidate = 86400` 且不再 `force-dynamic`；Cloudflare fence 为 no-op，Vercel 在默认 Registry 读取前调用 `connection()`；下载量 SWR 与其他公开页面行为不变 (covers: S2, S6)
- [x] T2: 建立唯一、私有、request-context consumer revalidation 边界 — acceptance: authorized exact maintenance request 调用一次 `revalidatePath('/workshop/(consumer)', 'layout')` 并在完成后返回 204/no-store；无效 method/query/body/secret/环境不执行；无新增 secret 或直接 Cloudflare purge (covers: S3, S6)
- [x] T3: 在 Cloudflare publication Workflow 增加 post-finalization durable refresh step — acceptance: normal、changed=false recovered、failure-record recovered 与 terminal-succeeded 都在返回成功前刷新；terminated 不刷新；transient failure 只重试 refresh，耗尽时不回写 publication/Registry failure (covers: S4, S6; depends: T2)
- [x] T4: 让全部 metadata generation maintenance 在批次完成后刷新 — acceptance: Registry metadata Queue 在 drain/maintenance 完成后、ack 前经默认 Worker 的 authenticated Vinext handler 刷新；refresh 失败重投，blocked/reconciliation-required 保持原 retry；Cron 仅发送 scheduled wake-up，旧 Vercel/manual/relay 控制面已删除 (covers: S3, S5, S6; depends: T2)
- [x] T5: 完成双 provider 构建、边界检查与独立评审 — acceptance: 聚焦测试、Workflow/Workers、typecheck、lint、module boundaries、Cloudflare/Vercel builds 全部通过；fresh reviewer 分别确认 spec compliance、correctness/security/data integrity 与 codebase consistency，无未解决 critical finding (covers: S1-S7; depends: T1, T2, T3, T4)
