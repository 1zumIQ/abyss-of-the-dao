---
feature: tavern-apply-artifact-concurrent-download
status: delivered
updated: 2026-09-18
branch: preview-cf
commits: ce74463c5..24d3d5504
---

# Tavern 应用准备阶段的 artifact 有界并发下载

## Report

**What was built** — Tavern 应用准备阶段（`#prepareTavernApply`）的 artifact 下载从严格串行改为 `p-map` 有界并发池（并发度 4）：单文件下载以 RTT 为主时接近 4 倍提速，并显著降低多包安装撞 240 秒准备 deadline 的概率。结果保持与 plan evidence 同序；下游宿主校验按 release identity 键匹配，顺序不是协议契约。

失败语义与串行等价且更完整：任一下载失败（或 per-item stale 断言失败）时 `pMap` 以首错 reject 并停止启动新任务，编排随即 abort 共享准备 signal 取消在途下载（串行天然无在途残留，这是并行化必需的补充）；240 秒 deadline 与 supersede scrub 照旧通过同一 signal 生效，`pMap` 的 `signal` 选项让 abort 同时阻止新任务启动。每个下载自身的 30 秒 deadline、sha256 校验、授权前置全部未动。

测试：`tavernArtifactApplyDraft` 参数化支持 N 个 release；新增两条行为测试（并发重叠且峰值恰为 4、乱序完成后 `prepareApply` 仍收到 evidence 同序 artifacts；单点失败时在途下载被 abort 且不调用 `prepareApply`），两条都在串行实现上按预期失败后才实现。既有 supersede 测试中"下载只被调用一次"的断言放宽为"已启动"——那是串行调度的副产品，supersede 的全部不变量（superseded reason 中止、operation 回 idle、无失败上报）保留。

**本次 amendment（2026-09-18）** — 交付后审查指出预算超时用例只覆盖 plan-generation / authorization / controller-prepare 三阶段，而并行化之后"下载在途时 240 秒到期"正是最需要钉住的路径。现把 `artifact-download` 加入同一 `it.each`：下载在途时预算到期必须给出 `stage=artifact-download` 的类型化 timeout 失败、中止池里已启动的下载、且不调用 `prepareApply`。红绿实测：把 `preparationStage = 'artifact-download'` 改成别的阶段名时该用例失败。审查同时确认原实现的失败路径（p-map 以首错 reject → 编排 abort 共享 signal → 在途下载停止且不产生二次失败上报）成立，本次不改行为。本次 reviewed amendment 为 `ce74463c5..24d3d5504`，独立审查 FINAL: APPROVE。

**Verification** —
- `vitest run src/modules/local-preview/ui/session/WorkshopPreviewProvider.test.tsx`：56/56 PASS（新用例先行确认在串行实现上失败）
- `vitest run src/modules/local-preview`（63 文件）：950/950 PASS
- `pnpm typecheck`（workshop 四个 tsconfig project）：PASS
- `pnpm lint`（workshop，--max-warnings=0）：PASS
- pre-commit `pnpm check:affected`：30/30 tasks PASS（含 workshop 完整单测 5221 条）
- amendment（2026-09-18）：`pnpm check:affected` 33/33 tasks PASS（workshop 605 文件 / 5232 测试）；聚焦 `WorkshopPreviewProvider.test.tsx` 57 测试，预算到期四阶段 4/4；红绿双向复核 —— 改错 `preparationStage` 使新用例失败，移除 pMap catch 的 `controller.abort` 使既有兄弟用例失败；独立审查一轮 + 跟进复核一轮，均 FINAL: APPROVE。

**Journey log** —
- p-map v7 语义关键点：`stopOnError` 默认首错即 reject 且不再启动新任务，但已在途任务会继续跑完——失败时必须显式 abort 共享 signal，否则在途下载会带着注定被丢弃的结果耗完带宽；`signal` 选项则让外部 abort 直接阻止新任务启动。
- 首版 spec 的限流理由在审查中被推翻并修正：capability 限流是固定 60s 窗口计 120 次，并发 4、单件 ~1s 时速率 240 次/分，>120 个 artifact 的边缘安装会撞限流（串行 T<0.5s 才会）。≤120 个 artifact 结构上不可能触发。接受的取舍；后续如需覆盖，应做 `Retry-After` 退避而非降并发。
- mapper 闭包内捕获的 `let bridge` 会失去外层作用域的 null 收窄，需在闭包内显式守卫（`!artifactClient || !bridge`），与既有逐项守卫同一惯用法。
- amendment（2026-09-18）补阶段覆盖时确认：deadline 到期会 abort 同一个 controller，p-map 的 `signal` reject 与编排 `catch` 里的补一次 abort 在此时是同一个已中止 signal（后者为幂等空操作），类型化 timeout 错误因此原样上抛。

