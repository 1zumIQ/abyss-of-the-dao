---
feature: workshop-prelaunch-historical-debt-cleanup
status: delivered
updated: 2026-08-19
branch: dev-cf
commits: ee95c13ae..fe2e04db1
---

# Workshop Pre-launch Historical Debt Cleanup

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 2026-08-29 supersession：本规格的 current-only 结论继续有效；其中 checkout-specific 的表、函数、
> trigger 与 migration 数量已由
> [`workshop-database-single-baseline.md`](./workshop-database-single-baseline.md) 的最终两步 lineage
> 取代，下文数字仅是当时交付证据。

## Report

**What was built** — Workshop-only 历史兼容面已按 D1–D10 原子收敛到当前契约：删除无生产
数据源或消费者的旧 codec、reader、mutation service、别名、恒等 migrator 与书签路由，同时保留
bootstrap admin、materialized Registry artifact、公开签名 wire 和其它登记保护边界。数据库 lineage
已直接 rebaseline 为 baseline + integrity 两条最终 migration，两个 TrustedCatalogSnapshot CHECK
只接受 v2，四个无 trigger 挂载的孤儿函数从最终 catalog 删除。

**Verification** — Workshop typecheck、lint、479 files / 3665 tests、8 个 Workflow tests 与 15 个
Workers tests 通过；`db:check`、`db:verify-rebaseline`、`db:verify-current-lineage` 和固定 PostgreSQL
17.10 的 `db:verify:pg17` 通过，最终为 45 tables / 89 functions / 102 triggers、second apply 0，且
PGlite、PostgreSQL 与 replica catalog 一致。`pnpm check` 43/43、3397 个 production sources 的 module
boundaries、Cloudflare/Vercel builds 与 `git diff --check` 通过。独立 reviewer 审查
`ee95c13ae..fe2e04db1` 后给出 Critical findings: None、最终 verdict: APPROVE。

**Journey log** —

- 先按 pre-launch 政策冻结 D1–D10 的 current-only owner 与明确保留边界。
- 数据库方案在审计后由 forward migration 改为用户指定的两条最终基线 direct rebaseline。
- 旧四条与新两条 catalog 逐对象比较仅有两个 CHECK 变化和四个 function removal，无其它漂移。
- 全仓验证后，reviewer 发现主 ADR Risks 残留旧 forward-migration 指令；修正并复审通过。
- 全程未部署、push、连接或写入远端数据库、R2 或 Registry。

## [S1] Problem

Workshop 尚未上线，但十组 Workshop-only wire、持久化、Workflow、内部 HTTP、审计和路由
边界仍接受已经没有 writer、环境或部署能够产生的历史形状。数据库 integrity lineage 还固定了
四个没有 trigger 挂载、且引用已删除表或列的孤儿函数。这些路径扩大了状态空间，制造了虚假的
兼容承诺，并让当前 schema、catalog 证据与 pre-launch 最终态不一致。

## [S2] Design

### [S2.1] Current-only Workshop contracts

以 Workshop pre-launch policy 与
`2026-08-19-workshop-prelaunch-historical-compat-sweep.md` 的 D1–D10 为完整范围：删除
Moderation V1、Publication Workflow V0/V1 与 deprecated finalize、Publication 历史
envelope/`legacy_public`、TrustedCatalogSnapshot V1、CardManifest 管理 flat response v1、
Registry maintenance v1、Registry 公共查询 response v1、已消亡的 identity legacy audit/RBAC
mutation、dispatch legacy failure 枚举，以及 D10 已列明的内部别名、不可达迁移元数据、恒等
migrator 与旧书签路由。

所有 writer 与 reader 原子收敛到当前版本。边界输入仍按 `unknown` 由 Zod 解码；当前版本 round-trip、
损坏输入拒绝和未知未来版本 fail-closed 保留在真实 owner 处。只为历史形状存在的测试 case/assertion
逐条删除或改成当前形状，不删除 test file 或 `describe`。不得扩大到 ADR 明确保留的 Registry signed
wire lineage、`.dymod` 签名、Auth legacy channel、upload grant fallback、deployment manifest v1、
退役 configurations API、Tavern/ledger/Worldbook Image、双 provider 或现役 tooling。

### [S2.2] Direct database rebaseline

以 Workshop pre-launch policy 将数据库 migration lineage 直接收敛为 baseline + integrity 两条
最终态 migration。现有两条 `2026-08-16 rebaseline_*` migration 的当前 schema 全部折叠回最终
基线后删除；不新增 forward migration，不保留只为未上线历史形状服务的 migration lineage。

