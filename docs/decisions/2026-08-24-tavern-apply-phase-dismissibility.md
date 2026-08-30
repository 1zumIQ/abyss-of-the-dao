# ADR：由 Tavern apply phase 唯一决定 apply-state dismissibility

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch 协议变更已成为发布时 baseline；后续 Workshop/Scripts/Tavern 版本演进遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[schema-evolution.md](../architecture/schema-evolution.md)、
> [workshop-tavern-integration-v2.md](../architecture/workshop-tavern-integration-v2.md)
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

[Tavern shared protocol](../../packages/catalog/src/embed/protocol/workshop-tavern.ts) 的
session-scoped apply-state 同时发送 phase（preflight、mutating、verifying）与
dismissible。

唯一 producer 始终产生三个固定组合：preflight 可关闭，mutating 与 verifying 不可关闭；
schema 却允许互相矛盾的 phase/boolean 组合。host 已按 phase 选择状态文本，又按 boolean
建立 mutation latch；Workshop bridge 再把两者一起投影到 UI。这让一个权限事实拥有两个 wire
owner。

Workshop 尚未上线，且 AGENTS.md 对 Workshop-owned、session-scoped Tavern cross-realm
Envelope 明确允许 apps/workshop、apps/scripts 与共享 codec 原子重定基线。该窄例外不覆盖
Tavern ownership/ledger、Scripts release metadata、Registry 或其它 durable/public surface。

## Decision

1. 从 Tavern apply-state wire 删除 dismissible。
2. 由共享纯函数从 phase 唯一推导 dismissibility：preflight 可关闭，mutating 与 verifying
   不可关闭。
3. Scripts producer/host、Workshop bridge/Provider/UI 与共享 codec 在同一次原子
   current-only rebaseline 中切换；不增加 alias、默认值、旧 reader 或双写。
4. host mutation latch 与 Workshop controls 都消费同一个 phase predicate，避免跨 realm
   重新手写映射。
5. modal-state.dismissible 保留。它还表达 recovery、terminal settlement 与 host mutation
   权限，不由 apply phase 单独决定。
6. Controller outcome cache、terminal-ready/terminal-ack replay 与 durable Tavern ledger
   保持不变。

### Rejected alternatives

- **继续同时发送 phase 与 boolean，再加一致性 refine**：仍保留两个 owner，并让 producer
  必须同步写同一事实。
- **删除 modal-state.dismissible**：modal 生命周期包含 apply phase 之外的 recovery 与
  terminal 状态，不能由 phase 完整推导。
- **合并 host/controller/UI pending state**：三者跨 realm 拥有不同持久时间与 terminal
  责任，不是同一事实。
- **增加历史 reader 或可选默认值**：该 session-scoped current-only Envelope 可原子切换，
  兼容路径只会制造未实际存在的生命周期。

## What we give up

- apply phase 不能独立配置一个与其语义相反的 dismissibility。
- 若未来需要新的关闭权限，必须增加明确 phase 或状态语义，而不是恢复平行 boolean。

## Acceptance criteria

- apply-state schema、producer、decoder 与 fixtures 不再接受或产生 dismissible。
- preflight、mutating 与 verifying 的 host latch、Workshop close controls 和状态展示保持
  当前行为，并由同一共享 predicate 证明。
- modal-state.dismissible、Controller outcome、terminal replay 与 durable ledger 保持。
- 跨 realm malformed/future-version/session identity 仍失败关闭。
- 测试通过协议 decode、可访问控件状态与 terminal 行为证明结果，不断言私有 call order，
  也不删除 test file 或 describe。
- Catalog codec、Scripts 与 Workshop focused tests/typecheck/lint、module boundaries、
  Cloudflare/Vercel artifact closure 和跨 realm E2E 通过。

## Risks

- shared predicate 若只在某一 realm 使用，另一 realm 重新手写 mapping 后仍可能分叉；所有
  phase 权限消费者必须收敛到同一导出。
- current-only 资格取决于整个 session-scoped artifact closure 原子构建；实施必须确认没有
  独立部署或持久化的旧消息可到达新 reader。
