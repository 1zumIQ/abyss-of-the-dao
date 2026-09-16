---
feature: review-submissions-showcase-redesign
status: completed
updated: 2026-09-16
branch: preview-cf
commits: 856209d3d..856209d3d
---

# Review Submissions Showcase Redesign

## Report

## [S1] Problem

`/workshop/review/submissions/[submissionId]` 审核详情页存在两方面关键体验与架构缺陷：

1. **信息展示深层嵌套、碎片化且伴随截断与多轮请求**：
   - 提交内容默认渲染空白提示卡（`选择上方区段查看对应内容`），评审者打开页面后无法直接浏览任何提交正文。
   - 必须在 7 个区段 chips 之间排他切换：点击一次仅能加载并展示单一区段（依赖与冲突、条目、开局预设、README、样式、图片等全部互斥）。
   - 条目列表仅展示扁平文本列表；点入单个条目后脱离列表视图，并触发深层请求与 32KB 截断预览；如需核对多条内容需反复返回并重复发送请求。
   - README 与样式原文硬编码 32KB 截断并强制跳到单独原生 API 标签页查看，缺乏一体化阅读与模态阅览能力。
   - 依赖与冲突作为决定审核安全性的关键关系，被藏在“依赖与冲突”chip 内部，无法一眼掌握。

2. **关键参数未显著展示，条目递归设置被深层掩埋**：
   - 近期提交已将世界书条目递归激活默认值收敛为禁用（`exclude_recursion: true`, `prevent_recursion: true`），且编辑端针对开启递归激活的条目增加了非阻断警告规则（`entry_recursion_activation_enabled`）。
   - 但在审核端 `WorldbookEntryContent` 中，`exclude_recursion` 与 `prevent_recursion` 两个参数在参数列表（`c-facts`）中完全缺失，只能展开“原始 JSON”折叠层从底层 JSON 中人工检索。
   - 列表项没有展示递归激活警告或状态芯片，审核员极难识别作者是否开启了有潜在风险的递归激活。

## [S2] Design

### D1 复用 Package Release 页面结构与公开展示原语

复用 `ConsumerReleaseView` 与 `ConsumerReleaseShowcase` 的现代布局结构与 `.c-pub-*` 语义原语：

1. **Hero 页头（`c-pub-hero`）**：
   - 标识行：`PackageTypeBadge`（DLC / MOD）、版本号、审核/发布状态徽章（待审核 / 已通过 / 已驳回 / 发布中 / 已发布）以及校验状态。
   - 作品编号（`c-pub-hero__package-id`）、作品主标题（`c-pub-hero__title`）、摘要（`c-pub-hero__summary`）与主题标签（`PackageTags`）。
   - 元信息行（`c-pub-hero__meta`）：提交者身份、提交时间、规则集版本、变更统计等。
   - 操作区（`c-pub-hero__actions`）：快速跳转至审核决定（`#review-section-decision`）或当前决定状态。

2. **内容索引芯片条（`c-pub-index`）**：
   - 使用 Lucide 图标与数量芯片组织全页锚点导航，点击平滑滚动至对应分区（不再排他性卸载其他分区）：
     - 校验报告（校验发现数）
     - 变更摘要（diff 行数/条目变更数）
     - 图片资源（`Images` 图标 + 图片数）
     - 世界书（`BookOpen` 图标 + 世界书数）
     - 角色（`UserRound` 图标 + 角色数）
     - 正则脚本（`Braces` 图标 + 脚本数）
     - 样式（`Paintbrush` 图标 + 样式数）
     - 开局预设（`Library` 图标 + 预设数）
     - 审核决定

3. **双栏布局（`c-pub-release__layout`）**：
   - **侧边栏（`c-pub-release__sidebar`）**：
     - `SubmissionSummary`：提交编号、WorkItem、提交者、提交时间与快照。
     - `RelationsPanel`：直接展示依赖与冲突列表（目标编号与 SemVer 范围），无需点击 chip 即可一眼通览外部关系。
     - `ResolutionEvidence`：依赖检查与兼容核心版本。
     - `PublicationStatus`：若已批准，展示发布流水线状态与重试操作。
   - **主内容区（`c-pub-release__content`）**：
     - 顶部：校验报告（`ValidationReport`）与变更摘要（`ReviewDiffData`）。
     - 中部（提交内容全景展现）：
       - 图片画廊（Assets）：缩略图网格直接可见。
       - README 预览区：Markdown 格式化预览，支持查看完整内容与平滑滚动，消除 32KB 截断后跳出新标签页的割裂感。
       - 条目分组列表（Entries）：按世界书、角色、正则脚本分类展示。每个条目展示标签、编号、启停状态，以及**递归激活状态**（见 D2）。点击条目弹出一体化模态预览（支持 Prev/Next 顺序浏览）。
       - 样式列表（Styles）：清晰展示样式文件，点击查看模态。
       - 开局预设（Opening Presets）：卡片式展示预设范围与模式。
     - 底部：审核决定表单（`ReviewDecisionForm`）或已生效的决定记录（`ReviewDecision`）。

