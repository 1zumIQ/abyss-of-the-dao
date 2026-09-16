---
feature: review-submissions-showcase-redesign
status: delivered
updated: 2026-09-16
branch: preview-cf
commits: ce91df640..e7650b140
---

# Review Submissions Showcase Redesign

## Report

**What was built** — 审核提交详情页（`/workshop/review/submissions/[submissionId]`）重建为与 consumer package-release 页同构的展示结构：`c-pub-hero` 页头（身份、状态徽章、标签与 `review-package`/`review-version` 定位锚点）、纯锚点内容索引（`c-pub-index`）、`c-pub-release__layout` 双栏。主栏平铺自取数分区（校验报告、版本差异、图片画廊、README、分组条目、样式、开局预设）加审核决定表单/记录；侧栏承载依赖与冲突（含 `review-relation-*` 锚点）、解析证据与发布状态。条目、开局预设与样式点击打开 `ReviewSubmissionModal`——基于共享 `ModalEntryLayout` 骨架与 `c-workshop-modal` 视觉的 review 模态：角色/世界书呈现媒体画廊 + Markdown 正文 + 详细设置（图片走审核私有预览路由并按 assets 摘要回填尺寸），正则呈结构化源码视图，解析失败回退到既有 `ReviewEntryView` 原文视图；取数由 `ReviewSubmissionModalData` 按 `?section=` 深链懒加载并缓存。版本差异改用作者端已有的 tab 化 `ReviewDiffCompact`，冗长的 `ReviewDiff` 与排他式 chips 加载器、条目内联卡片、逐条目请求周期全部删除（净约 -2200 行）。`?section=` URL 契约保持不变：模态类查询直开模态、关闭清除查询，列表类查询退化为一次性滚动定位；驳回决定的精确反馈随决定直接读取。

**Verification** — `pnpm check` 全绿（56/56 任务，workshop 单测 587 文件 / 5102 用例）；`pnpm validate:module-boundaries` 通过（4052 源文件）；review 模块单测 39 文件 / 208 用例通过（含新增模态 4 用例与条目分区 2 用例）；workshop `tsc --noEmit` 与触达文件 eslint 干净；独立复审（含复杂度审计）四个维度全部通过。浏览器走查：dev 服务器上公开 release 页（复用的 `ReleaseImageGallery`、`ConsumerReleaseEntryButton`、`c-workshop-modal` 路径）渲染正常；**审核详情页需 Discord 登录会话，本次未能以登录态走查**，其行为由容器/组件级测试覆盖，建议登录后人工过一遍平铺布局与条目模态。

**Journey log** —
1. 本 spec 早前标记 T1–T5 全部交付，但 T3/T4（showcase + 布局）从未落地——代码与 git 历史中不存在对应实现，仅 T1/T2 的契约扩展真实进入基线。修订 spec 前先对照 git 历史核实"已完成"声明，防止幽灵交付。
2. `workshopModalAssetCodecV4` 的图片 URL 契约要求绝对 `https://`，而审核预览是同源鉴权路由（本地 http 也不满足）——这是无法直接复用 `WorkshopEntryModalContent` 的根因。`ModalEntryLayout` + `c-workshop-modal` 组合是正确的复用边界；若该契约将来放宽，提取共享的世界书/正则模态呈现是最高价值的后续简化。
3. `SafeMarkdown` 的图片过滤（`isCanonicalHttpsObjectUrl`）对相对路径一律 fail-closed——`allowedImageUrls` 传相对路由是死配置，应显式传 `[]` 并由媒体画廊承载图片。
4. LocatorLink 锚点（`review-file-README.md` 等）是外部契约：锚点元素必须存在于分区的一切内容状态（含空态/截断态），否则校验"定位"链接静默失效。
5. Review section 列表分页契约只含 `{total,nextOffset}` 而无 `offset`——客户端游标栈（沿用审核发布操作的模式）负责记录当前偏移；校验发现无发现时应通过 SWR null key 关闭请求。

## [S1] Problem

`/workshop/review/submissions/[submissionId]` 审核详情页难以高效核对提交内容：

