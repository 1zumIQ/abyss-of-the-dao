---
feature: workshop-consumer-showcase-ui
status: delivered
updated: 2026-08-22
branch: preview-cf
commits: ac4ea31b4..0233bc9be
---

# Workshop 公开区展示 UI 重构

## Report

**What was built** — Workshop 公开区四个面向用户的页面区块按展示页语言重建。目录卡片 `PackageCard` 重构为横向紧凑构图：左侧全高封面条纹（`clamp()` 定宽，无缩略图时为几何底纹 + 首字 monogram 小色块），右侧依次为标题行（整卡覆盖链接 + 行内版本号）、两行摘要、单行元信息（类型徽标 + 紧凑署名 + 发布日期），独立 footer 与卡片内 pub id 展示一并删除；栅格与虚拟化断点同步为 1/2 列。发布者页头改为渐变面板身份区：客户端 `PublisherAvatar`（`currentAvatarUrl` 图像 + 按 URL 记录的失败回退 monogram、金色发丝环）经 `avatar` 插槽由 client 页面组合进 browser-safe 的 `PublisherProfile`。包/精确版本/发布者三页新增 `ConsumerBackLink`：会话历史 marker 存在前序条目时 `router.back()`（保留滚动与 nuqs 筛选，不重复请求），否则退化为 client-side Link。

包详情页从数据面板重建为展示页：hero（徽标/H1/摘要/元信息/操作）+ 挂载即自动加载的版本内容展示 `ConsumerReleaseShowcase`（内容构成芯片锚点条、README 经 `SafeReadme` + `allowedImageUrls` 内联渲染、条目/样式/图片资源章节），版本历史与依赖冲突迁入 sticky 边栏。条目详情首页完整时用 dymod 契约 `safeParse` 渲染字段化视图（worldbook/character 关键词 chips 与正文，regex 的查找/替换代码块与作用位置文案），超长分页或解析失败回退分页原文视图。撤回/错误/快照过期/有界分页/abort/LKG 语义全部保留。

**Verification** — 全部在最终代码状态上执行：

- `vitest run src/modules/registry src/platform`（apps/workshop）— 712 tests PASS（含新 `ConsumerReleaseShowcase`/`ConsumerBackLink`/`PublisherAvatar` 测试与改写的目录页测试）
- `vitest run src/app`（apps/workshop）— 575 tests PASS
- `pnpm typecheck`（apps/workshop，4 个 tsconfig）— PASS
- `pnpm lint`（apps/workshop，eslint --max-warnings=0）— PASS
- `pnpm validate:module-boundaries` — PASS（3419 production sources）
- 根 `pnpm check`（turbo typecheck+lint+test+validate:module-boundaries）— 43/43 PASS
- 根 `pnpm build:cloudflare` — 5/5 PASS
- 未做浏览器目测：本机 3001 端口被另一 worktree 的 dev server 占用，且本地无公开区种子数据；视觉效果以 CSS/语义测试与代码审查覆盖。

**Journey log**

- `registry/ui` 区域的 runtimeKind 是 browser-safe（禁止 import React/client 区域）：交互头像不能放进 `PublisherProfile`，解法是 `PublisherAvatar` 放 client 区域 + `avatar`/`backLink` 插槽组合，边界检查器会强制这一分层。
- 公开区复用 authoring 的 history marker 会形成 registry↔authoring 模块环；纯函数下沉到 `platform/browser/session-history.ts`、navigation-guard 以别名转出口径保持兼容（history.state 键不变）是零行为变更的拆环方式。
- 卡片标题 h2 内 Link 与版本号 span 之间必须显式 `{' '}`，否则可访问名粘连为 "Alphav1.0.0"，目录页测试的 heading 查询随之改为前缀正则。
- `ConsumerReleaseShowcase` 的挂载自动加载用 `requestedRef` 保证每次挂载只发一次（error/expired 只经按钮重试）；若未来启用 React StrictMode，此守卫需改为随 effect 重跑重发（当前 Next 配置未启用）。
- `packages/catalog-data` 的 orama 搜索索引生成非确定性：跑 check/build 会产生无关哈希 churn，提交前需 `git checkout -- packages/catalog-data/` 排除。

## [S1] Problem

