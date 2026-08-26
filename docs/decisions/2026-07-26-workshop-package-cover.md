# ADR：Workshop PackageRelease 增加公开封面

> 状态：Accepted（D-001 至 D-031 已确认；D-022 取代 D-012、D-013，D-030 取代
> D-003 的编码差异与 D-010 的有损 profile，D-031 取代 D-009、D-017 的目录几何）
>
> 日期：2026-07-26
>
> 详细规格：[`../architecture/workshop-package-cover.md`](../architecture/workshop-package-cover.md)
>
> 创作器事实源：[`../architecture/workshop-authoring-editor.md`](../architecture/workshop-authoring-editor.md)
>
> 发布格式事实源：[`../architecture/workshop-dymod-format.md`](../architecture/workshop-dymod-format.md)
>
> Registry wire 事实源：[`../architecture/workshop-registry-wire-v1.md`](../architecture/workshop-registry-wire-v1.md)

## Context

Workshop 当前把图片建模为具有稳定 `assetId`、可变规范虚拟路径和不可变
`blobId` 内容身份的 PackageRelease 资源。作者上传的所有图片都会在知道最终资源
路径前统一规范化为无损静态 WebP；公开 Registry Index 只包含轻量 release
展示与求解事实，不包含图片清单。公开目录卡片当前只展示标题、简介、版本、package
ID 与发布者。

产品需要为公开目录增加封面：

- 显式封面固定使用 `assets/cover.webp`；
- 封面与普通图片使用同一无损 WebP profile，封面身份只由固定路径表达；
- 没有显式封面时稳定回退到第一张图片，完全没有图片时回退到标题；
- 编辑器在“基本信息”中提供高密度、紧凑的封面设置。

现有角色主肖像控件同时包含快速上传和草稿图片库选择。如果直接复用其全部语义，
从已有图片设置封面就需要改名、复制、派生或重新编码已有资源，扩大数据模型与资源
生命周期。

## Decision drivers

- 保持固定、可预测的 PackageRelease 资源路径；
- 让目录响应式优化变体承担传输优化，不改变任一 package asset 的无损内容身份；
- 复用现有编辑器交互和设计语言，同时保持基本信息紧凑；
- 没有封面也能得到确定、无需额外作者配置的目录表现；
- 不引入图片派生图、来源关系、作者排序或图片编辑能力；
- 保持历史 PackageRelease 不可变。

## Confirmed decisions

### D-001：显式封面使用固定虚拟路径

封面是可选的 PackageRelease 图片资源，规范虚拟路径固定为
`assets/cover.webp`。

### D-002：封面必须单独上传

编辑器不允许从草稿已有图片中选择、复制或派生封面。相同原图同时用于肖像和封面时，
作者分别上传两次。接受重复上传带来的少量操作与存储成本，以避免建立资源派生关系和
额外转换流程。

### D-003：只有封面使用高质量有损 WebP（已由 D-030 取代）

普通图片继续使用 `lossless: true, effort: 6`。封面固定使用
`quality: 90, effort: 6`；两者共享现有自动方向校正、最长边 4096、禁止放大、
元数据移除和输入/输出资源限制。

该编码差异是历史决定；D-030 已把所有 managed image 收敛到同一个无损 WebP
profile，不再存在封面专属 normalizer 或有损输出。

### D-004：缺少显式封面时使用稳定回退

没有 `assets/cover.webp` 时，目录使用该 release 按 `assetId` 二进制升序的
第一张图片。没有任何图片时，使用 package 标题生成占位图。该规则不增加作者可编辑
的资源顺序；占位图只在 UI 中确定性生成。

### D-005：封面设置属于基本信息

编辑器在“基本信息”中提供 compact 封面设置，复用角色主肖像控件的紧凑预览和上传
交互。封面模式不显示图片库选择，也不增加裁剪、滤镜或独立图片编辑流程。

### D-006：固定路径是封面的唯一身份

Draft、submission 与 `.dymod` manifest 不增加 `coverAssetId` 或其它封面标记。
现有资源映射中 `path === "assets/cover.webp"` 的唯一 asset 就是显式封面。

