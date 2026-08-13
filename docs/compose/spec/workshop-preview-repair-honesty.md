---
feature: workshop-preview-repair-honesty
status: in-progress
updated: 2026-08-13
branch: compose/workshop-preview-repair-honesty
commits: bacbcd2c3..HEAD # filled at delivery
---

# 尝试自动处理诚实化

## Report

## [S1] Problem

「尝试自动处理」按钮（`WorkshopPreviewActions` → `actions.repair()`）点击后经常**没有任何可见变化，但可撤销数 +1**，且无任何反馈：

- 领域层对 `repair` 动作是 `case 'repair': break`（`proposal.ts`），不修改提案；`resolutionRequest` 中携带的 `operation: 'repair' | 'reconcile'` 字段在 resolver 全链路（adapter/wire/kernel）**无人消费**，repair 与普通重算完全等价。
- 判定为 `invalid`（阻塞性诊断，含不可满足）时，求解输入不变、确定性求解器重跑结果相同 → 界面零变化；但 `#commitProposalAction` **无条件** `this.#undo.push(pending.undo)`（`runtime.ts`），空转也推撤销帧。
- 因此按钮在"必然无效果"的场景也展示，点击后既无结果也无解释，撤销栈被空转帧污染。

## [S2] Design

诚实化修复，不动求解语义：

- **S2.1 空转提交不记录撤销**：领域层新增可见状态等价判定——比较 `LocalPreviewProposalSnapshotV1` 的 `components` / `packages` / `hardPins` / `hardExclusions` / `resolution`（投影可见面的全集），以及 worker 的 `HydratedReleaseDocumentClosureV1` 内容等价（status / registryIndexIdentity / releases 的 packageId+version+canonicalBytes / withdrawn / usage）。`#commitProposalAction` 提交后判定：与 `pending.prepared.before` 等价 **且** 新 closure 与 `pending.undo.previousClosure` 等价 → 跳过 `this.#undo.push`。不变式：**撤销栈只记录真正改变可见状态的提交**，对 repair / intent / direct-switch 统一适用。不可满足、resolved-identical、closure-incomplete→complete 均被正确处理。
- **S2.2 provider 三态结果**：`WorkshopPreviewActions.repair(): Promise<WorkshopPreviewRepairOutcome>`，`'applied' | 'unchanged' | 'failed'`。`#runRepairAction` 在执行前后比较 `session.getSnapshot().undoDepth`：相等 → `'unchanged'`，不等 → `'applied'`；异常走既有 `toPrivacySafeError` 错误通道并返回 `'failed'`。session 在 resolve 前已 `#setState`（`workshop-preview-session.ts:1194-1195`），比较可靠。
- **S2.3 UI 显隐收紧 + 瞬态反馈**：`canRepair` 仅保留 `status === 'no-verdict'` 且 reason ∈ {`resolution-incomplete`, `closure-incomplete`}——verdict `invalid` 时隐藏按钮，因为此时重算必然无变化（resolved+阻塞诊断场景输入不变）。点击后按结果显示瞬态提示（`role="status"`，约 5s 自动消失，下次点击清除）：`'applied'` →「已自动调整。」，`'unchanged'` →「已尝试自动处理，未发现可调整的内容。」。

### 范围边界

- 不给 `repair` 实现真实求解语义（放宽硬约束找可行解）——独立迭代。
- 不改 worker 协议（transition 枚举、view state schema 均不动）；导入后的自动 repair 路径不变。
- 不可满足且 closure 为 null 时 verdict 表现为 `closure-incomplete`，repair 空转由 S2.1 抑制 + S2.3 反馈兜底，不额外按诊断码细分显隐。

## [S3] Out of Scope

- 求解器放宽硬 pin/exclusion 的"真·自动处理"语义。
- repair 的 loading 态视觉（沿用现有 `busy`/`checking` 禁用）。
- 跨页持久化的反馈消息。

## Tasks

- [ ] T1: 领域层可见状态等价判定（proposal snapshot + closure）+ 单测 — acceptance: 等价/不等价/closure null 边界均有断言 (covers: S2.1)
- [ ] T2: worker 空转抑制撤销帧 + runtime 集成测试 — acceptance: 真实 WASM 场景下 resolved 后再次 repair，`undoDepth` 与投影不变；首次变更仍 +1 (covers: S2.1; depends: T1)
- [ ] T3: provider `repair()` 三态结果 + provider 测试 — acceptance: 前后 undoDepth 不变 → `'unchanged'`，变化 → `'applied'`，异常 → `'failed'` (covers: S2.2)
- [ ] T4: 按钮显隐收紧 + 瞬态反馈 + 测试 — acceptance: verdict invalid 不渲染按钮；resolution-incomplete 仍渲染；点击返回 `'unchanged'` 显示「未发现可调整的内容」、`'applied'` 显示「已自动调整。」 (covers: S2.3; depends: T3)