Workshop 面向用户的公开区（目录卡片、发布者页、包详情页）当前是后台面板式的 UI：

1. 发布者页头 `c-panel c-pub-profile` 在桌面端是一个朴素的单行面板，小头像 + 名称 + ID，缺乏精致感。
2. 目录卡片 `c-pub-card` 竖向构图不够 compact：独立 footer（border-top + 署名 + 日期）浪费空间，卡片重复展示 publisher id，无缩略图时媒体区是一整块大色块。
3. 发布者页与包详情页没有返回目录的功能（包页只有一行 xs 灰色面包屑文字）。
4. 包详情页是数据面板而非展示页：README 折叠在"查看完整内容"按钮之后、图片不直接展示、条目/正则详情直接展示 raw JSON 分页文本。

## [S2] Design

### 目录卡片 `c-pub-card` 横向紧凑重构

- 横向 flex：左侧媒体条纹（全高封面裁切，`clamp()` 定宽，不留大色块），右侧内容列。
- 内容列：标题行（标题链接 + 行内版本号）→ 摘要（2 行 clamp）→ 元信息行（类型徽标 + 紧凑署名（仅名称，无 pub id）+ 发布日期）→ 可选操作区。
- 删除独立 footer 元素与卡片内 pub id 展示；保留标题链接 `::after` 整卡覆盖模式，可交互子元素继续用 z-index 保持可点。
- 无缩略图占位从大色块收缩为小尺寸 monogram 色块（沿用既有调色板 hash）。
- 栅格改为 1 列（<40rem）/ 2 列（≥40rem），同步 `VirtualizedPackageGrid.columnsForViewport`、`DEFAULT_ROW_HEIGHT_REM` 与 `PACKAGE_CARD_IMAGE_SIZES`。
- 卡片操作区（`c-pub-split-action` 等）桌面端收紧为紧凑单行；逻辑不变。
- `PublisherIdentity` 增加紧凑变体（头像 + 名称，无 id 行），卡片与详情页 hero 署名均使用紧凑变体（发布者身份经发布者页表达，作品页不重复 pub id）。

### 发布者页头 `c-pub-profile` 重设计

- 身份区：较大头像（优先渲染契约中的 `currentAvatarUrl`，`referrerPolicy="no-referrer"`，加载失败按 URL 记录并回退衬线首字 monogram），名称（`clamp(--text-xl, 2.5vw, --text-2xl)` 650），`@publisherId`（mono/faint）。
- 渐变面板 + 从容留白 + 金色发丝线头像环；移动端紧凑；不再使用裸 `c-panel` 外观。
- 头像需客户端 onError 回退，`PublisherAvatar` 位于 client 区域；browser-safe 的 `PublisherProfile` 通过 `avatar`/`backLink` 插槽由 client 页面组合（browser-safe 模块不得 import React 或 client 区域）。

### 返回目录导航

- 新增 client 组件 `ConsumerBackLink`：渲染 `<Link href={fallbackHref}>`；点击时若当前历史条目存在同会话前序条目（会话历史 marker `position > 0`）则 `preventDefault` + `router.back()`（popstate：保留滚动位置与目录 nuqs 筛选状态，Router Cache 即时恢复）；否则走默认 client-side Link 导航（pinned registry 会话缓存命中，无 registry 网络重取）。marker 纯函数从 authoring 的 navigation-guard 下沉到 `platform/browser/session-history.ts`（原名称以别名转出口径保持兼容，history.state 键不变），避免 registry↔authoring 模块环。
- 包页（latest）：`返回目录`，fallback `/workshop`；精确版本页（非 latest）：`返回作品页`，fallback 包页路由；发布者页：`返回目录`。
- 样式为带箭头的幽灵链接行，替换包页现有面包屑。

### 包详情页展示化重构（`ConsumerReleaseView` 重写，latest 与精确版本页共用）

