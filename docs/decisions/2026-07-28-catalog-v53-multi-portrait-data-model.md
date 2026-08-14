# ADR：为 Catalog v53 建立有序多立绘数据模型

> 状态：Accepted；已实施（2026-07-30 起，见 [`2026-07-30-catalog-managed-cdn-image-reuse.md`](./2026-07-30-catalog-managed-cdn-image-reuse.md) 的实施记录）
>
> 日期：2026-07-28
>
> 规格：
> [`../architecture/catalog-v53-multi-portrait-spec.md`](../architecture/catalog-v53-multi-portrait-spec.md)

## Context

Catalog 当前把角色默认立绘表示为 `CharacterRecord.image`，把性转立绘表示为
`CharacterRecord.portraitVariants.female`。Image Manifest usage 也只用
`version + character name + male/female` 标识一个源图。

v53 同时改变了两个假设：

1. 立绘从角色卡脚本中的 JavaScript 声明迁移到第三方 `portraits.json`；
2. 同一角色、同一图片类型可以用 `|` 配置多个有序 URL，并新增
   `specialPortraits` 心动立绘类型。

只把拼接字符串的第一段塞回现有字段，可以让构建暂时通过，但会丢失用户明确要求
适配的多图和新增类型，也无法让 R2 同步工具完整管理这些图片。

## Decision drivers

- 所有源图片都应有明确语义和稳定顺序。
- 数据构建与 R2 同步不能各自实现一套分隔和类型规则。
- v49-v52 与当前 Wiki 首图行为保持兼容。
- 第三方 JSON 必须在边界解码，不能把未验证字符串扩散到领域层。
- 当前不实现 Wiki 多图 UI，但数据设计不能迫使后续再次解析原始源文件。
- 新图片管线必须增量、不可变，并保留现有 R2 对象和生产引用。
- Workshop 与 Catalog Data 复用纯图片规范化内核，不能跨 app 导入源码。
- 不为尚未出现的任意图片标签设计开放插件系统。

## Options

### A. 只保留每类第一张图

输入层识别三个 record 和分隔符，但立即丢弃第 1 项之后的 URL；心动图只保留单张。

优点是改动最小，不需要演进公开 Dataset 和 Image Manifest。缺点是并未完成多图
适配，后续 UI 或同步仍要重做输入链路，而且被丢弃的图片不受 R2 管理。

### B. 规范化为有序图片集合，同时保留首图兼容投影

输入层把每个角色的三个已知类型都归一化为有序 URL 列表。Catalog artifact 和
Image Manifest 为每张图保留类型与位置；现有单图字段继续投影列表首项，当前 Wiki
无需修改。

这会要求显式演进 Dataset 与 Image Manifest schema，但只扩展现有三种业务语义，
并为将来 UI 留下完整数据。

### C. 原样保存源 record 和竖线字符串

构建产物保留 `charPortraits`、`charPortraitsFemale`、`specialPortraits` 及其字符串，
由每个消费者自行解释。

该方案把第三方格式泄漏到公开领域模型，重复分隔、校验与回退逻辑，且无法形成稳定
usage 身份，因此不采用。

## Decision

选择 **B**：

- 建立一个共享的 source portrait adapter，输出三种已知类型的有序 URL 列表；
- 公开数据为三种图片类型保存有序数组，Image Manifest usage 为每张图保留图片
  类型与列表位置；
- artifact 同时持久化规范数组与首图兼容字段：现有 `image` 与 female 单图字段
  继续指向相应列表首项；
- 当前 writer 不再输出 `imageThumb*`，Wiki 使用既有主图 fallback；
- 本次不让 Wiki 消费新增集合字段。

不得为了避免 schema 演进而只保留首图。兼容字段是规范数组首项的确定性投影，
writer 与 decoder 必须拒绝两者不一致的内容，不能产生两个图片事实来源。

图片类型固定为 `default | female | special`。Catalog 人物 artifact 中三种类型都
保存有序数组，不为当前单图的 `female` 或 `special` 增加标量特例；未来任何类型的
多图都使用同一结构。

数组项采用最小 `PortraitAsset`：

```ts
interface PortraitAsset {
  url: string;
  width: number;
  height: number;
  blurDataURL: string;
  og: {
    url: string;
    width: number;
    height: number;
  };
}
```

