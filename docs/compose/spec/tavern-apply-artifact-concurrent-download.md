---
feature: tavern-apply-artifact-concurrent-download
status: in-progress
updated: 2026-09-18
branch: preview-cf
commits: 490cc10ff7eff5e2b6d3b0e35257c08fa4e0d9ab.. # filled at delivery
---

# Tavern 应用准备阶段的 artifact 有界并发下载

## Report

## [S1] Problem

Tavern 集成的应用准备阶段（`#prepareTavernApply`）逐个串行下载 artifact。每次下载内部是两段串行 HTTP（capability 换签名 URL + 存储取 artifact）加两次 sha256 校验，总耗时为所有 artifact 单件开销之和。多包安装完全被往返延迟主导，且整个准备阶段共享 240 秒 deadline，大安装容易超时。

## [S2] Design

- 下载编排（`WorkshopPreviewProvider.#prepareTavernApply`）把串行 `for...of` 改为 `pMap(preparation.downloads, …, { concurrency: 4, signal })`：
  - 复用仓库已有的 `p-map@^7`（pnpm catalog、workshop 已声明），不新写并发池。
  - `pMap` 保持结果与 `preparation.downloads`（即 plan evidence）同序；宿主侧校验按 release identity 键匹配（`workshop-dymod/transport-verifier`），顺序本身不是契约，但保持 evidence 同序让编排可预测。
  - `concurrency = 4`：单文件下载时间以 RTT 为主时接近 4 倍提速；capability 限流为每用户 120 次/60 秒，4 并发在协议上限（768 releases）以内不会因并发本身显著逼近限流；在途 artifact 缓冲最多 4 份，聚合字节预算不变。
- 失败语义：
  - 任一下载失败（或 per-item stale 断言失败）→ `pMap` 以首错 reject 并停止启动新任务；编排捕获后对共享 preparation `AbortController` 执行 abort 再上抛，取消已在途的下载。串行实现天然没有在途残留，该 abort 是并行化后保持等价行为所必需的。
  - 既有路径不变：240 秒 deadline 与 supersede scrub 照旧 abort 同一 controller；`pMap` 的 `signal` 选项让 abort 同时阻止启动新任务。
- 每个 download 内部的 30 秒独立 deadline、sha256 校验、abort 传递全部不动；`artifactClient` 的惰性创建与授权前置检查不动。
- 测试边界：通过 `WorkshopPreviewProvider.test.tsx` 既有 fake（`privateArtifacts.download`、tavern bridge client）在网络编排层断言行为，不下沉到 p-map 内部。

## [S3] Out of Scope

- 不新增批量 capability 端点（新 HTTP 契约，收益边际）。
- 不改下载校验（sha256、字节上界）、重试策略与限流配置。
- 不改 Tavern 宿主侧（apps/scripts）校验与消息协议。

## Tasks

- [ ] T1: 行为测试——参数化 `tavernArtifactApplyDraft` 支持 N 个 release；新增两条用例：多个下载并发重叠且不超过并发上限、完成乱序时 `prepareApply` 收到的 artifacts 仍按 evidence 同序且逐 release 对应；单个下载失败时准备失败且在途下载被 abort、`prepareApply` 不被调用 — acceptance: 在串行实现上运行按预期失败（无法观测到并发重叠/在途 abort） (covers: S2)
- [ ] T2: 实现有界并发下载与失败中止 — acceptance: T1 用例转绿；既有 deadline/supersede/stage 用例全部保持通过 (covers: S2; depends: T1)
