# ADR：Catalog build 只保留 SourceImageMap 作为图片中间事实

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[catalog-upstream-image-index.md](../compose/spec/catalog-upstream-image-index.md)、
> [schema-evolution.md](../architecture/schema-evolution.md)
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

已交付的 Catalog image lineage 把 SourceImageMap 定义为开放 theme、tags、comment 的当前
源模型，并让 v49-v52 legacy portrait 输入先适配到该模型。当前 build 与显式 R2 tooling
仍保留一条反向桥：

1. [build-data.ts](../../packages/catalog-data/src/build/build-data.ts) 的
   discoverSourceImages 产生 canonical SourceImageMap；
2. [portrait-sources.ts](../../packages/catalog-data/src/images/portrait-sources.ts) 的
   projectSourceImagesToPortraits 把它压回 default/female/special 三桶；
3. [data-cleaner.ts](../../packages/catalog-data/src/build/data-cleaner.ts) 的 legacy
   buildCharacterData 用 portrait buckets 临时填充 image、portraitVariants 与一次
   image stats；
4. applyImageAssetManifest 再从原始 SourceImageMap 构造最终 CharacterRecord.images，并
   丢弃 cleaner 的临时图片字段、重算 stats。

[sync-r2-images.ts](../../packages/catalog-data/src/images/sync-r2-images.ts) 也做同样的
images → portraits → images 往返。这个中间 portrait
representation 不能完整表示开放 theme、tags/comment，且没有 runtime、Wiki 或 Workshop
消费者；它只为复用旧人物 cleaner 而存在。

v49-v52 的 legacy portrait decoder 与 portrait → SourceImage adapter 则仍有真实输入责任：
旧 Catalog 源版本需要从当前 checkout 重建，不能把 ingress adapter 与反向桥一起删除。

## Decision

1. data-cleaner 只负责人物文本、canonical name、aliases、境界等 image-agnostic identity，
   返回不包含最终 images 的人物记录。
2. SourceImageMap 是输入适配后的唯一图片中间事实；image alias resolution、主图选择、
   managed asset projection 与最终 stats 统一由 image pipeline 完成。
3. build-data 与 sync-r2-images 复用同一 image-agnostic character extraction，不再调用
   projectSourceImagesToPortraits。
4. 删除 current images → legacy portraits 反向桥、cleaner 临时 image/portrait 字段与重复
   stats，以及只由测试消费的旧 portrait 后处理 helper。
5. 保留 v49-v52 decodeLegacySourcePortraits 与 sourcePortraitsToImages。default、female、
   special 仍可作为真实 legacy/manual input theme，但不再构成 build 内的第二套模型。
6. 普通 build 继续完全离线；显式 R2 operation 继续与普通 build 分离。本 ADR 不授权 R2 写入。

### Rejected alternatives

- **删除全部 portrait 代码**：旧 Catalog 输入仍需从历史源形状适配，无法完整重建。
- **让 data-cleaner 同时接受 SourceImageMap 和 SourcePortraits**：形成双 API 与两条行为路径，
  没有净简化。
- **把 R2 sync 合入普通 build**：会破坏 offline/deterministic build 和外部写授权边界。
- **保留反向桥但忽略未知 theme**：把开放模型再次压成固定三桶，继续制造字段丢失和重复 stats。

## What we give up

- data-cleaner 不再单独产出临时 image/portrait 统计；所有图片统计以最终有序 images 事实为准。
- tests 不能直接调用旧 portrait 后处理族作为便利 API；有价值行为迁到 legacy ingress 或最终
  image pipeline 的存活边界。

## Acceptance criteria

- 生产代码不存在 SourceImageMap → SourcePortraits 反向投影；legacy portrait → images
  ingress 继续存在。
- buildCharacterData 或其替代入口不再接受 portrait buckets，不写临时 image、
  portraitVariants 或 image stats。
- build-data 与 sync-r2-images 只在 image pipeline 中解析 aliases 和计算最终 stats。
- v49-v52 legacy rebuild、v53 开放 theme/tags/comment、canonical/alias 歧义、own-property
  名称、主图选择和 female/special 统计行为保持正确。
- 临时 output root 上完整 build:data 确定性与 generated closure freshness 通过。
- R2 验证只运行 dry-run/read-only；任何实际 R2/manifest 写入另行取得授权。
- 不删除 test file/describe；只删除保护退役中间模型的断言，并把存活行为迁到真实 owner。

## Risks

- 人物 canonical/alias 必须先于 image alias resolution 建立；顺序变化可能导致图片归属漂移。
- open theme 不再经过 default fallback 后，主图选择必须显式保持当前优先级。
- build 与 R2 tooling 若各自实现一份 identity extraction，会产生新分叉；二者应复用现有
  Catalog Data 内部 owner，而不是新增跨 package API。
