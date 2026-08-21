---
feature: workshop-validation-run-panel-lifecycle
status: in-progress
updated: 2026-08-21
branch: fix/validation-panel-lifecycle
commits: 1670f0b48..<head-sha> # filled at delivery
---

# Workshop 完整校验面板运行生命周期

## Report

## [S1] Problem

作者在“版本与提交”页面对完整校验运行生命周期的两个可见缺陷：

1. **排队/执行期间操作未锁定**。点击“开始校验”后 run 进入 `queued`/`running`，但“开始校验”“提交审核”两个按钮仍可点击（`releaseLocked` 只覆盖 `draft.frozen` 与请求进行中的 `pending`，POST 返回后 `pending` 即复位，而 run 仍在后台执行）。重复触发“开始校验”会复用同一 run（服务端幂等，无害但误导），而“提交审核”会在 run 未定型时触发 `validation_pending` 路径，造成状态语义混乱。
2. **校验完成后面板不实时切换**。run 在服务端完成后，当前页面停留在排队/执行状态，必须手动刷新才能显示“校验通过”。轮询数据到上下文状态的桥接分散在 workspace 中，且轮询存在静默停摆路径：`onErrorRetry` 的重试定时器在页面隐藏（`isWorkshopDataPaused`）时直接丢弃重试，而 SWR 的 `refreshInterval` 在缓存存在 error 时会跳过 revalidate，两条路径叠加后轮询永久停止且无任何可见错误提示。

## [S2] Design

### 校验运行状态的单一归属

- 校验运行轮询从 `VersionSubmissionWorkspace` 移入 `AuthoringIssuesProvider`——它已经拥有 `validation` 视图状态与 `replaceValidationRun`，轮询是该状态的派生行为：“当前 draft_gate 视图为 queued/running 时，轮询对应 run 并采纳更新”。
- Provider 内部完成 poll data → `replaceValidationRun` 的采纳；`pollFailure`（轮询停摆的人类可读消息）作为上下文新字段暴露，workspace 只负责渲染。
- 收益：所有编辑器分区共享同一份活跃校验状态（问题抽屉在排队期间也保持实时），workspace 不再持有 `pollingRunId` 推导与跨组件桥接 effect。

### 运行中判定谓词

- `authoring-validation-state.ts` 新增 `isAuthoringValidationRunActive(view)`：draft_gate 且 status 为 queued/running。三个消费方统一使用：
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

- [ ] T1: 轮询归属迁移到 `AuthoringIssuesProvider`（含 `pollFailure` 上下文字段、workspace 桥接删除、常量再导出清理） — acceptance: provider 挂载且 run 排队时自动轮询，poll 成功后上下文 `validation` 无需任何命令调用即切换为 completed（covers: S2）
- [ ] T2: `isAuthoringValidationRunActive` 谓词并接入 provider/workspace/`releaseDashboardStage` — acceptance: 三处消费方行为与现有快照一致，无重复内联判断（covers: S2; depends: T1）
- [ ] T3: 操作锁定：run 排队/执行期间两个发布按钮禁用 — acceptance: 排队态下“开始校验”“提交审核”均 disabled，完成后恢复可用（covers: S2; depends: T2）
- [ ] T4: 轮询暂停期重试不再丢弃 — acceptance: 隐藏标签页期间发生的可重试错误在恢复可见后自动重试并采纳结果（covers: S2）
- [ ] T5: 回归测试（排队锁定、实时完成、暂停重试）与全量验证 — acceptance: workshop 单测/typecheck/lint 通过，新增用例覆盖三个行为（covers: S2; depends: T1, T2, T3, T4）
