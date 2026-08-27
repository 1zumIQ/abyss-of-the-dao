---
feature: shared-embed-modal-foundation
status: delivered
updated: 2026-08-27
branch: preview-cf
commits: 130e05ade9cd77cd282fa8c3cd38aaf04ed6d472..39a684f75544d7e5f6915524b85cda1155178de3
---

# Wiki / Workshop 共享 Embed Modal 基础层

## Report

### What built

本次修订完成了共享 Modal 迁移后的完整 consumer/owner 审计，而不是只关闭 Wiki 首次打开时的一段
动画。审计确认两个直接回归来自同一个 `ModalMedia` 所有权缺口：共享 stage 内的 preview trigger
没有填充高度，导致桌面 Wiki 与 Workshop 结构都可能把绝对定位图片压缩到零高；每个 provider image
layer 又无条件执行 reveal，使首次 handoff、thumbnail 和 original 都从半透明状态淡入。既有移动端
Wiki CSS 只遮住了其中一个 viewport，迁移前的 `CrossfadingPortraitImage`、旧 preview CSS 与失效的
presented-pixel test hook 则留下了第二套不可达所有权。

最终由 Catalog 的 `ModalMedia` 完整拥有 `media → stage → preview trigger` 填充几何和唯一 selection
transition。初次打开没有 outgoing，已有 handoff/thumbnail/original 立即以不透明像素呈现；真正切图
才保留稳定 outgoing。image renderer port 现在区分 presentation-ready 与 full-quality load：Wiki
`ProgressiveImage` 在 handoff、thumbnail 或 original 首个可绘制层就报告前者，Workshop 原生图片在
load 时同时报告两者。动画只由一次 selection transition 驱动，reduced-motion、明确失败、fallback、
快速连续选择和预热都从同一状态闭包派生。

独立审查进一步发现渐进 backing 若既不 load 也不 error，会让 `deferOriginal` 永久为真。最终状态机把
“允许完整原图开始”和“允许 outgoing 退出”拆成两个阶段：有界 presentation deadline 只解除原图延迟，
继续保留旧图；thumbnail 或完整原图真正 ready 后才 reveal 并清理 outgoing，完整原图失败才进入既有
fallback。这样既恢复悬挂请求的自愈能力，也不以超时制造空白帧。不可达 Wiki crossfade component、
专用 transition/preview CSS 和死路径测试已删除；仍被 loading surface 使用的 `ModalBackdrop` 保留。
`ModalFrame`、共享 `EmbedModalBridge`、ModalAsset v4、Wiki/Workshop URL、消息协议、访问控制与 iframe
安全边界均未改变。

合并进入 `preview-cf` 时没有照搬来源分支的 provider-specific Registry current-pointer reader。
`preview-cf` 已有通用、private、get-only `blob-read` 能力，因此最终让
`materialized-read-runtime.ts` 直接复用该 owner，并删除 specialized provider、import alias 与重复 port；
`modal-entry.ts` 只保留 exact entry composition。生成器用当前 v53 Catalog 输入重建 ModalAsset v4
manifest；module-boundary 配置按当前 entry 集合去重，并从真实 Workshop exact embed page 增加 G8
递归闭包门，显式排除 Blob write、Publication、Draft、Validation、Review、数据库、Worker/WASM 与
workflow。该有限重构没有增加兼容 reader、migration、dual write 或 pass-through service chain，最终
owner 数量较来源分支更少。

### Verification

测试先在未修复实现上证明回归：桌面 preview trigger/图片为零高度；初始 handoff 存在两个运行中的
image animation；旧 E2E 因已删除 hook 无法进入像素断言。审查补充的悬挂请求回归也先以 2 项失败证明
原图永远不会开始，修复后 Catalog Media 为 7/7，Wiki 渐进图片与 Modal adapter 为 12/12，目标
presented-pixel Playwright 为 8/8。

