---
feature: shared-modal-presentation-parity
status: delivered
updated: 2026-09-14
branch: codex/modal-wiki-layout-baseline
commits: f5f075089dc55f49caea4fb74f77889d0aa960d2..949feb8158f210b3768a723848889d7030155de5
---

# Wiki / Workshop 四类 Modal 呈现统一

## Report

**What was built** — Catalog 统一拥有以 Wiki 为基准的人物与 Lore 两类布局。Wiki 人物
resolved/loading 和 Workshop 人物共用图片比例、桌面分栏、移动宽度与高度预算及高度动画；
旧 Wiki 私有比例 helper、几何/动画 CSS 和 Entry 人物独立的 58dvh/24rem 分支已删除。
Lore 保留现有 Wiki 的 top cover，无图条目的阅读尺寸也归到共享 owner。各 app 保留实际字段、
图片 renderer、业务 action 与皮肤，没有增加 app 布局开关或依赖。

人物摘要由实际标题、徽章、按钮与 metadata 撑高，工坊不再预留不存在的 info-grid。
宽度采用稳定的 Wiki 参考，实际摘要高度仅分配垂直空间，避免换行反馈；有真实预算时画像
完整填宽，长图/矮视口允许 contain 留白。超预算摘要可以先读到末尾并停留，再由新 wheel/touch
手势进入正文；复用既有手势起点与 idle 生命周期。compact DOM 提交后的 layout effect 唯一
负责首次正文锚点定位，动画完成不补跳，未增加几何 React state、第二 controller 或补偿 timer。

**Verification** — 最终审查 head 为 `949feb8158f210b3768a723848889d7030155de5`。

