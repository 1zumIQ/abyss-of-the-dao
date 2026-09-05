---
feature: cloudflare-cache-purge
status: delivered
updated: 2026-09-06
branch: codex/cloudflare-cache-purge
commits: d2b2afa87194e263af9e8bb87591a5c9a9b5aba0..88017c1da6ffe8e2aa6020d994e639f95982df15
---

# Cloudflare Cache Purge 失败处理

## Report

**What was built** — Wiki 与 Workshop 共用的 Cloudflare CDN adapter 现在要求 purge 明确返回
`success: true`。返回拒绝、缺失或畸形成功标记时抛出 `CloudflareCachePurgeError`，错误文本只携带
至多 16 个候选错误条目中的安全整数码。提供方异常原样传播；已有 Queue 和 Publication Workflow
继续负责重试，只有失效操作被接受后才走正常成功路径。补丁通过现有 pnpm 机制固定，没有升级依赖、
复制 adapter 或添加新的重试状态。

本地修复和独立审查已完成。Preview 部署及真实 `HIT → MISS/EXPIRED → HIT` smoke 尚未执行，
需要单独授权；本交付不宣称 Cloudflare 平台内部异常已消除或 Preview 边缘缓存已验收恢复。

**Verification** —

- 失败优先回归：旧 adapter 的新测试 7 failed / 4 passed，均因缺少明确接受检查而错误 resolve；
  接入真实 adapter 的已有 Queue 测试 1 failed / 15 passed，直接观察到拒绝后错误 ack。
- `pnpm --filter @daoyuan/wiki exec vitest run tooling/platform/vinext-cloudflare-cdn-purge.test.ts tooling/platform/verify-vinext-patches.test.ts tooling/platform/vinext-client-reuse-cache-policy.test.ts`：3 files / 17 tests PASS。
- `pnpm --filter @daoyuan/workshop exec vitest run src/platform/providers/cloudflare/registry-metadata-consumer.test.ts src/platform/providers/cloudflare/maintenance-request.test.ts tooling/maintenance/consumer-revalidation-smoke.test.ts`：3 files / 30 tests PASS。
- 独立临时目录仅复制 20 个 workspace 的 manifests、锁文件与补丁，执行
  `pnpm install --frozen-lockfile --offline --ignore-scripts` PASS；分别从 Wiki/Workshop 的干净
  安装导入真实 adapter，验证拒绝/成功结果，并逐字节确认与工作区测试的运行代码一致。
- `pnpm check`：56/56 tasks PASS（46 cached），包含类型、lint、3542 个 production sources 的
  模块边界，Wiki 1624 tests、Workshop 4248 tests、Cloudflare Workers 38 tests、Workflow 9 tests。
  Wiki 的 34 项真实 provider 测试按原有配置跳过。
- `pnpm build:cloudflare` 与 `pnpm build:vercel`：各 5/5 tasks PASS，进程均 exit 0；两个 Cloudflare
  Worker 产物均包含修复。构建产生的 20 个 Catalog `data.generatedAt` 变更未纳入提交。
- 实现提交的普通 pre-commit `pnpm check:affected`：56/56 tasks PASS（45 cached），最终 exit 0。
- Fresh independent review：规格符合性、正确性、代码库一致性、复杂度均 PASS，无 critical 或待修问题；
  审查独立比较完整 lockfile，确认只有新增补丁身份，没有其他依赖版本或解析变化。

**Journey log** —

1. 将“平台抛异常”和“Promise 正常返回但 purge 被拒绝”分开复现；后者才是本次已证明的成功判定缺陷。
2. 在共享第三方 owner 修复；既有 Queue 与 Workflow 已拥有正确的重试边界，无需再次实现。
3. pnpm patch 操作曾顺带归一化无关 peer resolution；最终保留原依赖图，只加入本补丁身份，并用
   冻结锁文件的干净安装和独立结构比较验证范围。
4. Queue invocation ok 不是边缘缓存失效证明，真实 Preview 验收继续使用现有 cache transition smoke。

## [S1] Problem