合并到 `preview-cf` 后重新验证：Catalog focused 为 4 files / 16 tests，Wiki 为 9 / 113，Workshop
为 9 / 89，Scripts 为 1 / 70；module boundaries 覆盖 3492 个 production sources，Workshop exact
embed graph 为 17/17。根 `pnpm check` 为 50/50 tasks，Cloudflare 与 Vercel build 各为 5/5，
新 Vercel 产物的 Wiki route-runtime boundaries 通过，merge pre-commit affected gate 为 40/40。
Cloudflare presented-pixel Playwright 最终为 8/8，关键 RSC/static/final handoff 场景另行重复 3/3。
一次 Vercel dev 运行因 Next `Rendering…` 调试浮层进入模态框外像素采样而为 7/8；一次较早的
Cloudflare 串行运行出现不同的临时时序失败，均未在关键 3/3 与最终整套 8/8 中复现，未通过放宽
断言或修改产品代码掩盖。

浏览器在 Wiki character route-modal 的 `1280×800` 与 `390×844` viewport 验证了非零 Media/trigger
几何、初始图片完整不透明且无 selection animation、大图预览、Escape/click 关闭和触发器焦点恢复；
character embed 也保持非零几何与稳定像素。Lore 链接实测进入 canonical 页面并呈现正文，lore Modal
Frame/close/focus 由代表性组件测试覆盖。独立 reviewer 首轮提出 1 项 High（渐进 backing 永久 pending
时的等待环），失败回归与两阶段 deadline 修复后复核为 resolved。合并范围
`7f432dfb..39a684f75` 的 fresh reviewer 又逐项核查 S1-S5/T1-T13、正确性/安全/数据完整性、代码库
一致性和复杂度，未发现任何 Critical/High/Medium/Low finding；其复杂度结论确认共享 Frame/Media/
Bridge 与 read-runtime 拆分都由多个真实 consumer 或明确只读边界驱动，不构成过度设计。

没有可用的 exact Workshop Registry fixture，因此没有伪造发布数据；Workshop 真实 iframe、真实 Tavern
宿主和目标设备触屏/GPU 验收仍未执行。全程未部署、未 push、未写入 Preview/Production、Registry、
R2 或 CDN。

### Journey

1. 从 Wiki route/embed、Workshop embed 的 Media consumer 反向追踪到 shared CSS、renderer port 和旧
   Wiki crossfade，分别建立 Media、Frame、Bridge 的迁移基线。
2. 先修正语义 E2E 的失效定位，再用桌面/移动几何和浏览器 animation records 固定零高度与首次闪烁，
   避免把视觉回归压成私有 DOM 或精确 CSS 断言。
3. 让共享 Media 接管填充几何和 presentation lifecycle，升级 Wiki/Workshop 两个窄 renderer adapter，
   删除不可达 transition/preview owner，而不移动 Wiki 业务样式或复制 Workshop 状态机。
4. 在来源分支完成 focused、根检查、双平台 build 和桌面/移动/embed 浏览器验证后，独立审查暴露
   pending-without-event 边界；用 fake-timer port 固定两阶段 deadline，再由 reviewer 复核闭环。
5. 合并到 `preview-cf` 时重建当前 v53 manifest，删除来源分支的 specialized pointer reader，复用既有
   generic `blob-read`，补齐 exact page 的递归图门；完整验证与 fresh review 最终确认无兼容成本、
   重复 owner、未解决 finding 或不合理复杂度。

## [S1] Problem

Wiki 已有可在站内 route-modal 与 iframe embed 中运行的人物/世界书 Modal，也已经具备图片切换、
渐进加载、大图预览、移动端手势、焦点圈定和宿主 `postMessage` 协议；但这些能力目前由 Wiki app
内部的 `CharacterModalShell`、`ModalBackdrop`、focus hook、portrait components 与
`EmbedModalBridge` 分散拥有。Workshop 不能跨 app 导入它们，若直接新增 Workshop 专用 Modal 和
bridge，就会形成两套关闭、焦点、图片、错误与 iframe 生命周期实现。

Wiki 的人物 Modal 静态资源当前是 current-only Character asset v3；它只表达 Wiki
`CharacterRecord`，也由 Wiki app 独占 codec。Workshop 的可信正文则位于 exact、不可变、由固定
Registry Index hash 绑定的 ReleaseDocument 中。两种来源没有一个共同的、严格解码的 Modal 输入
边界，因此共享 Frame/Media 仍会被迫理解 app-owned 文档，或者接收未经验证的任意对象。

