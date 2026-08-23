---
feature: workshop-tavern-host-contract-failure-ownership
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: bd15fbf6e..474abda3521533116fc37f55a27a00cabecef762
---

# Workshop Tavern Host Contract And Failure Ownership

## Report

### Delivered

- 将 JS-Slash-Runner `builtin.saveSettings` 收敛为真实的 `() => Promise<void>` host
  completion contract，并保留 bounded `/api/settings/get` 解码与 exact readback 作为唯一持久化
  成功依据；Scripts tests 与 cross-zone fixture 不再伪造布尔成功哨兵。
- 将 Tavern Controller action failure 的 presentation/reporting ownership 收敛到 Picker；Provider
  只消费 preparation、管理 session/baseline lifecycle，并把 known bridge action error 原样交还。
  通用 Worker/Resolver failure policy 中删除了平行的 apply outcome 分类。
- 将 prepared apply 明确为一次性 capability：apply 终态清除旧确认和进度；新 capture 先取消旧
  preparation；Provider 以 source snapshot ID + 单调 baseline epoch 防止迟到失败清除更新后的
  baseline，包括相同 snapshot ID 的 ABA 场景。

### Verification

- Scripts owner bridge：11/11 tests passed；Workshop Picker + Provider 最终定向范围：44/44 tests
  passed；两个 workspace 的 typecheck 与 lint passed。
