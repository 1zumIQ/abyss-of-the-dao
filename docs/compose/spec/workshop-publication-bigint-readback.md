---
feature: workshop-publication-bigint-readback
status: in-progress
updated: 2026-08-21
branch: dev-cf
commits:
---

# Workshop Publication Bigint Readback

## [S1] Incident and root cause

Preview publication `01a0235e-661b-76ba-9863-03659d604d07` 的 Cloudflare Workflow 已把
Registry generation 2 的公开 current pointer 成功切换，但最终数据库事务把 Package Release
读模型中的 artifact/asset `byteLength` 读成了字符串。PostgreSQL `bigint` 经 `node-postgres`
返回字符串；两个 Drizzle view 和一条 Registry Release 查询使用裸 `sql<number>` 包装源列，只有
TypeScript 标注，没有保留源 `bigint(..., { mode: 'number' })` 的运行时 decoder。安全重放因此把
数值相同的字节长度误判为不一致，回滚 Package Release、Registry head、request、publication 和
attempt 的原子最终事务。

Workflow 随后进入 `record publication failure`，但外部 pointer 已提交，失败不能安全回滚或记录为
普通 failed，于是四次重试均以 `Registry publication failure could not be reconciled safely` 结束。
同一分钟的 Registry maintenance 错误是同一断裂状态的后果：公开 pointer 已是 generation 2，数据库
durable head 仍是上一代。

## [S2] Safe-number decoder ownership

`workshopReleasePublicationObjects.byteLength` 源列继续拥有 PostgreSQL `bigint` 到 JavaScript safe
integer 的唯一运行时解码规则。所有把该列投影为 Package Release artifact/asset read model 的 raw SQL
表达式必须通过 Drizzle `mapWith(sourceColumn)` 复用该 decoder；不需要 raw SQL 的查询直接选择源列。

修复不设置全局 `pg.types` parser，不把 persisted/domain contract 放宽为 `number | string`，不在业务
比较处临时强转，也不改变数据库 view SQL、migration 或 deployment compatibility catalog。超出
JavaScript safe integer 的值仍由现有 source-column decoder 失败关闭。

## [S3] Post-CAS recovery semantics

修复后的 publication retry 必须沿现有 release-owned claim 与 post-CAS recovery 路径读取同一个 durable
Registry request 和 ready snapshot。当公开 pointer 与 ready descriptor 已一致时，它跳过重复对象发布和
pointer 切换，在一个数据库事务内完成 Package Release、Registry snapshot/head/request、authoring
workflow、publication 与新 attempt；冻结的 release 事实必须逐字段严格复核。

Registry maintenance 不接管 release-owned request，也不新增后台自动 reconciliation。当前已 errored 的
Cloudflare Workflow 不会因部署自动恢复；代码通过评审并部署到 Preview 后，只对指定 publication 创建
一次受控人工 retry。若 claim 仍被旧 attempt 的未过期租约占用，则以服务端返回的
`retryAvailableAt` 为准等待一个有界 lease window，不直接改库、缩短租约或伪造终态。

## [S4] Bounded Registry lease and retry gate

Registry claim 的统一租约语义是“最后一次已确认活动时间之后 `leaseSeconds` 秒”。首次领取、过期接管、
相同 token 恢复与显式续租都复用同一个数据库时钟 horizon
`statement_timestamp() + leaseSeconds`；仅允许用旧 horizon 加一微秒保证数据库 transition 单调，
不得以旧 `leaseExpiresAt` 为基准累计整个租期。这样正常发布阶段
与 `record publication failure` 的 Workflow step retry 无论调用多少次，都只保留最后一次活动后的一个
固定窗口。相同 token 仍保留 fencing；不同 token 只有在窗口真实到期后才能接管。

故障协调在确认 pointer 未切换时沿现有原子失败路径清除 claim/lease；确认 pointer 已切换时沿现有
post-CAS finalization 清除 claim/lease。若协调自身失败，租约最多保留最后一次协调尝试后的一个固定窗口，
不能因 Workflow retry 累计。租约长度仍由 Registry publication service 的单一 10 分钟配置拥有。