本功能先交付可直接打开的 Workshop exact entry embed 页，并把 Wiki 已验证的交互能力收敛为
共享基础层。Term Widget 对 Workshop 角色/世界书的索引、高亮和 URL 选择留给下一步；这一阶段不
复制 Widget 路由逻辑，也不把完整 Workshop ReleaseDocument 发送到单条 entry iframe。

## [S2] Design

### [S2.1] 共享所有权与窄入口

共享能力进入 `packages/catalog`，因为它们服务 Catalog/Term Widget 的跨 delivery-unit Modal，
而不是通用业务 Dialog。`packages/ui` 继续只拥有 Button、Dialog、Image adapter 等底层 primitive。
每个运行时入口保持独立静态闭包，不通过新的聚合 barrel 暴露：

| 精确入口 | 唯一职责 | 主要消费者 |
| --- | --- | --- |
| `@daoyuan/catalog/modal/asset` | ModalAsset v4 strict codec 与类型 | Wiki asset writer/reader、Workshop projector/page |
| `@daoyuan/catalog/modal/frame` | dialog/backdrop/关闭/Escape/焦点/scroll lock/overlay scope | Wiki route-modal、Wiki embed、Workshop embed |
| `@daoyuan/catalog/modal/media` | 选择、加载/fallback、预热/切换、大图预览、键盘/触摸 | Wiki character、Workshop character/worldbook |
| `@daoyuan/catalog/modal/styles.css` | Frame/Media 的共享语义样式与响应式布局 | Wiki、Workshop globals |
| `@daoyuan/catalog/embed/ui/modal-bridge` | iframe lifecycle 与共享 close/error sender | Wiki embed、Workshop embed |

Frame、Media、bridge 不导入 Next router、Wiki app、Workshop app、Registry server 或 term index。
两边 app 只组合当前 canonical path、已验证 asset/document、内容 renderer、surface close adapter 与
可选详情链接。由于 Wiki/Workshop 的图片 provider 不同，两个 app 各自用现有
`ProgressiveImage` leaf 绑定共享 Media 的窄 image-renderer port；该平台绑定不拥有选择、预览或
fallback 状态，也不形成第三套 Media。

共享 CSS 只接管 Frame/Media 自己的 BEM selectors。Wiki 人物资料、分享、点赞、收藏、版本切换、
term link 与 route animation 的 app-owned 样式继续留在 Wiki；Workshop Markdown 和语义 badge
继续使用 Workshop 的设计令牌。不得复制一份共享 CSS 到两个 app。

### [S2.2] ModalAsset v4 current-only contract

`ModalAssetV4` 使用统一 Envelope：`{ schemaVersion: 4, data }`，`data` 是严格
discriminated union：

- `type: "wiki"`：保留当前完整 Wiki Modal character JSON，即 `sourceVersion`、完整
  `CharacterRecord` 与 `versionsWithCharacter`；继续验证 source version 必须存在于唯一的
  availability 集合中。
- `type: "workshop"`：表达一个 exact ReleaseDocument entry 的完整 Modal 文档，包含规范化
  `packageId`、exact `version`、`entryId`、`entryType: "character" | "worldbook"`，以及完整
  `document: { displayName, worldbook, images }`。`document` 复用当前共享 Workshop Dymod entity
  schema；Regex 不属于本版 union。

Workshop writer 先通过现有 materialized Registry reader 固定一代 Index，读取 exact
package/version 的不可变 ReleaseDocument bytes，核对 byte length/hash、strict schema、package/
version/artifact/relations 身份后，再选择 exact entry 并编码 ModalAsset v4。它不会把最高 12 MiB、
最多 4096 entries 的完整 ReleaseDocument 传给浏览器，也不会从轻量 Index 摘要或未经验证的公开
projection 猜正文。entry 不存在、类型为 Regex、package withdrawn、release 不存在或任一完整性
校验失败均失败关闭。

