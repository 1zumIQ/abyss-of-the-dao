---
feature: shared-modal-presentation-parity
status: in-progress
updated: 2026-08-28
branch: dev-cf
commits: 14724ab91..HEAD
---

# Wiki / Workshop 四类 Modal 呈现统一

## Report

### 2026-08-28 follow-up checkpoint

- 最新视觉验收把 shared cover lifecycle 扩展到 desktop top-landscape entry：Wiki Lore 与 Workshop
  Worldbook 向下滚动缩小顶部横图，正文回到顶部时恢复大图；desktop Character side 保持静态。
- 已定位无图 Lore 空白根因：移动端 body 隐藏 selector 没有限定 cover-active，导致没有 media/controller
  的纯文本词条也永久隐藏正文。修复把正文隐藏严格收敛到 controller 激活态。
- Workshop 紧凑 header 通过 summary render action 接收同一个 `revealContent`，可显示金色反色右箭头；
  不复制 collapse 状态、锚点或事件处理。实现与聚焦测试已通过，完整门禁和 fresh review 待收口。

### 2026-08-28 complete

- Catalog 现在唯一拥有 character/default-only 图片投影、portrait controls、无状态 action chrome、
  Media selection 与 45rem vertical cover controller。四类 modal 只保留数据、renderer、业务 action 与
  skin adapter；旧 Wiki controls/preview/mobile viewport、旧 Entry collapse hook 和重复 CSS 已删除，
  没有 facade、兼容 alias、第二份 selection 或纵向状态机。
- Character desktop 保持 portrait 左右布局；Wiki Lore 与 Workshop Worldbook 显式选择 landscape 顶部
  布局。渐进 thumbnail/original 在同一个 grid stage 重叠，关闭了 Lore 一图左右分裂问题。Workshop
  外链与 badge/title 同行，Frame 右上 controls 只保留 close；移动端 cue 位于视觉卡片外，并通过
  `aria-owns` 保持在 modal 可访问性语义范围内。
- Workshop 的有意分叉只是一层暖金色业务 skin 和内容驱动的紧凑摘要，没有固定摘要高度、额外
  breakpoint 或 app-local anchor。393×852 首屏实测 dialog `x=10, y=135.9, w=373, h=554.2`、媒体
  `h=494`、摘要 `h=30`；cue 位于卡片下方。展开后 dialog `y=12, h=828`，正文成为唯一滚动区。
  1280×720 实测 dialog `x=96, y=24, w=1088, h=672`，Workshop action 与 header 同处约 `y=45`。
- Wiki Lore 1280×720 实测 dialog `w=960, h=672`、顶部媒体 `w=958, h=416`；thumbnail/original rect
  与 grid cell 完全一致，只显示一张完整横图。Wiki Lore 393×852 实测 dialog `w=373, h=384.6`、媒体
  `w=371, h=209.9`，cue 同样在视觉卡片外。Wiki Character desktop/mobile 基线和既有业务动作保持。
- 经明确授权执行 v53 managed image apply：665 sources，48 objects uploaded，641 sources skipped，最终
  manifest 745 entries。随后同一 `--dry-run --verify-content` 为 0 objects would upload、665 skipped；
  `pnpm build:data` 成功且二次生成 hash 不变，24/24 sect 图片进入 Lore file v3 managed closure。
- 完整验证通过：Catalog 38 files / 237 tests；Workshop 516 files / 3930 tests；Wiki 237 passed + 5 skipped
  files、1571 passed + 34 skipped tests；相关 typecheck/lint、`pnpm check:affected`（40/40）、`pnpm check`
  （50/50）、module boundaries（3495 production sources）、`pnpm build:cloudflare`（5/5）与
  `pnpm build:vercel`（5/5）。真实浏览器验收四类布局、index/variant/preview、collapse/expand、正文滚动
  均通过，console 无业务 warning/error。未 push、deploy 或 release。
- 独立审查确认 `side | top` 是唯一新增布局语义，grid layering 直接修复 renderer 双层图片，Workshop
  header 与外置 cue 均复用既有 owner，没有新增 provider、配置 DSL、并行布局 owner 或额外状态机；
  correctness、data integrity、架构一致性及复杂度没有剩余 finding。审查指出的 card 外 cue 语义边界
  已用 Frame 的窄 `dialogAriaOwns` 关系关闭，并由组件测试覆盖。

## [S1] Problem

