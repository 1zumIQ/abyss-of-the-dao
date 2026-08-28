# ADR：让 Workshop 维护调度适配 Neon Scale to Zero

> 本文的 Asset 5 小时 intent、24 小时 GC 等 Cron 时代时限已经由
> [`../compose/spec/workshop-immediate-cleanup-rebaseline.md`](../compose/spec/workshop-immediate-cleanup-rebaseline.md)
> 取代；当前 Asset 生命周期以绝对 3 分钟 deadline 和 Queue 即时推进为准。本文保留为历史调度记录。

> 状态：Accepted（其中“三条 Vercel Cron 每 8 小时”的决定已由
> [`2026-07-28-workshop-monitoring-layering.md`](./2026-07-28-workshop-monitoring-layering.md)
> 取代；其它安全时限与容量规则继续有效）
>
> 日期：2026-07-28
>
> 适用范围：Workshop Production/Preview 的 Registry、资产与发布清理维护
>
> 取代：[`2026-07-20-workshop-local-preview-and-registry-index.md`](./2026-07-20-workshop-local-preview-and-registry-index.md)
> 中 Registry 每 15 分钟维护的调度决定
>
> 稳定规范：
> [`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md)、
> [`../operations/status-monitoring.md`](../operations/status-monitoring.md)

## Context

变更前，Workshop 由 Production Deployment 调度三条 Vercel Cron：

| 任务 | 当前表达式 | Production 调度次数/天 | 每环境单次上限 |
| --- | --- | ---: | --- |
| 资产维护 | `*/5 * * * *` | 288 | 16 个过期上传 + 16 个零引用对象 |
| 发布清理 | `*/15 * * * *` | 96 | 4 个 cleanup batch |
| Registry 维护 | `*/15 * * * *` | 96 | 4 个 metadata request，随后检查 manifest/descriptor |

每次 Production 维护请求都会并行执行 Production 本地目标并 relay 稳定
Preview，因此现状每天有 480 次 Production Cron dispatch，并触发最多 960 次
分环境维护执行。即使队列为空，每条路径仍会创建数据库连接并执行候选或当前状态
查询。

Workshop 使用 Neon Free。Neon 官方说明 Free compute 在连续 5 分钟无活动后
固定 scale to zero，新的连接请求会重置该计时器；恢复通常只需数百毫秒。
当前资产维护恰好每 5 分钟运行，单独就足以让 Production 与被 relay 的 Preview
compute 长期无法进入休眠。参考
[Neon Scale to Zero](https://neon.com/docs/introduction/scale-to-zero) 与
[Neon compute 管理](https://neon.com/docs/manage/endpoints/)。

Vercel Cron 使用 UTC，只调用 Production Deployment。当前计划支持分钟级调度；
Vercel 会在指定分钟内触发，但失败后不会自动重试，并可能重复投递同一次事件。
三条维护路径已经使用 lease、CAS/fence 与幂等 publication 语义处理重入。参考
[Vercel Cron](https://vercel.com/docs/cron-jobs) 与
[Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs)。

### 非 Cron 唤醒源

只调整三条 Cron 尚不足以让 Production scale to zero。2026-07-28 的 Better
Stack API 与已登录面板只读检查显示，以下已启用 Monitor 会访问 Production
Neon：

| Monitor | 远端周期 | 数据库行为 |
| --- | ---: | --- |
| [Workshop 浏览](https://uptime.betterstack.com/team/t575295/monitors/4729858) | 180 秒 | Registry durable head/snapshot/object 查询 |
| [Workshop 创作](https://uptime.betterstack.com/team/t575295/monitors/4729859) | 1800 秒 | `SELECT 1` |
| [Workshop 下载](https://uptime.betterstack.com/team/t575295/monitors/4729860) | 1800 秒 | Registry durable state 查询 + `SELECT 1` |

其中 180 秒的 Registry readiness 会持续重置 5 分钟 idle timer。若保持不变，
本 ADR 仍能显著减少 Cron/Preview 访问，但 Production 的 scale-to-zero 目标
确定无法成立。真实用户请求仍可能按需唤醒数据库，这是预期行为。

当前账户的 Check frequency 下拉框只提供 `3`、`5`、`10`、`15` 与 `30`
分钟，30 分钟是面板可配置的最长周期。Better Stack
[官方说明](https://betterstack.com/docs/uptime/check-frequency/)只声明 Free
最短 3 分钟、付费最短 30 秒；
[API 文档](https://betterstack.com/docs/uptime/api/create-a-new-monitor/)
没有声明全平台最长值。因此本决策把 30 分钟视为当前账户的运营约束，不把它写成
永久 API 硬上限。

## Decision drivers

- 空闲时为 Production 与 Preview 留出明显长于 5 分钟的完整休眠窗口。
- 将无法放宽到 30 分钟以上的 Production readiness 视为固定唤醒基线，而不是
  忽略它后虚构接近 8 小时的 Production 休眠窗口。
- 不让 Registry descriptor 过期；Vercel 单次失败后仍要有有意义的重试机会。
- 清理延迟可以超过原有 6 小时正常完成目标，但不能无界积压或长期占用配额。
- package 硬删除后的 Blob 清理延迟不得阻塞 slug 复用；现有内部
  `packageRecordId` 永不复用契约保持不变。
- moderation/profile metadata 的公开传播延迟必须成为显式产品决定。
- 优先只调整调度与对应文档，不为低流量初期引入新的队列系统或调度器。

## 已确认的业务与容量边界

### 资产维护

- quarantine upload intent 在创建 5 小时后到期。
- 当前“6 小时完成”由 5 小时 TTL 加每 5 分钟调度、重试和排队余量组成，不是
  数据库或 Blob 必须在第 6 小时删除的安全边界。
- canonical private WebP 只有连续零引用满 24 小时才有资格 GC。
- 每环境每次最多处理 16 个过期上传和 16 个 GC 对象；调度周期为 `T` 时，
  无积压、无 provider 故障下的 raw object 正常删除上界约为 `5 小时 + T`。

### 发布清理

- 只清理由“从未正式发布的 package 硬删除”留下的 publication/Registry
  对象，并等待关联 Workflow 进入终态。
- 清理延迟不阻塞已释放 slug 的复用，也不会误删新 package 对象。
- 每环境每次只执行一 pass，最多 claim 4 个 cleanup batch；Vercel 不会替失败
  invocation 自动重试。

### Registry 维护

- signed descriptor 固定有效 7 天，当前在剩余 24 小时时进入续签窗口。
- 每次最多 drain 4 个 metadata request；withdraw/restore、yank/restore 与
  publisher profile 变更只由该队列推进到公开 Registry。
- 12 小时调度在最坏相位下只留下一个有意义的续签尝试；24 小时调度甚至可能
  在接近过期时才首次命中续签窗口。
- 8 小时调度在最坏相位下会分别在约剩余 16 小时和 8 小时时获得两次有意义的
  执行机会，因此在不改 24 小时续签窗口的前提下，是当前可靠性下界。

## Decision

### 1. Production readiness 统一为 30 分钟

Workshop `registry`、`authoring` 与 `downloads` 三个会访问 Neon 的 Better
Stack Monitor 全部使用当前账户最长可选周期 `1800` 秒，并保持检查时间落在同一
分钟附近。变更时 API 读回显示后两者已经是 1800 秒，Registry 仍是 180 秒；
Registry 是唯一待同步的远端值。

忽略真实流量、执行时长和故障确认重试时，每 30 分钟一次访问配合 Neon 5 分钟
idle threshold，Production 每轮最多可休眠约 25 分钟，理论休眠占比上限约为：

```text
(30 - 5) / 30 = 83.3%
```

这是 Production 的共同评估基线。Cron 优化不能突破该上限，只能避免制造额外
唤醒窗口并降低查询、Function 与 Preview compute 用量。

### 2. 三条 Vercel Cron 统一为每 8 小时

三条任务统一为：

```text
10 */8 * * *
```

即每天 `00:10`、`08:10`、`16:10` UTC 同一维护窗口执行。`:10` 尽力与当前
约 `:10`/`:40` UTC 的 Better Stack 检查簇共用一次 Production 唤醒；Monitor
相位漂移只影响成本，不影响任务正确性。三条任务变更前已经每 15 分钟同时重叠
一次，统一窗口不引入新的并发类别；它把 Cron dispatch 从每天
480 次降到 9 次，降幅约 98.1%，并把 Production/Preview 的分环境维护执行从
最多 960 次降到 18 次。

该周期的直接语义是：

- 无积压、无故障时，quarantine raw object 的 eligibility 加最坏调度相位不
  超过约 13 小时，并以 14 小时作为含执行抖动的正常完成上限；
- 零引用 private WebP 通常在满足 24 小时 grace 后不超过约 8 小时删除；
- publication cleanup 与 Registry metadata 的额外调度延迟均不超过约 8 小时；
- 每环境每天容量为 48 个过期上传、48 个 GC 对象、12 个 publication cleanup
  batch 与 12 个 Registry metadata request；
- Production 仍受 30 分钟 readiness 基线约束；Preview 不承担 Monitor，
  因此在没有其它流量时每天只形成三个维护唤醒窗口。

若实际日增量持续超过上述容量，必须缩短相应任务周期或提高已有有界 batch
容量，不能让后台积压静默增长。

### 3. 不改变数据安全时限

本决策只延长实际维护调度与正常完成目标，不改变：

- 5 小时 quarantine eligibility；
- 新写入不超过 6 小时的 V2 retention horizon；
- 24 小时连续零引用 grace；
- 7 天 descriptor validity 与剩余 24 小时 renewal window；
- 持久化 schema、Blob pathname、lease、CAS/fence 或 Preview relay。

## Implementation

1. `apps/workshop/vercel.json` 的三条 UTC Cron 已统一为
   `10 */8 * * *`。
2. Workshop 内容平台、`.dymod` 格式、本地预览与监控规范已同步 8 小时、
   14 小时和 30 分钟语义。
3. 资产 retention policy 注释已同步；持久化时限和状态机未变。
4. Better Stack Authoring/Downloads 已读回为 1800 秒；Registry 远端值仍需从
   180 秒同步为 1800 秒并再次读回。

## Consequences

### Positive

- 低流量阶段不再由维护 Cron 人为保持两个 Neon compute 常驻；Production 的
  剩余固定唤醒由 30 分钟 readiness 显式承担。
- 冷启动只集中在少量维护窗口，空队列查询与 Vercel Function invocation 大幅
  减少。
- 8 小时 Registry 周期仍保留两次有意义的 descriptor 续签机会。

### Costs and risks

- 清理、失败恢复、moderation metadata 与 profile 展示不再近实时。
- 每次执行承担更大的平均 batch；超过容量时积压恢复速度低于当前配置。
- Vercel 不重试失败 invocation，最坏恢复延迟增长到下一个维护窗口。
- Production 最长连续休眠受 30 分钟 readiness 周期限制，不能宣称接近 8 小时；
  8 小时窗口主要约束维护延迟、Preview 唤醒和总查询量。
