---
feature: workshop-preview-repair-honesty
status: delivered
updated: 2026-08-13
branch: compose/workshop-preview-repair-honesty
commits: ba5f9bbe4..6d6eb870c
---

# 尝试自动处理诚实化

## Report

> **后续演进（2026-08-23）**：本规格的 S2.3 只适用于 resolver 已经运行并形成稳定 verdict 的状态；首次导入时 `unchecked + historical invalid` 仍可能由 resolver 自动补齐依赖或调整未锁定版本。当前显隐规则与统一 Projection ownership 由 [Workshop Preview Action Continuity](./workshop-preview-action-continuity.md) 接替。

**What was built** — 「尝试自动处理」从"必然空转却污染撤销栈且无反馈"变为诚实工具：Worker 对可见状态等价（proposal 投影可见面 + closure 内容）的提交不再记录撤销帧，域层 undoStack 同步丢弃对应帧保持双栈对齐；verdict 已定判（含不可满足）时按钮隐藏（重算必然无变化），仅在求解未完成或文档未拉全时展示；点击后给出瞬态反馈「已自动调整。」或「已尝试自动处理，未发现可调整的内容。」。provider 的 `repair()` 返回 `'applied' | 'unchanged' | 'failed'` 三态，由执行前后撤销深度差判定。反馈消息（`useRepairFeedback` hook，5s 自清）渲染进现有状态行时分复用：workspace 的 setupBar 与 picker 的 detail/filestrip 同一行替换，dock 与移动端弹层的头描述行与检查结论同一行替换——按钮行不渲染消息，布局高度不受反馈影响。

**Verification** — `vitest run src/modules/local-preview src/app/workshop/(consumer)/configurations`：48 文件 / 406 测试 PASS（含 3 个新增 runtime 集成场景、1 个域层 discard 测试、provider 三态、面板显隐与反馈、workspace setupBar 时分复用）；`pnpm typecheck`（4 tsconfig）PASS；`pnpm lint --max-warnings=0` PASS；module-boundaries 3312 PASS（pre-commit）。回归测试经 stash-swap 验证对修复前代码确实失败（撤销栈错位）。全量 `pnpm test`（含 workflow 套件）未运行——被用户中断，受影响面已由模块级套件覆盖。

**Journey log** —
- 修复前 repair 与 reconcile 完全等价：`operation` 字段从 request schema 到求解器全程无人消费，`case 'repair': break` 不改任何状态——按钮是"确定性重算"，invalid/不可满足场景必然空转。
- 空转抑制必须同时处理 worker `#undo` 与域层 `undoStack` 两条栈：只跳 worker push 会导致撤销恢复出「协调器意图已回退但提案仍锁定」的混合状态（reviewer BLOCKER），修复为提交后同步 discard 域层帧，并补"可见提交→空转 repair→undo 恢复提交前投影"的判别性回归测试。
- 空转判等必须包含 closure 内容（canonicalBytes 逐字节）而不止 proposal 状态：resolved 后重水合同一选择会生成新 closure 对象，closure-incomplete→complete 是可见变化。
- provider 用前后 undoDepth 差作"是否有可见变化"信号可靠：session 在 resolve 前已 `#setState`（workshop-preview-session.ts:1194-1195），且抑制后空转必然不改深度。
- 反馈消息不能进按钮行（占据页头/dock 空间）：改为 hook 持有瞬态消息，容器渲染进现有状态行时分复用，三条路径（workspace setupBar / dock 头描述行 / 移动端弹层头描述行）结构一致。

## [S1] Problem

「尝试自动处理」按钮（`WorkshopPreviewActions` → `actions.repair()`）点击后经常**没有任何可见变化，但可撤销数 +1**，且无任何反馈：

- 领域层对 `repair` 动作是 `case 'repair': break`（`proposal.ts`），不修改提案；`resolutionRequest` 中携带的 `operation: 'repair' | 'reconcile'` 字段在 resolver 全链路（adapter/wire/kernel）**无人消费**，repair 与普通重算完全等价。
- 判定为 `invalid`（阻塞性诊断，含不可满足）时，求解输入不变、确定性求解器重跑结果相同 → 界面零变化；但 `#commitProposalAction` **无条件** `this.#undo.push(pending.undo)`（`runtime.ts`），空转也推撤销帧。
- 因此按钮在"必然无效果"的场景也展示，点击后既无结果也无解释，撤销栈被空转帧污染。

## [S2] Design

诚实化修复，不动求解语义：

