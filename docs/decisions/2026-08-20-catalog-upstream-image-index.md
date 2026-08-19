# ADR：Catalog 直接消费上游 ImageIndex v2

> 状态：Accepted；已实施
>
> 日期：2026-08-20
>
> 交付规格：[`../compose/spec/catalog-upstream-image-index.md`](../compose/spec/catalog-upstream-image-index.md)
>
> 取代：[`2026-07-28-catalog-v53-multi-portrait-data-model.md`](./2026-07-28-catalog-v53-multi-portrait-data-model.md)
>
> Reader 生命周期由 [`2026-08-20-catalog-generated-artifact-current-only.md`](./2026-08-20-catalog-generated-artifact-current-only.md) 修订

## Context

上游已用 `images.json` schema v2 取代固定三组的 `portraits.json`。新格式以实体为单位，
图片拥有开放 `theme`、`tags` 与可选 `comment`，实体类型包含 `character | sect`。继续把
它压回 `default/female/special` 会丢失数据，并让 Catalog 与已采用同一 wire shape 的
Workshop 各自维护 decoder。

本次 v53 快照固定自上游 `main` revision
`7e2f578ab1edacb9ac8ead332f8fe4932c3605cc`，构建保持离线，不在普通 build 中读取 GitHub。

## Decision

- `@daoyuan/catalog/images` 唯一拥有上游 ImageIndex v2 的严格 Zod schema 和 TypeScript
  类型；Catalog Data、Workshop 与 Scripts 通过显式 package export 复用它。
- v53 输入固定为完整 `images.json`。边界验证所有 character 与 sect 实体，但当前 Catalog
  只将 character 投影到生成产物；sect 及其图片字段留在源快照和共享类型中，暂不展示。
- Character 使用单一有序 `images` 集合，每项保存 `theme/tags/comment?` 和受管 CDN
  metadata。Wiki 将精确 `female`、`special` 留在现有入口，其余开放主题进入主轮播。
- Image Manifest usage 用 `version + name + absolute index` 表示，不再把开放主题误建模为
  封闭枚举。writer/reader 只使用 v6；旧 manifest 通过显式同步或重建切换，不在运行时迁移。
- Dataset Character writer/reader 只使用 Envelope v5。没有 `portraits` 别名、双写或 v4
  migration；旧版与未知未来版本失败关闭。
- 图片仍由显式 R2 operation 生成不可变主图与 OG；普通 `build:data` 只消费已闭合的
  Manifest，不访问网络、不隐式上传。

## Consequences

Catalog 能无损保留上游当前和未来开放主题元数据，Workshop 不再复制外部格式定义，Wiki
也不会因暂未设计通用主题 UI 而丢图。新增实体类型仍需上游 schema 与本仓库 contract
共同演进；当前只支持上游声明的 `character | sect`。切换 snapshot 时必须先 dry-run、经
授权同步 R2、验证幂等回读，再重建生成产物。
