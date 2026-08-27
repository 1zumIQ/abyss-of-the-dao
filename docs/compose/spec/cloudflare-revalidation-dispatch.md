---
feature: cloudflare-revalidation-dispatch
status: delivered
updated: 2026-08-27
branch: preview-cf
commits: 6ec113a2e13b6cee22d12e0ff39cf652661102b2..cf744d6da019da1aa4a97644fbc845255dca0b43
---

# Cloudflare 内部 Revalidation Dispatch 收敛

## Report

**What was built** — Wiki weekly applause Scheduled 与 Workshop Registry metadata Queue 现在都按默认
Worker entrypoint owner 直接调用各自当前的 Vinext fetch handler。Wiki synthetic Request 改为
`redirect: 'manual'`，并且只有未重定向的精确 `204` 才记录 completed；其它响应在 best-effort cancel
body 后使 Scheduled invocation 失败。Workshop Queue 复用已有严格 maintenance Request/response owner，
在 refresh 完成后才 ack；具名 Publication Workflow 则原样保留
`this.ctx.exports.default.fetch(request)`，由默认 Worker Route Handler 的 `revalidatePath()` 最终驱动
该默认请求上下文的 `ctx.cache.purge()`。没有新增 `direct | redirect` mode、dispatcher factory、跨 app
runtime package、兼容层、备用 HTTP 路径或第二状态机。

**Verification** — 测试先在旧实现上精确失败：Wiki 因默认 `follow`、接受非 `204`/redirect 共 3 项失败，
Workshop 因 Queue 仍走 loopback 失败 1 项。实现后 Wiki 7/7、Workshop maintenance/Registry consumer
14/14、Cloudflare Workers 34/34 通过；Wiki 与 Workshop 完整 typecheck、变更文件 ESLint、3478 个
production sources 的 module-boundary validation、Cloudflare build 5/5 均通过。implementation commit
的 pre-commit 最终通过 50/50 tasks，包含 Wiki 238 files/1596 tests、Workshop 509 files/3895 tests、
Workflow 8/8 与 Workers 34/34。Fresh reviewer 未发现 runtime correctness、安全、数据完整性、架构一致性
或过度设计问题；指出的两项 Low 均为本交付文档收尾并已校正。本次没有调用远端 maintenance Route、
Cron、Queue 或 Workflow，没有 purge、deploy、push，也没有修改任何 Cloudflare 远端状态。

**Journey log** —

1. 从真实调用链区分默认 Worker handler 与具名 Workflow entrypoint，而不是按“都是后台事件”抽象成同一 mode。
2. Wiki weekly applause 的正常运行证明 direct Vinext handler 本身不是 Queue smoke 的失败条件；故障收敛到
   当前 workerd 对 synthetic `Request` 的 `redirect: 'error'` 构造不兼容。
3. 用失败优先回归固定 manual redirect、精确 `204`、Queue direct dispatch、ack 顺序与 Workflow loopback。
4. 保留已有 `(Request) => Promise<Response>` 窄策略注入；真实差异只留在一行 entrypoint adapter，不新增框架。
5. 同步修正旧 ISR/Registry Queue 交付规格，明确 Cron 只发 wake-up、Queue 负责 direct refresh，Publication
   Workflow 的 loopback 负责跨入默认 Worker cache owner。

## [S1] Problem

Wiki weekly applause Scheduled Handler 与 Workshop Registry metadata Queue 都从默认 Worker
entrypoint 构造私有 Request，再进入 Vinext Route Handler 完成 cache revalidation。真实 Queue smoke
曾被错误归因为直接调用 Vinext fetch handler 缺少 request context，因而把 Workshop Queue 与
Publication Workflow 一并改成 `ctx.exports.default.fetch`；但后续运行时间线证明，Queue 的真实故障
发生在 `new Request(..., { redirect: 'error' })`，且 loopback 已上线时仍然失败，只有改成
`redirect: 'manual'` 后才成功。

当前实现因此留下两类不必要的不一致：默认 entrypoint 的 Wiki 使用 direct dispatch，而同属默认
entrypoint 的 Workshop Queue 使用 loopback；Wiki 又没有像 Workshop 一样拒绝 redirect 与非 `204`
响应，Cloudflare Cron event 可能在内部 Route Handler 返回失败状态时仍被记录为成功。与此同时，
Publication Workflow 是具名 entrypoint，不能为了表面统一直接复用自己的 execution context 去清理
默认 public entrypoint 的 cache。

