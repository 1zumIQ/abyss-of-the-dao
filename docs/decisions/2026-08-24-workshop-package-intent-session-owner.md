# ADR：由 Workshop Preview session store 拥有 package intent command state

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[workshop-local-configuration-preview.md](../architecture/workshop-local-configuration-preview.md)
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

[package-intent-command-store.ts](../../apps/workshop/src/modules/local-preview/ui/session/package-intent-command-store.ts)
用 module-global commandStates 与 commandListeners 按 packageId 保存
pending、failed、lastIntent 与 successToken。listener 退订只删除 listener，不删除 state；
旧异步命令在 Provider 卸载后仍能回写 Map。

因此，新 WorkshopPreviewSessionBoundary 若再次出现相同 packageId，可能继承旧角色卡、旧
pinned Registry snapshot 下的失败与重试意图。当前实现把状态称为 session-scoped，但它的
真实生命周期是模块实例。

真实 session owner 已经是
[WorkshopPreviewReactStore](../../apps/workshop/src/modules/local-preview/ui/session/WorkshopPreviewProvider.tsx)：
它按 Boundary 创建，拥有 session、action generation、package selection、package listeners
与 connect/disconnect 生命周期，并通过 Context 同时服务标题状态和操作区两个独立挂载点。

## Decision

1. 把 per-package command state、执行与重试合入 WorkshopPreviewReactStore 的 package
   snapshot，复用现有 package listener infrastructure；不新增第二个 Provider、Context 或
   通用命令框架。
2. terminal command state 只有在 Store 仍 mounted、page/session generation 与命令
   generation 仍 current 时才能发布。
3. 标题状态与操作区继续作为两个独立挂载消费者，通过同一 per-package snapshot 观察
   pending、failed、lastIntent 与 successToken。
4. 保留当前“失败可重试、成功后复位版本选择、自然主操作可作为备选操作”的用户行为。
5. 删除 package-intent-command-store.ts、module-global Maps 与第二套
   useSyncExternalStore 编排。

### Rejected alternatives

- **最后一个 command listener 退订时删除 Map**：两个独立挂载点与路由切换会出现短暂无
  listener，且旧 Promise 随后仍能重新写回；这是补丁，不是生命周期 owner 修复。
- **把 command state 放回 component-local useState**：标题与操作区必须共享同一命令结果，
  会重新引入 prop drilling 或两个状态机。
- **增加新的 session Context 或通用 action framework**：现有 Store 已拥有所需生命周期与
  package subscriptions，再建 owner 会扩大状态面。

## What we give up

- Preview Boundary 重建后不再显示上一 session 的失败，也不能重试上一 session 的意图；这是
  有意消除跨会话泄漏，而非产品能力回退。
- package command state 不再可脱离 WorkshopPreviewReactStore 独立挂载。

## Acceptance criteria

- 旧 Boundary 处于 failed 或 pending 时卸载，再以相同 packageId 挂载新 Boundary，初始
  command state 为 idle。
- 旧 Promise 的 resolve、false 或 reject 均不能污染新 Store。
- 同一 Boundary 中，标题与操作区对 pending、failed、retry 与 success reset 的观察一致。
- 当前失败重试、备选自然主操作与成功复位行为保持。
- 测试通过可观察状态、按钮与 session 切换证明结果；不测试 Map、listener 数量、私有字段或
  exact render count，也不删除 test file 或 describe。
- Workshop focused tests、typecheck、lint 与 module boundaries 通过。

## Risks

- terminal 在 session 结束边界的发布顺序若处理不当，可能把合法同 session 完成误判为
  stale；generation 必须由现有 Store 生命周期拥有。
- 标题与操作区的订阅更新若没有复用同一 snapshot，可能重新出现页面内分叉。