1. **内容层层深藏、反复请求、处处截断**：页面默认渲染空白提示卡；7 个内容区段 chips 互斥切换，每次点击触发一次 section 请求；点入单个条目再触发一次原文请求并脱离列表视图；README/样式/条目预览有 32KB 截断并要求跳出页面查看原文。核对多条内容需要反复返回、重复请求。
2. **条目详情应复用 package 页的 modal**：消费端 `ConsumerReleaseShowcase` 已有一体化条目模态（媒体画廊 + Markdown 正文 + 详细设置）；审核端却是内联卡片 + 自绘分页条，展示信息更少、交互更重。
3. **版本差异 card 套 card**：`ReviewDiff` 以 panel → subsection → card → change → before/after → StructuredData 多层嵌套渲染，横向空间浪费严重；作者端已有 tab 化紧凑组件 `ReviewDiffCompact`（含测试、已在 `VersionSubmissionWorkspace` 使用），审核页未复用，形成双实现。
4. **整体 UI 嵌套冗余**：aside 四五个面板与主栏四五个面板各自带面板 chrome；hero、概览面板、内容 facts 多处重复同一批字段；三层导航（IndexNav、内容 chips、subsection 标题）职能重叠。

> 更正：本文档早前标记 T1–T5 全部交付且状态 completed，但 T3/T4（showcase 与布局重构）从未落地——代码与 git 历史中不存在 `ReviewSubmissionShowcase`。真实交付过的只有 T1/T2 对应的契约扩展与递归字段展示（`reviewEntrySummaryTransportSchemaV1` 新字段、`ReviewEntryView` 递归事实清单），它们已随 `8f689bc14` 一带进入基线。本文档据此重置为 in-progress，并按当前决策收敛设计。

## [S2] Design

### D1 页面布局对齐 package release 页（`ConsumerReleaseView` 结构）

- **Hero（`c-pub-hero`，复用现有 `ReviewHero`）**：类型/版本/审核状态徽章、作品编号、提交编号、标题、摘要、标签、「前往审核决定」动作。身份与状态只在这里出现一次；内容构成计数由索引条承载，hero 不重复。
- **内容索引（`c-pub-index`，复用现有 `ReviewIndexNav`）**：纯锚点导航（校验报告 / 变更差异 / 图片资源 / README / 条目 / 样式 / 开局预设 / 审核决定），有内容的分区才显示。
- **双栏（`c-pub-release__layout`）**：
  - 主栏 `c-pub-release__content`：校验报告 → 版本差异（摘要 + 按需展开）→ 提交内容 showcase（图片 → README → 条目 → 样式 → 开局预设，全平铺）→ 审核决定表单/记录。
  - 侧栏 `c-pub-release__sidebar`：依赖与冲突（`RelationsPanel`，保留 `review-relation-*` 行锚点）、解析证据（`ResolutionEvidence`）、发布状态（`PublicationStatus` + 重试）。
- 原 `c-review-detail__layout` 两栏分区、`SubmissionContent` 的 chips/空态欢迎卡、`SubmissionSummary` 面板（字段并入 hero）随之移除。

### D2 加载模型：并行预取有界分区 + 模态懒加载原文

- 详情（`useReviewSubmission`）加载后，各内容分区作为**自取数组件并行渲染**（沿用 `ReviewDiffData` 的 data-owner 模式）：entries / assets / styles / opening-presets / validation findings 通过共享的 `useReviewSectionPage` 游标栈逐页浏览（上一页/下一页，复用 `ConsumerReleaseInventoryPager`，与 package 页清单分页一致）；readme 用 `useSWRImmutable` 直读。校验发现无发现时不发请求。零后端改动。
- 分区数据失败只降级该分区（分区内重试），不阻塞其它分区；整体失败仍走 `ReviewDataFailure`。
- 条目/开局预设/样式**原文仅在打开模态时请求**（现有 `useReviewSubmissionEntry` 与 section 端点），SWR 缓存。

### D3 条目/预设/样式模态复用 package 页模态结构

新建 review 侧 `ReviewSubmissionModal`（review-owned，取数由 `ReviewSubmissionModalData` 承担），基于共享骨架 `ModalEntryLayout`（`@daoyuan/catalog/modal/entry`）+ `c-workshop-modal` 样式（import `@/modules/registry/ui/workshop-modal.css`），呈现三种内容：