`shared-embed-modal-foundation` 已统一 ModalAsset、Frame、Media 与 Bridge，
`shared-entry-modal-layout` 已统一 Workshop entry 与 Wiki lore 的基础布局，但当前共享边界仍停在
“底层容器”，没有拥有一个完整的 modal 呈现系统。四个目标 surface 因此形成三类可见分叉：

- Wiki character 在 app 内独占 portrait index/variant/hover-or-tap preview；Workshop character 把
  所有图片压进一个 `images` group，退回 `ModalMedia` 的通用箭头与圆点。Wiki lore 与 Workshop
  worldbook 也没有使用同一套 index switch。
- `ModalFrame` 只提供 class slot。Wiki character 使用圆形 icon-button chrome，Workshop 则同时出现
  长文本详情链接和共享方形关闭按钮；Wiki lore 又借用 character 命名的样式。
- Wiki character 与 shared entry 各自拥有一套移动端封面/摘要锚点状态机（45rem/840ms 与
  40rem/700ms）。共享 Frame 在窄屏把 backdrop 底部对齐，Wiki 通过 app CSS 单独改回居中；
  Workshop 没有该覆盖。shared entry 还用固定 12rem summary window，导致只有 badge、名字和一两行
  基本信息的 Workshop 首屏仍出现截图中的大块空白，并在矮视口靠近或越出可见中心。

Wiki lore 另有数据闭环缺口：v53 `images.json` 已包含 24 个 `sect` 实体及 24 张 map 图片，当前均可
按实体名精确匹配 Lore title，但图片发现、受管 R2 manifest、LoreRecord、Lore file artifact 与 Wiki
modal 都只接通了 character 路径或完全无 images 字段。仅给 `LoreModalShell` 补 media prop 会绕过现有
受管图片与完整性边界，不能构成可交付功能。

本特性的目标是：以当前 Wiki character embed 的可见样式与交互为基准并保持它不变，把恰好可复用
的 portrait controls、顶部 action chrome 和纵向移动编排提升为 Catalog shared owner，再由四类 modal
作薄投影；同时完成 Wiki lore 图片从 source 到公开 renderer 的受管资源闭环。不得通过 app-local
覆盖、第二套 active state、兼容 alias 或配置 DSL 伪装统一。

## [S2] Design

本 spec 是两个已交付 spec 之上的增量，并只取代以下局部决定：

1. 取代 `shared-entry-modal-layout` [S2.2] 中 entry 私有 40rem collapse hook 的所有权；纵向封面/
   摘要编排改由 Character 与 Entry 真实共用的一个 controller 拥有。
2. 取代其 [S2.4] 中 Workshop 所有图片进入单一 `images` group 的投影；character 与 worldbook
   分别采用下述 character/default-only 规则。
3. 取代其 [S2.5]/[S3] 中不迁移 Wiki character modal 的范围限制；只迁移通用呈现与纵向编排，
   不迁移人物路由、横向人物导航或 Wiki 业务动作。

既有 Frame/Media/Bridge、安全协议、Workshop ReleaseDocument 宽高投影、正文 renderer、路由与
iframe contract 继续有效，旧 spec 的交付记录不重写。

### [S2.1] 图片投影只有两个规则

在 `packages/catalog` 的 modal presentation 叶子中建立一个纯投影 owner，只读取现有图片的
`theme`，不修改 Workshop Authoring、DYMOD、ReleaseDocument、ModalAsset 或 Wiki character
ModalAsset 的原始数据：

- **Character（Wiki + Workshop）**：精确 `female` 进入 `female`，精确 `special` 进入
  `special`，其余任何 theme（包括 `default`、`nai`、`wedding`、`real`、`swimsuit`、`tarot`
  以及未来/自定义值）全部进入 `male`。只把实际有图片的 female/special 变体交给控件；切换变体
  时 index 回到该组第一张。Wiki 继续在投影前执行现有 NAI 用户偏好过滤，以保证 Wiki character
  可见行为不变。
- **Default-only（Wiki lore + Workshop worldbook）**：忽略 theme，把所有可见图片保持原顺序放入
  一个 default group；多图只显示 index switch，绝不显示 character variant switch。
- 无图时不渲染媒体；单图时不渲染无意义的 index/variant 控件。投影函数不强迫 default-only
  consumer 构造空的 `male/female/special` Record，也不在两个 app 内保留重复 mapper。

### [S2.2] 共享 Portrait Controls

