---
feature: review-submissions-dashboard
status: delivered
updated: 2026-08-20
branch: feat/review-submissions-dashboard
commits: 638a25b76..556f07378
---

# Review Submissions Dashboard

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — 审核提交详情页从纵向信息流重构为两栏仪表盘:≥72rem 视口下主栏(校验报告/变更摘要/提交内容/审核决定)+ 右侧粘性 aside(概览+领取/解析证据/发布状态),锚点导航改为横向 chips 行,移动端单栏且概览在前。条目预览改为结构化只读检视器:点击条目后经既有原始端点拉取完整 JSON,用 `content/domain` 的 `worldbookEntitySchemaV1`/`regexEntrySchemaV1` 解析并渲染状态徽章、关键词 chips、关键 facts、转义正文与图片缩略图;解析失败回退可见的原始 JSON 视图,原始 JSON 默认折叠;条目列表行直接显示名称(T2 的 `label` 字段),图片可点开大图。领取控件与决定表单等生硬文案按 D3 清单整体改写,按钮按领取状态区分(领取审核/延长领取/接管审核)。新增 `ReviewSectionLink`(`scroll={false}`)替换全部同页区段链接,修复了切换区段意外滚回顶部的 bug。

**Verification** — 全部在最终 head 上实跑:`pnpm validate:module-boundaries` PASS(3400 sources,修复了 data 桶缺失的 `'use client'` 后);`vitest run src/modules/review src/modules/client-data` PASS 38 文件/185 测试;workshop `typecheck`(4 tsconfig)PASS;workshop `lint --max-warnings=0` PASS;`pnpm build:cloudflare` PASS 5/5。评审后发现的两处润色(确认弹窗文案、测试格式)单独复跑相关测试 36/36 PASS + eslint PASS。未跑浏览器 E2E(review 无相关 spec 覆盖本页交互)。

**Journey log** —
- 复用 authoring 表单组件做只读预览走不通:`authoring.ui → review.ui` 边已存在,反向引入构成模块环,且叶子组件未注册公共入口;禁用态表单也不是好的只读体验。正解是复用 `content.domain` 的条目 schema + review 自己的展示原语。
- `'use client'` 从公共入口桶被移除会触发 module-boundaries 的 runtime-boundary 校验失败——该桶登记为 client entry,指令不可省。
- App Router 下同页 search 导航默认滚顶;凡是"只换 query 不换页"的链接都应集中走一个 `scroll={false}` 包装组件,而不是散点加 prop。
- `pnpm build:cloudflare` 会扰动 `packages/catalog-data/generated/**` 的 `generatedAt` 时间戳,验证后需 `git checkout` 还原,勿当作交付物提交。
- 服务端页面从 client 桶(`'use client'`)导入纯函数会触发 Next "client reference called on server" 运行时错误;本分支交付后补了根治:所有纯路由助手合并进新登记的 browser-safe 模块 `@/modules/review/ui/routes`(`reviewSubmissionPagePath` 与其反函数 `parseReviewSubmissionSectionSearch` 同处一处,共享同一份 search 构造逻辑),边界配置以 browser-safe runtimeKind 结构性防回归。桶文件层面的 `'use client'` 删除不是修法——桶登记为 client entry 时指令不可省。

## [S1] Problem

`/workshop/review/submissions/[submissionId]`(审核提交详情页)是审核者的主工作台,当前存在四个问题:

1. **不够 compact**:六个分区(概览/校验报告/解析证据/变更摘要/提交内容/审核决定)全宽纵向堆叠,桌面端另有 11rem 锚点导航列,信息密度低,像无限增长的信息流而不是 dashboard。
2. **条目无法预览检视**:`提交内容` 区段的条目只显示截断的 JSON 字符串(`<pre>`),审核者看不清世界书/角色/正则条目的结构。用户建议复用 drafts editor 组件做预览。
3. **文案生硬**:如"协作领取 / 领取是十分钟协作提示,不授予或阻止审核权限。""续期或接管""批准会先保存不可变决定,再启动独立 ReleasePublication"等,术语堆砌、语义不清。
4. **滚动 bug**:点击"提交内容区段"chips(或分页、收起)后页面意外滚回顶部。根因:这些链接是 Next `<Link>` 的同页面 search 导航,App Router 默认 scroll-to-top。

### 复用约束(调研结论)