共享规范化内核生成 WebP LQIP 并把其 bytes 编码为 base64；现有 Image Manifest
将 `blurDataURL` 作为派生资产 metadata 保存，以支持增量处理。人物构建再从
Manifest 将它投影到对应 `PortraitAsset`，以内联
`data:image/webp;base64,...` 形式发布在 JSON 描述数据中。

`PortraitAsset.url` 与 `PortraitAsset.og.url` 都保存
`characters/images/v1/` 下的最终 CDN URL。第三方 URL 只保留为 Image Manifest
source identity，不成为公开 artifact 的运行时依赖。

版本化 `portraits.json` 必须显式包含 `charPortraits`、
`charPortraitsFemale` 与 `specialPortraits` 三个顶层 record；缺少任一 record
均失败关闭。角色没有出现在某个 record 中时，其对应规范数组为 `[]`。

图片同步原位演进现有
`packages/catalog-data/data/catalog/image-assets.json`，不新增平行 Manifest。
Manifest 继续按唯一 source 保存派生资产，并用 usage 关联版本、角色、图片类型与
列表位置，不复制人物 artifact 的类型数组。legacy source adapter 直接把旧
`source.json` 映射为三种当前类型，Manifest 不接收历史 `male/female` usage schema。

usage 直接使用当前结构
`{ version, name, portraitType, index }`；`portraitType` 为
`default | female | special`，`index` 为人物同类型数组的零基位置。四个字段共同
构成 usage 身份，不存在历史字段或迁移分支。

当前 Manifest writer 沿用现有 `variants` 容器，只输出
`variants.image` 与 `variants.og`。`variants.image` 保存主 WebP locator、内容
metadata 和 `blurDataURL`；`variants.og` 保存 OG locator 与内容 metadata。旧
`variants.portrait` 和 `variants.thumb` 不属于新 schema，也不作为 v1 对象复用。

`character-overrides.json` 的图片覆盖同样直接切换到 URL 数组。现有单 URL 全部
重写为长度为 1 的数组，不增加标量 decoder；未来覆盖可保存多个有序 URL。显式
`null` 删除语义继续保留。图片入口统一为
`$sourceImages.<version>.<default|female|special>.<角色名>`；值只能是非空 URL
数组或 `null`。数组使用与 `portraits.json` 一致的严格 HTTP(S) 校验，不接受竖线
字符串、data URL、重复项或标量。

当前 `v52.顾清清.images.v52` 移入 `$sourceImages.v52.default.顾清清`，人物属性
overlay 不再接受 `images` 或 `portraitVariants`，只保留非图片字段。

非空覆盖数组整组替换对应的源列表并保持顺序；`null` 整组删除。override 不提供
追加、合并或局部删除语法。

### 分隔符

source adapter 同时接受 ASCII `|`（U+007C）与全角 `｜`（U+FF5C），并把两者
归一化为同一种有序列表语义。只允许这两个显式分隔符，不猜测逗号、分号或空白。

### URL scheme

版本化 `portraits.json` 只接受绝对 `http:` 与 `https:` URL，明确拒绝
`data:image/*` 和其它 scheme。角色卡浏览器本地自定义输入不扩张 Catalog 构建边界。