Wiki asset writer 原子从 v3 改写为 v4，reader 只接受 v4。其文件仍是内容寻址 JSON；构建同步会
完整重建 asset bytes、hash pathname、manifest references 与所有 reader 的同 checkout 闭包，所以
不保留 v3 reader、migration、alias、双写或 fallback。旧 v3 URL 可留在不可变缓存中，但新 manifest
不再引用它们。Modal Links v2 仍是独立的 Wiki 导航/term-link 资源；manifest reference 形状未变，
因此 Links v2 与 Modal Assets Manifest v2 不升级。

Workshop v4 envelope 只随当前 RSC document 发送，不成为新的 R2 artifact、Registry locator、
数据库字段或公共 API。ReleaseDocument 自身继续维持当前独立 schema lineage；“Modal v4”不得被
实现为 ReleaseDocument v4。

### [S2.3] ModalFrame 与 surface close adapter

`ModalFrame` 统一拥有：

- backdrop 与仅在 pointer down/up 都落在 backdrop 时触发的 dismiss；
- `role="dialog"`、`aria-modal`、可访问名称与固定存在的关闭按钮；
- 打开时聚焦关闭按钮，Tab/Shift+Tab 圈定，关闭后恢复 opener；
- Escape 关闭、页面 scroll lock/replay cleanup、reduced-motion 与 viewport/rem 驱动的响应式布局；
- Media 大图预览等上层 overlay 的焦点 scope。打开 preview 时基础 surface 不参与 Tab 环，Escape
  先关闭 preview；term popover 等更高层 overlay 继续优先消费 Escape。

Frame 只调用 `onRequestClose`，不理解关闭结果：

- Wiki 站内 route-modal 的 adapter 继续交给 `useModalRouteSession` / router / history ownership；
- Wiki embed 与 Workshop embed 的 adapter 都直接调用同一个共享 bridge `postClose()`；
- parent `close-request` 由 bridge 回送 close，宿主仍是 iframe 卸载和 opener focus 恢复的 owner。

Frame 提供有限的 app controls/content slots，使 Wiki 可以保留 back/share/favorite/wiki-link 等现有
controls，Workshop 则只渲染 close 与可选详情链接。不得为 Workshop 增加假的 router/history modal
session，也不得让 bridge import Wiki route adapter。

### [S2.4] ModalMedia

共享 Media 接受按稳定 group id 组织的规范化图片集合，并支持受控或非受控的 active group/index。
Wiki adapter 把现有 male/female/special portrait groups、NAI preference、opening image handoff 与
选择回调投影进该模型；Workshop adapter 使用单一 `images` group。两者都使用图片已有的
`url/theme/tags/comment`，并在可用时保留 width/height/blur/handoff presentation metadata。

Media 统一实现并保留以下可观察行为：

- 当前图片渐进加载；已解码 handoff/thumbnail 作为切换 backing layer；相邻图片有界预热；原图失败
  时只回退当前图片而不破坏整个 Modal；
- 多图 previous/next、group/variant 选择、当前项与总数的可访问状态；切换动画尊重
  `prefers-reduced-motion`；
- 点击/键盘打开全屏大图，关闭后恢复触发按钮焦点；preview 内 ArrowLeft/ArrowRight 切换，Escape
  只关闭 preview；
- 触摸横向 swipe 切换图片、preview 的既有 tap/drag/zoom/pan 语义，以及防止与页面纵向滚动或
  backdrop dismiss 冲突的方向阈值；
- 图片为空时的 app-supplied accessible fallback。Workshop 用 displayName 文本 fallback；Wiki
  继续使用现有 TextAvatar 呈现。

平台 image renderer 只负责把同一个 image source 交给现有 Wiki Cloudflare/Vercel 或 Workshop
Next adapter；Media 状态以 URL identity 为准，不依赖 provider 私有 DOM。测试断言选择、焦点、
导航、fallback 与关闭结果，不断言内部 layer 数量、class、`data-state` 或精确 CSS 值。

### [S2.5] 单一 EmbedModalBridge

