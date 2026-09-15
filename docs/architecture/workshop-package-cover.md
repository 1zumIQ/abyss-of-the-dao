# Workshop Package 封面规范

> 状态：已实现（封面上传、缩略图与 Registry `thumbnail` 字段均已落地）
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
- 作者希望同一张原图同时用作实体 Image 与封面时，需要分别上传两次。两个上传结果是
  两份独立资源，不增加跨资源来源关系或派生关系。
- 封面设置位于编辑器“基本信息”，复用通用图片上传控件的紧凑预览与上传交互，
  但封面模式不显示草稿图片库或已有图片选择。
- 基本信息继续保持高信息密度的 compact 布局；封面不能扩张为裁剪器、图片编辑器或
  独立资源工作台。
- 基本信息中的封面控件使用紧凑横向行：左侧在小型 `16:9` 容器中居中
  `object-fit: cover` 展示最终 WebP，中间显示固定路径、规范化后尺寸和字节数，右侧
  提供“上传/替换”与“移除”。该 16:9 裁切只属于创作器预览，不改变最终 WebP 的像素
  内容或固有尺寸。
- “上传/替换”打开复用通用图片上传能力的弹层和拖放控件，不在基本信息中常驻大型
  dropzone；封面模式不渲染图片库。
- 移除前必须显示确认，并说明若封面同时被 Worldbook/Character Image、README 或 CSS 使用，现有资源
  删除语义会清空这些引用。窄屏只把同一行自然折叠为纵向，不改变操作或信息。
- 当前封面预览使用 Next Image Component；由于 Draft preview URL 依赖同源浏览器
  鉴权 cookie，该处设置 `unoptimized` 直接请求预览路由。这个私有编辑器例外不改变
  公开目录必须经过 Next Image 优化器、`quality={75}` 的规则。
- 封面控件只呈现 `assets/cover.webp` 的显式状态。路径不存在时显示“未设置显式封面”
  及一行回退规则说明；即使 Draft 已有其它图片，也不在此处预览或选择自动首图。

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
- 封面不形成新的资源类型。它继续出现在普通图片库中，并允许被 Worldbook/Character Image、
  README 和 CSS 引用；资源读取、预览、发布与计数沿用普通 asset。
- “基本信息”独占的是 `assets/cover.webp` 的创建、替换、改名保护与删除入口，
  不是该 asset 的使用权。移除一个已被使用的封面时，沿用现有图片删除语义，在同一
  Draft mutation 中清空 Worldbook/Character Image、README 与 CSS 的当前引用。

## 4. 图片规范化

普通图片与 `assets/cover.webp` 使用同一个无损静态 WebP profile。输入仍限于 JPEG、
PNG 与静态 WebP，并沿用 10 MiB 原图、4000 万像素、8192 单边、8 MiB 规范结果等
限制。

规范化先按 EXIF 自动校正方向，再按完整画面缩放：Sharp 使用 `fit: inside`，Cloudflare
Images 使用 `fit: scale-down`；最长边不超过 `4096`，禁止放大，移除 metadata，且不
使用 `cover`、`crop`、`pad` 或 `squeeze`。规范 WebP 因而保留自动校正后的完整画面与
固有比例；需要缩小时，仅允许图片提供方在整数输出尺寸上产生至多一个像素的舍入差异，
不需要缩放时必须保持自动校正后的精确尺寸。Cloudflare 返回的主图和 LQIP 都必须满足
对应的完整画面缩放投影，否则以
`NORMALIZATION_FAILED` 失败关闭，不能进入 ready/attach 或发布链路。

封面不保存裁切矩形、焦点、目标比例或横竖版派生图。各 UI 使用 `object-fit: cover`
产生的视觉裁切只属于对应展示容器，不改变 Blob、Draft、submission、PackageRelease、
ReleaseDocument 或 Registry 中冻结的图片内容身份。

## 5. 公开页面边界

首版只在复用公开 `PackageCard` 的列表中展示封面：

- `/workshop` 公开目录；
- 发布者详情中的 package 列表。

package 详情页和精确 PackageRelease 详情页保持现有文本与内容布局，不增加封面或
hero。

当前 `PackageCard` 使用横向紧凑布局：左侧是定宽、随卡片内容高度伸展的媒体位，右侧
展示标题、摘要、元信息与可选操作。媒体位的实际比例由当前响应式卡片布局拥有，不是
PackageRelease 或封面 asset 的固定比例。真实图片继续使用默认居中的
`object-fit: cover` 填满媒体位；标题占位 SVG 使用同一容器。基本信息中的封面预览继续
使用 16:9 `cover`，创作中心作品列表缩略图继续使用 4:3 `cover`，三者都只读取同一张
完整规范 WebP，不生成或保存各自的裁切版本。

媒体位与标题使用现有覆盖整张卡片的同一个 package 详情链接，不新增第二个链接或键盘
焦点。真实 thumbnail 使用 Next.js `Image` 组件，在当前相对定位的媒体容器中通过
`fill` 渲染，并提供与目录响应式栅格及媒体位宽度一致的 `sizes`。图片使用空 `alt`，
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

真实 thumbnail 加载期间使用 Next Image 的 `placeholder="blur"`。远程图片所需的
`blurDataURL` 必须是真实 thumbnail 的低清预览，不能用通用颜色、标题占位图或未验证
URL 的浏览器响应代替。