- **S2.1 空转提交不记录撤销**：领域层新增可见状态等价判定——比较 `LocalPreviewProposalSnapshotV1` 的 `components` / `packages` / `hardPins` / `hardExclusions` / `resolution`（投影可见面的全集；`actual` 不参与比较，提案动作从不修改它），以及 worker 的 `HydratedReleaseDocumentClosureV1` 内容等价（status / registryIndexIdentity / releases 的 packageId+version+canonicalBytes / withdrawn / usage）。`#commitProposalAction` 提交后判定：与 `pending.prepared.before` 等价 **且** 新 closure 与 `pending.undo.previousClosure` 等价 → 跳过 `this.#undo.push` **并** 用 `discardLastLocalPreviewProposalUndoFrameV1` 丢弃域层刚追加的帧，两条撤销栈保持对齐。不变式：**撤销栈只记录真正改变可见状态的提交**，对 repair / intent / direct-switch 统一适用。不可满足、resolved-identical、closure-incomplete→complete 均被正确处理。
- **S2.2 provider 三态结果**：`WorkshopPreviewActions.repair(): Promise<WorkshopPreviewRepairOutcome>`，`'applied' | 'unchanged' | 'failed'`。`#runRepairAction` 在执行前后比较 `session.getSnapshot().undoDepth`：相等 → `'unchanged'`，不等 → `'applied'`；异常走既有 `toPrivacySafeError` 错误通道并返回 `'failed'`。session 在 resolve 前已 `#setState`（`workshop-preview-session.ts:1194-1195`），比较可靠。
- **S2.3 UI 显隐收紧 + 瞬态反馈（状态行时分复用）**：`canRepair` 仅保留 `status === 'no-verdict'` 且 reason ∈ {`resolution-incomplete`, `closure-incomplete`}——verdict `invalid` 时隐藏按钮，因为此时重算必然无变化（resolved+阻塞诊断场景输入不变）。反馈消息由 `useRepairFeedback` hook 持有（`'applied'` →「已自动调整。」，`'unchanged'` →「已尝试自动处理，未发现可调整的内容。」，约 5s 自清，失败走既有错误横幅）；`WorkshopPreviewActions` 是纯按钮，repair 结果经 `onRepairFeedback` 上报。渲染方把消息放进**现有状态行时分复用**，按钮行不渲染、不叠加、不延伸文档流：workspace 的 setupBar 与 picker 的 detail/filestrip 同一行替换（`setupBarMessage`）；dock 与移动端弹层的头描述行与检查结论 `status.label · status.detail` 同一行替换。

### 范围边界

- 不给 `repair` 实现真实求解语义（放宽硬约束找可行解）——独立迭代。
- 不改 worker 协议（transition 枚举、view state schema 均不动）；导入后的自动 repair 路径不变。
- 不可满足且 closure 为 null 时 verdict 表现为 `closure-incomplete`，repair 空转由 S2.1 抑制 + S2.3 反馈兜底，不额外按诊断码细分显隐。

## [S3] Out of Scope

- 求解器放宽硬 pin/exclusion 的"真·自动处理"语义。
- repair 的 loading 态视觉（沿用现有 `busy`/`checking` 禁用）。
- 跨页持久化的反馈消息。

## Tasks

- [x] T1: 领域层可见状态等价判定（proposal snapshot + closure）+ 单测 — acceptance: 等价/不等价/closure null 边界均有断言 (covers: S2.1)
- [x] T2: worker 空转抑制撤销帧（含域层帧同步丢弃）+ runtime 集成测试 — acceptance: 真实 WASM 场景下 resolved 后再次 repair，`undoDepth` 与投影不变、空转后 undo 完整恢复提交前状态；首次变更仍 +1 (covers: S2.1; depends: T1)
- [x] T3: provider `repair()` 三态结果 + provider 测试 — acceptance: 前后 undoDepth 不变 → `'unchanged'`，变化 → `'applied'`，异常 → `'failed'` (covers: S2.2)
- [x] T4: 按钮显隐收紧 + 瞬态反馈 + 测试 — acceptance: verdict invalid 不渲染按钮；resolution-incomplete 仍渲染；点击返回 `'unchanged'` 显示「未发现可调整的内容」、`'applied'` 显示「已自动调整。」 (covers: S2.3; depends: T3)
- [x] T5: 反馈移入状态行时分复用 — acceptance: workspace setupBar 与 picker detail/filestrip 同一行替换（反馈存在时 detail 消失，消失后恢复）；dock/移动端头描述行与检查结论同一行替换；按钮行无反馈元素 (covers: S2.3)
