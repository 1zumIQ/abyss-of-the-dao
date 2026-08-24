# ADR：由共享 Registry authority 单点拥有 lossless canonical Zod wrapper

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[schema-evolution.md](../architecture/schema-evolution.md)、
> [project-structure.md](../architecture/project-structure.md)
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

Workshop Registry
[snapshot-codec.ts](../../apps/workshop/src/modules/registry/domain/snapshot-codec.ts) 与
[workshop-registry-authority.ts](../../packages/catalog/src/embed/protocol/workshop-registry-authority.ts)
各自实现了一份 lossless canonical Zod wrapper。两份实现执行相同的安全步骤：

1. 从 unknown 要求严格 canonical JSON data model，拒绝 accessor、exotic prototype、
   symbol 与非 JSON 值；
2. 执行领域 Zod schema，并把全部 issue/path 转发到外层 parse；
3. 重新 canonicalize 解析结果，与原始 canonical JSON 比较，拒绝 Zod strip 成员后继续
   参与签名或 hash；
4. 可选检查 canonical UTF-8 byte 上限。

Catalog authority 用它保护 signed descriptor 与 protected message；Workshop 用它保护
Registry Index v1/v2/v3 和 ReleaseDocument。两者服务同一 Registry cryptographic wire
不变量，错误语义也一致。继续维护两份会让成员无损检查、byte cap 或 issue path 漂移。

@daoyuan/schema/canonical-json 只拥有 RFC 8785/I-JSON 表示层不变量，不应承接 Registry
业务错误语义或领域 schema。

## Decision

1. 由 @daoyuan/catalog/embed/protocol/workshop-registry-authority 导出一个 Registry-specific
   lossless canonical schema helper。
2. Catalog descriptor/protected message 与 Workshop Index/ReleaseDocument 共用该 helper；
   删除 Workshop 的 addZodIssues 和重复 wrapper。
3. helper 只组合 strict JSON preflight、领域 Zod parse、canonical member-loss comparison
   与可选 UTF-8 byte cap，不拥有完整 Index、ReleaseDocument 或历史 migration。
4. TextEncoder 或等价 UTF-8 byte counter 在 owner 内复用，不在每次 parse 重建无状态基础设施。
5. 实施不改变任何 wire bytes、schemaVersion、签名输入、hash、错误分类或 Reader 兼容范围。

### Rejected alternatives

- **下放到 @daoyuan/schema**：会让表示层 package 拥有 Registry-specific 语义，扩大公共 API。
- **把完整 Index/ReleaseDocument 搬进 Catalog authority**：它们仍是 Workshop-owned 领域契约，
  共享 primitive 不等于合并 schema 生命周期。
- **删除 canonical member-loss comparison**：Zod 默认 strip 未知字段，签名/哈希边界会静默
  忽略原始成员，属于安全回归。
- **借共享 helper 删除 Index v1/v2 reader**：历史 reader 是否可退役取决于远端字节生命周期，
  与 wrapper 去重无关。

## What we give up

- Workshop 不再拥有独立定制该 wrapper 的自由；Registry cryptographic wire 的无损语义由共享
  authority 统一改变。
- helper 成为 Catalog package 的显式公共入口，但只供已有多 delivery-unit Registry 协议消费。

## Acceptance criteria

- 全仓只剩一份 lossless canonical Zod wrapper 实现。
- descriptor、protected message、Index v1/v2/v3 与 ReleaseDocument 全部使用同一 helper。
- strict JSON、Zod issue path、canonical equality、UTF-8 byte cap 与现有错误分类保持。
- encoded canonical bytes、签名/验签、hash、旧版迁移与未知未来版本失败关闭完全不变。
- Catalog、Workshop、Scripts 相关 protocol tests、typecheck、lint 与 module boundaries 通过。

## Risks

- issue forwarding 或 path 拼接的细微变化会降低诊断质量；需使用当前真实 invalid fixtures 比较。
- helper 的 export 位置若形成 Catalog root barrel 依赖，会扩大浏览器/Worker graph；必须使用
  现有显式 Registry authority 子路径。
