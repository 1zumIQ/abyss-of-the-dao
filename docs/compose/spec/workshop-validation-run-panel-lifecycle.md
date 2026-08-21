---
feature: workshop-validation-run-panel-lifecycle
status: delivered
updated: 2026-08-21
branch: fix/validation-panel-lifecycle
commits: d56c808ad..55401b916
---

# Workshop 完整校验面板运行生命周期

## Report

**What was built** — “版本与提交”页完整校验面板的两个运行生命周期修复，外加一处结构性收敛：

- **操作锁定**：新增 `isAuthoringValidationRunActive` 类型守卫谓词（draft_gate 且 queued/running），接入 `releaseLocked`。校验 run 排队或执行期间，“开始校验”“提交审核”均禁用；run 定型（完成/失败）后恢复。进度仍由既有状态徽标（已排队/正在执行）表达。
- **轮询归属迁移**：校验 run 轮询从 `VersionSubmissionWorkspace` 移入 `AuthoringIssuesProvider`——validation 视图状态的唯一所有者。轮询结果经 `useValidationRunPolling` 的 SWR `onSuccess` 按 (runId, status) 跃迁采纳（避免每次轮询冗余 setState），`pollFailure` 与 `retryPoll` 经上下文暴露，workspace 删除跨组件桥接 effect 与 `pollingRunId` 推导。所有编辑器分区（问题抽屉、流水线、面板）共享同一份实时校验状态。
- **轮询自愈**：`onErrorRetry` 在页面暂停（隐藏标签页/离线）时按同一延迟重新调度重试而非丢弃。此前被丢弃的重试叠加 SWR 间隔在缓存持有 error 时跳过 revalidate 的行为，会造成轮询静默停摆——面板停留在排队状态直到手动刷新，与用户报告一致。

**Verification** —

- `pnpm vitest run src/modules/authoring/ui/editor/`（workshop）：17 文件 / 113 用例通过，含新增回归：排队/执行中双按钮禁用、完成后恢复；纯轮询驱动 queued→running→completed 实时迁移；隐藏标签页期间重试被保留并在恢复可见后自动重试（该用例已验证对旧“丢弃重试”实现失败、对新实现通过）。
- `pnpm exec tsc -p . --noEmit`、`pnpm lint`（workshop，`--max-warnings=0`）：通过。
- 提交 `de65dc5ba` 经 husky pre-commit 全量门禁：42/42 turbo 任务通过（workshop 489 文件 / 3758 用例、workflow 集成 8 用例、workers 18 用例、各 workspace 构建、模块边界）。
- 独立审查（全新 subagent）：0 critical、4 minor；minor 已处理（测试注释更正、冗余清理钩子移除，`55401b916`，仅测试文件，受影响套件复验通过）或记录为接受（采纳守卫对同状态下 identity 字段变化不采纳——终态迁移始终采纳，非终态过期提示由客户端 revision 实时重算，无用户可见影响）。

**Journey log** —

- 用户报告的“校验完成后面板不更新”在 jsdom 隔离复现中走 happy path 是通过的；真正可证实的停摆路径是 SWR 的组合行为：`onErrorRetry` 在 `isWorkshopDataPaused()` 时直接丢弃重试，而 `refreshInterval` 的 `execute()` 在缓存持有 error 时跳过 revalidate——两者叠加后轮询永久静默停止。修复让重试在暂停期自旋重排，恢复可见后必然执行。
- SWR 的 `revalidateOnMount: false` 只对真实首次挂载生效；同 hook 实例上 key 变化（null→runId）会因 `isInitialMount` 为假而立即抓取一次。这是良性甚至有益的行为（新 run 状态即刻可见），但写测试断言调用次数时必须计入。
- 把轮询搬进状态所有者后，React lint 的 `react-hooks/set-state-in-effect` 禁止了原先“effect 桥接 SWR data → setState”的写法；改为在 SWR `onSuccess` 回调内按 (runId, status) 跃迁采纳，既满足规则又消除了每次轮询的冗余重渲染。SWR 首个重试的 `context.retryCount` 从 1 起算（延迟 2.25s 而非 1.5s），写时间敏感测试时以实测为准。

## [S1] Problem

作者在“版本与提交”页面对完整校验运行生命周期的两个可见缺陷：