把 Wiki app-owned bridge 移到共享精确入口，并让全部 Wiki embed 与新 Workshop embed 直接复用。
bridge 继续使用现有 Envelope v2 `postMessage` 协议，不升级消息版本：

- mount 后设置 `html[data-embed]` 并只发送一次 `ready`；canonical path 变化时发送
  `route-change`；
- 只接受 `event.source === window.parent` 且通过 shared decoder 的 `focus-request` /
  `close-request`；focus request 聚焦当前 dialog，close request 调用共享 `postClose()`；
- 暴露 `postClose()` 与 `postError()`。Error/NotFound surface 只能发送固定、有界、无 raw Error/
  content/session 信息的 error payload；Wiki 与 Workshop error boundary 仍在各自最终 owner 记录
  本地原始异常；
- iframe 向未知 Tavern parent 发送的 lifecycle message 继续使用 `targetOrigin="*"`，因为宿主
  origin 可为任意本地页面且消息不含凭据；接收侧仍以 exact frame window、可信 iframe origin 和
  strict decoder 建立边界。

现有 Term Widget host 在收到 iframe `error` message 时进入与 iframe load-error 相同的可关闭
fallback；这只闭合既有通用协议，不新增 Workshop term target、索引或高亮规则。ready timeout、
sandbox、referrer policy、Permissions Policy 与 auth bridge 不变。

### [S2.6] Wiki 原功能迁移

Wiki character/lore 的站内与 embed shells 改用共享 Frame，character 图片区改用共享 Media；所有
surface 仍共享同一份 Wiki content renderer。Wiki 内部 route-modal 保留原 URL、parallel slot、
opening session、Back/Forward、角色/世界书链接、版本切换、人物顺序导航与关闭语义。

Wiki character v4 reader 先按 union 判别并只接受 `type: "wiki"`；Workshop branch 即使结构有效也
不能进入 Wiki renderer。站内 route-modal 和 character embed 都从同一 manifest reference 与同一
静态 v4 character asset reader 取正文；embed 不再绕过静态资源重新组装一份 app-server-only 完整
character payload。链接资源失败、404 route refresh recovery 与安全诊断保持现状。

Wiki renderer 继续显示完整人物资料、realm、版本、点赞、分享、收藏、term links 与 Wiki-only
controls；“剔除 Wiki 系统”只适用于 Workshop renderer，不能借共享组件删除 Wiki 现有功能。

### [S2.7] Workshop exact entry embed page

新增 canonical embed route：

`/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]`

route params 继续按现有 package ID、SemVer 与 entry ID schema 从不可信字符串解码；非法、非规范、
不存在或 unsupported target 返回 embed 404。页面通过一个 app-owned、read-only、窄 composition
leaf 调用 materialized snapshot + exact verified ReleaseDocument 能力，不引入 Publication、Draft、
Validation、Worker、WASM、Tavern apply 或数据库写入闭包。

`WorkshopModalContent` 只负责 Workshop v4 branch 的投影和内容渲染：

- 标题为 `displayName`，可选 badge 标识「角色」或「世界书」；
- `images` 进入共享 ModalMedia；
- `worldbook.content` 进入现有 Workshop SafeMarkdown，allowed image URLs 精确取本 entity images；
- 可选「在 Workshop 查看此版本」链接指向现有 exact release page，并使用新窗口的
  `noopener noreferrer`，不替换 Tavern 顶层页面；
- 第一版不显示 realm、affiliation 等 Wiki 人物基本信息，也不显示 Wiki 点赞、分享、收藏、版本
  选择、相邻人物导航或 Workshop 安装/Pin/作者管理动作。

页面 canonical path 使用规范化后的 exact embed path；详情链接是独立可选输入，不能借
`route-change` 伪造不存在的 entry detail URL。Workshop embed document 明确发送
`X-Robots-Tag: noindex, nofollow, noarchive` 与允许任意既有 Tavern parent 的
`Content-Security-Policy: frame-ancestors *`；`/workshop/admin/**` 的 `frame-ancestors 'none'` 与
`X-Frame-Options: DENY` 完全不变。Workshop zone flag、primary/embed Cookie fallback、access flag
与 Registry trust root 继续由现有边界执行。

