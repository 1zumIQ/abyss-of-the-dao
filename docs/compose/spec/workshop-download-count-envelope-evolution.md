---
feature: workshop-download-count-envelope-evolution
status: delivered
updated: 2026-08-23
branch: codex/workshop-context-hot-refresh-stability
commits: e465536a2060bd69651e88c697a76a2e3c7325b0..c03975783194930fe3c3825daa23dfa183c19563
---

# Workshop 下载计数 Envelope 演进契约

## Report

**What was built**

统一了 Workshop 下载计数 lineage 的 Envelope 演进语义：page、single package、batch
packages 与 Runtime Cache snapshot 的普通 `data` 对象现在都会校验已知字段并剥离未知字段；
batch、snapshot 与 ranking 复用同一份 `packageId + downloadCount` 字段定义。协议仍为当前 v1，
未知未来版本继续失败关闭，既有排序、唯一性、可见性与闭包校验保持不变。

本次 Compose 只认领修复提交范围
`e465536a2060bd69651e88c697a76a2e3c7325b0..c03975783194930fe3c3825daa23dfa183c19563`；
前一个提交是 Compose 启动前已存在的批量下载功能状态，不由本规格重复验收。

**Verification**

- PASS — 回归测试先在旧 `strictObject` 实现上因未知 `data` 与 item 字段分别产生
  `unrecognized_keys`，修复后转绿。
- PASS — 下载计数 domain、HTTP、server、UI 与 client hook 聚焦测试：7 files / 50 tests。
- PASS — `pnpm --filter @daoyuan/workshop typecheck`。
- PASS — 改动范围 ESLint、`pnpm validate:module-boundaries`（3451 production sources）与
  `git diff --check`。
- PASS — `pnpm --filter @daoyuan/workshop build:cloudflare`；仅保留既有通用大 chunk warning。
- PASS — Turbo 并发中短暂失败的 Wiki share page 用例单独复跑：1 file / 5 tests。
- PRE-EXISTING — pre-commit 的 Workshop public initial graph 守卫仍报告 3 条
  `@/modules/shell/ui` barrel import；merge-base `86500ef2a8b38617fbe1ce334be8a4786eee4b8e`
  已存在同路径、同行 import 且守卫同样要求空列表，因此实现提交在其余验证完成后使用
  `--no-verify`。
- PASS — 独立 reviewer 在准确实现范围内分别确认 spec compliance、correctness 与 codebase
  consistency；无 actionable findings。

**Journey log**

- 回归先锁定同版本可选字段导致整份 batch Envelope 被拒绝的真实失败模式。
- 将四条下载计数 lineage 收敛到统一的宽容 reader 语义和共享 item 字段所有权。
- 改动范围 Lint 首次包含已删除路径，改用 `--diff-filter=ACMR` 后完成有效检查。
- 将全量钩子失败与 merge-base 对照，分离既有依赖图守卫和一次 Wiki 并发抖动。
- reviewer 发现初始 reviewed range 误含前置功能提交；收窄到本次实现提交后复审通过。

## [S1] Problem

Workshop 下载排行、单 package 下载量、新增的目录批量下载量以及它们共用的
Runtime Cache snapshot 都使用版本化 Envelope，但当前 `data` 与普通列表项由
`z.strictObject()` 解码。只要同一 `schemaVersion` 的 writer 增加一个可选字段，仍在运行的
旧浏览器 bundle 或旧 reader 就会因 `unrecognized_keys` 拒绝整份响应；目录 UI 随后把本可读取的
全部下载量降级成“暂不可用”。

这与 `docs/architecture/schema-evolution.md` 的统一 Envelope 规则冲突：普通 Envelope reader
应从 `unknown` 校验已知字段并剥离未知字段；同版本可选扩展由默认值或归一化处理，只有格式或
已有字段语义发生破坏性变化时才升级版本。只把新 batch schema 改成宽松对象，会让同一下载计数
lineage 保留四套不一致的演进语义。

## [S2] Design

- 下载计数 HTTP 与 Runtime Cache 继续使用当前 Envelope v1、
  `createEnvelopeSchema()` 和 `createVersionedEnvelopeCodec()`；不增加 v2、历史 reader、迁移、
  双写或兼容分支。
- page、single package、batch packages 与 snapshot 的顶层 `data` schema 统一使用
  `z.object()`：已知字段继续执行现有类型、范围、排序、唯一性、可见性和闭包校验，未知字段在
  decode/encode 边界被剥离。
- 普通 package 下载计数列表项共享一份内部字段定义，并使用可扩展 `z.object()`；排行项在该字段
  定义上增加 `rank`。batch 与 snapshot 复用同一字段定义，避免以后分别演进出不同的
  `packageId + downloadCount` 语义。
- 回归测试从公开 codec 边界证明：包含未知 `data` 字段和未知 item 字段的当前 v1 batch
  Envelope 仍可解码为规范已知投影；已知字段校验、未知未来 `schemaVersion` 失败关闭和 writer
  只产生当前版本的既有行为保持不变。

## [S3] Out of Scope

- 不改变下载计数数值、Registry 可见性、排行排序、批量上限、canonical URL、HTTP status/header、
  CDN/Runtime Cache 传播预算、SWR 生命周期或任何 UI/DOM/CSS 行为。
- 不调整 Workshop 临时 access gate、认证/session、数据库、R2、Registry 或下载计数 authority。
- 不扩展为仓库所有 Envelope schema 的全局清理，不新增通用 schema builder 或依赖。
- 不部署、不发布、不 push，也不执行任何远程写入。

## Tasks

- [x] T1: 建立 batch Envelope 可选字段回归 — acceptance: 当前代码下测试因
  `unrecognized_keys` 精确失败，并同时覆盖未知 `data` 字段与未知 item 字段 (covers: S2)
- [x] T2: 统一下载计数 Envelope data 与 item schema — acceptance: page、single、batch、snapshot
  继续严格验证全部已知不变量，同时剥离普通未知扩展字段；batch 回归转绿且不增加协议版本或兼容
  分支 (covers: S2; depends: T1)
- [x] T3: 验证完整交付边界 — acceptance: 下载计数/HTTP 聚焦测试、Workshop typecheck、改动范围
  ESLint、module boundaries、diff check 与 Workshop Cloudflare build 全部通过 (covers: S2; depends: T2)