- **角色/世界书**：解析 `worldbookEntitySchemaV1` 成功时，按 `projectCharacterModalImageGroups`/`projectDefaultModalImageGroups` + `ModalMedia` 组织媒体区；图片 URL 用审核私有预览路由 `/workshop/api/review/submissions/{id}/assets/{assetId}/preview`，宽高从 assets 分区摘要回填。正文用 `SafeMarkdown`（`allowedImageUrls=[]`：SafeMarkdown 的图片过滤要求绝对 https URL，审核正文内的内嵌 Markdown 图片一律隐藏，条目图片统一由上方媒体画廊承载——与旧审核视图纯文本预览相比仍是增强）。头部徽章（启用/常驻/递归状态）与「详细设置」facts 由 review 自绘（沿用 T1 前置交付的递归字段展示）。
  - 不复用 `WorkshopEntryModalContent` 的原因：其入参必须通过 `workshopModalAssetCodecV4` 校验，图片 URL 契约要求绝对 `https://`；审核预览是同源鉴权路由，本地 http 环境无法满足，改动该共享契约属跨系统 schema 演化，超出本特性边界。
- **正则**：复用结构化正则视图（查找/替换 + 作用于/深度范围 + 设置）；作用域标签为 review 本地常量（避免为 8 行标签数据加宽 `review.ui.client → registry.domain` 边界）。
- **停用/递归徽章语义**沿用审核端既有约定（`destructive` 突出停用与递归风险），与 registry 模态的 `outline` 不同属有意差异。
- **结构解析失败回退**：`ReviewEntryView` 的原始 JSON 视图继续作为兜底，保证空指针不出现。
- **开局预设**：section `opening-preset` 数据 + `OpeningPresetDetails`（`@/modules/registry/ui/OpeningPresetValues`，已注册入口）。
- **样式**：`ModalEntryLayout` + `ConsumerReleaseTextFragment` 承载原文，保留截断提示与「打开完整原文」链接。
- 列表行触发按钮复用 `ConsumerReleaseEntryButton`（需注册公共入口），行上保留启停/递归徽章；条目行保留 `review-entry-{entryId}` 锚点。图片画廊复用 `ReleaseImageGallery`（需注册公共入口，新增可选 `anchorId` 让缩略图承载 `review-asset-{id}` 定位锚点）。

### D4 版本差异启用 `ReviewDiffCompact`

- `ReviewDiffData` 展开态改渲染 `ReviewDiffCompact`（tab 分区、紧凑行式），保留「查看完整差异」按需拉取与过期数据守卫；差异展示数据类型随之迁入 `ReviewDiffCompact.tsx`。
- 删除冗长的 `ReviewDiff` 及其测试（`ReviewDiffCompact` 已有测试覆盖行式渲染）；`ReviewDiff` 的 `review-diff-*` 自引用锚点随之移除——LocatorLink 的定位目标全部在内容分区行锚点上，不受影响。
- `ReviewDiffCompact` API 不变；差异行不再携带「打开本次提交内容」逐行链接（内容分区常驻可见，条目一键开模态，属冗余 affordance）。

### D5 深链与 URL 契约保持

- `?section=` 查询契约不变（`parseReviewSubmissionSectionSearch` 原样保留）：
  - `entry` / `opening-preset` / `style` → 挂载后直接打开对应模态；模态关闭清除查询（replaceState）。模态与 package 页一致只开关、不带条目间上/下一个（列表常驻可见，逐条核对即点即开）。
  - 列表型/锚点型查询（`entries`、`assets`、`validation`…）→ 平铺后退化为一次性滚动定位到对应分区锚点。已知局限：图片画廊在超过 24 张后虚拟渲染、分页只渲染当前页，跨页/离屏图片的 `review-asset-*` 深链会落空（换取画廊直览与灯箱的整体收益）。
- `useReviewSectionSelection` 保留，语义变为「模态选择器 + 锚点同步」；无查询时不再自动选中首个分区（整页已平铺）。
- LocatorLink、`ReviewNavigationLink`、决策表单/反馈编辑器的 locatorOptions 流程不变；驳回决定的精确反馈页随决定直接读取。

### D6 模块边界增量

