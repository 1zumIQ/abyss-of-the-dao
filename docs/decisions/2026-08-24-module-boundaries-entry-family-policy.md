# ADR：用显式 source-target family policy 替换 module-boundaries 入口边笛卡尔积

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[project-structure.md](../architecture/project-structure.md)
> 第 12 节的两层边界模型、[AGENTS.md](../../AGENTS.md) 的最小连贯修改原则
>
> 取代：2026-08-21 的 module-boundaries Proposed 草案（已删除）；本 ADR 使用
> 2026-08-24 当前配置与生产图重新取证

## Context

[config.ts](../../tooling/verification/module-boundaries/config.ts) 当前登记 7,029 条入口允许边，
去重后为 7,016 条；同一生产图包含 3,462 个源码文件，实际只观察到 1,019 个被允许的
area pair。其余 5,997 条 unique edge 当前没有匹配生产 import，数组内另有 13 条完全重复边。

主要规模来自两个受限笛卡尔积：

- 一组显式 eligible sources × uiEntries；
- 另一组显式 eligible sources × schemaEntries。

两个 source 集并不等于仓库的全部 area，也不彼此相同。当前实现把每个 family policy 展开成
数千条 from-to edge；[import-policy.ts](../../tooling/verification/module-boundaries/import-policy.ts)
随后只把它们变为集合匹配。展开没有增加语义，却使 policy 难以阅读，并让重复 edge 无法被
配置 validator 识别。

只比较当前已经出现的 imports 不足以证明等价：一个当前没有 import 的 source-target pair
仍可能被旧配置明确允许或拒绝。压缩表示必须保存完整许可关系，包括尚未出现的组合。

## Decision

1. 在 import-policy 配置中增加显式 entry-family policy。每个 family 同时登记精确
   eligible source ID set 与精确 target ID set；判定语义是 source 属于该 family 的
   eligible set 且 target 属于该 family 的 target set。
2. 用两条 family policy 表达当前 UI 与 schema 受限笛卡尔积，删除展开的 edge arrays。
   source/target 集必须直接来自当前 generator 使用的精确集合，不得扩大成“全部 source”，
   也不得按 ui.*、schema.* 字符串前缀匹配。
3. 对完整登记 area universe 比较修改前后的许可关系，而不只比较当前 import graph：
   所有 source × target pair 的 allow/deny verdict 必须一致；当前生产 imports 再作为第二层
   回归验证。
4. validateConfig() 检查 family 内重复 source/target、未知 ID、重叠 family 产生的重复许可，
   以及显式 edge 与 family policy 重复表达同一 pair。
5. 非 UI/schema 的陈旧手写 edge 清理不属于本 ADR；它留在实施规格的 targeted sweep，
   逐条按生产消费者与目标态证据决定。
6. 实施完成后更新 project-structure.md 第 12 节；在本 ADR 仍为 Proposed 时不提前修改
   当前稳定架构文档。

### Rejected alternatives

- **只按 target 建 universal set**：会允许当前 eligible source 集之外的新组合，改变未来
  import 权限。
- **只比较当前生产 imports**：不能发现未出现 pair 的权限扩大或收紧。
- **把 7,016 条 relation 继续展开成手写清单**：维护面不变，family policy 仍不可见。
- **要求 UI/schema 每条实际 import 单独审批**：会收紧既有架构政策，不是表示法简化。
- **用 target 前缀规则**：新增 area 会被静默纳入，绕过显式登记。

## What we give up

- 入口允许关系不再以每条 pair 的数组元素呈现；读者需要从两个有界集合的组合理解 policy。
- 新增 eligible source 或共享 target 时必须修改对应 family set；首个未登记依赖仍由 validator
  拒绝。

## Acceptance criteria

- UI/schema 展开生成器归零，每个 family 使用精确、已登记的 source 与 target ID set。
- 对完整 area universe 的所有 source-target pair，修改前后 allow/deny verdict 完全一致。
- current production import graph 的 verdict 同样完全一致。
- 未在 eligible source set 中的 source 导入 family target 的负例继续被拒绝。
- 13 条重复 edge 与 family/explicit 重复许可清零，validator 有聚焦用例。
- pnpm validate:module-boundaries、相关 verification workspace typecheck/test 通过。
- ADR 中统计在实施时从实际配置刷新，不把本次数字作为永久阈值。

## Risks

- family source set 若引用一个过宽的聚合数组，会在未来随其它配置扩张而静默放行；实现应使用
  专用、显式、只读 ID 集。
- 完整关系比较的 universe 必须包含当前全部 public/private area；漏掉未观察 area 会重现
  “当前 imports 通过但未来权限漂移”的问题。