- `pnpm check` passed：43/43 tasks，Workshop 507/507 test files、3898/3898 tests，module
  boundaries passed。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` 均 passed；Cloudflare 构建只有既有的 Vinext
  chunk-size warning。构建生成的纯 `generatedAt` 时间戳差异未纳入交付。
- 实现提交的 pre-commit `check:affected` passed：18/18 tasks，Scripts 452 tests、Workshop
  affected 134 tests、workflow suites，以及 3458 个 production sources 的 module-boundary
  validation。
- 独立 reviewer 对 `bd15fbf6e..474abda3521533116fc37f55a27a00cabecef762` 的 spec
  compliance、correctness/regression/security/data integrity、codebase consistency/
  maintainability/test gaps 三项均为 PASS，`Critical findings: none`，`Open questions: none`。
- Cross-zone Playwright 未进入测试：3001/3002 由用户另一 worktree
  `/Users/anq/Documents/other/daoyuan/.worktrees/preview-cf` 的匹配服务占用，未终止或复用这些
  进程。本次 E2E 文件只同步 void writer fixture；真实 contract 已由第三方声明与 Scripts 回归
  覆盖。这是已记录的低风险验证边界，不是代码失败。

### Journey log

1. 从原任务现场追到宿主已持久化但 `undefined !== true` 被误判，以及同一错误被 Provider
   投影成检查引擎失败的双重根因。
2. 先在 Scripts、Provider 与 Picker 的最窄可观察层建立 void completion、failure ownership、
   一次性 apply 和 baseline ABA 回归。
3. 修正 host writer/readback 契约，收敛 action error owner，并用局部 baseline epoch 保护异步
   生命周期；同步审计同边界 fixture 和错误 taxonomy。
4. 完成定向、workspace、root check、双平台 fresh build 与提交钩子验证，同时剔除生成物噪音。
5. 提交实现后由 fresh reviewer 只读审查精确 commit range，三项 verdict 全部通过且无 critical
   finding。

## [S1] Problem

Workshop 的 Tavern owner bridge 把 JS-Slash-Runner `builtin.saveSettings()` 的成功结果
错误建模为布尔值 `true`，而真实宿主契约是 `Promise<void>`。世界书绑定及 SillyTavern
settings 已经持久化后，正常的 `undefined` 返回值仍会被抛成写入失败，使 Controller 报告
`partial-apply`，并阻断其后已有的精确持久化回读。

同一次失败随后跨越了错误的 UI ownership：Provider 吞掉 apply 的
`WorkshopTavernBridgeActionError`，把它交给只理解 Worker/Resolver 的通用失败策略，最终显示
“自动检查引擎运行异常，本次调整尚未应用”。这既丢失了 Controller 的 `controllerCode`、
`partial` 和安全 diagnostic，也与真实可能已写入的状态矛盾。Picker 还保留最后的
`mutating`/`verifying` 进度和已经消费的 prepared plan，使用户可能直接重试旧计划。

## [S2] Design

### [S2.1] Host completion and durable fact

- Owner bridge 以第三方 fixture 中的真实 `() => Promise<void>` 建模 `saveSettings`；调用成功只表示
  宿主写入流程已完成，不从 void 返回值推断持久化事实。
- `rebindCharWorldbooks` 后等待 `saveSettings()` 完成，再以现有 bounded
  `/api/settings/get` 解码与 exact target comparison 作为唯一持久化成功依据。宿主 rejection、
  非法/超限 settings、目标缺失、重复或不匹配继续失败关闭。
- 同一 owner boundary 内的 host mutation 调用与端到端宿主夹具统一审查：void writer 不使用
  invented success sentinel；需要 durable guarantee 的路径继续依赖其事件/API readback，而不是
  mock 返回值。

### [S2.2] Tavern action failure ownership

- Provider 负责 session/prepared/baseline 生命周期，不负责把 Tavern Controller 失败重新解释成
  Worker/Resolver 失败。prepare 与 apply 在清理 Provider-owned 状态后，都把 Tavern action
  failure 交给 Picker 的单一 presentation/reporting owner。
- Picker 复用 exhaustive Controller code、partial flag 与 bounded diagnostic 映射。预期的取消、
  stale、session-invalid 等结果不写 Console；host/input/write/verification、partial apply 和
  outcome unknown 等 actionable failure 只由该 owner 报告一次。
- 删除 Provider 内仅为 apply outcome 建立的平行分类路径；真正的 Worker/Resolver/Registry
  失败仍由既有通用 failure policy 处理。

### [S2.3] One-shot apply and baseline invalidation

- Prepared apply 是一次性 capability：一旦用户确认并启动 apply，无论成功、明确失败或未知异常，
  Picker 都终结本地 prepared/progress 状态；成功后可基于已验证 readback 重新准备，失败后不残留
  “正在写入”或再次确认旧计划的入口。
- 新的角色读取在启动宿主 capture 前先取消并终结旧 prepared capability，使读取与确认不能并发争用
  同一 Tavern 会话，也不让旧 plan 在新 baseline 后重新出现。
- Provider 只有在 Controller 返回完整 verified result 且 Worker 成功导入该 snapshot 后，才以新
  snapshot 替换 baseline。apply 未返回 verified result 时，消费 prepared state，并仅在当前
  baseline 仍持有该 plan 捕获的 source snapshot 与 lease 时使其失效，避免迟到失败清掉重新读取
  的 baseline（包括相同 snapshot ID 的新读取）。
- baseline 失效后，apply gate 必须关闭，用户只能重新读取当前角色；Picker 的 prepared
  projection 同时要求 baseline capability 仍存在，不依赖 effect 修补派生状态。

### [S2.4] Regression and verification boundary

- Scripts owner regression 使用真实 `Promise<void>` 成功形状，并保留持久化缺失、重复、损坏和
  mismatch 的 fail-closed 覆盖。
- Workshop 在 Provider 和 Picker 最窄可观察层分别证明：known apply failure 由 action owner
  接收且旧 baseline 失效；`partial-apply` 显示 Tavern 写入/回读 diagnostic、不冒充自动检查
  引擎失败、不残留进度或旧确认入口，并遵守 exactly-once Console policy。
- 最终验证覆盖相关 Scripts/Workshop tests、两个 workspace 的 typecheck/lint、根模块边界/检查，
  以及跨 Scripts/Workshop delivery unit 所需的 fresh build；不以真实 Tavern 写入替代自动回归。

## [S3] Out of Scope

- 不重放、删除或修复原诊断现场中的 SillyTavern 内容，不进行任何真实 Tavern 写入。
- 不修改 Tavern Envelope、Controller failure code 或 durable ledger schema；不引入历史兼容、
  双路径、migration 或 fallback。
- 不部署、不发布 Scripts/Workshop 资产，不 push，不修改 Preview/Production、Registry、R2 或数据库。
- 不重构无关的 Worker/Resolver、Registry 或全局 observability taxonomy。

## Tasks

- [x] T1: 建立宿主与 apply 失败回归 — acceptance: `saveSettings()` 返回 `undefined` 且精确回读时成功；known `partial-apply` 到达 Picker、旧 baseline 失效，且 UI 不再显示检查引擎或残留写入状态 (covers: S2.1, S2.2, S2.3, S2.4)
- [x] T2: 修正并审查 Tavern host writer 契约 — acceptance: owner bridge 使用 `Promise<void>` completion + bounded persisted readback；同边界不存在依赖 invented boolean sentinel 的 host mutation 或测试 mock (covers: S2.1; depends: T1)
- [x] T3: 收敛 apply failure ownership 与一次性状态 — acceptance: Provider/Picker 各自只拥有一种失败责任，verified result 之前的失败消费 plan 并安全失效匹配 baseline，精确错误只报告一次且不能直接重试旧计划 (covers: S2.2, S2.3; depends: T1)
- [x] T4: 完成跨 delivery unit 验证与独立审查 — acceptance: 定向回归、typecheck/lint、根检查和 fresh build 通过，reviewer 对规格符合性、正确性与代码库一致性均无 critical finding (covers: S2.4; depends: T2, T3)
