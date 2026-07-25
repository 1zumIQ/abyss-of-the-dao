# Workshop Package 封面规范

> 状态：讨论中
>
> 日期：2026-07-26
>
> 最近更新：2026-07-26
>
> 决策记录：[`../decisions/2026-07-26-workshop-package-cover.md`](../decisions/2026-07-26-workshop-package-cover.md)
>
> 创作器事实源：[`workshop-authoring-editor.md`](./workshop-authoring-editor.md)
>
> 发布格式事实源：[`workshop-dymod-format.md`](./workshop-dymod-format.md)
>
> Registry wire 事实源：[`workshop-registry-wire-v1.md`](./workshop-registry-wire-v1.md)

本文定义 Workshop DLC/MOD PackageRelease 的公开封面、作者上传体验、图片规范化与目录回退行为。讨论期间只记录已经确认的决定；未写入的交互、Schema 与公开页面范围不得视为默认授权。

## 1. 产品行为

- 封面是可选的 PackageRelease 图片资源，规范虚拟路径固定为
  `assets/cover.webp`。
- 公开目录优先展示该显式封面。
- 没有显式封面但仍有图片时，使用当前 PackageRelease 按 `assetId`
  二进制升序排列后的第一张图片作为目录封面和缩略图。该顺序只用于稳定回退，
  不增加作者可编辑的图片排序。
- 当前 PackageRelease 完全没有图片时，目录卡片使用 package 标题生成占位图。
  占位图由 `PackageCard` 根据稳定 `packageId` 选择配色并以内联 SVG 即时生成；
  标题作为图内文案。它不是 package 图片资源，不写入 Blob、Draft、submission、
  `.dymod` manifest、ReleaseDocument 或 Registry Index。

## 2. 作者上传

- 封面只允许作者单独上传、替换或移除，不从草稿现有图片中选择、复制或派生。
- 作者希望同一张原图同时用作角色肖像与封面时，需要分别上传两次。两个上传结果是
  两份独立资源，不增加跨资源来源关系或派生关系。
- 封面设置位于编辑器“基本信息”，复用角色主肖像设置控件的紧凑图片预览与上传交互，
  但封面模式不显示草稿图片库或已有图片选择。
- 基本信息继续保持高信息密度的 compact 布局；封面不能扩张为裁剪器、图片编辑器或
  独立资源工作台。
- 基本信息中的封面控件使用紧凑横向行：左侧是小型 `16:9` 最终 WebP 预览，中间
  显示固定路径、规范化后尺寸和字节数，右侧提供“上传/替换”与“移除”。
- “上传/替换”打开复用角色主肖像上传能力的弹层和拖放控件，不在基本信息中常驻大型
  dropzone；封面模式不渲染图片库。
- 移除前必须显示确认，并说明若封面同时被 Character、README 或 CSS 使用，现有资源
  删除语义会清空这些引用。窄屏只把同一行自然折叠为纵向，不改变操作或信息。

## 3. 资源身份

- `path === "assets/cover.webp"` 是显式封面的唯一身份，不在 Draft、
  submission 或 `.dymod` manifest 增加 `coverAssetId`、布尔标记或第二份封面引用。
- `assets/cover.webp` 是保留路径，只能由“基本信息”的封面 mutation 创建、替换或
  删除。普通“图片与 CSS”区域不能创建该路径，也不能把其它资源改名到该路径或把
  封面改名为普通路径。
- 首次上传封面时生成普通稳定 `assetId`；后续替换只改变该资源的 `blobId` 与来源，
  保留 `assetId` 和固定路径。
- 移除封面会删除这项资源，随后公开目录按既定规则回退。删除继续使用现有 Draft
  revision CAS 与资源清理边界，不保留隐藏封面记录。
- 封面不形成新的资源类型。它继续出现在普通图片库中，并允许被 Character 肖像、
  README 和 CSS 引用；资源读取、预览、发布与计数沿用普通 asset。
- “基本信息”独占的是 `assets/cover.webp` 的创建、替换、改名保护与删除入口，
  不是该 asset 的使用权。移除一个已被使用的封面时，沿用现有图片删除语义，在同一
  Draft mutation 中清空 Character、README 与 CSS 的当前引用。

## 4. 图片规范化

普通图片继续使用现有无损静态 WebP profile。只有规范封面使用有损 WebP：

| 行为 | 普通图片 | `assets/cover.webp` |
| --- | --- | --- |
| WebP 模式 | `lossless: true` | `quality: 90` |
| 编码 effort | `6` | `6` |
| 自动方向校正 | 是 | 是 |
| 最长边 | `4096` | `4096` |
| 禁止放大 | 是 | 是 |
| 元数据移除 | 是 | 是 |

封面仍接受现有 JPEG、PNG 与静态 WebP 输入，沿用 10 MiB 原图、4000 万像素、
8192 单边、8 MiB 规范结果等现有限制。除 WebP 有损质量外，不新增封面专属尺寸、
裁剪、滤镜或可恢复原图。

## 5. 公开页面边界

首版只在复用公开 `PackageCard` 的列表中展示封面：

- `/workshop` 公开目录；
- 发布者详情中的 package 列表。

package 详情页和精确 PackageRelease 详情页保持现有文本与内容布局，不增加封面或
hero。

`PackageCard` 顶部使用通栏 `16:9` 媒体位。真实图片使用
`object-fit: cover` 和默认居中位置；标题占位 SVG 使用相同比例。编辑器不保存裁切
矩形、焦点位置或卡片专用构图参数，作者需要调整构图时重新上传外部处理后的封面。

