---
feature: cloudflare-cache-purge
status: in-progress
updated: 2026-09-08
branch: codex/workshop-cache-purge-context
---

# Cloudflare Cache Purge 失败处理

## Report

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
- [ ] T3: 本地验证与独立审查 — acceptance: S5 本地命令完成；规格、正确性、一致性和复杂度无未关闭 critical (covers: S3, S4, S5; depends: T2)
- [ ] T4: Preview 对照验收 — acceptance: 授权部署后的精确 SHA 通过真实缓存失效 smoke，记录 Queue 状态；未授权或失败时保持未完成 (covers: S4, S5; depends: T3)