该路径由基本信息的封面 mutation 独占：普通图片区不能创建或改名到该路径，也不能
改名封面。首次上传生成稳定 `assetId`，替换只更换内容与来源并保留 `assetId`；
移除封面删除该资源并启用目录回退。

### D-007：首版只改公开 PackageCard 列表

封面只进入当前复用 `PackageCard` 的公开目录首页与发布者详情 package 列表。
package 详情页和精确 PackageRelease 详情页保持现状，不增加封面或 hero。两个列表
必须使用同一封面投影和回退规则，不能因入口不同产生两套卡片行为。

### D-008：无图占位图只在 UI 中确定性生成

完全没有图片时，`PackageCard` 根据稳定 `packageId` 选择配色，并用 package 标题
生成内联 SVG 占位图。占位图不写入 Blob，不进入 Draft、submission、`.dymod`
manifest、ReleaseDocument 或 Registry Index，也不改变资源计数。

标题仍由卡片现有文本内容提供；内联 SVG 是同一事实的装饰性视觉表达，不能成为
搜索、身份或无障碍名称的第二事实源。

### D-009：卡片使用 16:9 顶部媒体位（目录几何已由 D-031 取代）

`PackageCard` 顶部增加通栏 `16:9` 媒体位。真实图片使用居中的
`object-fit: cover`，标题占位 SVG 使用相同比例。编辑器不增加裁切、焦点或卡片构图
字段；视觉裁切只属于当前卡片呈现，不能改变图片内容身份。

D-031 保留“视觉裁切属于展示、不改变图片身份”的原则，但目录已经改为横向紧凑卡片，
不再使用本节记录的顶部 16:9 几何。

### D-010：封面仍是可复用的普通 asset

除固定路径和公开缩略图选择优先级外，封面不形成新的资源类型。它与普通图片使用 D-030
统一的无损规范化 profile，继续出现在普通图片库中，可以被 Character 肖像、README
和 CSS 引用，并沿用普通资源预览、计数、发布与删除后的引用清理语义。

“设置封面不能选择已有图片”只限制封面的创建/替换入口，不禁止其它内容使用已经上传
的封面。基本信息独占 `assets/cover.webp` 的创建、替换与删除，普通资源 mutation
保护该路径；这不需要增加 `cover_only`、可见性或引用权限字段。

### D-011：基本信息使用紧凑横向封面行

封面控件以小型 `16:9` 最终 WebP 预览、固定路径/尺寸/字节数和
“上传/替换”“移除”动作组成一行。上传复用角色主肖像的弹层与拖放上传能力，但封面
模式不显示图片库，也不在基本信息常驻大型 dropzone。

移除使用确认交互并说明已有引用会被清空。窄屏把同一信息和动作自然折叠，不创建第二套
移动端流程。

### D-012：历史 release 重新投影（已由 D-022 取代）

早期讨论假设保留历史 release 并只生成新 Registry 投影。上线数据策略随后改为清空
历史 release，因此不实现该投影或兼容流程。

### D-013：只保证旧 cover 路径不存在（已由 D-022 取代）

早期前提只排除既有 `assets/cover.webp`。D-022 将前提收紧为清空全部 Draft 图片和
历史 release。

### D-014：上传用途只存在于 upload intent（已由 D-030 取代）

当前流程在 normalize 完成后才在 attach 阶段收到最终资源路径，因此不能依靠
`assets/cover.webp` 在规范化时选择编码 profile。begin upload 增加并持久化
`purpose: "asset" | "cover"`；normalize 只使用该服务端事实，attach 再校验用途与
最终目标路径一致。

`cover` intent 只能创建或替换 `assets/cover.webp`，`asset` intent 不能写入该路径。
替换时由服务端解析目标 `assetId` 的当前路径。`purpose` 不进入资源模型或发布格式；
PackageRelease 仍只冻结实际 `normalizerVersion`。旧上传协议缺少用途时只按
`asset` 迁移，不增加任何旧 cover 推断。

### D-015：Registry 只投影最终缩略图 locator

