# ADR：Workshop PackageRelease 增加公开封面

> 状态：Proposed（D-001 至 D-019 已确认，访谈继续）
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
- 只有封面启用高质量有损 WebP，普通图片继续无损；
- 没有显式封面时稳定回退到第一张图片，完全没有图片时回退到标题；
- 编辑器在“基本信息”中提供高密度、紧凑的封面设置。

现有角色主肖像控件同时包含快速上传和草稿图片库选择。如果直接复用其全部语义，
从已有图片设置封面就需要改名、复制、派生或重新编码已有资源，扩大数据模型与资源
生命周期。

## Decision drivers

- 保持固定、可预测的 PackageRelease 资源路径；
- 只让封面承担目录传输优化，不改变其它图片的无损契约；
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

### D-003：只有封面使用高质量有损 WebP

普通图片继续使用 `lossless: true, effort: 6`。封面固定使用
`quality: 90, effort: 6`；两者共享现有自动方向校正、最长边 4096、禁止放大、
元数据移除和输入/输出资源限制。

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

### D-009：卡片使用 16:9 顶部媒体位

`PackageCard` 顶部增加通栏 `16:9` 媒体位。真实图片使用居中的
`object-fit: cover`，标题占位 SVG 使用相同比例。编辑器不增加裁切、焦点或卡片构图
字段；视觉裁切只属于当前卡片呈现，不能改变图片内容身份。

### D-010：封面仍是可复用的普通 asset

除固定路径和有损规范化 profile 外，封面不形成新的资源类型。它继续出现在普通图片
库中，可以被 Character 肖像、README 和 CSS 引用，并沿用普通资源预览、计数、发布
与删除后的引用清理语义。

“设置封面不能选择已有图片”只限制封面的创建/替换入口，不禁止其它内容使用已经上传
的封面。基本信息独占 `assets/cover.webp` 的创建、替换与删除，普通资源 mutation
保护该路径；这不需要增加 `cover_only`、可见性或引用权限字段。

### D-011：基本信息使用紧凑横向封面行

封面控件以小型 `16:9` 最终 WebP 预览、固定路径/尺寸/字节数和
“上传/替换”“移除”动作组成一行。上传复用角色主肖像的弹层与拖放上传能力，但封面
模式不显示图片库，也不在基本信息常驻大型 dropzone。

移除使用确认交互并说明已有引用会被清空。窄屏把同一信息和动作自然折叠，不创建第二套
移动端流程。

### D-012：历史 release 只重新投影，不重写

新 Registry generation 对现有不可变 PackageRelease 应用同一展示选择规则：
历史 `assets/cover.webp`、首张历史图片、标题占位 SVG。生成 generation 不要求重新
发版，不重新编码、复制或改写历史图片及任何 release 对象。

若功能上线前的历史 release 已经使用 `assets/cover.webp`，该对象仍按路径身份作为
显式封面并原样展示。新的有损 profile 只约束功能上线后的可变封面写入，不能反向修改
已经发布的内容身份。

### D-013：不设计旧 cover 路径迁移

仓库维护者在上线前保证现有可变 Draft 与历史 PackageRelease 均未占用
`assets/cover.webp`。实现不扫描或迁移旧草稿，不识别“旧格式封面”，不自动转码，
也不为不存在的数据增加兼容状态和提示。

新规则只约束功能上线后的 cover mutation。历史 release 仍可按首张图片或标题占位图
获得目录缩略图。

### D-014：上传用途只存在于 upload intent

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
`{ url, width, height } | null`；URL 必须由同一已认证 descriptor 的
`contentBaseUrl` 解析。package 详情与精确 release 详情不接收该字段。

Registry Index、publication source、公开 package list、consumer directory 与
consumer publisher 按各自 lineage 显式升级；ReleaseDocument 也升级以冻结旧
normalizer 枚举并接受新的 cover normalizer 字面量。旧 wire 继续受支持且迁移时使用
`thumbnail: null`。上线的新 generation 必须从不可变 release 事实完整 bootstrap，
从而为历史 release 计算首图回退；不能只把缺少 asset 事实的旧 Index 原样迁移。

### D-016：图片加载失败只做当前卡片回退

真实 thumbnail 在浏览器中加载失败时，当前 `PackageCard` 立即显示与无图状态相同的
标题占位 SVG。不自动重试，不把失败写入客户端持久状态、Registry 或服务端，也不把
一个卡片的失败传播到其它卡片。后续页面加载仍按正常 URL 重新请求。

### D-017：整卡保持单链接并使用 Next Image

媒体位与标题沿用现有覆盖整张 `PackageCard` 的同一个 package 详情链接，不创建两个
相同目的地的链接或重复键盘焦点。真实 thumbnail 使用 Next.js `Image` 组件：

- 在相对定位的 `16:9` 媒体容器内使用 `fill` 与 `object-fit: cover`；
- 提供匹配目录一列、两列、三列布局的 `sizes`；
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

### 要求历史 package 重新发布封面版本

拒绝。目录缩略图是 Registry 对现有不可变 release 事实的轻量投影；强制重新发版会
制造没有内容变化的 SemVer、重复审核和 Blob，而历史资源已经足够执行稳定回退。

### 重新压缩历史 cover

拒绝。任何转码都会改变 `blobId`、SHA-256、公开对象和签名内容，违反 PackageRelease
不可变性。

### 为旧无损 cover 增加草稿迁移

拒绝。上线前置条件保证该状态不存在；迁移、兼容校验和修复 UI 都不会服务真实数据。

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

## Consequences so far

- 作者可能需要上传相同原图两次。
- 封面与普通图片必须在服务端使用可验证的不同规范化 profile。
- 普通资源 mutation 必须保护 `assets/cover.webp` 保留路径，封面 mutation 则复用
  现有资源 `assetId`、revision CAS 和删除语义。
- 封面可参与现有内容引用；移除时必须沿用资源删除的原子引用清理和确认交互。
- 目录必须能在不依赖作者配置顺序的情况下选择稳定图片回退，并在完全无图时生成标题
  占位图。
- 标题占位图是 `PackageCard` 的纯展示，不需要进入任何公开 wire schema。
- 首页目录与发布者页共享同一 `PackageCard` 展示；详情页面不受影响。
- 新 generation 可以让历史 release 获得缩略图，但不得改写历史内容对象。
- 上线依赖一次由维护者完成的数据前置检查，应用不承担旧 cover 迁移。
- 上传 intent、ReleaseDocument、publication source、Registry Index、公开列表及
  consumer 目录投影需要各自按既有 Schema lineage 演进。
- Registry Index 只增加一个最终 thumbnail locator；不会因目录封面承载完整 asset
  inventory。
- 缩略图请求失败不会产生新的服务端状态或恢复工作流。
- 卡片继续只有一个主要详情链接；真实缩略图统一由 Next Image 渲染。
- Workshop 图片优化端点归属自己的 Multi-Zone 路径，输出质量固定为 75。
- 目录不引入首卡或首行图片加载优先级特例。
