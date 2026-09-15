# ADR：统一版本化 JSON Envelope 与 Zod Decoder/Encoder

> 状态：Accepted
>
> 日期：2026-07-16
>
> 修订注记（2026-08-30）：Decision 第 7 条的 pre-launch 一揽子破坏授权已由
> [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)
> 撤销；现行版本兼容规则以稳定规范为准。
>
> 稳定规范：[`../architecture/schema-evolution.md`](../architecture/schema-evolution.md)

## Context

仓库中的 HTTP、Auth、Redis、浏览器存储和 Widget artifact 使用了多套手写 schema。部分 reader 精确匹配字段，部分只接受当前版本，部分通过 TypeScript 断言信任远程 JSON。它们无法提供一致的历史版本读取、字段扩展、失败策略和迁移测试。

## Decision

1. 所有跨信任边界的版本化 JSON 采用 `{ schemaVersion, data }` Envelope。
2. 新增纯运行时 package `@daoyuan/schema`：通过 `@daoyuan/schema/versioned-envelope` 暴露通用 codec，通过 `@daoyuan/schema/text` 暴露 well-formed Unicode 这一跨领域表示层不变量；不拥有业务 schema。
3. 业务 schema 跟随领域或 adapter 所有权；历史版本联合和迁移函数与当前 schema 共置。
4. Decoder 接受受支持的历史版本并返回当前 Envelope；encoder 只输出当前版本。
5. Zod object 默认允许向后兼容的附加字段并剥离未知字段，不再默认精确匹配 key。
6. Redis Lua 使用同一组 fixtures 与 TypeScript Zod decoder 保持行为一致。
7. 本次允许破坏旧 reader，不把回滚兼容列为强制契约；未来需要回滚时必须额外设计发布协议。
8. 架构门禁覆盖全部 app/package 生产源码并追踪边界值的数据流；只有实际 Zod schema 或版本化 codec 可以解除不可信状态。

## Consequences

- Schema 演进、默认值与兼容范围成为显式、可测试的代码。
- HTTP、Redis、Auth、浏览器与 Widget 使用同一种版本模型。
- 迁移会修改当前 wire/persistence 格式，并增加 codec 与 fixture 维护成本。
- Lua 仍需维护等价 decoder，但重复行为由 parity tests 约束。