新增精确 Catalog modal 入口，迁移当前 Wiki character modal 已验证的 portrait controls，而不是
为 Workshop 重写近似实现：

- 共享 index switch、character variant switch、拖动提交、desktop hover preview、mobile tap
  preview、退出/切换后的 preview 清理，以及对应的语义 CSS。四类 modal 使用同一个结构和状态语义；
  旧 `c-character-modal__portrait-*` 中纯 modal 能力迁出后删除，standalone character page 的独立
  skin 保持 app-owned。
- `ModalMedia` 继续唯一拥有 active group/index、图片预热、全屏 preview、键盘/触摸切换与手势认领。
  controls 通过既有 `renderControls` port 读取/提交 selection；不得复制第二份 selection state 或用
  effect 双向同步。
- 共享控件接收窄的 preview-image renderer adapter。Wiki adapter 继续提供现有压缩 thumbnail、blur
  与 opening handoff；Workshop 使用已验证 URL 与尺寸。Catalog 不 import Wiki `ProgressiveImage`、
  Next router 或 Workshop runtime。
- `ModalMedia` 的通用箭头/圆点保留给其他合法 consumer；本 spec 的四类 modal 均显式使用共享
  portrait controls。

### [S2.3] 共享顶部 Action Chrome

`ModalFrame` 继续唯一拥有 controls 容器、close、focus containment、Escape 与 backdrop dismissal。
Catalog modal styles 提取当前 Wiki character 的圆形 action chrome（尺寸、icon、边框、背景、阴影、
间距及交互态）为一个无状态语义 primitive：

- Frame 自己渲染的 close 直接采用该 primitive；app slot 中的动作也采用同一 primitive。
- Wiki character/lore 继续决定 Wiki link、back、share、favorite 等业务动作及其状态；Workshop 只决定
  “在 Workshop 查看此版本”外链。Workshop 详情动作改为与 Wiki 相同的 icon-only chrome，同时保留
  可访问名称、title、精确 href、`target="_blank"` 与安全 `rel`。
- 四类 modal 的 action hitbox、视觉皮肤和排布由同一 owner 提供；不新增 stateful `ModalChrome`
  wrapper、多态按钮 DSL，app 只保留 action-specific 内容与业务状态。
- Frame 绝对 controls 只承载 close 与真正属于 modal chrome 的全局动作。Workshop 的“在 Workshop
  查看此版本”属于 entry 业务动作，沿用同一个无状态 action class，但由 Workshop header 与
  badge/title 同行组合；不得为此新增第二个 controls 容器或把 close 移入业务 header。

Wiki character embed 是视觉回归基线：迁移后的 desktop/mobile 截图、action 顺序、focus、hover、
pressed/disabled 状态与迁移前一致；“共享”不得反向改造它的产品样式。

### [S2.4] 唯一纵向移动端 Controller

以 Wiki character 当前完整且已有回归覆盖的行为为基准，提取一个 shared vertical cover controller，
由 `CharacterModalShell` 与 `ModalEntryLayout` 直接消费：

- 统一 45rem mobile viewport owner、transition guard、summary anchor 计算与缓存、ResizeObserver
  重测、transition 完成后的最终几何 re-snap、expand 回顶、scroll anchoring、reduced-motion、
  focus/inert 语义及 `ModalMedia` 横向手势让行。
- cue click 或向上滚轮/触摸意图 collapse；折叠正文回到顶部后继续下拉 expand。切换当前图片或图片
  比例后保留当前 compact/expanded 意图并重新锚定，不漂到正文中间。
- controller 只拥有纵向 cover/summary/body 生命周期，并以 refs/handlers/state 的窄接口供 shell
  组合。Wiki 人物间横向 swipe、route/cache/prefetch、分享与弹层仍由 Wiki app 拥有，不进入 Catalog。
- Character 与 Entry 迁移后删除 `use-modal-entry-collapse.ts` 及 Character 内重复的纵向状态/handlers；
  不保留 facade、兼容 hook 或隐藏的第二状态机。

### [S2.5] 共享居中与内容驱动几何

Frame/Entry shared CSS 是四类 modal 窄屏几何的唯一 owner：

- backdrop 在 desktop/mobile 都把未超过可用高度的 dialog 置于可见区域中心，并保留安全 viewport
  inset；移除 Wiki `mobile-backdrop.css` 对该行为的 app-local复刻。dialog 超过可用高度时仍完整受
  viewport/root-relative 上限约束，不靠固定 top/bottom pixel offset。
