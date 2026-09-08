---
feature: cloudflare-cache-purge
status: delivered
updated: 2026-09-09
branch: codex/workshop-cache-purge-context
commits: a42f0f241316ee9450fb8b79a3e3b0300830e318..a570f38b0871d27fa417be1d66a0736f5bb25904
---

# Cloudflare Cache Purge 失败处理

## Report

**What was built** — Queue 的 consumer cache 刷新改为通过 `ctx.exports.default.fetch()` 进入同一
Worker 默认入口的真实 fetch invocation，与既有 Publication Workflow 一致。保留唯一维护请求、
鉴权、页面/API 缓存操作、明确 purge 成功判断及原有重试/ack 边界；生产只有一处分发修改，
没有新增 binding、endpoint、依赖、缓存层、fallback 或重试状态机。

旧 Preview 两轮 Queue smoke 失败并出现原生 purge internal error，而同维护操作的真实 HTTPS
对照连续两次返回 204。修复后已获授权部署 Workshop Preview，并通过真实页面和 API 缓存失效
验收。该证据支持本次分发边界修复有效，不声称已解释 Cloudflare 未公开的内部错误实现，也不
保证提供方将来永久无故障。

**Verification** —

- `pnpm install --offline --frozen-lockfile --ignore-scripts`：PASS，无依赖变更。
- 失败优先回归：旧 wiring 在初版及补强后的组合回归均为 5 failed / 2 passed；补强回归的
  失败指向 Event cache unavailable，恢复修复代码后通过。未把测试夹具初期配置/类型错误当作
  有效产品复现。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.workers.config.ts`：最终 PASS，
  7 files / 41 tests。组合真实 access Proxy、维护 handler、consumer cache operation、Cloudflare
  adapter 和既有 vinext Route Handler 执行工具；验证页面/API 缓存、无关缓存、204/no-store、
  失败保留、成功重投及 ack/retry。
- Queue、maintenance-request、consumer-cache.cloudflare、维护 handler 与已有 smoke 的聚焦
  Vitest：PASS，5 files / 39 tests。四套 `typecheck` 和聚焦 ESLint PASS。
- `pnpm check`：生产修复后 PASS，56/56 tasks（51 cached）；Workshop 547 files / 4535 tests，
  Workers 41 tests、Workflow 9 tests。补强测试后提交 hook 再次 PASS，30/30 tasks（25 cached），
  包含 Workshop 4535 tests 与 Workers 41 tests。所有命令均等待最终退出。
- `pnpm build:cloudflare`、`pnpm build:vercel`：各 PASS，5/5 tasks（4 cached）。
  `pnpm workshop:deploy:check:cloudflare:preview`：PASS。之后只补测试与文档，生产构建输入未变。
  构建产生的 20 处 generatedAt-only 变化经语义比较后恢复，未纳入提交。
- Fresh independent review 初审发现组合证据缺口，补强后复审关闭；规格、正确性、代码库
  一致性、新增复杂度均 PASS。线上证据再审后确认 T4 可关闭，无未关闭 critical。
- 用户授权后执行 `pnpm workshop:deploy:publish:cloudflare:preview`：PASS，exit 0。
  source commit `a570f38b0871d27fa417be1d66a0736f5bb25904`；Worker `daoyuan-workshop-preview`；
  version `adc44f76-503f-4ac5-ac7c-c4416d865787`，100%；deployment
  `e93c0894-3270-49f4-ada3-789fcc4c920c`，创建于 `2026-09-08T16:16:58.339467Z`。
- `pnpm workshop:smoke:revalidation:preview`：PASS，exit 0；同 HKG 节点
  `HIT → MISS → HIT`，CF-Ray 为 `a37f46b7fd271056-HKG`、`a37f471258811056-HKG`、
  `a37f471abc381056-HKG`。
- 同次 Queue 刷新的额外只读 API 观察：`/workshop/api/registry/packages?limit=5` 在 SIN 节点
  `HIT (age 54) → MISS → HIT (age 1)`；最后三次 Ray 为 `a37f4709dd29fcff-SIN`、
  `a37f47129c534059-SIN`、`a37f471cbfbae10a-SIN`。没有用跨节点冷缓存冒充失效。
- `2026-09-08T16:20:55.944Z` 按精确新 version 查询日志：error events 0；主 Queue
  backlog count/bytes 均 0。仅为本次观察窗口证据，没有创建持续监控。

本机证据位于 `/tmp/daoyuan-purge-fix-preview-smoke.log`、
`/tmp/daoyuan-purge-fix-api-probes.json`、`/tmp/daoyuan-purge-fix-preview-evidence.json`，
以及 `/tmp/daoyuan-purge-fix-*.log`。本轮只部署 Workshop Preview；未 merge、push、操作生产、
迁移数据库或发布 CDN。本文收尾提交在上方 reviewed range 之外。

**Journey log** —

1. 保留已交付的 purge `success: true` 检查；“Promise 正常返回但被拒绝”与“平台原生异常”
   是两个边界，不能通过吞错解决后者。
2. JavaScript 内直接调用框架 handler 不会创建平台 fetch invocation；采用项目已有的
   default loopback，避免新增具名入口导致缓存 scope 改变。
3. 独立审查拒绝简化维护 stub 的自证测试；改为复用真实业务、框架执行工具和带实际标签的响应。
4. Queue outcome:ok 与积压归零不能单独证明失效；必须观察同一节点真实缓存冷却和重新命中。
5. 用同版本 HTTPS 对照与修复后 Preview 验收逐步排除候选，不同时改分发、TTL、标签和重试，
   保持问题可归因；平台内部实现未知的边界在报告中明确保留。

## [S1] Problem

Preview Registry metadata Queue 的页面缓存刷新曾在 Cloudflare Workers Cache `purge()`
抛出 `Unable to purge. Internal error.` 后重试。后续 `outcome: ok` 只能证明 invocation
正常结束：当前 Wiki 和 Workshop 共同使用的 `@vinext/cloudflare@1.0.0-beta.7` CDN
adapter 原先忽略 purge 返回值；已交付补丁拒绝 `{ success: false, errors }`，避免内部维护接口
返回 204、Queue ack 后公开页面仍使用旧缓存。当前待修的是仍然出现的原生 purge 异常。

抛异常的提供方内部原因尚无已验证解释。本次不把同版本重试正常返回当作故障已消除的证据。

## [S2] Design

- 保留已交付的 `@vinext/cloudflare` CDN adapter purge 结果检查，以及仓库已有的
  pnpm `patchedDependencies` 补丁和 lockfile 身份。Wiki 和 Workshop 共用这一行为；
  不复制 adapter，不新建 runtime package，不改变依赖版本。
  依据为 [Cloudflare purge 返回值约定](https://developers.cloudflare.com/workers/cache/purge/#return-value)。
  后续依赖升级只有在未打此补丁的发布版本通过相同接受/拒绝回归后，才可移除此补丁。
- 对非空失效标签，仅平台明确返回 `success: true` 才完成该次失效。拒绝结果必须抛出错误，
  诊断只包含固定错误类型和有界的提供方数字错误码，不输出提供方原始消息或请求数据。
  平台抛出的原始异常继续传播，不转换成成功，不在 adapter 内新增重试。
- 保持现有失效标签、页面响应缓存头、默认 entrypoint 所有权；Queue 的请求分发
  由 S4 统一为真实 default-entrypoint fetch，与具名 Publication Workflow 一致。无 Workers Cache 上下文的
  本地/非 Cloudflare 模式以及空标签操作保持原有行为。
- Queue 继续在刷新失败时不 ack 并按现有策略重试；重投递即使 Registry ledger 已为空，仍须
  再次完成缓存刷新后才 ack。Publication 继续只重试刷新步骤，不重发已提交的 Registry。
  复用现有维护接口与错误通道，不修改 Queue envelope、HTTP 成功约定、数据库或持久 JSON。
- 已有回归使用安装后的真实 CDN adapter，证明拒绝、异常、明确成功以及原有无操作行为。
  Queue 的组合回归证明真实 adapter 拒绝可到达既有 retry/ack 边界；不使用源码字符串断言，
  不伪造缓存已清除。已有 Workflow 刷新隔离测试继续验证其承诺。
- 本地验收包含聚焦回归、类型/ lint /模块边界、完整 `pnpm check` 和两个平台构建。
  线上恢复必须另外通过已有 `workshop:smoke:revalidation:preview` 观察
  `HIT → MISS/EXPIRED → HIT`，同时检查部署后的错误；invocation ok 不替代这个证明。

## [S3] Out of Scope

不新增缓存存储、Queue、endpoint、secret、重试状态机或运行时 fallback；不改变 Registry
发布事务、HTTP/持久化契约、现有标签与 TTL、权限边界。不得硬编码 vinext 私有页面标签，
不得用 zone purge 清理另一种缓存或以 outcome:ok 代替缓存失效证明。

本轮本地实现、验证和提交已获授权。沿用本任务已授权的 Preview 缓存失效验收；push、
新版本部署、生产动作和业务数据写入须另行明确授权。若远端部署尚未授权，只能报告本地
修复已验证、线上确认待执行，不能把 Preview 验收标为通过。

## [S4] 默认 fetch 上下文与失败边界

当前 a42f0f241 的 Queue 在自己的事件回调中直接调用 vinext `handler.fetch(request, env, ctx)`。
这只是在 Queue invocation 内进入 JavaScript handler，不建立平台 fetch invocation。
同版本线上 Queue 两轮 smoke 失败并记录 `_WorkersCachePurgeEntrypoint.purge` internal error；
同一个已鉴权维护操作经真实 HTTPS fetch 连续两次返回 204。此对照支持先修正事件到请求的
分发边界，不证明 Cloudflare 按合同禁止 Queue 调用 cache.purge，也不排除平台暂时故障。

- Queue 刷新通过 `context.exports.default.fetch(request)` 分发到同 Worker 默认 entrypoint。
  与已有 Publication Workflow 使用同一种平台能力；不新增 SELF binding、具名 entrypoint、
  public-origin 网络回环或 dispatcher 包装层。新 fetch invocation 不要求新 isolate。
- 保留唯一 `refreshWorkshopConsumerPages` 请求构造和结果验证：准确路径、环境级 Bearer
  credential、manual redirect、严格 204/no-store 维护响应。消费者只有必要刷新完成后 ack；
  拒绝、throw 和非 204 继续沿原有失败/重试边界处理，不吞错、不在 transport 内重试。
- 回归验证 Queue 触发的真实维护业务在接收 fetch invocation 的缓存 scope 清除页面与 API
  缓存；Queue 事件 scope 的 purge 不被借用。测试使用现有 Workers suite 和真实 adapter，
  以缓存残留、ack/retry 与公开维护响应为证据，不只断言私有 dispatcher 方法名。
- 验证失败时保留缓存、禁止 ack；后续成功重投仍能刷新。无变化的首次 scheduled check
  保持不刷新。已有 Workflow 的同 default entrypoint 行为不改写。

## [S5] 验收与复杂度

- 先运行新增回归并确认旧 wiring 在预期上下文边界失败；修复后通过聚焦 Workers、Queue、
  maintenance 与真实 CDN adapter 回归，随后执行 typecheck/lint/模块边界、完整 check 与
  Cloudflare/Vercel 构建。所有重型验证退出后才独立审查。
- 新版 Preview 部署获授权后，以同一精确 SHA 执行已有 HIT → MISS/EXPIRED → HIT smoke，
  结合 Queue 错误与积压，确认修复有效。平台错误仍存在时重新推导原因；不叠加备用路径。
- 独立审查必须分别给出规格、正确性、代码库一致性、复杂度结论。仅允许有证据必要的
  wiring/测试变更；禁止用新抽象、复制 adapter、改 TTL 或增加重试掩盖未确认的根因。

## Tasks

- [x] T1: 建立事件/请求上下文回归 — acceptance: 旧 Queue wiring 的刷新行为失败，接收 fetch scope 的缓存与 ack/retry 有可观察断言 (covers: S1, S4)
- [x] T2: 统一 Queue 默认入口分发 — acceptance: 复用现有维护请求和 default loopback；缓存清除后才 ack，失败重试与无变化策略保持 (covers: S2, S3, S4; depends: T1)
- [x] T3: 本地验证与独立审查 — acceptance: S5 本地命令完成；规格、正确性、一致性和复杂度无未关闭 critical (covers: S3, S4, S5; depends: T2)
- [x] T4: Preview 对照验收 — acceptance: 授权部署后的精确 SHA 通过真实缓存失效 smoke，记录 Queue 状态；未授权或失败时保持未完成 (covers: S4, S5; depends: T3)