媒体位与标题使用现有覆盖整张卡片的同一个 package 详情链接，不新增第二个链接或键盘
焦点。真实 thumbnail 使用 Next.js `Image` 组件，在相对定位的 `16:9` 容器中通过
`fill` 渲染，并提供与一列、两列、三列目录栅格一致的 `sizes`。图片使用空 `alt`，
链接的可访问名称只来自可见标题；标题占位 SVG 同样是装饰性的。

远程图片只允许来自构建时已认证的 Registry public origin，并通过精确
`remotePatterns` 限制到 immutable release asset 路径。标题占位 SVG 继续以内联方式
渲染，不经过远程图片 loader。加载失败所需的 `onError` 状态局限在媒体组件内。

真实 thumbnail 启用 Next Image 内置优化器，显式使用 `quality={75}`，并把允许质量
收敛为 `[75]`。优化器按 `sizes` 生成响应式缓存变体；这些变体不是 Workshop asset，
不进入 Blob ledger、Draft、PackageRelease、ReleaseDocument 或 Registry。Workshop
作为独立 Multi-Zone 时，图片优化端点固定为
`/workshop-static/_next/image`，不使用默认根路径，也不设置 `unoptimized`。

所有目录卡片沿用 Next Image 默认懒加载。首张和首行图片不设置 `preload`、
`loading="eager"`、`fetchPriority="high"` 或按视口猜测优先级的特例。

真实缩略图在当前卡片中加载失败时，立即改为同一套标题占位 SVG。该回退只属于本次
客户端渲染：不自动重试，不持久化失败状态，不修改 Registry，也不影响其它卡片或后续
页面加载。

## 6. 历史 PackageRelease

新 Registry generation 会为全部历史不可变 PackageRelease 重新投影目录缩略图：

1. 有 `assets/cover.webp` 时原样使用该历史对象；
2. 否则使用 `assetId` 二进制升序的第一张历史图片；
3. 完全没有图片时，客户端生成标题占位 SVG。

该投影不要求作者发布新版本，不重新编码或复制历史图片，也不改写 PackageRelease、
ReleaseDocument、`.dymod`、Blob 或审核记录。历史 release 即使在本功能上线前已经
使用 `assets/cover.webp`，也按路径身份直接展示其原字节；历史不可变性优先于追溯
应用新的有损 profile。

上线前由仓库维护者保证现有可变 Draft 与历史 PackageRelease 均未占用
`assets/cover.webp`。本功能不增加旧路径扫描、草稿迁移、旧无损 cover 识别、
自动转码或兼容提示；实现只约束功能上线后的新 mutation。历史 PackageRelease 的
首图与无图回退仍按本节规则生效。

## 7. 上传与规范化协议

封面 profile 必须在服务端规范化之前确定。图片 upload intent 增加仅属于上传工作流的
`purpose`：

- `asset`：使用现有无损静态 WebP profile；
- `cover`：使用 `quality: 90, effort: 6` 的封面 profile。

`purpose` 在 begin upload 时写入 intent，normalize 只读取服务端已保存的值。
attach 时再次按最终目标校验：

- `cover` intent 只能创建或替换 `assets/cover.webp`；
- `asset` intent 不能创建或替换 `assets/cover.webp`；
- 替换操作从 Draft 中解析目标 `assetId` 的当前路径后再校验。

因此不能先把任意图片规范化为封面 profile，再通过普通资源操作挂到其它路径。该用途
不会进入 Draft asset、submission、`.dymod` manifest 或 PackageRelease；发布对象只
按现有方式冻结实际 `normalizerVersion`。新的封面规范化版本使用独立、不可变的版本
字面量，现有无损版本不改变语义。

上传协议按现有版本化 envelope 演进；历史 V1 普通上传缺少 `purpose` 时只迁移为
`asset`，不能迁移为 `cover`。这项协议兼容不构成旧 cover 数据迁移。

## 8. Registry 与公开投影

目录首屏和本地预览 Worker 都只查询当前已验证的 Registry Index，不能为每个
`PackageCard` 额外获取 ReleaseDocument。Registry Index 的下一版本因此在每项
PackageRelease 上增加单个最终 `thumbnail`：

- 有显式封面或首图回退时，`thumbnail` 是该不可变 WebP 的轻量 locator，包含
  `pathname`、`sha256`、`byteLength`、`mediaType`、`width` 与 `height`；
- 完全没有图片时为 `null`，由客户端生成标题占位 SVG；
- 不携带图片清单、显式/回退来源枚举、`coverAssetId` 或占位图内容。

locator 在 generation 生成时从 ReleaseDocument 对应的不可变 asset 投影；选择完成后
显式封面与首图使用相同结构。公开目录与发布者列表只接收解析后的
`thumbnail: { url, width, height } | null`，其中 `url` 由已认证 descriptor 的
`contentBaseUrl` 和 locator `pathname` 严格解析，卡片不自行猜测存储 origin。

这是严格 wire 变更：

- Registry Index 升级版本，并继续显式读取、迁移旧 Index；旧 Index 在纯迁移时只能
  得到 `thumbnail: null`；
- 上线时从现有不可变 release 事实完整 bootstrap 一次新 generation，为全部历史
  release 重新计算 thumbnail，而不是把旧 Index 直接改写后发布；
- publication source、公开 package list、consumer directory 与 consumer publisher
  envelope 随字段演进；旧目录响应迁移为 `thumbnail: null`；
- ReleaseDocument 的下一版本冻结旧 normalizer 枚举并加入新的 cover
  `normalizerVersion`；旧 ReleaseDocument 继续按原版本读取；
- package 详情、精确 release 详情、`.dymod` manifest 与 Registry descriptor 不因
  本功能增加字段或升级版本。
