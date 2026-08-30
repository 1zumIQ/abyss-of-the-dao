---
feature: shared-entry-modal-layout
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: 3fadf56e163de558108b893356341c071126cdcb..d932491260e12ee5027083b59b708a67ed6a6993
---

# 共享 Entry Modal 布局（Workshop embed + Wiki lore）

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — 新增精确共享入口 `@daoyuan/catalog/modal/entry`，由一个
`ModalEntryLayout` 组合既有 Frame/Media，并统一拥有 split/单列布局、唯一正文滚动区、移动端封面
收缩编排和响应式可访问性。Wiki lore 不再借用 character 根类：通用 dialog 自己恢复命中表面，
Lore skin 明确拥有 chrome tokens、控制按钮几何、sticky 画布、分隔线和 loading 中和规则；正常
route modal 与 embed 继续使用同一结构。Workshop 采用同一布局，并从已验签 ReleaseDocument asset
精确投影可选宽高，让首屏直接使用真实图片比例；无匹配资产或无图 entry 仍走单列/默认比例回退。

**Verification**

- PASS — `pnpm check`：50/50 tasks；Catalog 37 files / 227 tests，Wiki 238 files passed + 5 skipped /
  1597 tests passed + 34 skipped，Workshop 516 files / 3926 tests，其他工作区检查同时通过。
- PASS — Catalog、Wiki、Workshop focused unit suites，以及三者 typecheck/lint；共享 entry 新测试覆盖
  split/单列、首帧 aspect、渐进 wheel/touch、media 手势仲裁、最终几何重钉、reduced motion、移动端
  `inert`/focus wrap 与桌面语义。
- PASS — `pnpm validate:module-boundaries`：3494 个 source；新公共入口只有 Frame/Media/React 的窄闭包。
- PASS — `pnpm build:cloudflare`：5/5 delivery units。
- FAIL（外部阻塞）— 最终 `pnpm build:vercel` 连续三次均只在 Wiki 下载不同
  `fonts.gstatic.com` 字体分片时失败；Workshop/Scripts/Check-IP 成功或命中缓存。可访问性末次改动前同一
  实现曾完整 5/5 通过并生成 Wiki 9075 pages；最终状态仍按外部字体失败记录，不冒充通过。
- PASS — 新增 Lore 移动正常 modal、移动 embed、桌面 route/embed E2E 均独立通过；完整
  `gallery-modal-routing.spec.ts` 为 9/10，唯一失败是未改动的 Character embed portrait query，稳定
  复现 2/2，记为 PRE-EXISTING。
- PASS — 当前 Wiki listener 上实机检查桌面 1280×720 与移动 390×844：dialog/关闭/返回/正文链接均
  可命中，按钮几何和 chrome 正常，正文为唯一可滚动区，embed 与正常 modal 路由行为正确。当前
  worktree 没有真实 Workshop Registry fixture，因此 Workshop 实机触摸仅由组件几何/手势测试和
  两类 build 覆盖，不作虚假浏览器声明。
- PASS — 独立审查先发现移动展开态隐藏正文仍会进入 Frame focus trap；改为与 CSS 同一 media query
  的响应式 `inert`/`aria-hidden` 后复核关闭，最终无 correctness、a11y、生命周期或复杂度 finding。
  审查确认 `useSyncExternalStore` 是这一浏览器外部状态的直接 React primitive，没有新增 provider、
  第二套焦点算法或 app 侧状态复制，新增复杂度合理。
- 未执行 deploy、push、Registry/R2/CDN 写入；现有 Catalog 生成物差异与交接文档均未纳入提交。

**Journey log**

1. 冻结根因不是 flex/overflow，而是 Wiki wrapper 的 pointer gate 被错误交给 character 皮肤恢复；
   所有权最终归回 shared Frame dialog。
2. 删除 character 根类同时暴露了 Lore 对其 chrome tokens 与 responsive 级联的隐式依赖；只提取有限
   共用皮肤 token，保持 Character 与 Lore 布局根独立。
