# ADR：分离 Workshop 监控职责并采用两小时维护周期

> 本文的 Asset 5 小时 eligibility、24 小时 grace 等 Cron 时代时限已经由
> [`../compose/spec/workshop-immediate-cleanup-rebaseline.md`](../compose/spec/workshop-immediate-cleanup-rebaseline.md)
> 取代；当前 Asset 生命周期以绝对 3 分钟 deadline 和 Queue 即时推进为准。两小时 Cron 仅保留为 reconciliation 兜底。

> 状态：Accepted（代码、部署、L1 与状态页迁移已实施；L3 远端降频待
> Better Stack MCP 支持）
>
> 日期：2026-07-28
>
> 适用范围：Workshop Production 监控及 Production/Preview 后台维护
>
> 取代以下 ADR 中“三条 Vercel Cron 每 8 小时”的决定，其它安全时限与容量
> 规则继续有效：
> [`2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md`](./2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md)
>
> 稳定运维规范：
> [`../operations/status-monitoring.md`](../operations/status-monitoring.md)

## Context

Workshop 的公开 Registry 读取路径不以 Neon 为在线依赖。请求通过 Multi-Zone
rewrite 进入 Workshop，读取 private `current.json`，再读取并验证它指向的
public immutable Index；服务端可复用已经验真的 materialized snapshot。

现有 `/workshop/api/readyz/registry` 则是发布控制面的完整性审计。它同时读取：

- Neon durable head、snapshot 与 Index object ledger；
- private mutable `current.json`；
- public immutable Index；
- 内置公钥信任根、descriptor 签名、ETag、长度与 SHA-256。

把该深度审计作为三分钟一次的公开“Workshop 浏览”状态源，会产生两个问题：

1. Neon 故障会把仍可使用已签名 Blob Registry 的浏览路径错误标记为宕机；
2. 高频审计持续重置 Neon Free 的五分钟 idle timer，使 scale to zero 无法发生。

2026-07-28 迁移前的远端只读检查显示：

| Monitor | 远端周期 | 当前行为 |
| --- | ---: | --- |
| Workshop 浏览 / Registry | 180 秒 | 完整读取 Neon、pointer 与 Index |
| Workshop 创作 | 1800 秒 | 读取 Neon 与 private pointer |
| Workshop 下载 | 1800 秒 | 再次执行完整 Registry 审计，并读取 Neon 与 Redis |