正则 `/[|｜]/u` 只负责切分源字符串，URL 校验使用直接依赖的
[`validator.js`](https://github.com/validatorjs/validator.js#validators)
`isURL`，不手写 URL parser，也不使用会改变 source identity 的 URL normalizer。
validator 显式要求协议、host 和合法的 HTTP(S) protocol，拒绝 protocol-relative
URL；通过校验的 trim 后字符串保持原样。

列表采用严格原子语义：任一空片段、非法 URL 或同一角色同一类型内的重复 URL
都拒绝整份 `portraits.json`，不静默过滤或重新编号。跨角色、跨图片类型的相同 URL
是合法共享 source，由 Manifest 合并 usage。

### 图片发现策略

图片发现归属 `extraction-settings.json`：

- 全局默认策略读取当前版本目录中已加入版本管理的固定文件 `portraits.json`；
- v49-v52 显式使用 `legacy`，从角色卡 `source.json` 内嵌脚本发现图片；
- v53 与后续版本不设置覆盖即采用默认策略。

版本注册表删除旧 `capabilities.portraitVariants`，不扩展为三类型 capability。
图片类型始终属于统一模型，各版本的实际 source 数据决定相应数组是否为空。

不在版本注册表重复保存图片源文件名，也不以 legacy 提取失败作为格式探测。

### 图片规范化与 R2 重建

从 Workshop 提取一个 app-agnostic 的 Node/server 图片规范化内核，放入现有
`@daoyuan/catalog-data/image-normalizer` 显式 server-only export，不新增 workspace
package。Workshop 继续拥有上传与发布业务，Catalog Data 继续拥有图片发现、
Manifest、R2 和 OG；两者不跨 app 导入。

Catalog 的加载图片改为单张 `lossless: true, effort: 6` WebP，并在 Image Manifest
中保存按 Workshop 相同规则生成的真实 WebP `blurDataURL`，不再生成并行的
`portrait` 与 `thumb`。人物 artifact 投影主图与 OG 的 URL、宽高及内联
`blurDataURL`。主图同时沿用 Workshop 的自动方向校正、metadata 移除、最长边
`4096px`、`fit: inside` 与禁止放大规则。OG 的派生算法保持不变。此项后来由
[`2026-07-30-catalog-managed-cdn-image-reuse.md`](./2026-07-30-catalog-managed-cdn-image-reuse.md)
取代：OG 统一从规范无损 WebP 主图派生。

R2 图片对象不写入 `blurDataURL`，也不通过自定义 metadata 或 HTTP header 发布；
R2 只承载主图与 OG 二进制及既有必要的内容类型和缓存控制。

新主图和 OG 都写入 R2 bucket `daoyuan` 的 `characters/images/v1/` 前缀。
v49-v52 与 v53 全部通过 Manifest 增量处理；历史版本的主图和 OG 都从 source
重新生成，不复制或复用旧对象。图片同步不删除、不覆盖或修改旧
`characters/images/` 对象；对象回收由独立显式的非递归清理命令负责。新批次完整
成功前不切换 Manifest 或生产引用。

key 使用
`characters/images/v1/{角色名}.image.{outputHash前10位}.webp` 与
`characters/images/v1/{角色名}.og.{outputHash前10位}.jpg`。Manifest 保留完整
output hash；若相同 key 的 10 位前缀对应不同完整 hash，整批失败，不覆盖对象或
动态延长 URL。

Manifest 只在整批成功后原子写入。若中断批次已经留下同名 v1 对象，重跑会下载
远端对象并比较完整 SHA-256；内容一致则复用，内容不一致则失败关闭，绝不覆盖。

普通增量同步在 source URL、当前 profile fingerprint 和 Manifest 输出完整时直接
跳过下载、转换与上传。只有显式 `--verify-content` 才重新下载 source 并比较
`sourceHash`；内容相同仍跳过转换与上传。不引入 ETag、Last-Modified 或额外缓存层。

现有旧格式 `image-assets.json` 不作为迁移输入。新 Manifest 直接从每个注册版本的
source 重建，只接受当前 schema。旧 Dataset artifact 同样由 `build:data` 全量重建，
不提供旧 schema decoder。旧 R2 对象默认保持原样，但不进入新 Manifest，也不设计
legacy inventory 或双写。独立的 `sync:image:clean` 以当前 Manifest 为保留集合，
默认对 `characters/images/v1/` 当前层级生成 dry-run；`--apply` 才删除差集并重新
列举验真。自定义 `--directory` 仍只处理目录的直接子对象；apply 必须晚于当前
Manifest 对应 Catalog artifacts 的部署。

`build:data` 要求每个发现到的 source usage 在当前 Manifest 中具有精确 usage、
完整 `variants.image`、`blurDataURL` 与 `variants.og`。缺失、不一致或 profile
不匹配都失败关闭，不回退第三方 source URL。

## Consequences

- Dataset 与现有 `image-assets.json` 直接切换到新 schema，只读写当前格式并重建
  所有注册版本，不创建第二份 Manifest 或历史迁移层；
- R2 usage 需要增加列表位置，避免同角色同类型的多张图相互覆盖；
- 当前 224 组 `portrait + thumb + og` 历史对象默认继续保留，新 writer 改为单主图
  + blur metadata + OG；显式清理父目录当前层级时可按 Manifest 差集回收；
- Dataset 当前 writer 同时输出 `portraits` 和首图兼容投影，但不再输出
  `imageThumb*`；现有 Wiki 自动回退到主图；
- 共享规范化代码进入现有 `@daoyuan/catalog-data` 的显式 server-only export，
  Workshop 与 Catalog 通过各自 adapter 消费；
- v53 构建能够完整保留普通、性转与心动立绘；
- Wiki 继续使用兼容首图，不产生本次 UI 改动；
- 后续多图 UI 可以直接消费规范化 artifact，不再依赖第三方源格式。
