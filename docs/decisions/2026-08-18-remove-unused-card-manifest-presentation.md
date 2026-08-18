# ADR：删除无人消费的 CardManifest Presentation 投影

> 状态：Implemented
>
> 日期：2026-08-18
>
> 实施事实：已删除 Presentation codec、loader、builder、生成分支和 v49–v53 产物；原三份测试已收敛为 Manifest envelope、published loader/cache 与 source binding 边界测试。
>
> 依据：[项目结构](../architecture/project-structure.md)、[Schema 演进](../architecture/schema-evolution.md)、[Workshop 本地配置预览](../architecture/workshop-local-configuration-preview.md)

## Context

实施前，`packages/catalog-data` 为每个支持的酒馆核心版本生成两套并行产物：

1. `published-manifests/v*.ts` 保存 Workshop、Registry 与本地预览实际消费的 `CardManifest`；
2. `published-presentations/v*.ts` 保存由同一源数据再次投影出的 `safePreview`、`managementPath` 与条目展示字段。

Presentation 链不是一个小型类型别名。它拥有独立的 Zod/Envelope codec、builder、loader、生成器分支、身份闭包检查、测试和五份生成文件：

- `presentation.ts`、`presentation-loader.ts`、`build/presentation-builder.ts`；
- 三组专属测试；
- `published-presentations/v49.ts` 至 `v53.ts`。

上述专属文件当时合计 19,127 行，其中五份生成投影约 1.8 MiB。这个数字还未包含 `published.ts`、生成入口与 export 中的胶水代码。

聚焦搜索 `loadPublishedCardManifestPresentationSnapshot`、`buildCardManifestPresentationFromSource`、`cardManifestPresentationCodec` 和 `published-presentations` 后，没有发现 `apps/*`、`tooling/*`、`e2e/*` 或其它 package 的生产消费者。唯一的 loader 调用来自生成器自身的 freshness 测试；Presentation builder、codec 与 loader 也只互相消费。

相反，真实管理界面 [card-manifest-catalog.tsx](../../apps/workshop/src/modules/administration/ui/card-manifest-catalog.tsx) 明确只展示组件身份、依赖、默认开关与校验值，不展示正文内容，并直接消费普通 `CardManifest`。本地预览、Registry、角色池和 Catalog 完整性检查同样都消费普通 Manifest 或其既有索引。

因此实施前的结构不是两种仍在使用的读模型，而是一条活跃的 Manifest lineage 与一条被生成、校验、提交、却没有产品读取者的 Presentation lineage。

## Decision drivers

- 删除必须基于真实生产消费者，而不是基于文件体积或生成代码看起来重复；
- 不改变 CardManifest、Catalog 源数据、Registry、角色池或本地预览契约；
- 不把 Presentation 改名或搬家后继续保留同等维护表面积；
- 生成 freshness 检查只应保护仍有消费者的产物；
- `packages/catalog-data` 是内部 workspace package，不应为假设中的仓库外消费者保留未声明兼容层。

## Decision

若接受本 ADR，删除 CardManifest Presentation lineage，而不是为它寻找新的用途：

1. 删除 `presentation.ts`、`presentation-loader.ts` 与 `build/presentation-builder.ts`；
2. 删除 `published-presentations/v49.ts` 至 `v53.ts`；
3. 从 `published.ts` 删除 Presentation source map、loader 和 `loadPublishedCardManifestPresentationSnapshot`；
4. 从 `generate-published-manifests.ts` 删除 Presentation 的生成、渲染与 freshness 分支；
5. 清理 package exports、barrel exports 与只为该 lineage 存在的类型；
6. 将三份专属 test file / `describe` 重命名或迁移为仍存活的 Manifest 生成、identity 与 freshness 覆盖，删除只断言 Presentation 实现的 case，但不删除 test file 或 `describe`；
7. 保留普通 `published-manifests` 的生成、解码、identity/hash 校验和 freshness 验证。

本提案不把 `safePreview` 或 `managementPath` 回填进普通 Manifest。若未来出现经过产品设计确认的 UI 消费者，应从该消费者的最小读模型重新设计，而不是恢复一个全版本、全条目的预生成投影。

## Contract boundary

必须保持不变：

- 所有已发布 `CardManifest` 的内容、canonical identity 与 loader API；
- CardManifest 源计划、Catalog integrity、角色池和精确名称索引；
- Workshop 管理界面、本地预览、Registry 与 Scripts 的现有行为；
- 公开 URL、HTTP、Redis、数据库、R2、Widget 和 CDN 契约。

可以删除：

- 只由 Presentation 链内部消费的 Envelope；
- 对 Presentation 与 Manifest 做二次闭包核对的 loader；
- 没有运行时读取者的生成模块，以及只断言这些模块的测试 case。

## Implementation and verification

实施应采用一个原子本地变更：先删除 generator 分支和导出，再删除生成文件与实现，避免 freshness 命令在中间状态重建已删除文件。

仓库测试规则禁止直接删除 test file 或 `describe`。因此实现必须把三份 Presentation test file / `describe` 重命名或迁移到存活边界，并保持测试名准确；不能留下空壳或把同一 Manifest 行为重复测试三次。如果逐项检查后确认其中某个文件完全没有可迁移的存活行为，则完整删除该文件需要用户对这条测试规则的显式例外授权；未取得授权时不得为了完成本 ADR 擅自删除。

最小验证包括：

1. 聚焦 `rg` 证明 Presentation 标识符、目录和 exports 已无引用；
2. 复核迁移后的 test file / `describe` 只覆盖存活的 Manifest contract，没有空壳或重复断言；
3. 运行 `packages/catalog-data` 的类型检查、单元测试和 published Manifest freshness 检查；
4. 运行受影响的 Workshop Catalog/本地预览窄测试；
5. 如果 package export map 改动影响 workspace 边界，再运行根级依赖检查与 `pnpm check`。

不需要为删除的无人消费 API 增加 deprecated wrapper、空实现或历史 reader。

## Consequences

正面影响：

- 直接删除约 19,000 行专属代码和生成数据；
- 每次 Catalog 更新不再生成、评审和提交第二套大体积模块；
- 消除一个没有产品所有者的 versioned Envelope 和 identity 闭包；
- CardManifest 的实际消费图更直接。

让渡：

- 仓库不再预先保存每个 builtin entry 的安全预览和管理路径投影；
- 若未来真的需要这些字段，届时必须由明确消费者重新建立最小契约。

## Rejected alternatives

### 保留生成文件，只删除 loader 导出

拒绝。这样仍需生成、校验和评审绝大多数表面积，只把死链藏得更深。

### 把 Presentation 合并进普通 CardManifest

拒绝。真实消费者不需要这些字段，合并会扩大活跃契约和 bundle，而不是简化。

### 为可能的未来管理 UI 保留兼容层

拒绝。当前没有该消费者或发布承诺；仓库内部未使用 API 不应获得推测性兼容政策。