公开目录及本地预览 Worker 的事实源是单个已验证 Registry Index；逐卡读取
ReleaseDocument 会制造 N+1 请求并破坏固定快照查询边界。下一版 Index 在每项 release
上增加 `thumbnail`，值为最终选中 WebP 的不可变轻量 locator，或在完全无图时为
`null`。

locator 只包含寻址、内容身份、字节数、媒体类型和固有尺寸，不包含完整图片清单、
显式/回退来源、`coverAssetId` 或占位 SVG。目录投影把它解析为
`{ url, width, height, blurDataURL } | null`；URL 必须由同一已认证 descriptor 的
`contentBaseUrl` 解析。package 详情与精确 release 详情不接收该字段。

Registry Index、publication source、公开 package list、consumer directory 与
consumer publisher 按各自 lineage 显式升级；ReleaseDocument 也升级以冻结旧
normalizer 枚举并接受新的 cover normalizer 字面量。旧 wire 继续受支持且迁移时使用
`thumbnail: null`，但上线数据已经清空，不增加历史图片重建。

### D-016：图片加载失败只做当前卡片回退

真实 thumbnail 在浏览器中加载失败时，当前 `PackageCard` 立即显示与无图状态相同的
标题占位 SVG。不自动重试，不把失败写入客户端持久状态、Registry 或服务端，也不把
一个卡片的失败传播到其它卡片。后续页面加载仍按正常 URL 重新请求。

### D-017：整卡保持单链接并使用 Next Image（目录几何已由 D-031 更新）

媒体位与标题沿用现有覆盖整张 `PackageCard` 的同一个 package 详情链接，不创建两个
相同目的地的链接或重复键盘焦点。真实 thumbnail 使用 Next.js `Image` 组件：

- 在当前相对定位的左侧全高响应式媒体容器内使用 `fill` 与 `object-fit: cover`；
- 提供匹配目录响应式栅格及媒体位宽度的 `sizes`；
- 使用空 `alt`，由同一链接中的可见 package 标题提供可访问名称；
- 远程 URL 只允许匹配构建时 Registry public origin 下的 immutable release asset
  路径；
- `onError` 的局部回退状态收敛在媒体组件，内联标题 SVG 不经过远程图片 loader。

### D-018：Next Image 优化质量固定为 75

真实 thumbnail 使用内置优化器并显式设置 `quality={75}`，Next 配置的允许质量只保留
`[75]`。响应式优化结果只存在于 Next 图片缓存，不成为 Workshop asset，也不进入
任何 package 或 Registry wire。

Workshop 是独立 Multi-Zone，优化端点固定为
`/workshop-static/_next/image`；远程 source 继续由精确 `remotePatterns` 约束。
不设置 `unoptimized`，避免目录直接下载最高可达 4096 边长、8 MiB 的原始 WebP。

### D-019：目录图片统一使用默认懒加载

卡片图片不设置 `preload`、`loading="eager"` 或 `fetchPriority="high"`。目录在不同
视口下同时存在多张等尺寸图片，没有稳定的单一 hero/LCP 候选；首卡或首行优先级会增加
列表位置特例，却不能保证命中真实 LCP。

### D-020：图片加载阶段使用 blur placeholder

真实 thumbnail 使用 Next Image 的 `placeholder="blur"`，不使用空白、shimmer 或
加载阶段的标题占位 SVG。远程图片必须显式提供受信任的 `blurDataURL`。

### D-021：图片规范化同步生成真实 LQIP

`blurDataURL` 必须来自实际被展示的图片。普通图片与显式封面都在同一次服务端规范化
中，从已经自动校正方向的完整主图生成最长边约 10px 的小图并编码为 Base64 data
URL。当前 Cloudflare adapter 由 Images binding 生成并校验主图与 LQIP；Sharp
adapter 在本地 pipeline 中完成相同产物。这样首图回退不需要另一套流程，也不在发布
或目录请求时二次下载新图片。

LQIP 作为有长度上限的 metadata 随私有规范图片和不可变 release asset 冻结，不创建
额外 Blob、pathname、内容引用或清理生命周期。Registry 只把最终被选中的一项复制到
`thumbnail.blurDataURL`；其它 assets 的 LQIP 不进入 Index。