| 命令 / 检查 | 最终观察结果 |
| --- | --- |
| `pnpm check --concurrency=1` | PASS，56/56 tasks；包含类型、lint、unit、workflow、WASM 和模块边界检查 |
| `pnpm --filter @daoyuan/catalog test:unit` | PASS，49 files / 341 tests |
| `pnpm --filter @daoyuan/verification exec vitest run tests/module-boundaries.test.ts tests/eslint-module-boundaries.test.ts` | PASS，53 tests；后续完整 check 再次覆盖 |
| `pnpm validate:module-boundaries` | PASS，4004 production sources；后续完整 check 再次覆盖 |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 pnpm exec playwright test e2e/modal-layout-parity.spec.ts e2e/modal-opening-layout.spec.ts e2e/modal-portrait-switch.spec.ts e2e/modal-paint-stability.spec.ts --workers=1` | PASS，最终完整批次 40/40，2.5m，无重跑 |
| `pnpm build:cloudflare` | PASS，5/5 tasks |
| `pnpm build:vercel` | PASS，5/5 tasks |
| 实现提交的 pre-commit `pnpm check:affected` | PASS，44/44 tasks |
| 独立审查及复审 | Spec compliance / correctness / codebase consistency / complexity 全部 PASS，两项 critical 均已关闭 |

浏览器覆盖 390×844、390×720、390×600、1280×900：普通/长图、稀疏/长标题/metadata、
直接矮屏打开与 resize、真实 wheel/touch 摘要阅读、正文/焦点/关闭、Lore 有图/无图、
SSR 已知尺寸、图片失败、Wiki loading handoff 与绘制稳定性；降速性能仍按原阈值验收。
这是本地 Chromium 与触摸模拟的证据，未执行原 Android/TauriTavern 真机显示验证。

早期检查曾出现 Scripts 5s timeout、未改动的 Registry 过期测试 `act(...)` warning，以及
浏览器页面加载超时/一次图片贡献采样断言失败；未放宽阈值或改动这些用例，独立重跑及最新
完整门禁均通过。最终工作树交付只包含本地代码与文档提交，没有 push、deploy 或 release。

**Journey log**

1. 旧实现真实对照显示相同 2:3 图片在 Wiki 为 348px 卡片，在 Workshop 为 370px；后者受
   独立 58dvh 上限限制而留白。几何必须由共同 owner 决定，不能靠 app 覆盖修补。
2. 用户指出 Workshop 没有 info-grid，固定摘要窗口造成 167px 空白；对齐应共享规则而非
   复制不存在的内容占位，因此改为实测摘要参与垂直预算。
3. 独立审查发现摘要高度反向控制宽度的反馈，以及超长摘要末尾被跳过；分别通过稳定宽度、
   既有手势起点和提交后锚点定位修复，没有新增控制层。
4. 保留既有渐进图片同 stage 叠层、loading handoff 与动画完成不二次改写锚点的约束；
   图片 readiness、DOM commit 与用户已看到的画面属于不同边界。
5. 两条私有 CSS 变量单测迁到真实浏览器几何/SSR 验证。仅检查外框 inside 不证明内容可读，
   新回归同时验证 intersection、最后 metadata、正文、焦点和实际操作。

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
  查看此版本”属于 entry 业务动作，沿用同一个无状态 action class。2026-09-14 修订：原实现把该
  动作固定放在 Workshop header 与 badge/title 同行，落在桌面端 controls 预留带（4.25rem）下方，
  与 inset 1rem 的 close 垂直错位；现改为经 `ModalEntryLayout` 的 `controls` slot 由共享 45rem
  viewport 分两轨——桌面端与 close 同轨道渲染、逐像素对齐，移动端仍由 header 与 badge/title 同行
  组合。不得为此新增第二个 controls 容器或把 close 移入业务 header。
- Wiki Lore 的“在道渊 WIKI 中打开”同样属于词条业务动作，按同一 viewport 两轨规则：桌面端随
  Frame 绝对 controls 渲染，`revealContent` 动作属于 cover 相位控制，仍由 Lore header 的无状态
  summary-action 布局组在 badge/title 同行的 inline end 组合。移动端两者都留在 summary-action
  布局组，同时存在时保持 Wiki link → 展开动作的稳定顺序，只有一个动作时仍靠右；Frame controls
  在移动端继续只承载 close。该布局组只负责 flex 排布，不引入 React 组件、controls slot 或状态 owner。
- `revealContent` 使用 Catalog action chrome 的共享强调态 modifier，呈现金色反色背景并保留同一
  hover/focus/active/disabled 语义；Wiki Lore 与 Workshop Worldbook 共用该 modifier，不复制两份
  app-local 强调皮肤，也不增加 stateful action wrapper 或按钮 DSL。

Wiki character embed 是视觉回归基线：迁移后的 desktop/mobile 截图、action 顺序、focus、hover、
pressed/disabled 状态与迁移前一致；“共享”不得反向改造它的产品样式。

### [S2.4] 唯一纵向移动端 Controller

以 Wiki character 当前完整且已有回归覆盖的行为为基准，提取一个 shared vertical cover controller，
由 `CharacterModalShell` 与 `ModalEntryLayout` 直接消费：

- 统一 45rem mobile viewport owner、transition guard、summary anchor 计算与缓存、ResizeObserver
  重测、expand 回顶、scroll anchoring、reduced-motion、focus/inert 语义及 `ModalMedia` 横向手势让行。
  collapse 必须先呈现 compact DOM，再在首次绘制前一次落到最终 summary anchor；transition completion
  只收束 phase/guard，不得再次改写阅读位置。真实 summary/image/viewport 几何后续变化仍由既有
  ResizeObserver 与显式 layout sync 重新锚定，不以 transition timeout 充当第二次 scroll correction。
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
- 展开态 summary 采用内容驱动的 intrinsic block size（人物按 S2.8 以实际摘要参与预算）：隐藏 body 不参与首屏高度，badge/title/
  1–2 行 metadata 只占自身所需空间；cue 通过 Frame 既有 `outsideDialog` slot 位于卡片之外，不参与
  summary/card 高度。删除固定 12rem summary window/min-height。Workshop 的稀疏内容因此紧凑，
  无人为大空白。
- 折叠态继续把剩余空间交给唯一正文滚动区；媒体高度由实际 aspect 与 viewport-relative 上限决定。
  无图 lore/entry 维持单列正文，不启用 cover controller。
- Entry 的 desktop 媒体布局只有两个显式语义：Character/Workshop Character 使用 `side` portrait
  split；Wiki Lore/Workshop Worldbook 使用 `top` landscape stack。两者共享同一媒体、controls、
  preview 与移动端 cover 结构；adapter 不根据瞬时宽高自动切换产品布局。渐进图片 renderer 允许返回
  thumbnail/original 多层，shared Media 必须把这些层叠放在同一 stage，不能把一张图拆成并排子项。
- desktop top cover 的 expanded dialog 继续使用 intrinsic `block-size: auto` 消除首屏空白，但 collapse
  时只有 media 高度承担可见纵向 transition；父 dialog 不再同时插值 auto/fixed block size，避免父子
  flex 几何在各自 duration 结束时二次分配并回弹。mobile 仍保留卡片高度与媒体高度的既有协同动画。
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
  使用共享 variant/index/preview、chrome 与 vertical controller；摘要字段由 Workshop 提供，外部
  摘要窗口按 S2.8 的实际内容高度参与统一预算，不预留不存在的 Wiki 字段；正文仍为 SafeMarkdown 及精确
  `allowedImageUrls`。
- **Wiki lore**：接收受管 Lore images，全部进入 default group，只显示 index switch；desktop 横图
  置顶，移动端继续使用共享 cover；route modal 与 embed 继续共用 `LoreModalShell`，保留 info-grid、
  term links、正文与 route 行为。
- **Workshop worldbook**：所有图片进入 default group，只显示 index switch；desktop 横图置顶，
  移动端继续使用共享 cover；使用共享 chrome/controller 与同一套紧凑内容 skin。regex entry 仍无 modal。

所有 app adapter 都只组合现有业务内容、路由 action 与图片 renderer，不复制 shared state、CSS 或
projection。公共入口只登记跨 workspace 真实需要的叶子，修改后以完整静态 import closure 验证没有
把 Wiki/Workshop runtime 拉入 Catalog client graph。

### [S2.8] Wiki baseline layout ownership amendment

本节取代 S2.5 中实际仍按 app 分叉的尺寸与动画策略，并以现有 Wiki 为基线。人物与 lore
可以具有不同布局；同一类型不得因 Wiki/Workshop 而选择另一套几何实现。

- 人物：提取现有 Wiki 的桌面图文分配、移动宽度/摘要预算、自然画像高度与视口 cap、
  普通换图/收起/展开的共享高度时间线。Wiki resolved/loading 与 Workshop character 共同消费；
  删除 Entry side 的独立 58dvh cap、24rem 宽度与独立 block-size 动画路径。
  普通 2:3 画像在有预算时占满媒体宽度且不裁切；长图或矮视口触及 Wiki 高度预算后的 contain
  留白是允许行为。摘要使用实际标题、徽章、按钮及 metadata 的自然高度：Wiki info-grid 自然
  撑高，Workshop 没有 info-grid 时只包裹真实内容，不保留固定 13/14rem 窗口或 summary min-height。
  复用现有 summary ResizeObserver/锚点测量，在绘制前发布共享摘要尺寸；CSS 仍唯一计算
  图片 cap 和同步 frame/media 高度。宽度沿用 Wiki 的稳定 envelope（原 13rem 参考只约束
  宽度，不保留任何摘要空白），不读取实测摘要高度，避免宽度与换行形成反馈。
  超出视口预算的摘要在内容区滚动，并保留既有 compact cover 高度作为媒体预算下限。
  从摘要内部开始的滚轮 burst / touch gesture 只负责读到摘要末尾，尾随事件不能跳过最后内容；
  在末尾开始的新继续向下手势才进入正文。复用既有 wheel origin/idle 与 touch start origin，
  不新增 state/timer/observer；原有短摘要及显式展开按钮保持现状。正文锚点在真实 compact DOM
  提交后的 layout effect 一次定位，不能在提交前的 rAF 读取旧摘要高度，也不能在动画结束时补跳。
  长标题、折行与字体/视口变化自动重测，不添加
  app 开关、另一观察控制器或 React 几何状态。Loading 复用同一尺寸写入 primitive，
  保留 SSR 的保守尺寸后在首次客户端布局同步到真实 skeleton；图片解码不改变尺寸。
  不同摘要内容的移动端卡片/图片可用高度允许不同，同一规则和同一内容必须得到相同几何。
- Lore：以现有 Wiki Lore 有图 top cover / 无图单列阅读作为共享基线；有图的既有比例和高度上限
  保留（本次拒绝的是人物额外的 58dvh cap），无图宽高规则从 Wiki 移至共享 owner，Workshop
  同步消费。各 app 的实际字段、标题、徽章、业务 action 和内容密度可以不同。
- Catalog 拥有两类布局 CSS 与人物图片比例计算。复用现有 ModalFrame、ModalMedia、
  ModalPortraitControls、useModalVerticalCover 和 ModalEntryLayout。Wiki 人物可保留业务 composition，
  但不再保留另一套几何算法。不引入第二控制器、通用配置 DSL、传递组件或依赖。
- Wiki 人物路由/loading/图片 handoff、横向人物导航、点赞/收藏、分享、偏好，Workshop
  发布图片与正文安全处理，以及 frame focus/Escape/关闭、立绘切换、正文锚点行为保持。
  JSON/API/存储/发布与独立部署契约不变；图片 renderer 仍在 app。
- 验证用真实组件和 owning CSS 对比人物布局，在普通/矮移动视口及桌面验证图片、外框、
  长图 cap、切图与收起/展开；覆盖 Lore 有图/无图、无图正文可读和缺图 fallback。
  保留 Wiki loading 与现有画像交互回归。断言可见区域、画面比例、焦点/正文与滚动位置，
  不断言 CSS 文本、私有类名或重复高度公式。长摘要覆盖 390×600 直接打开及从 844 缩短，
  同时验证标题、图片、预览、展开正文与关闭可见可操作，不以外框 inside 代替可读性。
  合法的极长标题加 metadata 还要通过真实 wheel/touch 读到最后一个 metadata 值并停留，
  再以新手势进入正文，不只验证外框稳定。
- 独立审查额外给出复杂度结论：抽取确有两 app 消费、旧几何实现已删除、未添加重叠层，
  且每项新增接口都有具体消费者。

## [S3] Out of Scope

- 除 S2.8 的内容驱动摘要与统一尺寸预算外，不改变 Wiki character 的视觉设计、业务动作、人物横向导航、URL/偏好语义；不重做 standalone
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

- [x] T17: 固定 Wiki 基线与失败回归 — acceptance: 真实组件浏览器回归在旧 Workshop 人物上因几何分叉失败，并覆盖普通图片填宽、预算允许的长图留白以及稀疏摘要无空白回归 (covers: S2.8)
- [x] T18: 收敛两类共享布局 — acceptance: Wiki 人物 resolved/loading 与 Workshop 人物共用几何及比例计算、摘要自然高度参与预算；Lore 的有图/无图基线共用；旧重复规则删除，业务行为保持 (covers: S2.8; depends: T17)
- [x] T19: 完成行为、工程与视觉验证 — acceptance: focused tests、Wiki loading/portrait E2E、相关 typecheck/lint、module boundaries、根 check 与双平台 build 均完成并如实记录；浏览器覆盖移动/桌面、Lore 与 fallback (covers: S2.8; depends: T18)
- [x] T20: 独立审查并交付 — acceptance: fresh reviewer 分别审查规格、正确性、一致性和复杂度，关键问题关闭，最终文档记录验证与提交范围 (covers: S2.8; depends: T19)