TrustedCatalogSnapshot 的两个数据库 CHECK 在最终基线中只允许 schema v2。integrity 最终态直接
排除四个无挂载孤儿函数：
`workshop_guard_review_feedback()`、`workshop_guard_upload_retention_policy()`、
`workshop_validate_legacy_publication_configuration_commit()`、
`workshop_validate_review_feedback_commit()`。

重新生成两条 migration 的 journal/snapshots，刷新 consolidation source→final-target reviewed diff、
catalog/object manifests 与 deployment compatibility hashes。source provenance 保持不变；所有差异必须
人工确认由现有两条 rebaseline migration 的折叠、两个 v2 CHECK 和四个孤儿函数删除解释，不能用自动
refresh 接受未知差异。最终 2-entry catalog 预期 89 个函数，retained trigger/function invariant 不得
引用被删函数，重复 apply 为 0。

### [S2.3] Ownership and externally observable behavior

除 D1 历史输入改走现有通用失败外，当前 wire/persistence 形状、公开 URL、请求/响应、错误映射、
bootstrap admin 活路径与 Production cutover 的 fail-closed/current-lineage 识别保持不变。D10 中活跃的
rejection GET 从 legacy submissions namespace 原子迁至 authoring-owned canonical route；其余旧
submissions/configuration 书签路径消失，route/test/tooling probe 同步移除。

实现只做本地代码、migration、测试、验证 artifact 与事实文档变更；不连接或写入远端数据库/R2/
Registry，不部署、发布或 push。

### [S2.4] Documentation and proof

`schema-evolution.md` 将 CardManifest 管理响应和 Registry maintenance transport 记为首版/current-only、
未知未来版本失败关闭；`workshop-content-platform.md` 删除 retention policy v1、public writer v1 和已删除
configuration 表的过时叙述。最终 source/test 扫描对 ADR 指定 legacy 标识与四个孤儿函数名零命中，
并以 Workshop checks、数据库 lineage/catalog checks、全仓 check、双平台 build 证明原子收敛。

## [S3] Out of Scope

- 不删除 Registry Index v1/v2→v3、RegistrySnapshot descriptor、ReleaseDocument、`.dymod`、Auth、
  upload grant、deployment manifest 或其它已上线/公开/持久契约的登记兼容路径。
- 不删除 D3 中整个 envelope codec、identity bootstrap audit、退役 configurations API 或 Production
  cutover/rebaseline/adoption tooling。
- 不执行 Preview/Production migration、cutover、清库、R2/Registry 写入、部署、发布、push 或其它
  外部动作。
- 不借清理引入通用版本框架、兼容 adapter、dual-write、backfill、fallback 或新的依赖。

## Tasks

- [x] T1: 收敛 D1–D3 的 moderation 与 publication contracts — acceptance: 当前版本行为与
  fail-closed tests 通过；历史 command/step/failure/envelope/finalize/`legacy_public` 标识和只服务它们的
  production/test 路径消失 (covers: S2.1, S2.3)
- [x] T2: 收敛 D4 并 direct rebaseline 数据库 lineage — acceptance: 所有
  TrustedCatalogSnapshot producer/consumer 只使用 v2，嵌套 schemas 与最终基线 CHECK 同步收紧，完整
  当前 schema 只由 baseline + integrity 两条 migration 建立，PGlite apply/second apply、rebaseline、
  current-lineage 与 PostgreSQL 17 验证通过 (covers: S2.1, S2.2, S2.3)
- [x] T3: 收敛 D5–D10 的管理、Registry、identity、dispatch 与内部遗留面 — acceptance: 当前 response/
  bootstrap/provider 行为保留，ADR 指定 v1/legacy branches、死 mutation API、别名、migrator 和书签路由
  消失，相关 focused tests 通过 (covers: S2.1, S2.3)
- [x] T4: 从最终 integrity 基线删除四个孤儿函数并更新 reviewed catalog evidence — acceptance: 2-entry
  catalog function count 为 89，source→final-target 差异与 manifests 已人工审查，retained invariants 无
  引用，四个函数名除 ADR/spec 与 reviewed removal evidence 外零命中，全部 database verification
  gates 通过 (covers: S2.2; depends: T2)
- [x] T5: 同步架构事实并完成原子交付验证 — acceptance: 两份 ADR、schema evolution 与 content platform
  事实一致，legacy 终扫无残留，Workshop typecheck/lint/test、module boundaries、`pnpm check`、
  Cloudflare/Vercel builds 通过且没有远端副作用 (covers: S2.3, S2.4; depends: T1, T2, T3, T4)