embed scoped loading/error/not-found surface 复用共享 bridge 和可关闭 frame，使合法 document 的
加载失败不会只等待宿主 timeout。错误 surface 不泄漏 package content、Registry locator、hash、
provider URL 或原始异常。

### [S2.8] 架构记录与验证边界

更新 `schema-evolution.md` 登记 ModalAsset v4 的两类 producer/lifecycle、Wiki v3 current-only
rebaseline 与 ReleaseDocument 独立 lineage；更新 `project-structure.md` 的共享入口和 Wiki/
Workshop composition ownership。不得在 AGENTS、临时注释或第二份 ADR 中复制完整设计。

验证按最窄层开始：

- shared codec 的 wiki/workshop success、交叉类型拒绝、v3/future/unknown/Regex 失败关闭；
- Frame/Media/Bridge 的 a11y、focus/close、选择/fallback、preview keyboard/touch 与 lifecycle；
- Wiki writer/reader、静态 manifest route、404 recovery、route/embed close 与现有人物/世界书行为；
- Workshop verified projector、exact route params/404、character/worldbook renderer、安全 Markdown、
  headers 与 access classification；
- packages/catalog、Wiki、Workshop、Scripts 的 focused test/typecheck/lint，module boundaries，根
  `pnpm check`，以及跨两个 Next delivery unit 的 Cloudflare/Vercel builds；可用本地 fixture 时再做
  Wiki/Workshop iframe 的代表性浏览器验证。

## [S3] Out of Scope

- 不在本版修改 term index schema、Workshop term extraction、Widget 高亮/匹配优先级或从 term 到
  Workshop URL 的选择；不发布 Scripts/CDN asset。
- 不新增 Workshop 非 embed entry detail route，不把 release page 的临时展开状态编码进 URL；详情
  链接只到现有 exact release page。
- 不支持 Regex Modal，不渲染完整 Worldbook 配置表、keys、insertion settings、package README、
  CSS、依赖、冲突、安装/卸载、Pin 或 authoring controls。
- 不把完整 ReleaseDocument、Registry Index、artifact bytes 或图片 bytes 内联进 ModalAsset；不新增
  R2 Modal artifact、数据库列、public JSON API 或缓存 lineage。
- 不升级 ReleaseDocument、Modal Links、Modal Assets Manifest 或 Embed message schema；不增加历史
  reader、migration、dual write、alias、fallback 或 Workshop 专用 bridge/media state machine。
- 不改变 iframe sandbox、Permissions Policy、referrer policy、auth/external-attempt 协议、Workshop
  access policy、admin anti-framing、Wiki route URL 或 production deployment。

## [S4] Shared Modal 迁移回归修订

本修订只处理共享 Modal 迁移造成的行为回归，并以迁移前 Wiki 的已验证可观察行为为基线。审计必须
覆盖所有新 owner 及其实际消费者，而不是只修复最先被报告的闪烁：ModalMedia 覆盖 Wiki route/embed
与 Workshop embed；ModalFrame 覆盖 Wiki character/lore route/embed 与 Workshop 正常、loading、
error、not-found surface；EmbedModalBridge 覆盖两边 iframe lifecycle。

### [S4.1] 迁移审计闭包

当前迁移审计确认以下同源问题：

- 共享 CSS 把 `flex: 1` 同时赋给纵向 Media stage 和 stage 内部的 preview trigger，但没有给 trigger
  跨轴高度。Wiki 的渐进图片为绝对定位，因此桌面 trigger 与图片高度收缩为零；后续补丁只在 Wiki
  移动断点补了高度，既遗漏桌面，也没有修复 Workshop 的共享结构。
- `modal-media-reveal` 无条件施加到每一个 main image layer。首次打开时不存在 outgoing image，却仍
  把已解码 handoff、thumbnail 与 original 从半透明状态淡入，造成可见闪烁；切图动画也因此由图片
  provider 的内部 layer 数量偶然驱动，而不是由一次 Media selection transition 驱动。
