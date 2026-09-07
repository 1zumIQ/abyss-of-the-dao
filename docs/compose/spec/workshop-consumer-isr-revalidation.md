---
feature: workshop-consumer-isr-revalidation
status: delivered
updated: 2026-09-06
branch: codex/workshop-long-lived-isr
commits: db875d0814dd69ec7dc820d820e0d01bb8eea975..83a7e93e27f47075080eb33675044f88aba8aac3
---

# Workshop 公开页面 ISR 与 Registry Generation 刷新

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 长缓存修订（2026-09-05）：本次更新 S2、S5、S6，取代 2026-08-27 交付中的目录 24 小时 TTL
> 与所有定时维护无条件失效策略。原始交付范围为
> `5341ea611366cd1ed1fe5d70959da64405030c27..543f8052ec64ed58b3eb93950fc62453e5a173c3`；
> 下文 S1 保留最初问题背景，S3/S4 的统一失效边界和发布 Workflow 仍然适用。

## Report

**What was built** — 四类公开 Registry 页面统一使用一年 Edge ISR TTL。首次 scheduled reconciliation
没有处理内容变更时保留缓存，纯 descriptor 续期和只接管续期请求也保留缓存；内容发布与同一消息
的重投仍在 continuation handoff/ack 前执行统一 consumer layout 失效。发布 Workflow、显式部署
reconciliation、操作 smoke、浏览器 SWR 与会话新鲜度继续使用原有 owner。

变化判定由 maintenance 的内部 summary 表达，Queue 原生 attempts 承担同一消息的失败恢复线索。
实现没有新增依赖、数据库/Queue schema、缓存状态表或独立重试框架。自动重试耗尽后的恢复仍使用
现有 DLQ 或显式 reconciliation；普通无变化 Cron 不再替旧消息反复 purge，一年 TTL 是用户明确选择。

**Verification** —

- RED：修改生产逻辑前，maintenance/consumer 聚焦回归 38 项中 9 项按预期失败；其中四项直接证明
  无变化检查/纯续期会错误清空缓存，其余为新增变化分类契约。
- PASS：`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/platform/providers/cloudflare/registry-metadata-consumer.test.ts src/modules/registry/server/publication/maintenance.test.ts src/app/workshop/public-page-routes.test.tsx src/platform/providers/cloudflare/cleanup-consumers.test.ts`，4 文件/65 测试。
- PASS：改动 TS/TSX 的聚焦 ESLint，`--max-warnings=0`。
- PASS：`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.workers.config.ts src/app/cloudflare-worker.workers.test.ts src/platform/providers/cloudflare/workflows/publication.workers.test.ts`，2 文件/15 测试。
- PASS：`pnpm check`，56/56 tasks（50 cached），Workshop unit 527 文件/4200 测试、
  Workflow 8 文件/9 测试、Cloudflare Workers 7 文件/38 测试；包含 typecheck、lint 和 module boundaries。
- PASS：`pnpm build:cloudflare` 与 `pnpm build:vercel`，各 5/5 tasks（各 4 cached，Workshop 实际构建）。
  Cloudflare 四条目标路由均输出 `31536000s`；Vercel 维持运行时渲染和原有构建 fence。
- PASS：`pnpm --filter @daoyuan/workshop verify:http-semantics`，有效目录/package/release/publisher
  为 200，disabled 与缺失目标为 404，无重定向退化。
- PASS：`pnpm --filter @daoyuan/workshop verify:next-build-budgets --assume-fresh`，公开页与维护入口
  无禁止的能力依赖；`git diff --check` 通过。
- PASS：实现提交 pre-commit 的 `pnpm check:affected`，30/30 cached tasks。
- PASS：fresh reviewer 对 reviewed range 分别完成 spec compliance、correctness/security/data integrity、
  codebase consistency 与新增复杂度审查，四项全部通过，无未解决 critical finding；未重复运行已通过的重型检查。
- 本次没有部署、push、调用远端 Queue/maintenance/purge 或修改 Neon/R2；线上缓存留存和真实失效
  尚未实测。

**Journey log** —

