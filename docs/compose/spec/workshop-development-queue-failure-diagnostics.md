---
feature: workshop-development-queue-failure-diagnostics
status: delivered
updated: 2026-08-21
branch: preview-cf
commits: d4dea5f6fbfe9276410566f42b0913c9af9e94f7..725ea6789a680649294a5906fef6d29bfa5d8591
---

# Workshop Development Queue Failure Diagnostics

## Report

**What was built** — Workshop Cloudflare Development cleanup Queue transport 现在按配置、inventory、
discovery、push HTTP、JSON 与 response schema 阶段产生稳定的 owner-owned 失败分类。可信诊断在 Error
构造时经过共享 schema 校验并冻结到私有 `WeakMap`；publisher 只通过条件 provider projector 报告
`kind`、`code`、`phase` 与可用的 `providerStatus`，未知或伪造错误继续安全降级为
`UnknownFailure`。

request-side publish 与 scheduled reconciliation 都复用同一投影入口，发送失败时仍保留 Outbox，
发送成功后才删除。Cloudflare deployed 与 Vercel provider 保持原有发送行为和 unknown projection；
没有修改 Queue/Outbox/message 契约、业务 HTTP outcome、Vinext timing 或性能路径。

**Verification** — 定向 Vitest 3 文件 / 28 测试通过；Workshop 四套 TypeScript 配置、完整 ESLint、
3407 个 production source 模块边界、Cloudflare Vinext 5/5 构建和 Vercel Next 构建通过。两次提交门禁
均为 42/42 tasks；最终实现包含 Workshop 489 文件 / 3727 单测、Workflow 8/8 与 Workers 16/16。
独立复审逐项关闭首次审查的 3 个 critical，最终 Spec compliance、Correctness、Codebase consistency
全部 PASS，无剩余 critical/high/medium/low 发现。全程未向真实 Queue Push、未重放或删除 Outbox、未
修改 Cloudflare/数据库/R2，也未部署。

**Journey log**

1. 只在 HTTP helper 中保留 status 不足以完成诊断；Queue discovery 已取得的成功 status 也必须随
   owner failure 投影。
2. `readonly` 不是运行时真实性边界；私有 `WeakMap` frozen snapshot 避免 authentic Error 的公开属性
   被改写或 getter 破坏 publisher/reconciliation 的失败隔离。
3. 下游 provider status 与顶层 public HTTP outcome 分离为 `providerStatus`，并锁定 `100..599` 整数
   边界。
4. 本功能只改善下一次失败的安全定位；现有 4 条 Preview Outbox 仍是恢复依据，未在本地交付中触碰。

## [S1] Problem

Workshop Cloudflare Development 在业务事务提交后通过 HTTP Push 把 cleanup Outbox 交给 Preview
Queue。当前 transport 把配置、inventory fetch、Queue discovery、push HTTP、JSON 解码与响应 schema
失败全部压缩为普通 `Error`；Outbox publisher 的安全 sanitizer 因而只能记录
`{"kind":"UnknownFailure"}`。业务数据与 Outbox 恢复依据保持正确，但操作者无法从日志区分凭据权限、
运行时配置、Cloudflare HTTP 状态和成功响应格式问题。

## [S2] Owner-owned failure contract

Development Queue provider 负责构造并鉴别自己的失败，Outbox publisher 继续作为异步 handoff 和
reconciliation 的唯一 capture owner。provider 导出与 transport 同一条件入口下的纯 projector；
publisher 在现有 `reportWorkshopFailure` 调用中传入 projector 结果，不在 provider 中重复上报，也不
改变发送、删除或 retry 控制流。

Development provider 的错误使用私有 `WeakSet` identity，并在构造时把通过 schema 的固定诊断
snapshot 冻结到私有 `WeakMap`；projector 只读取这个 snapshot，不重新信任 Error 的公开属性。
稳定投影至少区分：

- Development Queue 配置无效；
- inventory 请求失败、inventory 响应无效、目标 Preview Queue 不唯一或不可用；
- push 被 `401`/`403` 拒绝、其它 push 请求失败、push 成功响应无效。

投影只允许稳定 `kind`、`code`、`phase` 和可用时的 provider HTTP status；未知、伪造或非 Development
provider 错误仍投影为 `UnknownFailure`。token、Authorization、account/Queue identity、URL、payload、
provider body、JSON 解析文本、原始 message、stack 与 cause 均不得进入 projection。

## [S3] Sanitized status field

现有 `SanitizedWorkshopError` 增加可选 `providerStatus`，只接受 `100..599` 的整数。它表示已审计 owner
收到的下游 provider HTTP status，与 failure 顶层表示最终公开 HTTP outcome 的 `httpStatus` 分离。
该字段是当前 writer 的向后兼容可选扩展；无 status 的网络错误、配置错误及既有事件保持原形，所有
reader 仍从 `unknown` 经过同一个 strict Zod schema。

`401`/`403` 统一归类为 push forbidden，但保留实际 `providerStatus`。其它非 2xx 只保留 status，不读取
Cloudflare error envelope。2xx body 若不能解析 JSON 或不能通过当前 `success: true` schema，则归类为
对应 phase 的 response invalid。

## [S4] Verification boundary

回归测试在 Development provider 层覆盖配置、inventory、forbidden、其它非 2xx、非法 JSON 与非法
success envelope，并证明敏感 body/payload 不可见；publisher 层证明 request-side 与 scheduled
reconciliation 都使用 provider projector，同时仍保留失败 Outbox。共享 observability contract 测试
证明 `providerStatus` 的边界和 strict normalization。

验证只使用 mocked fetch 与本地测试/typecheck/lint；不向真实 Preview Queue Push、不重放或删除现有
Outbox、不修改 Cloudflare token/Queue、数据库或 R2，不部署。日志中的预期 422、Vinext compile timing
与成功但较慢的图片/validation 请求不在本功能内修改。

## [S5] Out of Scope

- 不猜测或自动修改 Cloudflare token 权限，也不增加写入式启动探针。
- 不改变 Outbox schema、消息 schema、Queue topology、reconciliation 周期、发送成功后删除语义或
  业务 HTTP outcome。
- 不把 provider response body、Cloudflare error message/code 或请求 payload 加入日志。
- 不修补 Vinext dependency timing，也不调整图片规范化或 validation 性能。

## Tasks

- [x] T1: 建立可信的 Development Queue failure 与安全 projector — acceptance: 每个 transport 阶段产生
  稳定分类，未知或伪造错误保持 `UnknownFailure`，且任何 projection 都不含 token、provider body 或
  payload (covers: S2, S3)
- [x] T2: 由 Outbox publisher 复用 provider projector — acceptance: request-side publish 与 scheduled
  reconciliation 的既有 failure event 含安全分类和可用的 `providerStatus`，发送失败仍不删除 Outbox，
  非 Development provider 行为保持兼容 (covers: S1, S2; depends: T1)
- [x] T3: 完成定向与静态验证 — acceptance: provider、publisher、observability contract 回归测试及
  Workshop typecheck/lint 通过，且未执行任何真实 Queue 或其它外部写入 (covers: S3, S4, S5;
  depends: T1, T2)