普通图片和显式封面都在同一次服务端规范化中，从已校正方向的完整主图生成最长边不超过
`10px` 的 LQIP，并编码为 `data:image/webp;base64,...`。当前 Cloudflare adapter
由 Images binding 以 WebP `quality: 70` 生成并校验主图与 LQIP；Sharp adapter 使用
同一质量并配置 `effort: 6`。所有图片都生成是因为任意普通 asset 都可能成为稳定首图
回退。两项产物不在发布或目录读取时重新下载生成。

`blurDataURL` 是最长 `2_048` 个字符的图片 metadata：随规范化结果进入私有图片对象，
并在发布后随对应 release asset metadata 冻结。它不创建第二个 Blob，不拥有 pathname、
hash、引用计数或独立生命周期，也不计入图片 Blob 配额。Registry generation 只把最终
被选为 thumbnail 的一项复制进 thumbnail metadata；未选中 assets 的 LQIP 不进入
Registry Index。生成结果超过上限视为规范化失败。

LQIP 是图片规范化成功的必要产物。主 WebP 已生成但 LQIP 生成或校验失败时，整个
normalization 以既有 `NORMALIZATION_FAILED` 失败，不产生可 attach 的 ready image。
该失败复用统一上传失败收口：upload intent 标记为 failed 并撤销 normalization lease，
source bytes 随当前 invocation 释放，未转换 headroom 在失败事务立即结算，已规划但未引用的
canonical 图片交给既有 private image GC。不增加 LQIP 专用补偿任务；替换上传在 attach
前失败，因此原 Draft asset 保持不变。

真实缩略图在当前卡片中加载失败时，立即改为同一套标题占位 SVG。该回退只属于本次
客户端渲染：不自动重试，不持久化失败状态，不修改 Registry，也不影响其它卡片或后续
页面加载。

## 6. 上线数据前提

上线前由仓库维护者清空全部现有 Draft 图片和全部历史 PackageRelease。本功能从没有
旧图片数据的状态启用，不增加旧图片扫描、草稿迁移、历史 release 回填、旧 cover
识别、LQIP 补生成或历史 asset 读取流程。

清空数据是上线运维前置动作，不由本功能代码自动执行。功能上线后创建的所有图片和
PackageRelease 才受本文的 cover、LQIP 与 thumbnail 规则约束。

## 7. 上传与规范化协议

所有 managed image 使用同一个无损静态 WebP profile 和
`static-lossless-webp-v3` normalizer token。封面不再拥有编码用途：upload
intent、normalize、attach、Draft asset、submission、`.dymod` manifest 与
PackageRelease 均不保存 `purpose`。自动旋转、最长边 4096 的禁止放大缩放、静态图片
限制、metadata 移除、主 WebP 与 LQIP 生成继续由统一规范化边界负责。

封面身份只由保留路径 `assets/cover.webp` 表达。普通资源 mutation 继续禁止占用或
替换该路径，封面 mutation 继续复用既有 asset identity、Draft revision CAS 与删除
语义；图片编码与路径语义不再互相校验。

begin、normalize 与 attach 图片上传 command 只接受当前 V3 envelope；当前编辑器也只写 V3。
Workshop 上线前不保留带 `purpose` 的 V2 reader、旧 normalizer token reader 或迁移，
旧版、损坏版与未知未来版本都失败关闭。
cancel 与 preview 等仍以各自当前单版本协议独立演进，不因本次重命名或引入伪历史版本。

## 8. Registry 与公开投影

目录首屏和本地预览 Worker 都只查询当前已验证的 Registry Index，不能为每个
`PackageCard` 额外获取 ReleaseDocument。当前 Registry Index V3 已在每项 PackageRelease
上保存单个最终 `thumbnail`：

- 有显式封面或首图回退时，`thumbnail` 是该不可变 WebP 的轻量 locator，包含
  `pathname`、`sha256`、`byteLength`、`mediaType`、`width`、`height` 与真实
  `blurDataURL`；
- 完全没有图片时为 `null`，由客户端生成标题占位 SVG；
- 不携带图片清单、显式/回退来源枚举、`coverAssetId` 或占位图内容。

locator 在 generation 生成时从 ReleaseDocument 对应的不可变 asset 投影；选择完成后
显式封面与首图使用相同结构。公开目录与发布者列表只接收解析后的
`thumbnail: { url, width, height, blurDataURL } | null`，其中 `url` 由已认证
descriptor 的 `contentBaseUrl` 和 locator `pathname` 严格解析，卡片不自行猜测
存储 origin。

只有 release 确实没有任何图片时才能输出 `thumbnail: null`。如果已选择到 thumbnail
asset，但其 `blurDataURL` 缺失、前缀错误或超过长度上限，则 Registry generation /
publication 必须 fail closed；不得丢弃图片后伪装成合法无图发布。

这是已经落地的 strict wire 边界：

- Registry Index writer 只写当前 V3；其 owning Registry 契约仍显式验证并迁移已登记的 V1/V2
  immutable wire，未知未来版本失败关闭。该 lineage 独立于本次 Worldbook Image rebaseline，不能
  用来接受旧 Dymod、ReleaseDocument 或 Tavern 图片形状；
- publication source、公开 package list、consumer directory 与 consumer publisher envelope
  使用当前 thumbnail 投影；缺失或非法 LQIP 不能通过兼容 fallback 伪装成无图；
- ReleaseDocument writer/reader 只接受当前 V2，其中冻结 cover `normalizerVersion` 与 LQIP；旧 V1
  不再读取；
- package 详情、精确 release 详情、`.dymod` manifest 与 Registry descriptor 没有因封面投影增加
  并行图片模型。