1. **排队/执行期间操作未锁定**。点击“开始校验”后 run 进入 `queued`/`running`，但“开始校验”“提交审核”两个按钮仍可点击（`releaseLocked` 只覆盖 `draft.frozen` 与请求进行中的 `pending`，POST 返回后 `pending` 即复位，而 run 仍在后台执行）。重复触发“开始校验”会复用同一 run（服务端幂等，无害但误导），而“提交审核”会在 run 未定型时触发 `validation_pending` 路径，造成状态语义混乱。
2. **校验完成后面板不实时切换**。run 在服务端完成后，当前页面停留在排队/执行状态，必须手动刷新才能显示“校验通过”。轮询数据到上下文状态的桥接分散在 workspace 中，且轮询存在静默停摆路径：`onErrorRetry` 的重试定时器在页面隐藏（`isWorkshopDataPaused`）时直接丢弃重试，而 SWR 的 `refreshInterval` 在缓存存在 error 时会跳过 revalidate，两条路径叠加后轮询永久停止且无任何可见错误提示。

## [S2] Design

### 校验运行状态的单一归属

- 校验运行轮询从 `VersionSubmissionWorkspace` 移入 `AuthoringIssuesProvider`——它已经拥有 `validation` 视图状态与 `replaceValidationRun`，轮询是该状态的派生行为：“当前 draft_gate 视图为 queued/running 时，轮询对应 run 并采纳更新”。
- Provider 把 `replaceValidationRun` 作为 `onUpdate` 传给轮询 hook；轮询 hook 在 SWR `onSuccess` 中按 (validationRunId, status) 跃迁调用 `onUpdate`（同状态下重复轮询不重复采纳）。`pollFailure`（轮询停摆的人类可读消息）与 `retryPoll` 作为上下文字段暴露，workspace 只负责渲染。
- 收益：所有编辑器分区共享同一份活跃校验状态（问题抽屉在排队期间也保持实时），workspace 不再持有 `pollingRunId` 推导与跨组件桥接 effect。

### 运行中判定谓词

- `authoring-validation-state.ts` 新增 `isAuthoringValidationRunActive(view)` 类型守卫：draft_gate 且 status 为 queued/running。三个消费方统一使用：
  - provider 推导轮询目标 run；
  - workspace 推导 `releaseLocked`（bug 1 修复）；
  - `releaseDashboardStage` 替换等价内联判断。

### 操作锁定

- `releaseLocked = draft.frozen || pending !== null || isAuthoringValidationRunActive(validation)`。run 排队/执行期间“开始校验”“提交审核”均禁用；进度由既有状态徽标（已排队/正在执行）表达，不新增文案。

### 轮询自愈

- `useValidationRunPolling` 的 `onErrorRetry` 在 `isWorkshopDataPaused()` 时按同一延迟重新调度重试，而不是丢弃；页面恢复可见后重试必然执行，清除缓存 error 后 `refreshInterval` 恢复轮询。连续错误上限（3 次）与停摆提示（`stopped` → 重试按钮）语义不变。

## [S3] Out of Scope

- 不改变服务端行为、API 契约、校验/提交门禁语义。
- 不改变面板布局、徽标文案、`pollFailure` 告警位置（留在 body 内）与危险操作卡片的锁定逻辑。
- 不引入新的依赖或全局状态；不改写 `DraftEditorShell` 的 provider key 策略。

## Tasks

- [x] T1: 轮询归属迁移到 `AuthoringIssuesProvider`（含 `pollFailure` 上下文字段、workspace 桥接删除、常量再导出清理） — acceptance: provider 挂载且 run 排队时自动轮询，poll 成功后上下文 `validation` 无需任何命令调用即切换为 completed（covers: S2）
- [x] T2: `isAuthoringValidationRunActive` 谓词并接入 provider/workspace/`releaseDashboardStage` — acceptance: 三处消费方行为与现有快照一致，无重复内联判断（covers: S2; depends: T1）
- [x] T3: 操作锁定：run 排队/执行期间两个发布按钮禁用 — acceptance: 排队态下“开始校验”“提交审核”均 disabled，完成后恢复可用（covers: S2; depends: T2）
- [x] T4: 轮询暂停期重试不再丢弃 — acceptance: 隐藏标签页期间发生的可重试错误在恢复可见后自动重试并采纳结果（covers: S2）
- [x] T5: 回归测试（排队锁定、实时完成、暂停重试）与全量验证 — acceptance: workshop 单测/typecheck/lint 通过，新增用例覆盖三个行为（covers: S2; depends: T1, T2, T3, T4）
