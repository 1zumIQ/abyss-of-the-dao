# ADR：让 Preview Worker browser view 只投影生产消费者状态

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的 pre-launch/current-only 说明仅记录当时投影收敛；后续版本兼容以 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md) 为准。

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[schema-evolution.md](../architecture/schema-evolution.md)、
> [workshop-local-configuration-preview.md](../architecture/workshop-local-configuration-preview.md)
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

[Preview Worker protocol](../../apps/workshop/src/modules/local-preview/worker/protocol.ts) 的
current-only browser view state 仍广播 transition、closure summary，以及
card.coverage、card.managedEntries、card.diagnostics。生产 UI 不读取这些字段；消费者只需要
card 是否存在、card.status、card.coreVersion 与 packageIntentDirection。

这些字段并非全部“无用”：完整 hydrated closure、coverage/verdict、undo 与 apply plan 在
Worker 内部仍参与求解、失败关闭和 Tavern apply。多余的是把内部事实再次投影到浏览器 view
wire，而不是这些内部 owner 本身。

该协议由同一 Workshop checkout 的 Worker producer、browser decoder 与 React consumer
原子构建，属于 Workshop 未上线阶段可 current-only 重定基线的契约；这不扩展到 Registry、
Scripts release metadata、Tavern durable ledger 或公开 API。

## Decision

1. 从 current-only Worker browser view wire 删除 transition、对外 closure summary、
   card.coverage、card.managedEntries 与 card.diagnostics。
2. 保留 packageIntentDirection、card.status 与 card.coreVersion；card 继续表达 null、generic、
   exact 与 unsupported-card，检查中状态继续由 analysis.status 表达。
3. 保留 Worker 内部完整 hydrated closure、actual/proposal/verdict、checkpoint/undo 与 Tavern
   apply closure；只删除无人消费的 browser projection。
4. 继续从 unknown 经过当前 Envelope 与 Zod 解码，并保留资源上限、session/action identity、
   structured failure、latest-wins 与未知未来版本失败关闭。
5. producer、decoder、fixtures 与消费者在一个实现单元中原子切换，不增加 alias、可选兼容
   字段、旧 reader 或双写。

### Rejected alternatives

- **连 Worker 内部 closure/coverage 一起删除**：它们仍拥有求解、失败关闭、undo 与 apply
  语义；无人消费的是 browser view summary。
- **保留字段供未来 UI 使用**：当前没有消费者的预留投影会继续扩大协议面；未来需求应显式
  演进 consumer-shaped projection。
- **为 current-only wire 绕过 Zod**：current-only 只允许删除历史 reader，不降低跨线程
  trust boundary。

## What we give up

- 浏览器 consumer 不能读取 Worker transition、closure 计数或 card diagnostics。
- UI 若未来需要其中任一事实，必须重新证明消费需求并演进当前 projection。

## Acceptance criteria

- Worker browser view schema、encoder、decoder、fixtures 与消费者不再包含五组无人消费摘要。
- packageIntentDirection、card status/coreVersion 及其生产 UI 状态保持。
- Worker 内部 closure、coverage/verdict、checkpoint/undo 与 apply plan 保持。
- unknown 输入仍严格经过 Zod；资源、identity、structured failure、latest-wins 与未来版本
  fail-closed 门禁通过。
- 测试断言协议 decode 与用户可观察状态，不断言私有 Worker helper 或字段拼装顺序，也不删除
  test file 或 describe。
- Workshop focused tests、typecheck、lint、module boundaries 与 Cloudflare/Vercel artifact
  closure 验证通过。

## Risks

- Worker 与 browser client 属于不同构建产物；若只更新一侧会产生 decode 失败，因此必须用
  实际 artifact closure 证明同 checkout 原子归属。
- 内部 closure 类型与对外 view 类型若仍复用同一对象，删除投影字段时可能误删内部职责；实现
  应从 consumer projection 边界收缩。