该方案沿用“服务端生成约 10px 真实 Base64 预览、Next Image 负责公开响应式正式图片”
的边界；DaoYuan 在已有规范化阶段生成，无需重新获取 Blob。

### D-022：上线前清空所有旧图片与历史 release

仓库维护者在启用本功能前清空全部现有 Draft 图片和全部历史 PackageRelease。因此
实现不扫描或迁移旧图片，不读取历史 asset 补 LQIP，不回填 release metadata，也不为
旧 Registry generation 增加图片 bootstrap。

清空动作属于上线运维前提，不由应用自动执行。D-022 取代 D-012 与 D-013；本规范只
处理功能上线后新规范化和新发布的图片。

### D-023：LQIP 统一编码为 WebP

普通图片和显式封面的 LQIP 最长边均不超过 10px，固定使用 WebP `quality: 70` 并保存
为 `data:image/webp;base64,...`；Sharp adapter 另配置 `effort: 6`，Cloudflare
adapter 由 Images binding 完成同一输出契约。不沿用参考示例的 JPEG 编码；统一 WebP
与现有图片管线一致，并保留透明通道，无需增加透明图片分支。

### D-024：LQIP 失败复用统一上传失败清理

LQIP 是规范化结果的必填 metadata。主 WebP 成功但 LQIP 生成或校验失败时，整次
normalization 以既有 `NORMALIZATION_FAILED` 失败，不允许 ready image 缺少
`blurDataURL`。

失败处理沿用现有上传状态机和维护流程：`failNormalization` 原子地把 upload intent
标为 failed、撤销 lease 并安排 cleanup；quarantine 原图由 leased upload cleanup
清除，已经 plan 但没有引用的规范图片由 private image GC 清除。规范化请求不立即删除
Blob，也不增加 LQIP 专属重试或补偿状态。替换操作尚未进入 attach，旧 Draft asset
因此保持不变。

### D-025：限制 blurDataURL 为 2,048 字符

持久化及跨进程 schema 将 `blurDataURL` 限制为最多 `2_048` 个字符。Base64 data URL
是 ASCII，因此该字符上限也约束其 JSON UTF-8 字节量。生成结果超过上限时按 D-024
令整次规范化失败，不截断、不降级为无 blur 的 ready image。

### D-026：缩略图 metadata 缺失时发布失败

只有 release 确实没有任何图片时才能发布 `thumbnail: null`。如果缩略图选择已经命中
某个 release asset，但其 `blurDataURL` 缺失或不符合前缀、长度等 schema 约束，则
Registry generation / publication fail closed。不得静默丢弃该图片并退化为标题
占位，因为这会把数据不变量损坏伪装成合法无图状态。

### D-027：私有编辑器预览使用 unoptimized Next Image

基本信息中的当前封面预览使用 Next Image Component。Draft asset preview URL 依赖
同源浏览器鉴权 cookie，因此该处设置 `unoptimized`，让浏览器直接请求预览路由，而不
经过无法可靠转发用户鉴权的服务端图片优化器。

这是私有编辑器预览的局部例外。公开目录 thumbnail 仍必须经过
`/workshop-static/_next/image`，并使用 D-018 的 `quality={75}`；不得把
`unoptimized` 扩散到公开卡片。

### D-028：普通图片不升级 normalizerVersion（已由 D-030 取代）

普通无损图片继续使用 `sharp-static-webp-v1`，不因增加必填 `blurDataURL` 而升级
normalizer version。`normalizerVersion` 继续描述主 WebP 规范化 profile，LQIP
完整性由新版 metadata schema 保证。

上线前没有任何旧普通图片记录，因此同一数据集中不会存在缺少 LQIP 的
`sharp-static-webp-v1` 对象。显式封面仍使用 D-014 要求的独立新版本字面量。

### D-029：编辑器只显示显式封面状态