- authoring editor 没有"渲染式条目预览"组件;作者视角的结构化展示是**禁用态表单**(`WorldbookFields`/`RegexFields`,受控组件 + onChange + focus/校验逻辑,约千行编辑代码)。
- 模块边界(`tooling/verification/module-boundaries/config.ts`)已存在 `authoring.ui → review.ui` 边,反向 `review.ui → authoring.ui` 会构成模块环(`module-cycle` 规则),且 `EntryFields.tsx` 等叶子组件未注册为公共入口。抽取共享渲染器到中立模块属于大型重构,且禁用表单并非好的只读体验。
- 但 `workshop.review.ui(.client) → workshop.content.domain` 边已存在,review 可以直接用 `worldbookEntitySchemaV1` / `regexEntrySchemaV1` 类型化解析条目内容。
- 原始数据端点已就绪:`GET /workshop/api/review/submissions/{id}/entries/{entryId}` 返回信封 JSON `{ entryId, type, content }`(`reviewSubmissionEntryRawTransportResponseSchemaV1`),review 客户端只是没有 fetcher。
- Workshop 未发布,review 区段 transport 是 Workshop 内部契约(生产者:review server;消费者:review ui),可按仓库规则原子重基线。

## [S2] Design

### D1 仪表盘布局(解决问题 1)

重构 `ReviewSubmissionSections`(`apps/workshop/src/modules/review/ui/data/ReviewSubmissionData.tsx`)为两栏网格:

- DOM 结构:`.c-review-detail__layout` 包裹 `.c-review-detail__aside`(概览+领取、解析证据、发布状态)与 `.c-review-detail__main`(校验报告、变更摘要、提交内容、审核决定)。aside 在 DOM 中靠前(身份概览优先)。
- ≥72rem:`grid-template-areas: "main aside"`,列 `minmax(0,1fr) 19rem`;aside `position: sticky; top: var(--space-6); align-self: start`。
- <72rem:单栏,`"aside" "main"` 顺序(概览在前)。
- 锚点导航 `.c-review-detail__nav` 保留但始终为横向 chips 行(删除 ≥64rem 的侧边列媒体查询),不再独占 11rem 列。所有分区 `id` 与 `:target` 高亮保持不变(LocatorLink 深链依赖这些 id)。
- 收紧间距:分区间距 `space-5 → space-4`,布局网格间距 `space-5`。

### D2 条目结构化只读预览(解决问题 2)

不复用 authoring 表单组件(见 S1 约束),而是在 review 内建只读检视器,复用 `content/domain` 的条目 schema 与现有展示原语(`c-facts`、`c-review-list`、Badge、chips、`c-review-source`):

- **server**(`apps/workshop/src/modules/review/server/transport.ts` entries 投影器 + `domain/transport.ts` 的 `reviewEntrySummaryTransportSchemaV1`):条目摘要增加 `label: string`(worldbook/character 取 `content.displayName`,regex 取 `content.scriptName`),生产者与消费者同提交更新,不加历史读取路径。
- **client data**:`ui/data/client.ts` 新增 `getReviewSubmissionEntry(submissionId, entryId)`,走 `requestWorkshopData` + `reviewSubmissionEntryRawTransportResponseSchemaV1`;路由助手统一收在 browser-safe 的 `@/modules/review/ui/routes`(含 `reviewSubmissionEntryApiPath`);`@/modules/client-data` 的 `workshopDataKeys` 加 `reviewSubmissionEntry(submissionId, entryId)`;`ui/data/hooks.ts` 加 `useReviewSubmissionEntry`。
- **展示组件** `ui/display/ReviewEntryView.tsx`(纯展示,无 fetch):
  - worldbook/character(`worldbookEntitySchemaV1` 解析后):displayName + 状态徽章(启用/常驻/选择性/正则)、主关键词与次要关键词 chips、备注、正文(转义 `<pre>`)、插入位置与顺序等关键 facts、images 缩略图(复用 review 资源预览路由 `/workshop/api/review/submissions/{id}/assets/{assetId}/preview`)。
  - regex(`regexEntrySchemaV1` 解析后):scriptName + 状态徽章(停用/编辑时运行/仅 Markdown/仅提示词)、findRegex 与 replaceString(mono `<pre>`)、placement 中文标签、深度范围 facts。
  - 原始 JSON 收进 `<details>`(复用 `c-review-details` 样式),内容来自已 fetch 的 envelope,客户端 `JSON.stringify(content, null, 2)`。
- **取数组件** `ui/data/ReviewEntryInspector.tsx`(与 `ReviewDiffData` 同层的 PascalCase SWR 数据组件):SWR 拉取原始条目,渲染 `ReviewEntryView`(schema safeParse 收敛在 View 内,失败回退原始 JSON 视图);加载/失败用带重试的可见状态。
- `SubmissionContent` 的 `kind:'entry'` 分支替换为 `ReviewEntryInspector`,保留"打开完整条目 JSON"外链与 `review-entry-{id}` 锚点 id。
- 条目列表行:类型徽章 + `label`(加粗) + entryId(mono,faint),整行链接到条目区段。
- 图片区段:缩略图包 `<a target="_blank" rel="noopener">` 指向预览路由,点击看大图。