3. 移动 collapse 必须在 transition 后以最终 summary 几何 remeasure/re-snap，并关闭浏览器 scroll
   anchoring；只在切状态前记录旧锚点会跨引擎漂移。
4. 视觉隐藏不足以满足 Frame focus containment；正文必须仅在真实移动展开态进入 `inert`，桌面端不
   渲染发现提示，避免形成 CSS 与语义树两套状态。
5. 本地实现、Cloudflare build 与浏览器路径均闭合；Vercel 最终复跑被变化的 Google Fonts 分片网络
   失败阻塞，保留为明确的外部验证缺口。

## [S1] Problem

Workshop exact entry embed 页（`/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]`）
已由 shared-embed-modal-foundation 交付，但 `WorkshopModalContent` 只是静态 grid：桌面端媒体列宽度
固定（`minmax(16rem, 42%)`），不随图片宽高比变化；移动端是固定的 42dvh 上下分屏，没有 Wiki
character modal 已验证的「封面优先、上滑收缩封面展开正文」交互。Workshop 需要覆盖所有具图 entry
（character 与 worldbook 共用同一 document 形状，regex 无图已失败关闭），且没有 Wiki 的 Meta
（realm/affiliation 等），不应出现 `c-info-grid`。

同时 Wiki lore modal（`LoreModalShell`）与 Workshop modal 是同一「entry = 可选图片 + 基础信息 +
Markdown 正文」概念的两套独立布局，已经分叉。Lore entry 当前没有任何图片数据（`LoreRecord` 无
image 字段，数据集中也无 markdown 图片），但有 info-grid（词条编号/关键词）。两边需要同一套
布局与移动端编排：有图片显示图片，有 info 显示 info-grid，都没有就回退为单列正文布局。

首轮迁移还暴露了一个必须在本特性内闭合的所有权问题：Wiki 的 `l-modal-wrapper` 为给人物左右导航
让出命中层而禁用了 pointer events，旧 lore 依靠语义错误的 `c-character-modal` 根类重新启用。
迁移移除该类后，route-modal 与 embed 的整个 lore dialog（关闭、返回、正文链接、滚动）均失去
命中；同时旧根类曾隐式提供的 chrome tokens 与 CSS 级联也一起丢失，造成移动端控制按钮漂移、
sticky 背景与分隔线失效、响应式 padding 未生效。修复必须把通用 dialog 命中归还 `ModalFrame`，
把 Wiki 共用 chrome 明确建模为皮肤，而不是重新挂回 character 根类。

Workshop entry 图片在 ModalAsset 投影中只有 `url/theme/tags/comment`，没有宽高；而共享
`ModalMediaImage` 契约本来就预留了可选 `width/height`。没有服务端宽高就无法在首屏确定
aspect-driven 布局，只能靠客户端加载后测量造成布局跳动。

## [S2] Design

### [S2.1] 共享 `ModalEntryLayout`

在 `packages/catalog` 新增精确入口 `@daoyuan/catalog/modal/entry`（client component），组合既有
`ModalFrame` 与可选 `ModalMedia`，拥有一个 entry modal 的结构与移动端编排：

- props：`ariaLabel`、`onRequestClose`、`controls`、`beforeContent`、`media?`（`{ label, groups,
  renderImage, fallback }` 的 ModalMedia 子集）、`summary`（ReactNode，app-owned：badge/title/info-grid）、
  `children`（markdown 区域）、必要的 Frame chrome 传参，以及有限的 class hooks
  （`dialogClassName`/`contentClassName`/`summaryClassName`）。不暴露当前没有消费者的 media/body
  class 或 active-image 回调透传。
- media 存在 → split 模式：桌面端媒体在左、内容在右滚动；media 缺省 → 单列模式（即当前 lore
  布局）。info-grid 是否出现完全由 app 的 summary slot 决定，共享壳不理解 meta。