人工重试的 reviewer read model 与 mutation gate 必须同时考虑 Publication execution lease 和该
publication 关联的活跃 Registry request lease。任一租约仍活跃时 `canRetry=false`，并返回数据库时钟计算
出的 `retryAvailableAt`：正常执行中的 Publication 仍显示“发布中”；Publication execution lease 已过期
但关联 Registry lease 尚未过期时，返回 Registry 的到期时间；两者均不再阻塞时 `canRetry=true` 且
`retryAvailableAt=null`。详情页显示等待时间且不提供重试操作；mutation 即使绕过页面也必须失败关闭。

## [S5] Verification and Preview acceptance

回归测试必须先用 `node-postgres` 的真实 `bigint` driver value（字符串）证明 Package Release artifact 和
asset read projection 返回 number，并在修复前失败。现有 publication/Registry integration tests 继续证明
严格事实复核、post-CAS recovery 和原子 finalization；数据库 catalog 检查证明没有 schema 漂移。

本地验证覆盖定向 Vitest、Workshop typecheck/lint、数据库 current-lineage/PG17 检查、Workflow/Worker
测试与 Cloudflare build。独立 reviewer 必须审查修复及测试，不得把仅使用 PGlite 的结果当作
`node-postgres` 行为证明。

用户已授权本轮完成 Preview 部署和当前发布恢复。远端验收必须以 publication
`01a0235e-661b-76ba-9863-03659d604d07` 为固定目标，并证明：新 attempt 成功；publication、authoring
workflow 与 planned release 均终态成功；Registry request/snapshot/head 与公开 generation 2 pointer 一致；
包版本 `mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.brave_kira@1.0.0` 可被 Registry 读取；后续
maintenance 不再因本次断裂状态失败。任何不匹配都停止，不扩大到其它 publication、数据库 rebaseline
或 R2 清理。

## [S6] Out of scope

- 不修改 Registry durable/public wire schema、lease 时长、CAS protocol 或 failure code。
- 不增加历史 reader、双写、全局数据库类型配置或通用 reconciliation framework。
- 不直接更新 Preview Neon、R2 pointer、Registry ledger 或 Cloudflare Workflow 控制面记录。
- 不操作 Production，不清理其它 publication，不执行数据库/R2 rebaseline。

## Tasks

- [x] T1: 添加 `node-postgres bigint` driver-value 回归 — acceptance: artifact 和 asset lineage 的
  `byteLength` 都把字符串 driver value 解码为 number，且测试在旧实现上失败 (covers: S1, S2, S5)
- [x] T2: 收敛 Package Release 字节长度投影 — acceptance: 两个 view 复用 source-column mapper，Registry
  Release 查询直接选择 source column；没有全局 parser、业务强转、schema/migration/catalog 变化
  (covers: S2; depends: T1)
- [x] T3: 完成本地验证 — acceptance: 定向回归、publication/Registry integration、Workshop
  typecheck/lint、database current-lineage/PG17、Workflow/Worker tests 与 Cloudflare build 通过
  (covers: S3, S5; depends: T2)
- [x] T6: 修正 Registry claim 租约 — acceptance: 相同 token 恢复与显式续租都把到期时间刷新为数据库
  当前时间后的一个 lease window，多次调用不累计；首次领取与接管复用同一表达式且 fencing 不变
  (covers: S4; depends: T3)
- [x] T7: 收敛人工重试可用性 — acceptance: status/operations read model 返回联合 lease gate 的
  `canRetry` 与 `retryAvailableAt`，详情页展示等待时间，mutation 在 Registry lease 活跃时拒绝创建 attempt
  (covers: S4; depends: T6)
- [x] T8: 重新完成本地验证 — acceptance: 新旧定向回归、publication/Registry integration、Workshop
  typecheck/lint、database current-lineage/PG17、Workflow/Worker tests 与 Cloudflare build 通过
  (covers: S3, S4, S5; depends: T7)
- [ ] T4: 完成独立审查 — acceptance: reviewer 对实现、driver regression、strict replay 与 recovery
  boundary、bounded lease 与 retry gate 无未解决 finding (covers: S2, S3, S4, S5; depends: T8)
- [ ] T5: 部署并恢复固定 Preview publication — acceptance: 仅 Preview 部署已评审 artifact；固定 publication
  产生一个成功 retry，数据库所有终态、Registry generation 2 head/request/snapshot、公开 pointer 与包版本
  readback 一致，且 maintenance 不再报告本次断裂 (covers: S3, S4, S5, S6; depends: T4)
