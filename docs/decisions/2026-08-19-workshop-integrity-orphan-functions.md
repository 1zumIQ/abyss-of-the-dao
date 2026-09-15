# ADR：direct rebaseline 删除 integrity 中四个无挂载历史函数

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的 direct rebaseline 仅为发布前历史记录；已发布数据库对象与 migration 只按 forward evolution 处理，详见 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented
>
> 日期：2026-08-19
>
> 依据：[`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 第 7/10 节（已决策删除"已删除表、列和兼容版本对应的 function/trigger"）、
> [`../../AGENTS.md`](../../AGENTS.md) 的 Workshop pre-launch versioning 政策
>
> 配套提案（代码面）：
> [`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
>
> 2026-08-29 supersession：本 ADR 删除孤儿函数的决策继续有效；其中四步/两步 checkout 数量与
> catalog 身份已由
> [`../compose/spec/workshop-database-single-baseline.md`](../compose/spec/workshop-database-single-baseline.md)
> 的最终 baseline/integrity pair 取代，旧数字只保留为历史证据。

## Context

2026-08-13 的数据库 consolidation ADR 在第 7 节决定删除只服务旧数据库行的兼容层，在第
10 节决定删除"已删除表、列和兼容版本对应的 function/trigger"。实施已完成并通过全部本
地门禁与 Preview 远端 cutover，但本次审计发现 integrity migration 中残留四个函数体，
属于该已接受决策的实施遗漏：

| 函数 | 位置 | 引用的已删除对象 |
|---|---|---|
| `workshop_guard_review_feedback()` | 旧 `apps/workshop/drizzle/20260813170249_workshop_database_integrity.sql:2608-2620` | `workshop_review_feedback` 表（F1/D-004 已删） |
| `workshop_guard_upload_retention_policy()` | 同文件 :2898-2915 | `retention_policy_version` 列（第 7 节已删，函数体 :2904/:2909 仍引用） |
| `workshop_validate_legacy_publication_configuration_commit()` | 同文件 :3989-4032 | `execution_schema_version` 列与 legacy configuration 路径（第 7 节已删，:3998-4009 仍引用） |
| `workshop_validate_review_feedback_commit()` | 同文件 :4586-4621 | `workshop_review_feedback` 表（:4610 `FROM workshop_review_feedback`） |

证据：

- 全仓 `rg` 证明这四个函数只有 `CREATE OR REPLACE FUNCTION`，没有任何
  `CREATE TRIGGER … EXECUTE FUNCTION` 挂载，也没有 TS/测试引用——纯孤儿；运行时永不
  触发，若被调用必然报错（引用的表/列不存在）；
- reviewed source→target diff manifest
  （`apps/workshop/tooling/testing/database-consolidation-reference.json`）只登记了
  column/constraint/trigger 级 `removed`，没有任何 function 级删除条目——函数从 source
  原样带进了 target，这就是遗漏的机制；
- 当前完整四条 migration catalog 有 93 个函数（含这四个孤儿）；两条 initial migration
  固定的历史 target 是 87 个函数。retained-trigger manifest 只覆盖 trigger→function 调用
  关系，孤儿不在其中。

Workshop 尚未上线；本次以 pre-launch policy 为根本策略，不再把已经应用过的本地 lineage
当成永久兼容承诺。Preview 已应用旧 hash，因此本地 direct rebaseline 后不能原地 migrate；
后续必须在独立授权下按新基线重置。Production 既有 cutover 同样以新基线为唯一目标。

## Decision

若接受本 ADR：

1. 将当前四条 migration 的最终 schema 直接收敛回 baseline + integrity 两条 final-state
   migration：把两条 2026-08-16 `rebaseline_*` 的 schema 折叠进初始 pair 后删除，不新增
   forward migration；
2. 从 final integrity source 直接移除四个函数定义；同时把 TrustedCatalogSnapshot 的两个
   CHECK 收紧到 v2；
3. 按 2026-08-13 ADR 的 refresh 纪律更新 consolidation reference：source provenance 不变，
   reviewed source→final-target diff 登记四条 function 级 `removed` 以及被折叠 schema 的预期
   差异，final target functions 为 89，并刷新 catalog/object manifests 与 deployment
   compatibility hashes；不得用自动 refresh 把未知差异刷成通过；
4. 实施时核查 retained-function manifest 的 owning invariant 标注是否引用了这四个函数
   （verifier 只校验 trigger→function 关系，预期无引用，但以实施时复核为准）。

### 与远端环境的关系

direct rebaseline 会改变两条 final migration 的 hash 与 catalog identity。旧 Preview lineage
不得被兼容读取或原地迁移；它与 Production 旧 lineage都必须由现役 rebaseline/cutover 工具在
独立授权下重置到新 target。本地实现不得连接或修改任一远端环境。

本 ADR 不授权任何远端动作。

## Acceptance criteria

- final 2-entry migration 在 PGlite 与官方 PostgreSQL 17 上 apply 成功、second apply 0；
- `pnpm --filter @daoyuan/workshop db:check`、`db:verify-rebaseline`、
  `db:verify-current-lineage`、`db:verify:pg17` 通过；
- 最终 catalog 函数数 89，四个函数在规范化 catalog 中不存在；
- reviewed diff manifest 新增四条 function 级 `removed`，无未登记差异；
- 除 ADR/spec 与 reviewed `kind: removed` catalog evidence 外，`rg` 证明四个函数名在
  migration、schema、runtime、tooling 与测试中零残留引用。

## Rejected alternatives

### 保留不动

拒绝。四个函数是已接受决策（2026-08-13 第 10 节）明确要删除的对象；它们引用不存在的
表/列，留在 integrity 中会让后续审计把死 invariant 误读为活约束，也让 catalog 证据把
遗漏固化成"现状"。

### 追加 forward migration

拒绝。Workshop 未上线，保留第 5 条 migration 和两层 catalog identity 会把没有部署价值的
历史 lineage 固化为长期负债；pre-launch final state 应只有一组直接可重建的当前基线。

### 等 Production cutover 之后再处理

拒绝。该遗漏与 cutover 无依赖关系；拖延只会让下一份 catalog 证据继续携带四个孤儿。

## Risks

- 若有仓库外调用方直接执行这四个函数，重建后的目标数据库不再提供它们——但函数引用的
  表/列已不存在，任何调用今天就已经失败；
- direct rebaseline 使旧 Preview hash 失效，后续远端恢复必须走单独授权的重置流程，不能
  误用普通 migrate；
- reference refresh 是安全相关验证 artifact 的变更，必须人工审查 diff 而不是依赖
  自动 refresh；本 ADR 的验收把这一点列为显式纪律。