## [S1] Problem

Tavern 集成的应用准备阶段（`#prepareTavernApply`）逐个串行下载 artifact。每次下载内部是两段串行 HTTP（capability 换签名 URL + 存储取 artifact）加两次 sha256 校验，总耗时为所有 artifact 单件开销之和。多包安装完全被往返延迟主导，且整个准备阶段共享 240 秒 deadline，大安装容易超时。

## [S2] Design

- 下载编排（`WorkshopPreviewProvider.#prepareTavernApply`）把串行 `for...of` 改为 `pMap(preparation.downloads, …, { concurrency: 4, signal })`：
  - 复用仓库已有的 `p-map@^7`（pnpm catalog、workshop 已声明），不新写并发池。
  - `pMap` 保持结果与 `preparation.downloads`（即 plan evidence）同序；宿主侧校验按 release identity 键匹配（`workshop-dymod/transport-verifier`），顺序本身不是契约，但保持 evidence 同序让编排可预测。
  - `concurrency = 4`：单文件下载时间以 RTT 为主时接近 4 倍提速；在途 artifact 缓冲最多 4 份，聚合字节预算不变。
  - 已知取舍（capability 限流）：每个下载计 1 次 capability 请求，限流为每用户固定 60 秒窗口 120 次。≤120 个 artifact 的安装结构上不会因本流程触发限流；>120 个 artifact 且单件下载快于 ~2s 时，速率 c/T≈240 次/分会撞限流，客户端收到干净的 `rate-limited` 类型化失败（串行在同等条件 T<0.5s 才会触发）。>120 包属于协议上限边缘场景，接受该取舍；如需覆盖，后续工作是让客户端遵循 `Retry-After` 退避，而非降低并发度。
- 失败语义：
  - 任一下载失败（或 per-item stale 断言失败）→ `pMap` 以首错 reject 并停止启动新任务；编排捕获后对共享 preparation `AbortController` 执行 abort 再上抛，取消已在途的下载。串行实现天然没有在途残留，该 abort 是并行化后保持等价行为所必需的。
  - 既有路径不变：240 秒 deadline 与 supersede scrub 照旧 abort 同一 controller；`pMap` 的 `signal` 选项让 abort 同时阻止启动新任务。
- 每个 download 内部的 30 秒独立 deadline、sha256 校验、abort 传递全部不动；`artifactClient` 的惰性创建与授权前置检查不动。
- 测试边界：通过 `WorkshopPreviewProvider.test.tsx` 既有 fake（`privateArtifacts.download`、tavern bridge client）在网络编排层断言行为，不下沉到 p-map 内部。
- 阶段覆盖（amendment 补齐）：240 秒预算到期的用例覆盖四个阶段 plan-generation / authorization / artifact-download / controller-prepare；`artifact-download` 复用 `it.each` 的停机夹具（下载返回永不 settle 的 promise），并额外断言已启动的下载拿到同一个已中止的 signal、`prepareApply` 未被调用。

## [S3] Out of Scope

- 不新增批量 capability 端点（新 HTTP 契约，收益边际）。
- 不改下载校验（sha256、字节上界）、重试策略与限流配置。
- 不改 Tavern 宿主侧（apps/scripts）校验与消息协议。

## Tasks

- [x] T1: 行为测试——参数化 `tavernArtifactApplyDraft` 支持 N 个 release；新增两条用例：多个下载并发重叠且不超过并发上限、完成乱序时 `prepareApply` 收到的 artifacts 仍按 evidence 同序且逐 release 对应；单个下载失败时准备失败且在途下载被 abort、`prepareApply` 不被调用 — acceptance: 在串行实现上运行按预期失败（无法观测到并发重叠/在途 abort） (covers: S2)
- [x] T2: 实现有界并发下载与失败中止 — acceptance: T1 用例转绿；既有 deadline/supersede/stage 用例全部保持通过 (covers: S2; depends: T1)
- [x] T3: 补齐 `artifact-download` 阶段的预算到期回归用例 — acceptance: 下载在途时 240 秒到期 → 类型化 timeout 失败且 `stage=artifact-download`、已启动下载的 signal 已中止、`prepareApply` 未被调用；改错阶段标记时用例失败 (covers: S2; depends: T2)
