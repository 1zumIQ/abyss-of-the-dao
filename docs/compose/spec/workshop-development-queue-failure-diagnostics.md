---
feature: workshop-development-queue-failure-diagnostics
status: in-progress
updated: 2026-08-21
branch: preview-cf
commits: d947ace6ed523e32674c9079e9e0a9f58b34f8ae..HEAD
---

# Workshop Development Queue Failure Diagnostics

## Report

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

- [ ] T1: 建立可信的 Development Queue failure 与安全 projector — acceptance: 每个 transport 阶段产生
  稳定分类，未知或伪造错误保持 `UnknownFailure`，且任何 projection 都不含 token、provider body 或
  payload (covers: S2, S3)
- [ ] T2: 由 Outbox publisher 复用 provider projector — acceptance: request-side publish 与 scheduled
  reconciliation 的既有 failure event 含安全分类和可用的 `providerStatus`，发送失败仍不删除 Outbox，
  非 Development provider 行为保持兼容 (covers: S1, S2; depends: T1)
- [ ] T3: 完成定向与静态验证 — acceptance: provider、publisher、observability contract 回归测试及
  Workshop typecheck/lint 通过，且未执行任何真实 Queue 或其它外部写入 (covers: S3, S4, S5;
  depends: T1, T2)