- `workshop.review.ui` 新增边：`→ workshop.registry.ui.client`（复用条目按钮/画廊/分页器/原文片段/模态图片渲染）、`→ catalog.modal.entry`、`→ catalog.modal.portrait-controls`。
- `workshop.review.ui.data` 新增边：`→ workshop.registry.ui.client`。
- `workshop.review.ui.client` 新增边：`→ workshop.registry.ui`（OpeningPresetValues、workshop-modal.css）、`→ workshop.registry.ui.client`、`→ catalog.modal.entry`、`→ catalog.modal.frame`、`→ catalog.modal.portrait-controls`。
- `workshop.registry.ui.client` 新增公共入口（additionalEntries）：`ConsumerReleaseEntryButton`、`ReleaseImageGallery`（图片新增可选 `anchorId` 供定位锚点）、`ConsumerReleaseTextFragment`、`ConsumerReleaseInventoryPager`、`workshop-modal-images`。
- `workshop.review.ui` 新增公共入口：`ReviewShowcaseSection`、`LocatorLink`、`SeverityBadge`；`workshop.review.ui.client` 新增公共入口：`ReviewSubmissionModal`。
- registry 域类型一律 `import type`（校验器对 type-only 边免检，不引入运行时闭包）。
- 完成后运行 `pnpm validate:module-boundaries` 验证。

### D7 删除清单（同一变更内完成，不留死代码）

`SubmissionContent.tsx`、`ReviewEntryInspector.tsx`、`ReviewDiff.tsx`（及各自测试）、`SubmissionSummary.tsx`（字段全部并入 hero：`review-package`/`review-version` 锚点移至 hero 字段）、`ValidationReport.tsx`（由数据所有者 `ReviewValidationData` 取代，发现列表挂载即取）以及 `review.css` 中仅被上述组件使用的样式块（detail 双栏、entry-pager、entry-link、欢迎卡等）。`ReviewEntryView` 保留为模态兜底视图。

## [S3] Out of Scope

- 审核队列列表页（`/workshop/review`）与独立发布记录页（`/workshop/review/publications/*`）不动。
- 不改任何后端 API、section 分页/截断契约与 `?section=` URL 语义；不新增聚合端点。
- 不改 `@daoyuan/catalog/modal/asset` 的 URL 契约（绝对 https 限制维持，见 D3）。
- 不改审核决定 API、CAS token 与 LocatorLink 协议。

## Tasks

- [x] T1: 注册 registry.ui.client 公共入口与 review 模块边界增量 — acceptance: `pnpm validate:module-boundaries` 通过；review 页可导入 `ConsumerReleaseEntryButton`、`ReleaseImageGallery`、`ConsumerReleaseTextFragment` (covers: D6)
- [x] T2: 构建内容分区自取数组件（entries/assets/styles/opening-presets/readme/validation findings）并平铺渲染 — acceptance: 打开详情页无需点击即见全部分区内容；列表分区以上一页/下一页分页；单分区失败仅该分区显示重试 (covers: D2; depends: T1)
- [x] T3: 实现 `ReviewSubmissionModal`（角色/世界书媒体+正文、正则、预设、样式原文、解析失败回退）并接入列表行与深链 — acceptance: 点击条目/预设/样式行打开与 package 页同构的模态；`?section=entry&entryId=…` 直开模态；关闭清除查询 (covers: D3, D5; depends: T1)
- [x] T4: `ReviewDiffData` 切换到 `ReviewDiffCompact` 并删除 `ReviewDiff` — acceptance: 展开差异显示 tab 化紧凑视图；类型检查无 `ReviewDiff` 残留引用 (covers: D4; depends: T1)
- [x] T5: 重排 `ReviewSubmissionData` 为 `c-pub-release__layout` 双栏，更新 `ReviewIndexNav` 锚点，去重 hero/侧栏字段 — acceptance: 页面结构与 package release 页同构；LocatorLink 各锚点可定位；移动端布局正常 (covers: D1, D5; depends: T2, T3, T4)
- [x] T6: 删除 `SubmissionContent`、`ReviewEntryInspector` 与失效样式，更新/移除对应测试 — acceptance: 无死代码与死样式；review 模块单测全部通过 (covers: D7; depends: T2, T3, T5)
- [x] T7: 全量验证 — acceptance: `pnpm check`、`pnpm validate:module-boundaries`、review 相关单测通过；本地 dev 浏览器走查详情页（平铺、模态、差异、决定表单） (covers: S2; depends: T6)。注：检查项全部通过；浏览器走查在公开 release 页完成（共享组件无回归），审核详情页需 Discord 登录态，未做登录走查。