当前 Better Stack 账户的 Check frequency 下拉框只提供 `3`、`5`、`10`、`15`
与 `30` 分钟，30 分钟是面板可配置的最长周期。Better Stack
[官方说明](https://betterstack.com/docs/uptime/check-frequency/)只声明最短
周期，[API 文档](https://betterstack.com/docs/uptime/api/create-a-new-monitor/)
没有声明全平台最长值，因此 30 分钟只是当前账户的运营约束。

相关维护 ADR 当时把 Workshop 的三条 Vercel Cron 统一为
`10 */8 * * *`，即每天 `00:10`、`08:10`、`16:10` UTC。其容量与清理时限由
相关的已接受 ADR 负责，本决策不再重复定义。

## Decision drivers

- 公开状态必须表达用户实际受到的影响。
- 只有真正访问 Neon 的检查才进入 scale-to-zero 唤醒预算。
- 完整性保障不能因降频而删除签名、哈希或 durable-state 校验。
- 探针必须复用真实 serving reader 和现有发布能力，不新增缓存、分布式锁、
  singleflight、队列或调度器。
- L3 对同一 Blob 对象应以一次 GET 同时取得正文与元数据，不使用独立 HEAD
  重复读取。
- 服务端必须在 Better Stack 的 15 秒 timeout 前主动结束。
- 固定 Monitor 已每 30 分钟唤醒 Production 时，适度缩短维护周期不应明显牺牲
  scale-to-zero，但仍需控制 Preview 唤醒和空任务开销。

## Decision

### 1. 监控分为四层

| 层级 | 目的 | Production 检查 | 周期 | 公开状态 |
| --- | --- | --- | ---: | --- |
| L0 Liveness | Function 与路由存活 | `/api/healthz` | 3 分钟 | 否 |
| L1 用户可用性 | 用户现在能否浏览 | 真实公开 Registry API | 3 分钟 | `Workshop 浏览` |
| L2 功能 Readiness | 创作、下载能否工作 | 各功能真实硬依赖 | 30 分钟 | 对应功能 |
| L3 Integrity Audit | 发布控制面跨存储一致 | `/api/readyz/registry` | 30 分钟 | 否 |

L0 不访问任何外部依赖。

L1 使用：

```text
GET /workshop/api/registry/packages?limit=1
```

期望 `200`，不使用 readiness Bearer。该请求经过真实 Multi-Zone rewrite、
Workshop Function、private current pointer、public immutable Index、正常 verified
snapshot cache 和版本化响应编码。API 只有在内部 schema 校验通过后才返回
`200`，因此 Monitor 不另行解析 Provider 内容。L1 不访问 Neon。

Preview/Production 的 Flags access gate 对这个精确 pathname 的 `GET` 与 `HEAD`
显式旁路；query 不参与分类。其它 Registry 路径和方法仍按内测准入 ADR
失败关闭，L1 不获得用户、创作、下载或管理能力。

L2 保留 `/readyz/authoring` 与 `/readyz/downloads` 的空 `204/503` 契约：

- Authoring 保持现有的并行 `SELECT 1` 与 private `current.json` HEAD。HEAD
  在这里仅作为 private Blob 的只读可达性检查，不承担内容完整性证明；Authoring
  不读取 public Index，也不执行 L3。
- Downloads 并行检查正常 materialized Registry reader、Upstash Redis 与配置。
  存在可下载 release 时，确定性选择首个 release，并从 Neon 读取完全匹配的
  private artifact fact；不存在可下载 release 时只执行最小 Neon 连通性查询，
  并视为空下载目录健康。
- Downloads 只校验 Auth origin、Session、subject HMAC、DPoP/Redis 与 private
  Blob signer 配置，不签发真实下载 capability。

L3 保留现有 `/readyz/registry` URL 和 Bearer 鉴权，但重新命名为内部
`Registry Integrity`，不再作为公开 `Workshop 浏览` 的状态源。

### 2. L3 使用两次 fresh GET

L3 按以下顺序执行：

```text
Neon durable state ─┐
                    ├─ descriptor、generation、hash、ETag 交叉比对
private pointer GET ┘
                           ↓
                public Index GET
                           ↓
              签名、长度与 SHA-256 验证
```

- Neon durable state 与 private pointer GET 并行。
- pointer 使用 authenticated、`useCache: false` 的 GET。
- 从已验真的 descriptor 得到 immutable Index pathname。
- Index 使用 authenticated、`useCache: false` 的 GET。
- 同一次 GET 返回的 ETag、size、content type、对象身份和正文共同参与校验。
- 与 Neon 中的 durable descriptor hash、current ETag、Index ETag、长度和
  SHA-256 交叉比对。

Vercel Blob [`get()`](https://vercel.com/docs/vercel-blob/using-blob-sdk#get-a-blob)
已返回上述正文和元数据；`uploadedAt` 不参与 readiness。因此删除两次 HEAD
不削弱契约，并把每轮 Blob 操作从四次降到两次。HEAD 与 GET 本来也是两个独立
请求，不构成原子快照。

`ifNoneMatch` 只能在未来用于低成本连续性检查。返回 `304` 时没有正文，不能替代
本 L3 的周期性正文哈希审计。

### 3. 发布流程复用现有即时保证

发布流程已经在 pointer CAS 前验证新 Index、descriptor、签名和对象身份；CAS
后读取 pointer 确认目标 descriptor，再在一个数据库事务中完成 durable
finalization。rebuild/adoption 也复用现有历史验真与发布路径。

因此实现时不在 Workflow、maintenance 或 rebuild 中再次调用 L3，也不在 CAS
后重新下载刚刚验真的 immutable Index。L3 只负责独立的 30 分钟周期审计和部署
后的人工验收。

Blob CAS 与数据库事务仍不能组成一个原子事务。CAS 后 finalization 失败时沿用
既有 retry/reconciliation，不能承诺自动回滚已经切换的 pointer；用户读取继续
独立执行签名与内容校验。

### 4. Deadline

L3 总预算固定为 12 秒，短于 Better Stack 的 15 秒 timeout。到期时服务端使用
同一个 AbortSignal 取消仍可取消的 Provider 操作并先返回 `503`。

本次不增加分阶段耗时日志或性能采样。外部 `/readyz` 始终保持空 body，也不得
记录 URL、token、签名、公钥 ID、请求头、响应正文或 Provider 异常详情。

### 5. 统一时间基线

| 约束 | 值 | 决策用途 |
| --- | ---: | --- |
| Neon Free idle threshold | 5 分钟 | 判断一次数据库访问后的最早休眠点 |
| Better Stack 当前账户最短周期 | 3 分钟 | L0/L1 的高频检测周期 |
| Better Stack 当前账户最长周期 | 30 分钟 | 所有访问 Neon 的 L2/L3 共同周期 |
| Better Stack request timeout | 15 秒 | 外部 Monitor 上限 |
| L3 服务端总预算 | 12 秒 | 在 Monitor 断开前主动失败 |
| Vercel maintenance Cron | 2 小时 | 在固定 Monitor 基线下平衡维护延迟与 Preview 开销 |

L2 Authoring、L2 Downloads 与 L3 Integrity 都访问 Production Neon，统一为
30 分钟并尽量落在同一分钟。忽略真实用户流量、探针执行时间与故障确认重试时，
Neon 五分钟 idle threshold 对应的理论休眠上限为：

```text
(30 - 5) / 30 = 83.3%
```

L0 与 L1 的三分钟检查不访问 Neon，不计入该唤醒基线。

三条 Vercel Cron 调整为：

```text
10 */2 * * *
```

即每天从 `00:10` 到 `22:10` UTC 每个偶数小时执行。两小时正好是 4 个 Monitor
周期；两者同相时，Cron 可复用一次既有 Production 唤醒。Monitor 相位漂移只
影响成本，不参与正确性。

与当前八小时方案相比，每天 Cron dispatch 从 9 次增加到 36 次，
Production/Preview 分环境维护执行从最多 18 次增加到 72 次，稳定 Preview
维护窗口从 3 个增加到 12 个。该值仍比优化前每天 480 次 dispatch 和最多
960 次分环境执行低 92.5%。换取的边界是：

- Registry descriptor 的 24 小时 renewal window 内，即使处于最坏相位也有
  约 11 次有效续签机会；
- quarantine eligibility 保持 5 小时，正常处理上界约 7 小时，并以 8 小时
  作为含执行抖动的目标；原先的 6 小时完成目标仍不恢复；
- private canonical WebP 的 24 小时连续零引用 grace 不变，正常首轮回收不晚于
  `unreferencedAt + 26 小时`；
- publication cleanup 与 Registry metadata 的额外调度延迟不超过约 2 小时；
- 每环境每天容量为 192 个过期上传、192 个 GC 对象、48 个 cleanup batch 与
  48 个 Registry metadata request。

一小时只会把上述最坏调度延迟再缩短一小时，却会把 Preview 维护窗口增加到每天
24 个、Cron dispatch 增加到每天 72 次。现有安全边界与产品时限不要求这项额外
开销；若以后实际积压持续超过两小时方案的容量，再单独调整。因此两小时是当前
最合理的折中。

代码中还存在三类前台条件轮询：校验任务在 queued/running 时按 1.5 秒到 6 秒
退避、Authoring dashboard 在瞬态阶段每 5 秒刷新、Review publication 在
pending/running 时每 5 秒刷新。它们都由真实用户会话或正在运行的任务触发，并在
终态停止，因此不属于空闲时的固定唤醒源，本决策不调整。

## Remote migration order

远端迁移只能在实现与本地验证之后进行：

1. 实现 L3 两次 GET、Downloads 解耦、12 秒 deadline，并把三条 Cron 改为
   `10 */2 * * *`；Authoring 和现有发布流程不做结构性改造。
2. 运行窄层测试、typecheck 与 lint。
3. 经明确授权部署 Preview，只验证可公开访问的 L1 与构建结果。Production-only
   `readyz` 在 Preview 按契约返回 `404`，不为采样而放宽鉴权边界。
4. 经明确授权部署 Production，但暂不改 Monitor 或 Status Page。
5. 对四个端点各做一次响应契约 smoke check。
6. 新建三分钟 L1 Monitor，确认成功后把 `Workshop 浏览` 状态页资源切换到 L1。
7. 将现有 Registry Monitor 改名为内部 L3、调整为 30 分钟并移出公开状态页。
8. 保持 Authoring、Downloads、Integrity 三个 30 分钟 Monitor 同相。

本次迁移已获得用户明确授权。后续远端 Monitor、Status Page 或部署变更仍需
单独确认。

### 2026-07-28 执行记录

- Workshop Preview 与 Production 均完成独立构建；Production 已绑定
  `https://workshop.daoyuan.mayuworld.com`。
- 主域 L1 返回 `200` 与 `schemaVersion: 2`；Authoring、Downloads 与 Registry
  Integrity 分别返回空 `204`，四条响应契约 smoke check 全部通过。
- Better Stack MCP 新建 Monitor `4735518`，周期 `180` 秒、timeout `15`
  秒、Asia region、仅接受 `200`；首次检查为 Up。
- Status Page 的 `Workshop 浏览` 已切换到新 L1。创作与下载资源在完成维护后
  重新关联到原 Monitor，三个 Workshop 资源与状态页整体均为 Operational。
- 旧 Monitor `4729858` 已移出公开 Status Page，但仍保持旧名称与 `180` 秒
  周期。当前 Better Stack MCP 只提供 Monitor 的读取与创建，不提供更新、暂停
  或删除，因此不能在遵守“Better Stack 只通过 MCP 修改”的边界下把它改名并
  降到 `1800` 秒。`4729863` healthz 同理仍为 `1800` 秒。
- 本次没有新增或执行 GitHub CI，也没有通过 GitHub 触发部署。

## Non-goals

- 不增加 Runtime Cache 来缓存 L3 结果。
- 不增加分布式锁、singleflight 或专用审计队列。
- 不通过放宽 timeout 掩盖慢请求。
- 不删除 durable-state、签名、ETag、长度或 SHA-256 校验。
- 不让 Downloads 再调用完整 L3。
- 不新增独立的 post-CAS 审计 runner，也不让发布流程调用 HTTP readiness。
- 不进行固定次数的性能采样，也不增加分阶段计时指标。

## Consequences

### Positive

- `Workshop 浏览` 状态只反映真实用户读取路径，不再被 Neon 控制面故障误报。
- L3 Blob 往返由四次降为两次，Downloads 不再重复整套审计。
- 现有发布验真负责即时保证，L3 负责独立周期巡检，职责更清晰。
- 30 分钟 Neon 检查形成单一、可计算的 Production 唤醒基线。

### Costs and risks

- 在 Better Stack MCP 获得 Monitor 更新能力前，旧 L3 仍以三分钟唤醒 Neon，
  因此目标休眠预算尚未实际生效。
- L3 的周期性故障发现最坏延长到约 30 分钟，但新 generation 仍在发布边界即时
  校验。
- L2 只抽样一个真实可下载 release，不宣称审计所有历史 artifact；全量跨存储
  完整性仍属于专门审计或离线 verifier。
- CAS 后的不一致需要既有 reconciliation，不能承诺跨 Provider 原子回滚。
- Preview 维护窗口从每天 3 个增加到 12 个，Cron 与空任务查询是八小时方案的
  4 倍，但仍比优化前减少 92.5%。
