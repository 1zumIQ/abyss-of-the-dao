# Catalog v53 多立绘数据适配规格

> 状态：Superseded；当前实现见
> [`../decisions/2026-08-20-catalog-upstream-image-index.md`](../decisions/2026-08-20-catalog-upstream-image-index.md)
>
> 日期：2026-07-28
>
> 范围：共享图片规范化内核、`packages/catalog` 与 `packages/catalog-data` 的
> v49-v53 立绘输入、生成数据和图片资产同步
>
> 非范围：Wiki UI、Gallery/Modal 的多图选择与展示
>
> 关联决策：
> [`2026-07-28-catalog-v53-multi-portrait-data-model.md`](../decisions/2026-07-28-catalog-v53-multi-portrait-data-model.md)

## 1. 背景

v49-v52 的角色卡在 `MVU状态栏` 脚本中内嵌 `charPortraits`，构建工具从
JavaScript 声明中提取单个 URL。v53 改为从独立的 `portraits.json` 加载立绘，
且同一个角色和图片类型可以配置多个有序 URL。

当前 v53 输入快照包含三个 record：

| 源字段 | 当前数量 | 已确认语义 |
| --- | ---: | --- |
| `charPortraits` | 179 | 默认立绘 |
| `charPortraitsFemale` | 35 | 性转立绘 |
| `specialPortraits` | 95 | 心动立绘 |

`specialPortraits` 当前全部与 `charPortraits` 中的角色重叠，不是缺图时的兜底。
v53 状态栏仅在角色满足亲密度条件后启用心动立绘。

当前快照中有 75 个 `charPortraits` 值包含多个 URL，共出现 91 个 ASCII
竖线分隔符（`|`，U+007C）。`charPortraitsFemale` 和 `specialPortraits`
当前都是单 URL，但适配不能依赖这个偶然事实。

## 2. 目标

- 以显式、可复现的 v53 `portraits.json` 快照替代构建时远程读取。
- 从 `unknown` 对第三方 JSON 做 Zod 解码和语义归一化。
- 识别默认、性转、心动三种源图片类型。
- 识别单 URL 与竖线分隔的多 URL 值，并保留源顺序。
- 让 `character-overrides.json` 的人工图片覆盖同样使用多图数组。
- 让 Catalog 构建和 R2 图片同步消费同一份规范化结果。
- 保持 v49-v52 的旧内嵌立绘输入可构建。
- 用共享的静态图片规范化内核为角色图片生成单张无损 WebP 和真实 LQIP metadata。
- 把全部版本的角色主图增量构建到 R2
  `daoyuan/characters/images/v1/`，不修改或删除既有对象。
- 在不改 Wiki UI 的前提下，保持当前首图展示行为。

## 3. 非目标

- 不增加 Wiki Gallery、人物详情或 Modal 的轮播、切图按钮或心动图入口。
- 不改变 v53 的发布状态、默认版本或 term-index latest。
- 不在普通数据构建期间读取可变的 GitHub `main` 分支。
- 不修改角色卡内嵌状态栏自身的远程缓存、亲密度门槛或本地自定义立绘逻辑。
- 不删除、覆盖或原地重编码当前
  `daoyuan/characters/images/` 下已上传的 `portrait`、`thumb` 或 `og` 对象。
- 不把 R2 同步或 Production 切换放进普通 build、Vercel deploy 或其它隐式生命周期。

## 4. 术语与规范化模型

- **图片类型**：固定为默认（`default`）、性转（`female`）、心动（`special`）。
- **图片列表**：同一角色、同一图片类型下，按源文件顺序排列的一个或多个 URL。
- **首图**：图片列表的第 0 项；旧的单图字段和当前 Wiki 展示继续使用首图。
- **源快照**：随 v53 输入提交、由 extraction settings 的发现策略选择的
  `data/catalog/versions/v53/portraits.json`。

规范化层不得把竖线拼接字符串继续传入领域模型。分隔、trim、URL 校验和空项处理
必须在第三方输入边界完成，后续构建逻辑只消费有序 URL 列表。