## [S2] Entrypoint-owned dispatch

- 默认 Worker export 拥有公开页面 cache。Wiki `scheduled()` 与 Workshop `queue()` 都是该默认
  export 的 handler；它们使用当前 invocation 的 `env`、`ctx` 直接调用
  `vinext/server/fetch-handler`。Vinext 负责建立 request-scoped context，并保留当前默认 entrypoint
  的 cache owner。
- `WorkshopReleasePublicationWorkflow` 是具名 `WorkflowEntrypoint`。它继续通过
  `this.ctx.exports.default.fetch(request)` 把鉴权 Request 交给默认 Worker；默认 Worker 再进入 Vinext
  consumer-cache Route Handler，由 `revalidatePath()` 驱动 CDN adapter 使用该默认请求的
  `ctx.cache.purge()`。这条 loopback 确保按 entrypoint 隔离的 purge 命中公开页面 cache，而不是
  Workflow entrypoint 自己的 cache。
- dispatch 差异只存在于上述两个真实 cache owner，不暴露 `direct | redirect` 之类实现 mode，
  也不新增 dispatcher factory、service/facade 或跨 app runtime package。现有
  `(request: Request) => Promise<Response>` 参数继续作为唯一窄策略边界；调用点各自提供一行与
  entrypoint owner 一致的 adapter。

## [S3] Exact internal response contract

- Wiki weekly applause 与 Workshop consumer-cache 合成 Request 都显式使用
  `redirect: 'manual'`，避免携带私有鉴权 header 自动跟随到其它 origin，并适配当前 workerd。
- 两条 dispatcher 都必须等待 Route Handler 完成，只接受未重定向的精确 `204`。redirect、任意
  其它状态或 dispatch 异常均使 owning Scheduled/Queue/Workflow invocation 失败或进入其既有 retry；
  非成功响应 body 在抛错前 best-effort cancel。
- Workshop 继续使用现有 environment-scoped secret、bounded maintenance error projection 与 Queue
  retry/ack 顺序；本次不增加兼容 reader、备用 HTTP 路径或第二套失败状态。

## [S4] Complexity and verification boundary

- 只修改 Wiki weekly dispatcher、Workshop Queue 的 dispatch adapter、相关行为测试及与当前实现
  冲突的规格措辞。Publication Workflow 的 retry step、Route Handler、Registry ledger、Queue
  envelope、Cron topology 与部署 hook 不变。
- 行为回归必须证明：Wiki Request 是 manual；Wiki 非 `204`/redirect 不再被报告为 completed；
  Workshop Queue 在 ack 前通过默认 entrypoint 的 direct Vinext handler 刷新；Publication Workflow
  仍通过 default-export loopback，并保持 refresh-only retry。
- 验证只在本地执行。不得触发真实 Cron/Queue/Workflow、调用 Preview/Production maintenance route、
  purge cache、部署、push 或修改任何 Cloudflare 远端状态。

## Tasks

- [x] T1: 固定 entrypoint owner 与严格响应的回归测试 — acceptance: 测试在现状下分别因 Wiki 未使用 manual/未拒绝非 204，以及 Workshop Queue 仍依赖 loopback 而失败 (covers: S2, S3, S4)
- [x] T2: 收敛 Wiki 与 Workshop 默认 entrypoint dispatch — acceptance: Wiki Scheduled 与 Workshop Queue 均 direct dispatch；两条内部 Request 都 manual 且只接受未重定向精确 204；Workflow loopback 与 retry 不变 (covers: S2, S3; depends: T1)
- [x] T3: 校正交付文档并完成本地验证 — acceptance: 规格不再把 Queue smoke 归因为缺少 Vinext request context；聚焦测试、Wiki/Workshop typecheck、lint、module boundaries 与 Cloudflare build 通过 (covers: S1, S4; depends: T2)
- [x] T4: 独立审查正确性与复杂度 — acceptance: fresh reviewer 分别确认规格符合性、正确性、代码库一致性与复杂度合理性，无未处理 critical finding (covers: S1, S2, S3, S4; depends: T3)