- 页首 hero（非面板）：徽标行（类型 / 版本 / 状态）→ H1 名称 → 摘要 → 元信息行（署名 · 发布时间 · 归档大小）→ 主操作区（action slot 不变）。
- 挂载后自动加载 release document overview（废除"查看完整内容"意图门槛），加载中显示骨架；error/expired/撤回 只读语义与文案保持。
- 主栏依次：内容构成芯片条（非零计数，锚点跳转）→ 版本说明（`SafeReadme` 直接内联渲染，图片经 `allowedImageUrls` 直接展示，超长保留分页续读）→ 条目清单 → 样式 → 图片资源（名称/尺寸/大小列表，不暴露 asset URL）→ （无 README 或空章节自动隐藏）。
- 条目详情结构化渲染，不再直接展示 JSON：用 `@/modules/content/domain` 的 dymod 契约 `safeParse` 详情首页文本——worldbook/character 渲染 名称、关键词 chips、正文、元信息（常驻/选择性/位置）；regex 渲染 scriptName、findRegex/replaceString 代码块、应用位置与标志。仅当详情需分页（>64KiB）或解析失败时回退到现有分页原文视图。
- 样式详情仍是 CSS 代码块（代码即合适呈现）；条目/样式/资源的分页、abort、LKG 行为沿用 `useConsumerReleaseDocumentController`。
- 右侧 sticky 边栏：版本历史（`ReleaseHistory` 不变）+ 依赖与冲突（迁入边栏，紧凑呈现）。
- `ConsumerPackageWithoutInstallableReleaseView` 以同一视觉语言重建（返回链接 + 精简 hero + 提示 + 历史）。
- 撤回提示、RegistryStatus、`data-registry-source` 包裹结构保持不变。

### 实施约束

- 不改 registry 协议/快照/投影契约（不向消费者投影暴露 asset URL；README 图片走既有 `allowedImageUrls`）。
- 不改 URL、`revalidate`、metadata、pinned-projection/会话缓存机制、虚拟化机制（仅同步断点与估算）。
- 目录页 chrome（筛选、分页、移动端 sheet）与 `ConsumerDirectoryPage` 逻辑不变；仅卡片与栅格变化。
- CSS 继续用 `registry.css` 的 `.c-pub-*` BEM 词汇与 tokens（rem/clamp/dvh，无硬编码 px 布局）；清理被替换的旧块（footer/identity/content 等）。
- `ConsumerReleaseDocument` 被新组合取代后删除，其测试改写为新组件的可观察行为（自动加载、分页、abort、expired、LKG）。

## [S3] Out of Scope

- 不新增 asset 图库直出（需要契约变更）；README 内嵌图片即展示窗口。
- 不改动移动端 shell/顶栏、私有区/管理区/草稿区 UI。
- 不改发布/审核/预览方案调整的任何领域逻辑（action slot 组件逻辑不动，仅卡片内 CSS 收紧）。
- 不为本重构新增 e2e；以组件级 Vitest + typecheck/lint/build 验证。

## Tasks

- [x] T1: 横向紧凑 PackageCard + PublisherIdentity 紧凑变体 + 栅格/虚拟化断点与图片 sizes 同步 — acceptance: 目录与发布者页卡片为横向布局，无 footer 与 pub id，虚拟滚动与断点行为一致，`PackageCardMedia` 既有测试通过 (covers: S2)
- [x] T2: c-pub-profile 桌面端重设计（头像图像 + monogram 回退）— acceptance: 发布者页头为新版身份区，`currentAvatarUrl` 存在时渲染图片、失败回退首字 (covers: S2)
- [x] T3: ConsumerBackLink 组件并接入发布者/包/精确版本三页 — acceptance: 三页出现返回链接；有同会话历史时点击执行 router.back()，否则导航到 fallback 路由 (covers: S2)
- [x] T4: ConsumerReleaseView 展示页重构（hero + 自动加载 + README 内联 + 章节 + 边栏）— acceptance: 包页挂载后自动渲染 README（图片内联），内容构成为芯片条，版本历史/依赖在 sticky 边栏，无"查看完整内容"门槛 (covers: S2; depends: T3)
- [x] T5: 条目详情结构化渲染（worldbook/character/regex）+ 分页/解析失败回退 — acceptance: 典型条目详情显示字段化内容而非 JSON；超过单页或解析失败时回退原文分页视图 (covers: S2; depends: T4)
- [x] T6: 测试更新与全量验证 — acceptance: 受影响的 Vitest 套件改写后通过，`pnpm check` 与受影响 workspace 构建通过 (covers: S2; depends: T1, T2, T3, T4, T5)