### D2 条目递归设置与递归激活告警显式化

1. **条目摘要与列表项（Entry Summary & List）**：
   - 扩展 `reviewEntrySummaryTransportSchemaV1`，向客户端传递 `enabled`、`excludeRecursion`、`preventRecursion` 及 `recursionWarning` 派生状态。
   - 若条目开启了递归激活（`excludeRecursion !== true || preventRecursion !== true`），在条目按钮右侧展示显眼的警告标签：`开启递归激活`（黄色/警告色），并在提示中明确是未排除扫描还是未阻止触发。
   - 若递归已关闭（两者均为 true），展示默认安全状态 `递归已禁用`（或与默认开启/默认关闭协调）。

2. **条目详情与阅览模态（Entry Inspector & Modal View）**：
   - 在 `WorldbookEntryContent` 的 `c-facts` 事实清单中直接呈现两项底层开关（避免画蛇添足与双重否定困惑）：
     - `排除递归扫描`：开启 / 关闭
     - `阻止递归触发`：开启 / 关闭
   - 在 `WorkshopEntrySettings` 共享详情设置组件中同步呈现这两项底层开关。
   - 顶部徽章区保留直观的 `递归已禁用` 或 `开启递归激活` 警示徽章。

### D3 传输契约演化与向后兼容

1. **Detail 响应增强**：
   - `reviewSubmissionDetailTransportSchemaV2` 扩展可选字段 `summary`（默认 `""`）与 `tags`（默认 `[]`），在保持当前 Envelope v2 契约下安全解码旧响应，新响应由服务端直接提供，供 Hero 展示。
2. **Entry Summary 字段扩展**：
   - `reviewEntrySummaryTransportSchemaV1` 中 `enabled` 默认 `true`，`excludeRecursion` 与 `preventRecursion` 默认 `null`，`recursionWarning` 默认 `false`，解码边界对历史数据无缝容错，服务端映射时提取具体布尔值。

## [S3] Out of Scope

- 不修改底层数据库表结构或 snapshot/migration 历史。
- 不变更审核决定 API（Approve/Reject）的入参语义与 CAS token 校验机制。
- 不更改既有深链定位锚点（`#review-entry-${entryId}` 等 LocatorLink 协议保持可用）。

## Tasks

- [x] T1: 在 Review 传输契约中扩展条目递归状态与详情摘要字段 — acceptance: `reviewSubmissionDetailTransportSchemaV2` 与 `reviewEntrySummaryTransportSchemaV1` 能够安全编解码带与不带新字段的数据，`pnpm check:affected` 通过 (covers: S2)
- [x] T2: 增强 `ReviewEntryView` 与 `WorkshopEntrySettings`，在事实清单与徽章中显式展示两种递归设置及递归激活告警 — acceptance: 世界书条目在详情与事实清单中清晰渲染排除递归扫描、阻止递归触发与递归激活告警 (covers: S2; depends: T1)
- [x] T3: 构建 `ReviewSubmissionShowcase` 与双栏视图组件，接入图片画廊、README、分组条目清单、样式与开局预设，并在条目列表项展示递归告警 — acceptance: 审核页以一体化顺序呈现提交内容，条目可点击打开模态阅览并支持 Prev/Next 切换 (covers: S2; depends: T2)
- [x] T4: 重构 `ReviewSubmissionData` 页面布局，复用 `c-pub-hero`、`c-pub-index` 与 `RelationsPanel` 侧边栏，将校验报告、变更摘要、提交内容与审核表单有机串联 — acceptance: 页面消除原先默认空白与频繁请求切换，呈现高复用、现代、优雅的完整审核工作台 (covers: S2; depends: T3)
- [x] T5: 运行全量类型检查、测试与模块边界验证并补充单元回归用例 — acceptance: `pnpm check` 与 `pnpm validate:module-boundaries` 全部通过，review 模块无边界违规 (covers: S2; depends: T4)

## Verification Results

1. **Module Boundaries Check**:
   - `pnpm validate:module-boundaries`: Passed (4,046 production sources checked, 0 violations).
   - Module isolation between `workshop.review.ui` and `workshop.registry.ui` strictly configured via permitted boundary edge; zero runtime leaks to Server/Worker execution layers.
2. **Lint & Typecheck**:
   - `pnpm --filter @daoyuan/workshop lint`: 0 errors, 0 warnings.
   - `pnpm --filter @daoyuan/workshop typecheck`: Clean compile, exit code 0.
3. **Monorepo Affected Verification**:
   - `pnpm check:affected`: 39/39 tasks passed successfully across all packages and apps.
   - `@daoyuan/workshop:test:unit`: 588 passed test files, 5,097 passed tests.
   - Review domain and UI unit tests (41 test files, 209 tests) all green.