### D3 文案改写(解决问题 3)

原则:去术语化("不可变""ReleasePublication""V1""转义数据"),用短句说明行为与后果。确定的新文案:

- 领取控件(`claim-control.tsx`):说明改"领取用于告诉其他审核者你正在处理这条提交,十分钟后自动过期,不影响任何人的审核权限。";按钮按状态区分:未领取"领取审核"/自己持有"延长领取"/他人持有"接管审核";"释放领取"→"取消领取";消息"领取状态已更新。提交决定时仍会校验权限。"/"已取消领取。"
- 概览领取提示(`SubmissionSummary.tsx`):"已有审核者领取,至 {time} 自动过期。领取只是分工提示,不影响审核权限。"
- 队列 meta(`review-queue.tsx`):"领取只是分工提示,不替代操作前的权限校验。"
- 页面 lead(`ReviewSubmissionData.tsx`):"核对提交内容、校验报告与版本差异;作者文本仅转义展示,不会执行。"
- 提交内容:标题"提交内容(只读)"→"提交内容";空态"选择上方区段加载对应内容,首屏不请求正文数据。";"收起区段"→"收起"。
- 校验报告说明(`ValidationReport.tsx`)压缩为一句:"报告保存提交时的校验结果;批准与发布前会按当前规则集与目录复查动态条件,不会改写此报告。"过期时前置"提交后{原因},",其余不变。
- 解析证据说明:"提交时按当时目录记录的解析结果,仅作审核参考;批准时会按当前目录重新校验。"
- 决定表单(`decision-form.tsx`):meta"提交时会重新校验角色、提交版本与依赖状态。";批准描述"批准后先保存决定,再自动开始发布。";反馈描述"定位反馈会随驳回决定一并交给作者。";提交后消息"批准已保存,发布将自动开始。";按钮"继续确认批准并发布"→"批准并发布","继续确认驳回"→"确认驳回"。

### D4 滚动修复(解决问题 4)

新增 `ui/review-section-link.tsx`(`ReviewSectionLink`):包裹 `ReviewNavigationLink` 并固定 `scroll={false}`,语义为"同页区段导航,保持滚动位置"。替换所有以 `reviewSubmissionPagePath(submissionId, …)` 构造的同页链接:`SubmissionContent`(chips、收起、分页、条目/样式行)、`ValidationReport`(查看发现、下一页)、`ReviewDecision`(按页查看、下一页)。`LocatorLink` 与跨页链接不动(保留默认滚动/锚点行为)。

## [S3] Out of Scope

- 不改动审核队列列表页(`/workshop/review`)布局,仅同步一处领取文案。
- 不做 README 的 Markdown 渲染预览(维持源码预览 + 原文外链)。
- 不改动 authoring editor 的任何组件;不调整模块边界配置。
- 不改动决定/领取/发布的 API 契约与校验逻辑(仅 `entries` 摘要加 `label` 一个字段)。
- 移动端触控目标与既有行为保持不变。

## Tasks

- [x] T1: 滚动修复 — `ReviewSectionLink` + 全量替换同页区段链接 — acceptance: 切换 chips/分页后 `window.scrollY` 不变 (covers: S2/D4)
- [x] T2: entries 摘要加 `label`(schema + server 投影 + 客户端类型) — acceptance: 条目列表显示名称而非仅 entryId;transport schema 测试更新 (covers: S2/D2)
- [x] T3: 条目检视器 — fetcher/key/hook + `ReviewEntryView` + `ReviewEntryInspector`,替换 `kind:'entry'` 分支;assets 缩略图可点开 — acceptance: 世界书/角色/正则条目渲染结构化只读视图,原始 JSON 折叠可查,加载/失败/解析失败均有可见反馈 (covers: S2/D2; depends: T2)
- [x] T4: 仪表盘布局 — 网格重构 + 锚点导航横向化 + 间距收紧 — acceptance: ≥72rem 视口下 aside 粘性于右栏,主栏依次为校验报告/变更摘要/提交内容/审核决定;移动端单栏概览在前 (covers: S2/D1)
- [x] T5: 文案改写(按 D3 清单) — acceptance: D3 列出的旧字符串全部移除,新文案出现在对应位置 (covers: S2/D3)
- [x] T6: 验证 — 受影响单测更新 + `pnpm check` + `pnpm build:cloudflare` — acceptance: 全绿;报告验证命令与结果 (covers: S2; depends: T1, T2, T3, T4, T5)