Preview Registry metadata Queue 的页面缓存刷新曾在 Cloudflare Workers Cache `purge()`
抛出 `Unable to purge. Internal error.` 后重试。后续 `outcome: ok` 只能证明 invocation
正常结束：当前 Wiki 和 Workshop 共同使用的 `@vinext/cloudflare@1.0.0-beta.5` CDN
adapter 忽略了 purge 返回值，平台以 `{ success: false, errors }` 返回的拒绝会被误认为成功。
这可能导致内部维护接口返回 204、Queue ack，但公开页面仍使用旧缓存。

抛异常的提供方内部原因尚无已验证解释。本次不把同版本重试正常返回当作故障已消除的证据。

## [S2] Design

- 在现有 `@vinext/cloudflare` CDN adapter 的 purge 调用处修复结果检查，通过仓库已有的
  pnpm `patchedDependencies` 固定补丁及 lockfile。Wiki 和 Workshop 自动共用同一修复；
  不复制 adapter，不新建 runtime package，不改变依赖版本。
  依据为 [Cloudflare purge 返回值约定](https://developers.cloudflare.com/workers/cache/purge/#return-value)。
  后续依赖升级只有在未打此补丁的发布版本通过相同接受/拒绝回归后，才可移除此补丁。
- 对非空失效标签，仅平台明确返回 `success: true` 才完成该次失效。拒绝结果必须抛出错误，
  诊断只包含固定错误类型和有界的提供方数字错误码，不输出提供方原始消息或请求数据。
  平台抛出的原始异常继续传播，不转换成成功，不在 adapter 内新增重试。
- 保持现有失效标签、页面响应缓存头、默认 entrypoint 的 Queue/Scheduled direct dispatch
  和具名 Publication Workflow 的 default-entrypoint loopback。无 Workers Cache 上下文的
  本地/非 Cloudflare 模式以及空标签操作保持原有行为。
- Queue 继续在刷新失败时不 ack 并按现有策略重试；重投递即使 Registry ledger 已为空，仍须
  再次完成缓存刷新后才 ack。Publication 继续只重试刷新步骤，不重发已提交的 Registry。
  复用现有维护接口与错误通道，不修改 Queue envelope、HTTP 成功约定、数据库或持久 JSON。
- 回归测试使用安装后的真实 CDN adapter，证明拒绝、异常、明确成功以及原有无操作行为。
  Queue 的组合回归证明真实 adapter 拒绝可到达既有 retry/ack 边界；不使用源码字符串断言，
  不伪造缓存已清除。已有 Workflow 刷新隔离测试继续验证其承诺。
- 本地验收包含聚焦回归、类型/ lint /模块边界、完整 `pnpm check` 和两个平台构建。
  线上恢复必须另外通过已有 `workshop:smoke:revalidation:preview` 观察
  `HIT → MISS/EXPIRED → HIT`，同时检查部署后的错误；invocation ok 不替代这个证明。

## [S3] Out of Scope

本次本地交付不执行 push、部署、真实 purge、Queue replay 或远端数据写入。
Preview 部署与缓存失效 smoke 需要单独授权；不以未运行的线上验收作为交付证据。
不承诺应用补丁能消除 Cloudflare 平台自身的内部异常，不新增缓存存储、队列或重试状态机，
不修改 Registry 发布事务、HTTP/持久化契约或既有权限边界。

## Tasks

- [x] T1: 建立真实 adapter 与 Queue 失败回归 — acceptance: 旧 adapter 对 success:false 的回归精确失败；异常重试与成功 ack 有可观察证据 (covers: S1, S2)
- [x] T2: 修复并固定共享 adapter 的结果判断 — acceptance: 拒绝结果传播失败并保留有界数字错误码；明确成功与既有 cache/header 行为保留；干净安装可重现补丁 (covers: S2; depends: T1)
- [x] T3: 完成本地验证并记录线上验收边界 — acceptance: 聚焦回归、完整 check 和双平台构建通过，或有独立证明的既有失败；线上 smoke 的状态与本地验证明确区分 (covers: S2, S3; depends: T2)
- [x] T4: 独立审查并归档交付 — acceptance: 审查分别覆盖规格、正确性、代码库一致性和新增复杂度，无未关闭 critical；记录提交范围与验证证据 (covers: S1, S2, S3; depends: T3)
