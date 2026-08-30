# ADR：将 Local Preview Worker 协议 rebaseline 为仅当前 v6

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的 current-only rebaseline 是发布前历史决策；现行发布版本是 shipped baseline，后续协议须处理旧页面、Worker asset 与独立 Scripts 发布偏斜，详见 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented
>
> 日期：2026-08-18
>
> 实施事实：外层 Preview Worker 仅解码 current Envelope v6；fresh Cloudflare 与 Vercel 构建均证明页面 client 与内容哈希 Worker asset 属于同一 build 静态树。
>
> 依据：[Schema 演进](../architecture/schema-evolution.md)、[Workshop 本地配置预览](../architecture/workshop-local-configuration-preview.md)、[多 Zone 项目结构](2026-07-16-monorepo-turborepo-multi-zone.md)

## Context

Workshop Local Preview 的外层 module Worker 与创建它的浏览器代码属于同一个 `apps/workshop` 构建和页面会话。架构要求每个 tab 只持有自己的 preview worker，并在 provider 卸载、刷新、关闭或 `pagehide` 时终止；这不是 Service Worker、持久队列、跨部署数据库消息或独立发布的 worker artifact。

实施前的 [protocol.ts](../../apps/workshop/src/modules/local-preview/worker/protocol.ts) 把这个同构建、会话内边界维护成六代历史协议：

- 声明 Preview Envelope v1 至 v6；
- 保留 v1-v5 的 request、response、view-state 和 error shapes；
- 在 decode 时逐代迁移并规范化为当前形状；
- 当前生产类型仍以 `RequestV5`、`ResponseV5`、`ViewStateV4` 命名，v6 在部分位置只是历史类型的别名；
- 专属协议实现 939 行，测试 500 行。

这与仓库的 Workshop pre-launch 政策不一致。Workshop 尚未上线，Workshop-only 且生产者、消费者可原子更新的 versioned contract 应保留一个直接的最终态，而不是为未部署历史增加 reader、迁移和双版本路径。Tavern snapshot 与内层 resolver Worker 已分别采用 current-only rebaseline；外层 Preview Worker 没有更强的持久化理由。

[schema-evolution.md](../architecture/schema-evolution.md) 在提案时仍记录“Preview reader 显式迁移 Envelope v1-v5”。该表格准确描述了当时现状，但它固化的是早于当前 pre-launch 边界收敛的实现，不构成必须永久保留历史 reader 的上线兼容承诺。本 ADR 若被接受并实施，应同步修正该架构事实。

## Decision drivers

- 同一构建中的临时 module Worker 不应模拟跨版本、跨部署持久协议；
- 所有 `postMessage` 数据仍必须视为 `unknown`，经 Zod/Envelope 解码并 fail closed；
- 资源上限、realm/session/action identity 与 structured failure 是安全和正确性边界，不能随历史迁移一起删除；
- 刷新页面是旧 bundle 与新 bundle 混用时的自然恢复方式；
- 目标是删除历史状态空间，不是把迁移 switch 搬进另一个 generic registry。

## Decision

若接受本 ADR，将外层 Local Preview Worker 协议原子 rebaseline 为一个直接的当前 v6：

1. 只保留 Preview Envelope schema version 6 的 request、response、view state 与 structured failure；
2. 删除 v1-v5 的 schema、类型、decoder 分支、迁移函数和历史 fixtures；
3. 将当前生产类型重命名为 v6 或无歧义的 current 类型，不再让 v6 alias 到 `V5`/`V4`；
4. 保留 `createVersionedEnvelopeCodec`、Zod 边界、transferable byte limits、session revision、action id、snapshot identity 和未知未来版本 fail-closed；
5. 将当前仍名为“V1 error code migration”的本地错误映射改成当前 structured failure 的普通 mapper；不得借此放宽错误正文或敏感数据泄露规则；
6. 同步更新 [schema-evolution.md](../architecture/schema-evolution.md) 和 [workshop-local-configuration-preview.md](../architecture/workshop-local-configuration-preview.md)，明确 Preview Worker 与同一构建原子切换且无历史读取。

内层 resolver Worker 已是 current-only Envelope v2，不在本提案中重新设计。Tavern snapshot 的 current-only Envelope v1 也保持不变。

## Atomicity precondition

实施前必须以构建产物证明以下关系，而不是仅从源码推断：

- 创建 worker 的 client chunk 与 worker artifact 来自同一次 Workshop build；
- worker URL 是构建生成或内容寻址的，不会长期命中上一部署的可变缓存对象；
- Cloudflare 与历史 Vercel provider 都没有独立发布 Preview Worker 的命令或持久注册；
- 页面刷新会同时取得匹配的 client/worker 组合。

如果构建证据否定其中任一项，本 ADR 不应实施；应先修复 artifact ownership，或保留能覆盖实际混部窗口的最小 reader。不能用 UA 分支、计时器或 silent downgrade 掩盖版本不匹配。

## Contract boundary

必须保持：

- 用户可见的本地预览行为、图投影、diagnostics 与恢复动作；
- Registry descriptor/index、ReleaseDocument 和 Tavern snapshot 的字节上限；
- 当前 v6 structured failure 分类及脱敏要求；
- session revision/action identity 的 latest-wins 与过期消息隔离；
- 对损坏、未知和未来 Envelope 的 fail-closed 行为。

允许改变：

- Workshop 尚未上线时不存在部署消费者的 v1-v5 `postMessage` shapes；
- 仅用于证明这些历史迁移的 fixtures 和测试；
- 对当前类型造成误导的旧版本命名。

## Implementation and verification

1. 先建立当前 v6 request/response/failure 的代表性 round-trip、损坏输入、超限输入和 future-version 测试；
2. 原子替换 client、worker 与 provider 的类型和 codec 使用；
3. 删除 v1-v5 migration tests，而不是把同一断言复制到新层级；
4. 运行 Local Preview protocol、session、Cloudflare/Vercel provider 和 worker integration 的窄测试；
5. 运行 Workshop typecheck/build，并检查实际产物中的 worker URL 与缓存身份；
6. 确认文档表格与最终实现一致。

## Consequences

正面影响：

- 删除五代未部署 wire state、迁移代码和测试矩阵；
- 当前类型、错误模型与运行时真正发出的 v6 一致；
- 降低新增 request kind 时必须同时推理六代 reader 的成本；
- 使外层 Preview Worker 与同仓库现行 Tavern/resolver pre-launch 策略一致。

让渡：

- 打开旧页面后恰逢部署、并在不刷新的情况下取得新 worker artifact 的混合组合不会尝试历史迁移，而会明确失败并要求刷新；
- 本地开发中的 stale chunk 也不再获得 silent compatibility。

## Rejected alternatives

### 继续保留全部历史 reader，等 Workshop 上线后再清理

拒绝。上线会把没有真实部署价值的历史形状变成永久兼容负担，正是 pre-launch rebaseline 政策要避免的结果。

### 只把 v1-v5 migration 移到 shared package

拒绝。没有第二个 delivery unit 消费这些协议；搬家不会减少状态空间。

### 接受任意版本并尽力读取共同字段

拒绝。这违反 versioned Envelope 的 fail-closed 约束，也可能绕过资源上限、failure 脱敏或 action identity 校验。