1. 保留最初交付的 request-context 边界：通过真实默认 Vinext fetch 调用私有 route，使用包含
   route group 的 consumer layout pattern，避免无上下文 no-op 或漏掉嵌套页面。
2. 页面投影只消费 Index 和经校验的 contentBaseUrl。descriptor 续期复用两者，不能用
   generation 更新或成功请求数量代替页面内容变化。
3. 仅看本轮变化会漏掉“上一轮提交成功，purge/后续步骤失败”的恢复。原生 attempts 足以保住
   同一 Queue 消息的重投语义，无需新建持久化缓存状态。
4. 显式 card_manifest reconciliation 同时服务部署与已有 smoke，继续保留其主动失效语义。
5. 长 TTL 的剩余取舍是重试耗尽后的恢复：沿用现有 DLQ/显式操作，并在设计中说明新 Cron 不再
   无条件补刷。

## [S1] Problem

最初交付背景（2026-08-27）：Workshop 公开目录的主体完全来自低频、可枚举提交事件驱动的 signed Registry generation，
但固定路由 `/workshop` 仍声明 `force-dynamic`。每次 HTML/RSC 请求因此都要重新读取 private
current pointer、不可变 Index，完成边界校验、验签与公开目录投影；页面只有在整条链路完成后
才能输出 package 卡片。下载量虽然已经由独立 SWR 请求异步补齐，却不能抵消目录主体的
request-time Registry 成本。

既有 `workshop-page-cache-prefetch` 规格把目录保持动态，是因为历史 Vercel Next.js build 会在
构建阶段预渲染声明有限 `revalidate` 的固定路由，而构建环境没有运行时 Registry。Cloudflare
现已成为正式交付平台，Vinext CDN adapter 能为惰性 ISR HTML/RSC 提供边缘缓存与路径标签；
历史 Vercel 构建约束不应继续决定当前 Cloudflare 线上目录的首屏性能。

当前优化问题（2026-09-05）：目录已使用 24 小时 ISR，package、exact release 与 publisher
仍保留早期的 5 分钟 TTL。每两小时的定时维护，即使只是检查有效期或续签同一 Index，也会
失效整个 consumer layout，使低频变化内容无法长期命中缓存。

## [S2] Public consumer cache contract

- `/workshop`、`/workshop/packages/:packageId`、`/workshop/packages/:packageId/releases/:version`
  与 `/workshop/publishers/:publisherId` 统一声明 `revalidate = 31_536_000`（一年，用户明确选择）。
  保留 Next/Vinext 可静态分析的 route literal，不为四个配置值增加运行时配置层。
- Cloudflare 首次 MISS 或主动失效后的访问读取已验证 Registry 并渲染 HTML/RSC，后续访问使用
  同一边缘文档。发布、撤回、恢复、发布者资料变更仍通过现有失效入口更新，无需等待一年。
- 一年是缓存新鲜期和最终按时间再验证的兜底，不承诺绝对陈旧上限；后续请求和成功再验证仍是
  更新条件。浏览器保持 adapter 的 `max-age=0, must-revalidate`，不会因 Edge TTL 变成一年本地缓存。
- Registry 权威字段进入首屏；下载量、近期排行和交互会话的新鲜度继续归现有客户端 owner。
  单纯 snapshot renewal 复用同一 Index 和受校验的 contentBaseUrl，不改变页面投影，也无需重建文档。
- 历史 Vercel provider 保留目录读取前的 `connection()` fence，Cloudflare provider 仍为 no-op；
  不改变 route URL、metadata、筛选/分页、私有 no-store 页面或业务组件。

后续扩展：[Registry API 缓存规格](./workshop-registry-api-cache.md) 将本节既有维护入口扩展为
页面与公开 API 的共同失效操作 `revalidateWorkshopConsumerCache()`；下文记录原页面失效实现，
事件触发、无变化保留和失败重试规则继续适用。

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

- 失效判断继续归 Cloudflare Registry Queue consumer；业务变更 producer、Registry CAS/事务与
  publication Workflow 不各自增加缓存状态。Queue Envelope v1、数据库与公开 JSON 都保持原形。
