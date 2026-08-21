# ADR：module-boundaries 入口边策略改为"通用可导入目标集"，删除笛卡尔积与陈旧允许边

> 状态：Proposed
>
> 日期：2026-08-21
>
> 依据：[`../architecture/project-structure.md`](../architecture/project-structure.md)
> 第 12 节（边界验证两层模型）、[`../../AGENTS.md`](../../AGENTS.md) 的
> implementation quality 规则（用验证工具能更好证明的约束替代人工维护面）

## Context

`tooling/verification/module-boundaries/config.ts` 的 `allowedEntryEdges` 当前声明
**7,023 条**（7,010 条去重后）入口边，但按 checker 自身语义
（`import-policy.ts:96` 的 `from\0to` 集合匹配，含 type-only 边）对当前生产 import 图
（3,412 个源文件，`pnpm validate:module-boundaries` 通过）实测只有 **1,168 个 area 对**
被真实使用——**约 85%（5,994 条）是永不生效的声明**。

来源有两类：

**1) 笛卡尔积生成的空策略（约 5,899 条）**

- `uiAllowedEdges`（`config.ts:3529–3536`）：
  `[...corePublicEntries, ...catalogPackageEntries, ...scriptsPackageEntries, ...catalogDataEntries, ...uiEntries].flatMap(from => uiEntries.map(to => ...))`
  生成 4,790 条指向 `ui.*` 的边——包括 `auth.client -> ui.toggle-group` 这类从未存在、
  也不应存在的依赖。
- `schemaAllowedEdges`（`config.ts:4303–4317`）：253 个 area 全体 × `schema.*` 生成
  1,109 条——包括 `workshop.access.ui -> schema.canonical-json` 这类边。

笛卡尔积使 `ui.*` 与 `schema.*` 作为 target 的入口边策略**形同虚设**：任何 area 到任何
ui/schema 入口的依赖都预先获批。运行时边界（`validateRuntimeEdge` 等 rules）独立于该
清单运行，不受影响；也就是说，把积替换为等价的声明式规则**不改变当前任何判定结果**，
只是让"谁可以依赖共享 UI/schema"从隐式全量批准变为显式声明的目标集。

**2) 陈旧的手写允许边（95 条）**

非 ui/schema 的声明边中有 95 条与任何生产 import 不匹配，例如：
`catalog.sharing.* -> catalog.lore.*`（11 条）、`workshop.review.server -> workshop.publication.workflow`、
`workshop.registry.server -> workshop.identity.server`、`catalog.gallery.client -> catalog.search`。
这些要么是重构后遗留的死权重，要么是投机性预批准。

**附带发现**：数组内存在 13 条完全重复的边；`validateConfig()` 去重 id/path 但不去重边。

## Decision

1. 在 `import-policy.ts` 的配置模型中增加"通用可导入目标"声明
   （例如 `universallyImportableTargets: readonly AreaId[]`，或 target-family 规则），
   把约 39 个 `ui.*`/`schema.*` 入口登记为该集合；`checkImportPolicy` 在
   `disallowed-entry-edge` 判定前先查该集合。删除 `uiAllowedEdges`/`schemaAllowedEdges`
   两个 flatMap 生成器。判定语义保持"target 在集合内即允许"。
2. 逐条核对并删除 95 条陈旧手写边：删除前对每条边跑一次
   `rg`（`from` area 的源码目录 → `to` area 的入口 specifier），确认无生产 import；
   `pnpm validate:module-boundaries` 立即验证——若某条边被过早删除，validator 会以
   `disallowed-entry-edge` 指名道姓地失败，恢复成本为零。
3. `validateConfig()` 增加重复边检测（`from\0to` 集合大小 === 数组长度）。
4. 文档：`../architecture/project-structure.md` 第 12 节"边界验证分两层"处补一句：
   共享 UI/schema 入口通过通用目标集声明，其余依赖逐边登记。

### Rejected alternatives

- **把 5,994 条死边逐条展开为手写清单**：维护面更大，且与积等价地表达"全部允许"。
- **收紧策略（例如要求 ui/schema 依赖逐边批准）**：是边界政策变更而非简化；当前
  架构有意让共享 UI/schema 被广泛消费（`project-structure.md` §6.3/§6.1），收紧需要
  单独决策。
- **只删 95 条陈旧边不动积**：积占死边的 98%，且是唯一让策略失真的部分。

## What we give up

- "任何 area → ui/schema"的隐式承诺改为显式集合：未来新增共享入口若忘记登记进目标集，
  首个跨 area 依赖会被 validator 拒绝——这是一次性的、错误即暴露的登记成本，换取
  声明数从 7,023 降到约 1,030。
- 95 条陈旧边可能承载的"意图预批准"：逐条 `rg` 核对 + validator 兜底使误删即时可见；
  若确属预批准（如即将接线的 Patch 1 依赖），保留并在边上注释预期消费者。

## Acceptance criteria

- `allowedEntryEdges` 数组长度 ≤ 1,100；`rg -n "flatMap" tooling/verification/module-boundaries/config.ts` 无 ui/schema 生成器。
- `pnpm validate:module-boundaries` 在删除前后对同一生产图判定结果完全一致
  （0 新违规、0 漏报）。
- `validateConfig` 对重复边报错（用一个临时重复边用例验证后移除）。

## Risks

- **语义漂移**：目标集规则若实现为"前缀匹配"而非显式 id 列表，可能意外放行新增 area；
  实现应使用显式 id 列表或受控 family 枚举。
- **测试/fixture 边**：实测含 type-only 边；若个别边只被测试 fixture 使用，删除后由
  validator 指认，再决定是恢复还是改测试导入路径。