- 共享 CSS 追加到既有 `@daoyuan/catalog/modal/styles.css`，使用 `c-modal-entry*` BEM classes
  （root/media/content/summary/scroll-cue 与 `is-collapsed` 状态）。Wiki/Workshop 只写
  皮肤（宽度、badge、标题、分隔线、info-grid），不复制布局与编排 CSS。
- `ModalFrame` 的 dialog 明确拥有可命中的交互表面；宿主 wrapper 可以为外置导航设置自己的
  hit-testing，但不得让 dialog 依赖任一 app/业务根类才能点击或滚动。
- Frame/Media/Bridge 公共 API 不变；共享壳不 import Next router、Registry server 或 term index。

### [S2.2] 移动端封面收缩编排

仅当 media 存在且视口命中移动断点（`max-width: 40rem`，与共享 frame/media 断点一致）时激活，
模块内部 hook（不单独导出）：

- 展开态：封面高度由当前图片 aspect 驱动（宽度 × height-ratio，受上限封顶），内容区第一屏是
  summary；markdown 在展开态从视觉、命中与键盘焦点链中隐藏。
- 上滑/滚轮向下渐进推动内容到 summary 阈值，或内容滚动越过该阈值 → collapse：媒体高度收缩到
  `clamp(22dvh, 25dvh, 28dvh)` 量级，markdown 淡入；折叠时内容滚动锚点同步到 summary 之后。
- 折叠态滚动到顶部继续下拉 → expand 回展开态。折叠/展开各有 transition guard，
  `prefers-reduced-motion` 关闭过渡。
- 内容滚动区关闭浏览器 scroll anchoring；collapse 过渡完成后以折叠后的 summary 几何重新测量并
  重钉正文锚点，避免 Safari 等引擎停留在展开态旧高度之后而跳过正文。
- 横向滑图由 `ModalMedia` 继续拥有；编排通过既有 `isModalMediaTouchGestureClaimed` 让行，
  不实现 entry 之间的横向导航（Wiki character 专有）。
- 展开且内容可滚动时显示一个滚动提示按钮（点击即 collapse），作为非手势发现入口。

### [S2.3] Workshop 图片宽高投影

ModalAsset v4 的 `workshop` branch 是 Workshop 自有、只随 RSC 发送的 current-only 契约，按仓库
pre-launch 政策原子重基线：`document.images` 元素从共享 `imageSchemaV2` 扩展为可选
`width`/`height`（正整数）。`modal-entry.ts` 在已验签 ReleaseDocument 上用 `assets[*].pathname`
与 entry 图片 URL 的解析结果做精确匹配来回填宽高；匹配不到（如外部 URL）则不携带宽高，壳层用
默认 aspect 回退。Wiki branch、Links v2、Manifest v2、ReleaseDocument 自身 lineage 均不变；不投
影 blurDataURL 或其他 meta。

### [S2.4] Workshop embed 采用

`WorkshopModalContent` 重写到 `ModalEntryLayout`：单一 `images` group 进 media（含宽高），summary
为「角色/世界书」badge + displayName 标题（无 info-grid、无 Wiki 操作），正文仍是 `SafeMarkdown`
与精确 allowedImageUrls，controls 保留可选「在 Workshop 查看此版本」。无图 entry 自动回退单列。
`workshop-modal.css` 收敛为皮肤层：删除自有 layout grid，保留 badge/title/链接样式并适配共享结构。

### [S2.5] Wiki lore 采用

`LoreModalShell` 重写到同一 `ModalEntryLayout`，不传 media（今日 lore 无图片数据 → 恒为单列模式，
视觉不变），summary 保持标题行 + version/category badges + `LoreInfoGrid`，markdown 与 term-link
接线和 route/embed 两种 surface 不变。`c-lore-modal*` 皮肤改为覆盖共享结构，仅在结构变化处编辑；
未来若 lore 数据引入图片，只需在投影层传入 media。Wiki character modal/shell 不迁移（其横向人物
导航、popover、applause 等与编排深度耦合，保持现状）。