- 原生 Cloudflare `Message.attempts` 从 1 开始，直接由默认 Worker 传入；在现有 Queue TypeScript
  port 上暴露这一必有属性，不写入消息 body，不新增重试预算或持久化状态。
- 维护的内部 initial-drain summary 报告 `hasContentChanges`：成功处理任何非 `snapshot_renewal`
  请求即为 true，包括 `changed: false` 的提交恢复。纯续期为 false。该 summary 只在同次调用中
  创建和消费，不是跨进程/持久化契约；保留已有处理计数与 continuation 判断。
- 首次 `scheduled_reconciliation` 只在 initial drain 涉及内容发布时失效。没有积压内容变更的
  `descriptor_fresh`、`registry_empty` 与纯 `snapshot_renewal` 保留页面缓存。
- 同一维护消息 `attempts > 1` 时，在维护成功返回后仍补做失效，即使重投结果为空或只续期。
  这覆盖上次已提交但 purge 失败，以及 drain 部分成功后后续步骤抛错而未返回 summary 的窗口。
  刷新必须先于 continuation handoff 和 ack；刷新失败继续沿用当前 Queue retry/DLQ。
- `request_committed`、`continuation` 与显式 `card_manifest_reconciliation` 保留现有失效语义。
  后者是部署后的 reconciliation 和已有 `workshop:smoke:revalidation:*` 命令使用的显式触发，
  即使结果为 current 也刷新，因此现有部署/操作恢复入口不会因例行检查优化失效。
- 不将原生 attempts 解释为跨消息的持久化缓存确认。自动重试耗尽后，现有 DLQ 与显式 reconciliation
  是恢复途径；新的无变化 Cron 不再持续重试旧消息的 purge。用户选择一年 TTL 意味着接受这一
  最终兜底期限，不新增 cache ledger、outbox、扫描器或跨消息状态机。
- Cloudflare scheduled handler 仍只发 scheduled reconciliation；Queue 仍通过当前默认 Vinext fetch
  request context 调用已鉴权 consumer-cache route。参考
  [Cloudflare Message API](https://developers.cloudflare.com/queues/configuration/javascript-apis/#message)。

## [S6] Verification and operational boundary

- 先让行为回归证明首次无变化例行检查/纯续期保留缓存；随后验证内容变更失效、失败后空结果重投、
  部分 drain 成功后抛错、continuation handoff 顺序，以及显式 reconciliation 仍可主动恢复。
  使用真实 maintenance owner 和边界 fixture 验证变化判定，避免只镜像条件表达式。
- 保留发布 normal/recovered/terminal-succeeded 的独立 refresh step、私有 route 鉴权、204/no-store
  与精确 consumer layout pattern 回归。route policy 验证四页一年 TTL，Cloudflare build 确认实际路由输出。
- 从 ui worktree 运行聚焦测试、相关 Workers suites、typecheck/lint/module boundaries、根 `pnpm check`、
  Cloudflare 与 Vercel builds。所有验证结束后安排 fresh reviewer，分别检查 spec compliance、correctness、
  codebase consistency，并额外判断新增字段/条件是否必要、是否引入重复 owner 或过度设计。
- 不调用远端维护、purge、Queue、Neon/R2 写入或部署/push；线上 HIT 保留和变更后的 MISS/HIT 验收仍需
  后续明确授权。本次交付仅承诺本地代码、测试、构建所能证明的行为。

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

- [x] T1: 统一四类公开页面的一年 TTL — acceptance: 四条 route 声明和 Cloudflare 构建输出均为 31_536_000 秒，目录 provider fence/现有路由行为保持 (covers: S2, S6)
- [x] T2: 区分例行检查与需恢复的页面失效 — acceptance: 首次无内容变化的定时检查和纯续期保留缓存；真实内容 drain 与重投在 handoff/ack 前失效；partial progress 不在重试中丢失；显式 reconciliation 与 publication refresh 保持 (covers: S3, S4, S5, S6)
- [x] T3: 完成相关验证和独立复杂度审查 — acceptance: 聚焦回归、相关 Workers、根检查、双平台构建通过，独立审查四个维度无未解决 critical，记录交付证据与远端未验证范围 (covers: S1, S2, S3, S4, S5, S6, S7; depends: T1, T2)