基本信息封面控件只呈现固定路径 `assets/cover.webp` 是否存在。未设置显式封面时显示
“未设置显式封面”，并以一行紧凑文案说明发布时会回退到稳定排序的第一张图片、完全
无图时回退到标题。

### D-030：图片编码统一，封面语义归固定路径所有

Workshop 上线前直接 rebaseline 图片上传协议和数据库 baseline：所有 managed image
统一使用无损 WebP `static-lossless-webp-v3` profile，删除 upload intent 的
`purpose` 字段、用途校验和 cover 专用 normalizer token。当前上传协议只读取无
`purpose` 的 V3，不保留 V2 reader 或迁移层。

`assets/cover.webp` 仍是公开目录首选展示图片；这一产品语义继续由资源路径、保留路径
mutation、submission closure 与 Registry thumbnail 选择共同实现，不进入编码 metadata。

即使 Draft 中已经存在普通图片，该控件也不显示自动首图预览，不把首图包装成已设置的
封面，也不提供选择入口。公开回退规则与显式封面 mutation 因而保持清晰分离。

### D-031：完整规范图与展示裁切分离

所有 managed image（包括 `assets/cover.webp`）在自动校正方向后只做不放大的完整画面
缩放，并统一编码为无损 WebP。Sharp 使用 `fit: inside`，Cloudflare Images 使用
`fit: scale-down`；主图和 LQIP 的提供方返回尺寸必须符合完整画面缩放投影，否则以
`NORMALIZATION_FAILED` 失败关闭。上传、Draft、submission、PackageRelease、
ReleaseDocument 与 Registry 都不保存裁切矩形、焦点、展示比例或横竖派生图。

展示 surface 继续拥有自己的现有容器和居中 `object-fit: cover`：基本信息封面预览保持
16:9，创作中心作品列表缩略图保持 4:3，公开目录与发布者列表保持当前横向紧凑
`PackageCard` 的左侧全高响应式媒体位。目录媒体位比例随当前卡片布局变化，不反向定义
asset 比例；以后修改任一 surface 的几何，也不能改变上传字节或其它 surface。D-031
只收敛资产与展示的所有权边界，不修改上述 UI 的结构、CSS、文案、响应式或视觉效果。

### 历史附注：两行标题占位已由紧凑目录 monogram 取代

旧版顶部媒体位曾在标题占位 SVG 内显示最多两行的装饰性 package 标题，且误与统一
图片编码决定共用 `D-030` 编号。当前横向紧凑 `PackageCard` 只显示装饰性首字
monogram，不再在媒体位重复完整标题；卡片正文中的标题继续提供完整文本、链接可访问
名称与搜索内容。该历史布局不是当前 UI 契约，也不占用决定编号。

## Considered options

### 从已有草稿图片选择封面

拒绝。当前图片选择器只返回已有 `assetId`，而封面同时要求固定路径和不同编码
profile。支持该方案必须额外选择改名、复制、派生或发布时转换语义，并处理引用、
删除、继承和稳定身份，超出需求。

### 增加独立 coverAssetId 字段

拒绝。固定虚拟路径已经能无歧义识别显式封面；第二份引用会引入路径与字段不一致状态，
要求额外校验和 Schema 演进，却不提供新的产品能力。

### 同时改造 package 与 release 详情页

拒绝。当前需求只要求公开目录封面；详情页增加 hero 会引入新的布局、响应式、图片
加载和内容层级决策，不能由本次列表卡片改动顺带扩张。

### 把标题占位图发布成正式图片

拒绝。持久化占位图会把无图 release 伪装成有资源 release，并增加 Blob、
ReleaseDocument、manifest、资源计数与历史不可变对象；UI 已能从现有 package ID
和标题确定性生成同一视觉。

### 为卡片保存作者可调裁切参数

拒绝。首版已有固定比例和居中裁切；增加焦点或裁切数据会扩张 Draft、submission、
公开投影和编辑器，不属于目录封面需求。

### 把封面变成不可引用的专用资源

拒绝。禁止 Character、README 或 CSS 使用封面需要增加新的资源分类和引用校验，
而固定路径已经足以实现目录选择与专属压缩。允许复用保持现有资源模型最简单。