- 展开态 summary 采用内容驱动的 intrinsic block size：隐藏 body 不参与首屏高度，badge/title/
  1–2 行 metadata 只占自身所需空间；cue 通过 Frame 既有 `outsideDialog` slot 位于卡片之外，不参与
  summary/card 高度。删除固定 12rem summary window/min-height。Workshop 的稀疏内容因此紧凑，
  无人为大空白。
- 折叠态继续把剩余空间交给唯一正文滚动区；媒体高度由实际 aspect 与 viewport-relative 上限决定。
  无图 lore/entry 维持单列正文，不启用 cover controller。
- Entry 的 desktop 媒体布局只有两个显式语义：Character/Workshop Character 使用 `side` portrait
  split；Wiki Lore/Workshop Worldbook 使用 `top` landscape stack。两者共享同一媒体、controls、
  preview 与移动端 cover 结构；adapter 不根据瞬时宽高自动切换产品布局。渐进图片 renderer 允许返回
  thumbnail/original 多层，shared Media 必须把这些层叠放在同一 stage，不能把一张图拆成并排子项。
- 共享布局负责 containment，Wiki/Workshop CSS 只保留颜色、字体、badge 与业务内容 skin，不再各写
  breakpoint、backdrop centering 或 anchor geometry。这里的统一不要求四类 modal 像素级同构：Workshop
  可在同一 intrinsic summary 结构上保留有意的紧凑内容密度（较短的文字区、克制的间距与字号层级），
  但不得用固定高度、另一套移动断点或 app-local 锚点状态机制造分叉。

在 390×844 与 1280×720 验收：所有状态满足 dialog 完全位于 viewport；未触及 max-height 的稀疏
Workshop 首屏上下可用间隙差不超过 2px，并且 summary 不再保留与内容无关的固定空白。

### [S2.6] Wiki Lore 受管图片闭环

把 `images.json` 的 `sect` entity 接入现有受管 Catalog 图片链，而不是直接把可变上游 URL 交给
public renderer：

1. 图片发现保留 entity kind，并分别解析 character 与 sect。character 继续按精确名/alias 归一；
   sect 必须按 Lore title 精确且唯一归属。未知、重复或歧义 entity 失败关闭。当前 v53 的 24 个
   sect/24 张 map 图片必须全部闭合，不能静默丢弃。
2. Image Asset Manifest 保持 current-only v6 及既有 `{ version, name, index }` wire shape；`name` 明确
   表示解析后的 canonical Catalog entity name（character 为 alias 归一后的 canonical name，sect 为
   精确 Lore title）。source discovery 在内存中保留 character/sect 分区，并在 flatten/manifest 前
   强制两个领域的 canonical `(version, name, index)` owner 互斥，即使 source URL 相同也失败关闭；
   只有真实出现必须允许的跨领域同名 owner 时才演进 discriminator，不为当前不存在的 collision
   预存 `entityType`。实际 immutable object key/URL 继续使用既有 `characters/images/v1` 物理
   namespace，不能为改名批量搬迁已发布资源或再造 lore 同步器；架构文档把该稳定路径的语义校正为
   Catalog managed images，既有 CDN/优化/清理安全边界不分叉。
3. 从现有 character domain 中提取恰好可复用的 managed image asset schema/type 到
   `@daoyuan/catalog/images`，CharacterImage 与 Lore image 复用它，再附加 source theme/tags/comment。
   `LoreRecord.images` 是当前最终 shape；`LoreData.schemaVersion` 从 1 升 2，Lore detail file Envelope
   从 v2 升 v3，旧版与 future 版继续失败关闭。Lore index 保持 v2，不携带列表页不消费的大图数据；
   Character artifact、ImageIndex v2、ModalAsset v4、Modal Links 与 Search schema 均不变。
4. Catalog build 用同一 manifest projector 生成 character/lore managed images，并校验 source kind
   routing、canonical usage name/index、source URL、R2 variants、尺寸、LQIP 与 OG closure。Wiki
   query/server projection 把 images
   交给 `LoreModalShell`；character/lore query 复用一个 app-local asset-origin URL projector，保证
   Preview/Production origin 规则不分叉。modal 只投影一个 default group，使用共享 index switch 和
   既有渐进图片 adapter。
5. agent Markdown、search、term summary 与 public SafeMarkdown allowlist 不因结构字段自动获得新能力；
   逐一验证真实消费者。Lore 主媒体直接经受管图片 renderer 展示，不把 source URL 注入正文，也不
   放宽 Markdown URL policy。