- 迁移前 `CrossfadingPortraitImage` 的 production consumer 已移除，但组件、专用 transition CSS 和
  自证测试仍然存在；旧全屏预览 CSS 又通过遗留 class 混入共享 preview。当前形成了“共享状态机 +
  不可达旧状态机 + 仍生效旧样式”的分裂所有权。
- 既有 presented-pixel E2E 仍定位迁移前的 `modal-resolved-portrait` hook，已经不能到达最终像素断言；
  Playwright 只有移动 viewport，因而没有守住桌面 Media 的非零几何和大图预览入口。

### [S4.2] 共享填充几何

`ModalMedia` 自己拥有 `media -> stage -> preview trigger` 的完整填充几何；app CSS 只决定 Media
容器尺寸，不为共享内部节点补断点特例。该结构对 Wiki 与 Workshop、桌面与移动端一致。

### [S4.3] 单一 presentation lifecycle

首次呈现没有 outgoing layer，必须立即以完整不透明度显示可用的 handoff/thumbnail/original，不运行
selection transition。只有图片 identity 真正变化且保留了 outgoing layer 时才进入一次 transition；
动画、reduced-motion、失败与 fallback 都由 Media transition owner 收口。

image-renderer port 明确区分“已有可呈现像素”和“完整原图已加载”。Wiki ProgressiveImage 在
handoff/thumbnail/original 首个可绘制层就报告 presentation ready，Workshop 原生图片在 load 时
同时报告两者；共享 Media 等待 presentation ready 后再结束 outgoing handoff，并在结束后才允许
首次原图工作继续，避免用 DOM mount 或任意内部 image animation 猜测像素就绪。若渐进 backing 在
有界期限内既不 load 也不 error，deadline 只解除完整原图的延迟并继续保留 outgoing；thumbnail 或
完整原图任一真正 ready 后才进入 reveal/清理，完整原图失败则进入当前图片 fallback。

### [S4.4] 唯一 production owner

迁移后只保留一个 production transition/preview owner。删除不可达的 Wiki crossfade component、
对应专用 layer CSS 与只验证该死路径的测试；移除旧 preview class 适配和已无消费者的 overlay CSS。
仍被 loading surface 使用的 Wiki ModalBackdrop 及其样式不属于死路径，必须保留。

### [S4.5] 可观察回归门

回归门使用 role/name/focus、URL/history/message protocol、非零可点击几何与 presented pixels；不恢复
私有 DOM test hook，不断言 class、内部 layer 数量或精确 CSS 值。至少覆盖代表性桌面与移动 viewport，
并保持 Frame 的 character/lore close/focus 与 Bridge lifecycle 既有测试通过。

## [S5] 修订范围外

- 不修改 ModalAsset v4、ReleaseDocument、Embed message、term index 或任何持久化/跨进程 schema。
- 不改 Wiki/Workshop URL、route ownership、auth/access、iframe security policy 或 Workshop 文档投影。
- 不重做 Modal 视觉设计，不增加第二套 image cache/transition framework，也不把 Wiki 业务 CSS 移入
  shared package。
- 本地浏览器可以验证 Wiki route/embed；没有 exact Registry fixture 时，Workshop 真实 iframe 与
  Tavern 触屏验收仍明确记录为未执行，不伪造发布数据或进行远端写入。

## Tasks

