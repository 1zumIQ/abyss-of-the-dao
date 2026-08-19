# ADR：Catalog 生成产物采用 current-only reader

> 状态：Accepted
>
> 日期：2026-08-20
>
> 交付规格：[`../compose/spec/catalog-generated-artifact-current-only.md`](../compose/spec/catalog-generated-artifact-current-only.md)
>
> 修订：[`2026-08-20-catalog-upstream-image-index.md`](./2026-08-20-catalog-upstream-image-index.md)

## Context

版本号解决的是 shape 识别与错配诊断，历史 reader 解决的是新 reader 合法收到旧 bytes 时的
兼容问题。仓库曾把两者等同，因而让 Catalog Dataset、Changelog、Image Manifest 与 Wiki
content-addressed Modal asset 保留了旧 schema 和 migration。

这些产物的 writer、完整 byte set、reference/index closure 与 reader 都从同一 checkout
全量重建并随一个 release 原子切换。新部署没有受支持的路径把上一代生成物交给新 reader；
旧页面保留旧 bundle 与旧 content hash，或在资源不存在时收到 missing response。运行时
migration 不能让旧 deployment 读取新 writer，也不能修复缺失的旧 content-addressed asset。

## Decision

- Catalog Dataset index、Character、Lore、Fortune、Changelog、Unified Search documents 与
  Image Manifest 采用 current-only codec；Wiki Modal Character/Links content-addressed asset
  同样采用 current-only codec。
- 每个 lineage 保留既有当前 `schemaVersion` 和从 `unknown` 进入的严格 Zod 解码。旧版、损坏
  输入和未知未来版本失败关闭；schema 变更通过全量生成，Image Manifest 通过显式同步/重建。
- Unified Search 的 `.legacy.json` 保留。`legacy` 表示当前 substring fallback 的算法角色，
  不是接受历史 schema 的兼容 reader。
- 新增历史 reader 前必须记录旧 bytes 到达新 reader 的具体混合生命周期路径和支持窗口。
- 浏览器 `localStorage` / `sessionStorage`、数据库、Redis/Runtime Cache、Auth/session、用户或
  操作者状态、滚动部署，以及独立发布或签名的公开协议不受此决定影响；它们仍按各自登记的
  兼容集合读取历史版本。

## Consequences

生成物 reader 与其真实发布模型一致，不再携带不可到达的旧领域模型、重复迁移与虚假兼容
承诺。`schemaVersion` 继续在陈旧 checkout、错误资源和未来格式到达边界时提供明确的
fail-closed 诊断。

该决定不提供 rollback 协议。若未来某个产物改为 mutable stable key、分阶段发布或由独立
消费者读取，必须重新分类生命周期，并按真实 rollout 设计 reader-first、双写、新 keyspace
或有明确期限的历史 reader。