图片同步分为明确的操作门：实现和测试后先运行
`pnpm sync:images:r2 --version v53 --dry-run --verify-content`；这是只读 preflight，并保留 v49-v52
既有 usages。实际运行 `pnpm sync:images:r2 --version v53 --verify-content` 会 upload/repair R2 并写
最终 manifest，必须再次取得用户对精确 R2 目标的显式授权；批准本 spec 或批准本地代码实现不自动
授权远端写入，且不使用 `--force`。apply 后用同一 dry-run 证明零计划上传和幂等，再 byte/diff 校验
生成闭包。

### [S2.7] 四类 Adapter 与保留行为

- **Wiki character**：改用共享分组、controls、chrome 与 vertical controller；保留当前 NAI 偏好、
  portrait URL、compressed preview/handoff、normal route/embed 同构、人物横向导航、分享/收藏/点赞/
  popover 等全部可观察行为与视觉。
- **Workshop character**：从 exact signed ReleaseDocument entry 的现有图片投影 male/female/special，
  使用共享 variant/index/preview、chrome 与 vertical controller；底部摘要使用 Workshop-owned 的紧凑
  内容 skin，在同一共享几何中追求更短且视觉平衡的文字空间；正文仍为 SafeMarkdown 及精确
  `allowedImageUrls`。
- **Wiki lore**：接收受管 Lore images，全部进入 default group，只显示 index switch；desktop 横图
  置顶，移动端继续使用共享 cover；route modal 与 embed 继续共用 `LoreModalShell`，保留 info-grid、
  term links、正文与 route 行为。
- **Workshop worldbook**：所有图片进入 default group，只显示 index switch；desktop 横图置顶，
  移动端继续使用共享 cover；使用共享 chrome/controller 与同一套紧凑内容 skin。regex entry 仍无 modal。

所有 app adapter 都只组合现有业务内容、路由 action 与图片 renderer，不复制 shared state、CSS 或
projection。公共入口只登记跨 workspace 真实需要的叶子，修改后以完整静态 import closure 验证没有
把 Wiki/Workshop runtime 拉入 Catalog client graph。

## [S3] Out of Scope

- 不改变 Wiki character 的视觉设计、业务动作、人物横向导航、URL/偏好语义；不重做 standalone
  character page，也不把 Wiki 产品系统搬进 Catalog。
- 不修改 Workshop Authoring theme 输入、DYMOD、ReleaseDocument、签名、Registry、ModalAsset 或
  iframe message contract；theme 只在 presentation 投影。
- 不增加通用 modal 配置 DSL、provider、第二 selection state、兼容 alias、历史 reader、migration、
  dual write 或 speculative consumer。
- 不为 lore 图片增加正文 Markdown 注入、搜索卡片缩略图、分享 OG、gallery、Term Widget 索引或
  新公开 API；这些需独立需求。
- 本流程不自动 push、deploy、release、清理 R2 或写 Production。v53 managed image/R2 apply 仅在
  preflight 后按 [S2.6] 单独显式授权；若未获授权，流程必须如实停在可复现的外部阻塞点，不宣称
  完整交付。

## Tasks

- [x] T1: 以失败测试冻结共享呈现与 Lore 图片契约 — acceptance: Catalog 测试覆盖两种图片投影、
  portrait index/variant/hover-or-tap preview、唯一 vertical controller 五项核心行为与 action 语义；
  Workshop fixture 覆盖 `default/nai/wedding/female/special` character 和 default-only worldbook；Lore
  artifact/manifest 测试要求跨领域 canonical owner collision 失败关闭与 managed images；先保存 Wiki
  character desktop/mobile 视觉基线，新增行为测试在当前代码上按预期失败 (covers: S2.1-S2.7)
- [x] T2: 完成通用 managed image 与 Wiki Lore 数据闭环 — acceptance: sect 按 Lore title 精确唯一
  解析；sync/build 共用分 kind source closure，跨领域 canonical owner collision 在写 v6 usage 前失败；
  既有 character URL/key 不变；LoreData/Lore file 当前 schema 携带 managed images，index 不膨胀；
  未知/歧义/stale/missing usage 失败关闭，相关 consumer 与生成测试通过 (covers: S2.6; depends: T1)