Wiki lore 与 character 可共享标题/控制按钮的尺寸、间距、画布与分隔线 token，但布局根类保持
独立；lore 不再通过 `c-character-modal` 获得命中或布局。桌面与移动端的关闭/外链/返回控件保持在
既有顶部 chrome 位置，content 是唯一正文滚动区，sticky header 有不透底的画布背景。旧 character
类栈的 lore loading skeleton 通过明确的 loading-state 中和规则维持正文骨架可见，不继承 character
封面收缩状态。

### [S2.6] 架构记录

`docs/architecture/project-structure.md` 的共享入口表登记 `@daoyuan/catalog/modal/entry`；
`docs/architecture/schema-evolution.md` 的 ModalAsset v4 行补充 workshop branch 图片可选宽高（仍为
Workshop current-only RSC 投影，无持久化 lineage）。

## [S3] Out of Scope

- 不设计/修改任何入口或宿主：Workshop 站内入口、Term Widget 索引/高亮/URL 选择、iframe 协议与
  安全属性均不变。
- 不扩展 lore 数据模型或生成管线（不为 LoreRecord 加 image 字段）；不迁移 Wiki character
  modal/shell；不改 Wiki character 的任何交互。
- 不支持 regex entry modal；不为 Workshop 投影 blurDataURL、渐进图片、applause/分享/收藏/版本
  选择；不为 workshop 增加 info-grid 或其他 meta 展示。
- 不改 ModalAsset wiki branch、Modal Links/Manifest 版本、Embed message schema、ReleaseDocument
  schema；不新增持久化 artifact、public JSON API 或历史 reader/migration/dual write。
- 不部署、不 push、不写 Registry/R2/CDN。

## Tasks

- [x] T1: 以失败测试固定共享壳与投影契约 — acceptance: 共享 entry layout 的 split/单列回退、
  渐进 collapse/expand、过渡后锚点重测、media 手势让行与 workshop 图片宽高 codec/投影测试在
  当前代码上失败；Wiki 浏览器回归覆盖 lore 正文实际可滚动，且只断言可观察行为与公开契约
  (covers: S2.1-S2.3, S2.5)
- [x] T2: 实现共享 `ModalEntryLayout` 与编排 CSS — acceptance: 新精确入口组合 Frame/Media，
  split/单列两种模式、dialog 命中、移动端渐进 collapse/expand、过渡后重钉、滚动提示、
  reduced-motion 与 media 手势让行通过 focused 测试；Wiki/Workshop globals 无需新增布局 CSS
  (covers: S2.1, S2.2; depends: T1)
- [x] T3: Workshop ModalAsset 图片可选宽高与投影回填 — acceptance: codec 接受/保留可选宽高并拒绝
  非法值；projector 仅从已验签 assets 精确匹配回填，外部 URL 缺省；Wiki branch 与既有 fixture
  语义不变 (covers: S2.3; depends: T1)
- [x] T4: Workshop embed 采用共享壳 — acceptance: 页面桌面端为 aspect 驱动左图右文、移动端封面
  上滑收缩展开正文，无图 entry 回退单列；badge/title/SafeMarkdown/详情链接/关闭语义与既有测试
  保持，不出现 info-grid 或 Wiki/安装操作 (covers: S2.1, S2.2, S2.4; depends: T2, T3)
- [x] T5: Wiki lore 采用共享壳 — acceptance: route-modal 与 embed 两种 surface 均可点击、关闭、
  返回、打开正文链接并独立滚动；桌面/移动保持单列、info-grid、顶部 chrome、分隔线与不透底 sticky
  header，loading skeleton 正文可见，既有 lore 测试通过，皮肤 CSS 不复制共享布局且不恢复
  `c-character-modal` 根类 (covers: S2.1, S2.5; depends: T2)
- [x] T6: 架构记录与工程验证 — acceptance: project-structure/schema-evolution 与最终所有权一致；
  catalog/wiki/workshop focused suites、typecheck/lint、module boundaries、根 `pnpm check` 与
  Cloudflare/Vercel builds 记录 PASS/FAIL/PRE-EXISTING；未执行部署或远端写入
  (covers: S2.6, S3; depends: T4, T5)