分隔时只识别两个显式字符：

- ASCII 竖线 `|`（U+007C）；
- 全角竖线 `｜`（U+FF5C）。

两种分隔符可以出现在同一个源值中。adapter 按从左到右的顺序切分并 trim 每个
片段，规范化输出不再保留分隔符。逗号、分号、空白和其它相似字符不作为隐式
分隔符。

实现使用 `/[|｜]/u` 正则切分，但不手写 URL parser。每个 trim 后的片段交给
[`validator.js`](https://github.com/validatorjs/validator.js#validators) 的
`isURL`，显式配置 `protocols: ['http', 'https']`、`require_protocol: true`、
`require_valid_protocol: true`、`require_host: true`、
`allow_protocol_relative_urls: false`。Catalog Data 把 `validator` 声明为直接
依赖，不依赖当前 lockfile 中其它工具带入的传递 URL package。

版本化 `portraits.json` 明确拒绝 `data:image/*` 和其它 scheme；角色卡浏览器本地
自定义立绘接受的 data URL 不属于 Catalog 构建输入。该限制只针对 source URL，
不禁止构建产物内由 normalizer 生成的 `blurDataURL`。validator 只负责校验，不对
通过校验的 trim 后 URL 重写、排序 query 或重新序列化。

列表采用原子校验：

- `charPortraits`、`charPortraitsFemale` 与 `specialPortraits` 三个顶层 record
  必须全部存在且为对象，缺少任一 record 令整个快照失败；
- 任一空片段或非法 URL 使整个 `portraits.json` 解码失败；
- 同一角色、同一图片类型内出现 trim 后完全相同的 URL 时解码失败；
- 不静默丢弃坏片段、重新编号或自动去重；
- 不同角色或不同图片类型复用相同 URL 合法，资产层合并它们的 usage。

Catalog 人物 artifact 中三个图片类型都使用有序数组。`female` 和 `special` 不因
当前只有单图而使用标量特例；未来它们出现竖线多图时沿用同一模型。角色没有出现在
某个 record 中时，对应类型为 `[]`，不视为错误。

当前人物 artifact 的规范形状为：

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

interface CharacterPortraits {
  default: PortraitAsset[];
  female: PortraitAsset[];
  special: PortraitAsset[];
}
```

每个数组项把主 WebP 与其 OG locator、宽高绑定在一起，不使用容易错位的平行数组。
`blurDataURL` 由人物构建从 Image Manifest 的同一资产记录投影，并以内联
`data:image/webp;base64,...` 形式发布在人物 artifact JSON 描述数据中。
`PortraitAsset.url` 与 `PortraitAsset.og.url` 都是
`characters/images/v1/` 下的最终 CDN URL。第三方 URL 只作为 Image Manifest 的
source identity，用于下载、增量判断与溯源，不泄漏为公开运行时依赖。

图片同步继续演进现有
`packages/catalog-data/data/catalog/image-assets.json`，不创建第二份 Manifest。
Manifest 继续按唯一 source 资产记录派生结果，并以 usage 关联版本、角色、图片类型
和列表位置；它不重复保存一套按角色分组的类型数组。legacy source adapter 直接把
旧 `source.json` 的普通图和性转图映射为 `default` 与 `female`，Manifest 从一开始
只使用三种当前类型。

每个 usage 只保存当前模型：

```ts
interface ImageAssetUsage {
  version: ConcreteVersionKey;
  name: string;
  portraitType: "default" | "female" | "special";
  index: number;
}
```

`index` 是零基整数，严格对应人物 artifact 同一 `portraitType` 数组的位置。usage
由 `version + name + portraitType + index` 唯一标识；不存在 `male` 或其它历史
字段。

当前 Manifest writer 沿用现有 `variants` 容器，但只输出：

```ts
variants: {
  image: ImageVariantRecord & { blurDataURL: string };
  og: ImageVariantRecord;
}
```

`image` 是唯一主 WebP；当前 writer 不再输出 `variants.portrait` 或
`variants.thumb`。新版 Manifest 不解码或迁移旧字段。

source adapter 允许 URL 直接指向
`https://cdn.daoyuan.mayuworld.com/**`。图片 provider 以内部判别联合把这类 URL
标记为已托管资源，但不读取 Manifest 或调用 R2；同步器继续拥有公网存在性验证、
Manifest 反查、派生转换和上传去重。该能力统一作用于 `portraits.json`、legacy
图片发现和 `$sourceImages`，不新增 authoring 层特例。

### 4.1 人工图片覆盖

`packages/catalog-data/data/catalog/character-overrides.json` 也直接切换到多图格式。
文件中现有的图片 URL 标量全部改为长度为 1 的 URL 数组，parser 不保留字符串兼容
分支；未来 override 可以直接写入多个有序 URL。全部图片覆盖集中到唯一结构：

```ts
type SourceImageOverrides = Partial<Record<
  ConcreteVersionKey,
  Partial<Record<
    "default" | "female" | "special",
    Record<string, string[] | null>
  >>
>>;
```

即 JSON 路径为 `$sourceImages.<version>.<portraitType>.<角色名>`。类型 map 缺失表示
没有该类人工覆盖；数组必须非空、有序，并逐项通过与 `portraits.json` 相同的严格
HTTP(S) URL 校验，不接受竖线字符串、data URL、重复项或旧标量。`null` 保留为显式
删除该角色该类型全部源图。

非空数组直接替换该版本、角色、图片类型的完整发现列表，并保留数组顺序；不追加、
拼接、集合合并或局部删除。这样数组与 `null` 分别只有“整组替换”和“整组删除”
两种语义。

当前 `v52.顾清清.images.v52` 移入 `$sourceImages.v52.default.顾清清`。普通人物
属性 overlay 不再接受 `images` 或 `portraitVariants`，避免第二套图片入口。

## 5. 数据流

```text
extraction-settings.json
          │
          ├─ legacy ──────────> v49-v52 source.json 内嵌声明 ─┐
          │                                                   ├─ source portrait adapter
          └─ portraits-json ─> v53 同目录 portraits.json ────┘
                                      │
                                      ▼
                         规范化的角色多立绘集合
                              ┌───────┴────────┐
                              ▼                ▼
                       Catalog 数据构建     R2 图片同步
                              │                │
                              └───────┬────────┘
                                      ▼
                           版本化 artifact / manifest
                                      │
                                      ▼
                         现有 Wiki 仅继续读取首图
```

源格式分派由 `data/catalog/extraction-settings.json` 显式声明，不能通过“旧提取
失败后再猜 `portraits.json`”实现：

- `$all.imageDiscovery` 的默认策略是 `portraits-json`，固定读取当前版本目录中
  已加入版本管理的 `portraits.json`；
- v49-v52 分别显式覆盖为 `legacy`，继续从 `source.json` 的 `MVU状态栏`
  提取 `charPortraits` 和 `charPortraitsFemale`；
- v53 以及后续采用默认策略的版本不设置版本级覆盖。

版本注册表删除旧 `capabilities.portraitVariants`，也不增加
female/special capability。三种图片类型始终属于统一领域模型，某版本是否有图片
完全由发现后的数组内容决定。

被发现的 `portraits.json` 必须计入生成时间和一致性校验的源文件集合。普通
`build:data` 只读本地快照，不访问网络。

## 6. 共享图片规范化

Workshop 当前在一个 Sharp 处理内从同一份已自动校正方向的像素生成正式 WebP 与
最长边不超过 `10px` 的 WebP LQIP，再把 LQIP bytes 编码为
`blurDataURL` metadata。`blurDataURL` 不是从正式 WebP 的内嵌 metadata 中解析
出来的。该纯图片能力从 Workshop app-local 模块提取到
`@daoyuan/catalog-data/image-normalizer` 显式 server-only export，由 Workshop
和 Catalog Data 共同消费；不新增 workspace package。

共享边界只拥有确定性的图片解码、方向校正、metadata 移除、profile 驱动的 WebP
输出、LQIP 和内容 metadata。Workshop 的上传 purpose、业务错误、超时租约、数据库、
Blob 生命周期与发布协议仍由 Workshop adapter 拥有；Catalog 的源 URL、R2 key、
Manifest、usage 与 OG 派生仍由 Catalog Data 拥有。Catalog 不导入 Workshop app
source。

角色主图的输出固定为一张 `image/webp`：

- 自动应用 EXIF 方向并移除 EXIF/XMP/ICC 等源 metadata；
- 最长边限制为 `4096px`，使用 `lanczos3`、`fit: inside`，禁止放大；
- `lossless: true`；
- `effort: 6`；
- 不再同时生成 `portrait.webp` 与 `thumb.webp`；
- `image-assets.json` 中的规范化 metadata 至少包含输出的 SHA-256、宽高、字节数、
  media type 与真实 `blurDataURL`；
- LQIP 沿用 Workshop 已有的最长边 `10px`、WebP `quality: 70`、`effort: 6`
  和最长 `2,048` 字符约束；
- LQIP 失败时整张图片规范化失败，不产生缺少 blur 的成功记录。

R2 图片对象只发布规范化主图和 OG 的二进制内容及既有必要的内容类型、缓存控制，
不把 `blurDataURL` 写入对象、自定义 metadata 或 HTTP header。`blurDataURL`
只存于 `image-assets.json`，再内联投影进人物 artifact JSON。

转换必须先完成规范无损 WebP 主图，再以该主图 bytes 作为唯一输入生成最长边
`512px` 的 OG JPEG。OG 不得直接从各自的原始图床 bytes 派生；相同规范主图和相同
OG profile 必须产生相同 OG bytes。该顺序进入图片 profile fingerprint，切换时使
旧 Manifest 失效并要求全注册版本同步。Manifest JSON 形状不因此增加版本。

## 7. R2 v1 命名空间与增量重建

R2 bucket 保持 `daoyuan`，新的角色主 WebP 和 OG key 都位于
`characters/images/v1/`，即完整运维目标前缀
`daoyuan/characters/images/v1/`。v49-v52 的 legacy 发现结果与 v53
`portraits.json` 的全部图片都进入同一条新管线。

key 格式固定为：

```text
characters/images/v1/{角色名}.image.{outputHash前10位}.webp
characters/images/v1/{角色名}.og.{outputHash前10位}.jpg
```

Manifest 保存完整 `outputHash`，URL 只使用前 10 个十六进制字符。同一 source
拥有多个 usage 时沿用确定性的代表角色名。若同一 key 的 10 位前缀对应不同完整
hash，同步整批失败；不覆盖对象，也不动态延长 URL。

同步必须保持以下不变量：

- 新对象 key 不与既有 `characters/images/*.{portrait,thumb,og}.*` key 重叠；
- 图片同步本身不调用 R2 delete、不覆盖既有 key，也不修改旧对象的 metadata 或
  Cache-Control；独立的显式 `sync:image:clean --apply` 运维命令只删除所选目录
  当前层级中未被 Image Manifest 引用的对象；
- 首次 v1 构建从每个 source 重新生成主 WebP 与 OG，不复制、改名或复用旧 R2
  对象；
- 新 key 是不可变内容身份；源内容或规范化 profile 改变时写入新 key；
- 同一规范主图在当前 profile 下只能关联一个 OG；发现同一主图关联不同 OG 时失败
  关闭，不能按 source 顺序任意选择；
- 同步只在源内容、规范化 profile 或缺失对象发生变化时处理，未变化项直接复用
  Manifest metadata；
- 普通同步在 source URL、当前 profile fingerprint 与完整 Manifest 输出同时命中时，
  不重新下载外部 source，也不转换或上传；自有 CDN source 在走该快路径前仍须以
  `HEAD` 验证 source、主图与 OG 的不同公网 URL；
- 显式 `--verify-content` 模式重新下载 source 并比较 `sourceHash`；自有 CDN
  source 还下载主图与 OG 并核对各自完整 `outputHash`。内容相同仍跳过转换与上传，
  不增加 ETag、Last-Modified 或其它远程缓存协议；
- 自有 CDN source 与当前 profile 的 `variants.image.url` 精确匹配且整套资产可读
  时，直接复用主图 metadata、LQIP 与唯一 OG；无法反查的自有 CDN URL 走正常转换
  与内容寻址去重；
- 自有 CDN 输入 source 不存在时失败；输入存在但派生 OG 缺失时降级到正常转换，
  复用相同主图并按需上传新的规范 OG。超时、5xx 与跨 origin 跳转不按 404 处理；
- `--force` 跳过 Manifest 级整套复用并重新转换，但目标对象仍以完整哈希去重，
  不重复上传或覆盖一致的不可变对象；
- 同一规范化内容被多个版本、角色或图片类型引用时，Manifest 合并 usage，不重复
  处理；
- usage 至少由版本、角色、图片类型与列表位置唯一确定；
- 一批同步只有在全部 source 成功后才写入当前 Manifest。中途失败可以留下不可变、
  尚未引用的新对象，但同步前的当前 Manifest 和生产引用保持不变；
- 重跑在上传计算出的 v1 key 前先检查远端对象。若对象已存在，则下载其内容并以完整
  SHA-256 与本次输出核对：一致时直接复用，不一致时整批失败，绝不覆盖。这使中断批次
  留下的未引用对象可以安全续跑；
- Production artifact 的 URL 切换发生在新命名空间完整同步和闭包验证之后，且仍需
  独立的显式发布授权。

现有 `packages/catalog-data/data/catalog/image-assets.json` 是唯一 Image Manifest；
当前文件包含 224 个旧格式 source，每个都保存一组 `portrait + thumb + og`。本次
直接由 v49-v52 `source.json` 和 v53 `portraits.json` 重建该文件为新 schema，不把
旧 Manifest 当作迁移输入。新 writer 只表达单张主 WebP、`blurDataURL` 等规范化
metadata、OG 与完整多图 usage。人物 artifact 从该 Manifest 投影主图与 OG 的
locator、宽高及 `blurDataURL`。

新 reader 只接受当前 schema；旧 Manifest 和旧 Dataset artifact 不属于受支持输入。
所有已注册版本都由 `build:data` 在同一次代码版本下重建。旧 R2 对象默认保留，
但不进入新 Manifest，也不增加 legacy object inventory 或双写字段。需要回收时
使用独立的 `sync:image:clean`：默认只读取 `characters/images/v1/` 当前层级并
输出 dry-run，只有 `--apply` 才执行删除并重新列举验真。`--directory` 可选择
`characters/images` 或其后代目录，但始终不递归；例如选择
`characters/images` 时不会进入 `v1/`。清理只能在由当前 Manifest 生成的 Catalog
artifacts 已部署后 apply。

`build:data` 对发现到的每个 source usage 做完整闭包校验：必须在当前 Manifest 中
找到相同 source URL 和精确 usage，并同时具有完整的 `variants.image`、
`variants.image.blurDataURL` 与 `variants.og`。任一缺失、字段不一致或 profile
不匹配都使构建失败；不得回退第三方 source URL 或生成部分人物 artifact。

## 8. 兼容边界

- v49-v51 继续只有默认立绘。
- v52 继续支持默认与性转立绘。
- v53 增加心动类型，并允许每种类型包含多个 URL。
- v53 的全部合法 URL 都进入 Catalog artifact，并在现有 Image Manifest 中拥有对应
  source 资产和 usage，不允许仅保留首图。
- 当前人物 artifact 同时持久化新的 `portraits` 数组与现有首图兼容字段：
  `image`、`imageSize`、`imageOg`、`imageOgSize` 从 `portraits.default[0]`
  投影，`portraitVariants.female` 从 `portraits.female[0]` 投影。
- 当前 writer 不再写入 `imageThumb` 或 `imageThumbSize`，也不让它们伪装成主图；
  Wiki 保持现有代码并通过既有 fallback 使用 `image`。
- writer 和 decoder 必须保证兼容字段与规范数组首项一致，不能形成两个可独立修改的
  图片来源。
- Dataset 与 Image Manifest writer、reader 只处理本次定义的当前 schema；所有
  版本 artifact 随 `build:data` 重建，旧 schema 与未知未来 schema 均失败关闭。

## 9. 错误处理

以下情况必须在构建边界给出带版本、文件和字段路径的错误，不静默回退：

- discovery 选择 `portraits-json` 但同版本目录文件不存在或未加入版本管理；
- 根对象或三个已知 record 的结构无效；
- 三个已知 record 中任一个缺失；
- 已知图片类型中的值不是字符串；
- 分隔后没有任何合法图片值；
- 图片片段不是绝对 HTTP(S) URL，或使用 `data:image/*` 等其它 scheme；
- 同一规范化 usage 无法唯一定位其图片类型和列表位置。

未知根字段由 Zod object 默认剥离。空片段、非法 URL 或同一列表内的重复 URL
均按严格原子规则使整个输入失败；不同角色或不同类型复用 URL 合法。

## 10. 验收边界

定稿后至少验证以下可观察行为：

- v49-v52 保持原有角色与首图选择语义，同时得到新 v1 主 WebP 与 blur metadata。
- v53 的三个图片类型和每个有序 URL 都能进入统一数据流水线。
- 每个发布的 `PortraitAsset.blurDataURL` 与 `image-assets.json` 中对应资产一致，
  且 R2 图片对象和响应 header 不携带该值。
- v53 默认首图与角色卡当前 `getPortraitUrl` 的默认选择一致。
- R2 dry-run 能为每个唯一源 URL 建立无冲突 usage，不把同角色同类型的后续图片覆盖。
- 未变化的图片重复同步不会重新规范化或上传。
- 自有 CDN source 默认先验证 source、主图和 OG 可读；`--verify-content` 能进一步
  核对三者完整哈希，不能把 5xx、超时或跨 origin 跳转当作资源缺失。
- 同一主图由不同原始编码进入同步时只产生同一个 OG；规范 CDN 主图再次同步不会
  因原始编码路径不同创建第二个 OG。
- Manifest 缺少任一发现到的 usage、主图、blur 或 OG 时，`build:data` 失败且不把
  第三方 URL 写入人物 artifact。
- Catalog 版本校验能拒绝 discovery 配置错误及缺失、越界或未跟踪的
  `portraits.json`。
- 图片同步不删除、覆盖或修改任何旧 R2 key；独立清理命令只处理所选目录的直接子
  对象，并保留当前 Image Manifest 引用的 key。旧 Manifest 不作为输入 fixture 或
  兼容合同。
- Wiki UI 文件不在本次变更中修改。

## 11. 待决策

已确认：

- 多图完整进入公开 Catalog artifact 与 R2 manifest；现有单图字段继续投影首图。
- 同时接受 ASCII `|` 与全角 `｜`，并统一归一化为有序数组。
- 版本化 `portraits.json` 只允许绝对 HTTP(S) URL，拒绝 `data:image/*`。
- `/[|｜]/u` 只负责切分；URL 使用 `validator.js` `isURL` 校验，不手写 parser。
- 列表严格原子解析：空片段、非法 URL 或同列表重复 URL 令整份输入失败；跨角色、
  跨类型复用 URL 合法。
- 图片类型固定为 `default | female | special`，Catalog 人物 artifact 中每种类型
  始终使用 `PortraitAsset[]`，每项包含主图和 OG 的 URL 与宽高，以及内联
  `blurDataURL`。legacy source adapter 直接输出三种当前类型。
- 继续原位演进现有 `image-assets.json`；不增加第二份 Manifest。它按 source 保存
  派生资产，并通过带列表位置的 usage 关联人物 artifact。
- Manifest usage 固定为 `version + name + portraitType + index`，其中 `index`
  为人物数组的零基位置；不包含历史字段或迁移分支。
- 当前 Manifest writer 沿用 `variants` 容器并只输出 `variants.image` 与
  `variants.og`；`blurDataURL` 属于 `variants.image`。`portrait` 和 `thumb`
  不属于新 schema。
- 角色主 WebP 沿用 Workshop 的自动方向校正、metadata 移除、最长边
  `4096px` 与禁止放大规则，并使用无损编码。
- OG 只从规范无损 WebP 主图生成，并与主图一起位于
  `characters/images/v1/`；相同主图在同一 profile 下只能对应一个 OG。
- 角色加载只使用单张 lossless WebP；`image-assets.json` 保存生成的真实
  `blurDataURL`，构建时将其内联投影进人物 artifact JSON。R2 对象和 HTTP header
  不发布 blur，也不再生成并行的 `portrait` / `thumb`。
- v49-v52 从各自 `source.json` 直接重建到新 v1 命名空间，旧 R2 对象不删除、
  不覆盖、不修改。
- 新代码不迁移旧 Manifest 或旧 Dataset artifact；所有版本都用当前代码和各自
  version source 重新构建。
- 同步继续采用 Manifest 驱动的增量处理。
- 默认增量同步信任外部 source URL、profile fingerprint 与 Manifest 完整性并跳过
  下载；自有 CDN source 必须先以 `HEAD` 验证其完整引用闭包。`--verify-content`
  重新下载并比较 source 与 variants 的完整哈希，不增加其它缓存机制。
- Daoyuan CDN provider 只标记精确
  `https://cdn.daoyuan.mayuworld.com/**` 已托管资源并提供读取端口；Manifest
  反查、缺失降级、转换和 R2 上传仍属于同步器。
- 新 OG profile 通过一次 `sync:images:r2 --all` 全量迁移全部注册版本；迁移不删除
  旧 OG，回收只能在新引用部署并验证后通过独立清理 dry-run 与单独授权执行。
- 图片发现策略归属 `extraction-settings.json`；v49-v52 使用 `legacy`，v53
  及后续默认使用同目录、已版本管理的 `portraits.json`。
- 人物 artifact 同时持久化规范 `portraits` 数组和首图兼容字段；默认首图投影到
  `image*`，female 首图投影到 `portraitVariants.female`。当前 writer 不再输出
  `imageThumb*`，Wiki 沿用现有主图 fallback。
- `PortraitAsset.url` 和 `PortraitAsset.og.url` 都保存 v1 命名空间的最终 CDN
  URL；第三方 source URL 仅由 `image-assets.json` 保存。
- 主图与 OG key 分别为
  `{角色名}.image.{outputHash前10位}.webp` 和
  `{角色名}.og.{outputHash前10位}.jpg`；Manifest 保留完整 hash，10 位碰撞时
  失败关闭。
- 版本化 `portraits.json` 必须显式包含三个顶层 record；角色未出现在某个 record
  中时对应人物 artifact 数组为 `[]`。
- `build:data` 要求每个发现到的 source usage 在当前 Manifest 中具有完整且匹配的
  `variants.image`、`blurDataURL` 和 `variants.og`，否则失败，不回退第三方 URL。
- 共享 Sharp 内核复用现有 `@daoyuan/catalog-data/image-normalizer` server-only
  export，不新增 package；Workshop 与 Catalog Data 各自保留业务 adapter。
- `character-overrides.json` 的图片覆盖值直接改用 URL 数组，现有单 URL 均重写为
  长度为 1 的数组，不接受旧字符串格式。
- 人工图片覆盖只存在于
  `$sourceImages.<version>.<default|female|special>.<角色名>`；值为非空 URL 数组
  或删除语义 `null`。`顾清清` 的图片覆盖移入该结构，人物属性 overlay 不再包含
  图片字段。
- 人工非空数组整组替换对应源列表，`null` 整组删除；不提供追加或局部编辑语义。
- 版本注册表删除 `capabilities.portraitVariants`，不新增图片类型 capability；
  实际发现的数据决定各类型数组是否为空。

待确认：无。