### 在基本信息中常驻完整上传工作台

拒绝。大 dropzone、图片库和资源管理操作会降低基本信息密度并重复“图片与 CSS”
工作区；紧凑触发器加现有上传弹层已经覆盖新增、替换和预览。

### 目录按卡片获取 ReleaseDocument

拒绝。目录和本地预览都已经围绕单个固定 Registry generation 构建；逐卡读取完整
ReleaseDocument 会引入 N+1 网络请求、额外失败状态和快照边界外的数据依赖。

### 把完整图片清单写进 Registry Index

拒绝。卡片只需要最终一张图。提前选择并投影一个 locator 可以满足封面与首图回退，
无需复制最多一百项 asset metadata，也无需让消费端重复资源选择规则。

### 给持久化 asset 增加用途字段

拒绝。封面身份已经由固定路径表达；编码选择只需要在上传规范化期间存在。把
`asset`/`cover` 用途保存在 upload intent 并在 attach 校验，可以避免资源模型出现
第二份身份事实。

### 为缩略图加载失败增加持久化健康状态

拒绝。一次浏览器请求失败可能来自临时网络或缓存，不能反向改变已签名的不可变内容
事实；卡片已有确定性的标题占位图，足以承接局部失败。

### 给媒体位增加第二个详情链接

拒绝。现有标题链接已经覆盖整张卡片；再包一层图片链接只会产生相同名称和目的地的重复
焦点，不能增加导航能力。

### 使用 Next Image 但直出原始 WebP

拒绝。`unoptimized` 虽然保留组件布局能力，却会让目录直接传输可能远大于卡片显示尺寸
的封面或首图。内置优化器的质量 75 缓存变体不改变 package 内容身份，成本边界更小。

### 预加载目录首张封面

拒绝。卡片列表不是单 hero 布局，桌面和移动端的潜在 LCP 不同；统一懒加载比维护首项
优先级启发式更简单、稳定。

### 使用通用颜色作为 blurDataURL

拒绝。加载占位必须预览真实图片；通用颜色虽然更小，却不能满足该视觉语义。现有服务端
规范化已经持有主图输入，可以在不增加网络读取或 Blob 的前提下生成真实 LQIP。

### 为 LQIP 创建独立 Blob

拒绝。约 10px 的 Base64 字符串足以直接随 thumbnail metadata 传输；单独对象会增加
上传、寻址、引用计数、清理与发布闭包，却没有独立消费场景。

## Consequences so far

- 作者仍通过独立控件上传显式封面，但封面与普通图片使用同一无损规范化 profile。
- 普通资源 mutation 必须保护 `assets/cover.webp` 保留路径，封面 mutation 则复用
  现有资源 `assetId`、revision CAS 和删除语义。
- 封面可参与现有内容引用；移除时必须沿用资源删除的原子引用清理和确认交互。
- 目录必须能在不依赖作者配置顺序的情况下选择稳定图片回退，并在完全无图时生成标题
  占位图。
- 标题占位图是 `PackageCard` 的纯展示，不需要进入任何公开 wire schema。
- 首页目录与发布者页共享同一 `PackageCard` 展示；详情页面不受影响。
- 上线前由维护者清空全部 Draft 图片和历史 release；应用不承担扫描、迁移、回填或
  历史 LQIP 生成。
- 上传 intent 不保存编码 purpose；ReleaseDocument 与持久化对象只接受统一的当前
  normalizer token。
- Registry Index 只增加一个最终 thumbnail locator；不会因目录封面承载完整 asset
  inventory。
- 缩略图请求失败不会产生新的服务端状态或恢复工作流。
- 卡片继续只有一个主要详情链接；真实缩略图统一由 Next Image 渲染。
- Workshop 图片优化端点归属自己的 Multi-Zone 路径，输出质量固定为 75。
- 目录不引入首卡或首行图片加载优先级特例。
- 真实 thumbnail 的加载态使用 Next Image blur placeholder。
- 每个规范化 asset 都携带真实 LQIP，但 Registry 只投影最终 thumbnail 的短字符串。