- [x] T3: 提取 shared image projection 与 portrait controls — acceptance: 四类 modal 只调用一个
  mapper/controls owner；Character 非 female/special 全归 male，default-only 无 variant；ModalMedia
  仍是唯一 selection，Wiki 原有 preview/drag/tap 行为与 adapter 保留，app-local 重复实现和通用 CSS
  已删除且 focused Catalog/Wiki/Workshop 测试通过 (covers: S2.1, S2.2, S2.7; depends: T1)
- [x] T4: 统一 action chrome — acceptance: Frame close 和四类 app actions 使用同一无状态圆形 primitive；
  Wiki character 可见 chrome 不变；Workshop 外链为 icon-only 且 href/target/rel/accessible name 正确；
  没有新增状态层、button DSL 或 app-local 基础按钮皮肤 (covers: S2.3, S2.7; depends: T1)
- [x] T5: 提取唯一 vertical controller 并修复共享几何 — acceptance: Character/Entry 直接使用同一
  45rem controller，旧 entry hook 与 Character 重复纵向逻辑删除；collapse/expand、最终几何重钉、
  media gesture、reduced motion、focus/inert 通过；shared backdrop 居中且 intrinsic summary 删除固定
  12rem 空白，Wiki app 不再复刻 centering (covers: S2.4, S2.5, S2.7; depends: T1)
- [x] T6: 接通四类 modal adapter — acceptance: Wiki character normal/embed 输出保持基线；Workshop
  character 显示 character controls；Wiki lore 与 Workshop worldbook 只显示 index switch；无图/单图
  回退、正文滚动、term links、SafeMarkdown allowlist、路由与业务 action 均保持；Workshop 的紧凑摘要
  在共享 intrinsic 几何上实现且没有第二套 breakpoint/anchor，完整 import closure 没有跨 app 依赖
  (covers: S2.1-S2.7; depends: T2-T5)
- [x] T7: 执行受管资源 preflight 与显式 apply gate — acceptance:
  `pnpm sync:images:r2 --version v53 --dry-run --verify-content` 记录精确新增/复用/修复计划且不写远端，
  v49-v52 usages 保持；取得单独授权后才执行不带 `--force` 的 v53 R2/manifest apply，随后同参数
  dry-run 为零计划上传，24/24 sect 图片均有 v6 managed closure、既有 character keys/URLs 不变、
  生成 artifact deterministic；若未授权则记录为阻塞且不勾选本任务
  (covers: S2.6, S3; depends: T2)
- [x] T8: 完整工程与浏览器验证 — acceptance: focused tests/typecheck/lint、module boundaries、根
  `pnpm check`、Cloudflare/Vercel builds 记录 PASS/FAIL/PRE-EXISTING；390×844 与 1280×720 验收四类
  surface，Wiki character 与实施前截图一致，Workshop 稀疏 summary 居中/contained 且无固定空白，
  portrait preview/index/variant 与 anchor 手势可用；未执行未授权 deploy/push (covers: S2.1-S3;
  depends: T6, T7)
- [x] T9: 独立审查交付范围 — acceptance: fresh reviewer 对 `<base>..<head>` 分别给出 spec compliance、
  correctness/security/data integrity、codebase consistency 与 complexity 结论；明确证明 owner 数减少，
  未以 adapter/props/facade/第二状态机换取表面复用；所有 finding 在 finalize 前关闭
  (covers: S2.1-S3; depends: T8)
- [x] T10: 修复无图 Lore 正文空白 — acceptance: cover body 隐藏只作用于 controller 激活的媒体词条；
  无图 Wiki Lore/Workshop entry 在 mobile/desktop 都直接显示正文且不出现无效 cue
  (covers: S2.5, S2.7; depends: T6)
- [x] T11: 扩展 desktop landscape cover — acceptance: Wiki Lore/Workshop Worldbook 复用唯一 controller，
  向下滚动缩小顶部横图、正文回顶恢复；desktop Character side 不激活，reduced motion/focus/inert/preview
  保持同一语义；Workshop header 的金色反色右箭头调用同一个 reveal action
  (covers: S2.3-S2.5, S2.7; depends: T5, T10)
- [ ] T12: 跟进验证与独立复杂度审查 — acceptance: 无图 Lore、Workshop header arrow、Wiki Lore 和
  Workshop Worldbook desktop scroll lifecycle 通过组件与真实浏览器验收；fresh reviewer 确认没有第二
  controller、第二 anchor、app-local gesture 或不合理 render API，所有 finding 在 finalize 前关闭
  (covers: S2.1-S3; depends: T11)