- [x] T1: 以失败回归固定共享 contract 与交互边界 — acceptance: tests 在当前代码上分别证明缺少 ModalAsset v4 wiki/workshop union、共享 bridge、Frame close/focus 和 Media selection/preview，并只断言用户可观察结果 (covers: S2.2-S2.5)
- [x] T2: 实现 ModalAsset v4 codec 并原子升级 Wiki static character writer/reader — acceptance: generator 只写 v4 wiki envelopes，v3/future/workshop branch 在 Wiki reader 失败关闭，content-addressed manifest closure 重建且 Links/Manifest 版本不变 (covers: S2.2, S2.6; depends: T1)
- [x] T3: 提取共享 ModalFrame、ModalMedia、styles 与 image-renderer port — acceptance: Wiki character/lore route-modal 与 embed 使用同一 Frame，Wiki character 与 Workshop adapter 可使用同一 Media；关闭、focus restore、Escape/overlay precedence、图片切换/fallback/preview/keyboard/touch 和 responsive behavior 通过回归 (covers: S2.1, S2.3, S2.4, S2.6; depends: T1)
- [x] T4: 移动并闭合单一 EmbedModalBridge — acceptance: Wiki 全部 embed 与 Workshop composition 从同一 exact shared entry import；ready/route/focus/parent-close/iframe-close/error 通过 shared tests，Widget 对 error 进入既有 fallback，消息协议与 iframe security attributes 不变 (covers: S2.1, S2.5; depends: T1)
- [x] T5: 让 Wiki character embed 复用 v4 static asset reader — acceptance: route-modal 与 embed 使用同一 manifest character reference/codec，alias redirect、canonical path、missing-version、asset 404 refresh 与 Wiki 全功能 renderer 保持 (covers: S2.2, S2.6; depends: T2-T4)
- [x] T6: 实现 Workshop verified entry projector 与 exact embed route — acceptance: 一代固定 Index + hash-bound ReleaseDocument 只投影 exact character/worldbook 到 v4；非法/缺失/Regex target 失败关闭，route closure 不含 Publication/Draft/Worker/WASM/Tavern mutation (covers: S2.2, S2.7; depends: T2-T4)
- [x] T7: 实现 WorkshopModalContent 与 embed scoped states/headers — acceptance: 页面只显示语义 badge、displayName、共享 Media、SafeMarkdown content 与可选 exact release link；无 Wiki realm/点赞/分享/收藏或 Workshop install actions，error/not-found 可关闭且 noindex/frame policy 正确 (covers: S2.4, S2.5, S2.7; depends: T6)
- [x] T8: 更新稳定架构并完成工程验证 — acceptance: schema/project structure 与最终 ownership/lifecycle 一致；focused suites、相关 workspace typecheck/lint、module boundaries、`pnpm check`、Cloudflare/Vercel builds 记录 PASS/FAIL/PRE-EXISTING，未执行部署或远端写入 (covers: S2.8, S3; depends: T2-T7)
- [x] T9: 完成 fresh independent review 并处理发现 — acceptance: reviewer 对全部 acceptance criteria、correctness/security/data integrity、route closure、codebase consistency 与测试缺口无未解决 critical finding；修复后重跑受影响验证并记录最终 range (covers: S1-S3; depends: T8)
- [x] T10: 建立完整迁移审计与失败回归 — acceptance: consumer/owner matrix 覆盖 Media/Frame/Bridge；当前代码至少在首次呈现稳定性、桌面非零 Media/preview 几何和 stale presented-pixel gate 上失败，Frame/Bridge 代表性路径有基线结果 (covers: S4.1-S4.5)
- [x] T11: 收敛共享 Media 的几何与 presentation lifecycle — acceptance: shared stage/trigger 在 Wiki/Workshop 结构中自行填满容器；首次呈现不触发 selection fade，切图只在 presentation ready 后结束 outgoing；渐进 backing 永久 pending 时有界 deadline 只启动完整原图而不清 outgoing；reduced-motion/失败/fallback 不等待动画事件；两个 app 使用同一 port (covers: S4.1-S4.3; depends: T10)
- [x] T12: 清除迁移遗留的重复 owner 并闭合回归门 — acceptance: 不可达 Wiki crossfade 与旧 preview overlay 路径被移除，loading backdrop 保留；语义 E2E 覆盖桌面/移动 Media 像素、preview open/Escape/focus restore，既有切图 presented-pixel 与 Frame/Bridge suites 通过 (covers: S4.4-S4.5; depends: T11)
- [x] T13: 完成跨消费者验证与 fresh independent review — acceptance: Catalog/UI/Wiki/Workshop focused suites、typecheck/lint/boundaries、根 check 与两条 build 记录结果；浏览器覆盖 Wiki character/lore route 与 embed，reviewer 无未解决 critical/high finding，未执行部署或远端写入 (covers: S4-S5; depends: T10-T12)
