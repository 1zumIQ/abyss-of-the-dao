---
feature: workshop-consumer-showcase-polish
status: in-progress
updated: 2026-08-24
branch: preview-cf
commits: 93bbe31af..<head>
---

# Workshop 公开区展示打磨（画廊 / 条目 / 卡片操作 / Pin）

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — 公开区展示页按六项反馈整体打磨。消费投影契约的条目项新增 `label`（投影时从已验签内容提取 worldbook/character `displayName`、regex `scriptName`），条目区改为按类型分组（世界书/角色/正则）的紧凑行卡，行标题为展示名，entry id 降级到「详细设置」抽屉元信息；有界分页保留。图片资源重写为横向虚拟条带画廊：统一视觉高度、宽度随宽高比自适应，左右圆形按钮按视口步进滚动，挂载即自动补齐全量资源清单（全集 ≤100，至多一次额外 worker 查询），灯箱以全集计数浏览且不跨过未就绪槽位；资源章节不再需要翻页器。

目录卡片的安装命令重构为单一状态机编排：`c-pub-action-status` 移入卡片标题行右端（小号弱化文本、超长省略、`role="status"`），命令失败时主按钮位本身变为「重试」重放上一意图，失败前的自然主操作保留为 ghost 次操作，独立重试按钮删除；标题行状态与底部操作区通过会话级外部存储共享命令状态（`successToken` 仅在成功后自增，用于复位版本选择）。「锁定」词汇全部替换为 Pin 图标按钮语言：卡片版本选择器是 Pin 图标按钮（原生 select 覆层保证下拉可靠性），详情页为「固定此版本/取消固定」图标按钮。返回链接获得从容的留白与 focus 环，`.c-workshop-main` 增加桌面端底部留白，包页主栏顺序调整为 图片资源 → 条目 → 样式 → 版本说明，hero 内容芯片同步。

**Verification** — 全部在最终代码状态上执行：

- `pnpm vitest run src`（apps/workshop）— 463 files / 3577 tests PASS（含新增 label 投影契约测试、横向画廊/稀疏槽位灯箱测试、状态机重试编排测试）
- `pnpm typecheck`（apps/workshop，4 个 tsconfig）— PASS
- `pnpm lint`（apps/workshop，eslint --max-warnings=0）— PASS
- 根 `pnpm check` — 43/43 PASS（含 module boundaries，3427 production sources）
- 根 `pnpm build:cloudflare` — 5/5 PASS
- Husky pre-commit（两次 amend）均完整跑通
- 未做浏览器目测（本地无公开区种子数据）；CSS 视觉以代码审查覆盖

**Journey log**

- 卡片状态要放到标题行而操作区留在底部，两个区域需要同一份命令状态：把 pending/failed 提升到模块级外部存储（`useSyncExternalStore` 按 packageId 键）比 prop 钻孔或双挂载去抖都简单，且天然 SSR 安全。
- 2026-08-24 后续审计确认该模块级 Map 的实际生命周期长于
  `WorkshopPreviewSessionBoundary`，并非真正 session-scoped；旧异步命令还可在卸载后回写。
  Proposed ADR
  [`2026-08-24-workshop-package-intent-session-owner.md`](../../decisions/2026-08-24-workshop-package-intent-session-owner.md)
  计划把状态折回既有 `WorkshopPreviewReactStore`。在 ADR 实施前，本报告仍描述当前已交付实现，
  不把“会话级”意图误写成已满足的生命周期事实。
- 「重试」并入主按钮位后会吞掉自然主操作（pin 失败后无法直达自动选版安装）：用 `retryAlternates` 在意图不同时把自然主操作保留为 ghost 次操作，死路消失。
- 版本选择的「成功才清空、失败保留」语义改用 `key={successToken}` 重挂载实现，避免 effect 内 setState 触发 react-hooks/set-state-in-effect；注意测试断言要在重挂载后重新查询元素。
- eslint-plugin-react-hooks v7 对 TanStack Virtual 的 `useVirtualizer` 有内置 incompatible-library 标记（React Compiler 记忆化互操作提示，仓库未启用 Compiler）；仿照 `useWorkshopWindowVirtualizer` 把 API 形状隔离进 `useWorkshopElementVirtualizer` 并在该隔离层统一豁免。
- 懒加载图片只增大轨道 scrollWidth、不改变视口尺寸：ResizeObserver 必须同时观察轨道元素，否则左右导航按钮在图片加载完成前不会出现。

## [S1] Problem

上一轮交付的公开区展示页（`93bbe31af`）遗留六类体验问题：

1. `c-pub-back` 返回链接的 padding/margin 与页面节奏不协调。
2. 包详情页先展示 README，图片资源与条目被压后；页面内容底部距浏览器下边框太近。
3. 图片资源是缩略图网格、条目是平铺手风琴，视觉不够现代高级，且对超多图片（≤100）/超多条目（≤4096）的适配不足。
4. 条目行把无展示意义的 entry id 当作标题。
5. `c-pub-action-status` 在 `pub-card` 内独占一行，浪费纵向空间。
6. 版本固定控件使用「锁定版本」文字（select 占位符、按钮文案），不符合安装词汇；且命令失败时的「重试」是 status 内的独立按钮，没有与安装/固定动作通过状态机编排。

## [S2] Design

### 条目展示名进入消费投影契约（未上线重定基线）

- 消费投影契约 `consumerReleaseContentSchemaV1.entries.items` 与
  `consumerReleaseEntryPageSchemaV1.items` 的条目项新增 `label` 字段
  （normalized text）。投影时从已验签 ReleaseDocument 的条目内容提取：
  worldbook/character 取 `displayName`，regex 取 `scriptName`（两者均为
  schema 必填，提取是全函数）。
- 已发布的 Registry Index 契约（`publicReleaseEntrySchemaV1`）与 SSR
  materialized 投影不变；该契约的 producer（浏览器 worker session 投影）与
  consumer（React UI）在同一 checkout 内原子更新，符合 Workshop 未上线
  重定基线政策。

### 图片资源横向虚拟画廊（`ReleaseImageGallery` 重写）

- 横向滚动条带：缩略图统一视觉高度（`clamp()`），宽度按图片宽高比自适应
  （缺省 4/3），横向 scroll-snap，`loading="lazy"`。
- `@tanstack/react-virtual` 元素滚动横向虚拟列表：以 `totalCount` 为槽位数，
  仅渲染可视窗口；未加载槽位渲染占位骨架。
- 左右圆形导航按钮按视口宽度滚动条带，边界禁用；内容不溢出时隐藏。
- 挂载时补齐剩余资源页（`totalCount ≤ 100`，至多 1 次额外 worker 查询，
  仅元数据；图片本身仍懒加载），虚拟槽位与灯箱因此总有完整数据。
- 灯箱沿用 `ImageLightbox`，计数器为全集位置；相邻槽位未就绪时导航按钮禁用。
- 资源章节移除 `ConsumerReleaseInventoryPager`（滚动取代翻页）；章节头保留
  「n 项」徽标。
- Controller：单一 `assetPage` 状态改为按 offset 累积的有序资源列表
  （幂等补齐、in-flight 去重、abort 安全）。

### 条目区类型分组重构

- 条目章节按类型分组渲染（世界书/角色/正则，仅渲染当前页存在的组）：
  组头为类型名 + 计数，组内为紧凑行卡。
- 行主标题为展示名（`label`）；右侧「默认开启/默认关闭」徽标 + chevron；
  点击展开抽屉详情（现有手风琴语义不变）。
- 抽屉详情保持结构化渲染；entry id 降级为详情内的小字 mono 元信息。
  超长分页或解析失败仍回退分页原文视图。
- 保留章节级有界分页（80/页），保证超多条目不撑爆 DOM；样式章节行卡与
  新行语言对齐（path 标题 + 大小）。

### 卡片操作状态机编排与状态位置

- `c-pub-action-status` 移入 `pub-card` 标题行右端：小号弱化文本，超长
  省略 + `title` 提示，`aria-live="polite"`；不再独占一行。
- 命令状态机编排进操作按钮：共享 hook 输出统一呈现——idle 按模型渲染
  主/次按钮；pending 全部禁用 + `aria-busy`；failed 时主按钮位变为
  「重试」（重放 `lastIntent`）。删除 `PackageIntentCommandFeedback`
  （status 内不再出现独立重试按钮）。
- 三个消费点统一接入：目录卡片（状态在标题行右端）、包详情 hero 操作区
  （状态文本仍在按钮组下方）、不可安装版本操作（唯一 ghost 按钮兼作重试）。

### Pin 图标按钮替换「锁定」词汇

- 目录卡片：版本 `<select>` 改为 Pin 图标按钮（原生 select，`appearance:
  none`，Pin SVG 背景、文字透明，sr-only label「固定版本」），点开原生
  下拉选版本即固定；split action 变为 [主按钮 | Pin 按钮]。
- 包详情页：「锁定此版本」→ Pin 图标 + 「固定此版本」；「解除锁定」→
  PinOff 图标 + 「取消固定」。消费区全部文案不再出现「锁定」字样
  （含 ConsumerReleaseView 撤回说明文案）；图标用 lucide `Pin`/`PinOff`。

### 返回链接与页面底部留白

- `.c-pub-back` 调整 padding/margin 为从容的导航行（保留箭头 hover 位移）。
- `.c-workshop-main` 增加基础 `padding-block-end`（桌面端同样生效）；移动端
  规则在基础上叠加顶栏/标签栏避让，不整体替换。

### 章节顺序

- 主栏顺序：图片资源 → 条目 → 样式 → 版本说明；hero 内容芯片同步为
  图片资源 → 世界书 → 角色 → 正则 → 样式。

### 实施约束

- 不改 Registry Index/公开 API/SSR materialized 契约，不改 URL、路由、
  metadata、pinned 会话缓存机制。
- 不为条目引入虚拟化（有界分页保留）；不为本次改动新增 e2e。
- 私有区/Tavern 预览面板（`local-preview/ui/panel`、`view-model`）的
  「锁定」措辞不在本次范围。
- CSS 继续 `registry.css` 的 `.c-pub-*` BEM 词汇与 tokens（rem/clamp，
  无硬编码 px 布局）；清理被替换的旧块。

## [S3] Out of Scope

- 不新增资源直出契约（画廊消费既有 `allowedImageUrls`/asset page URL）。
- 不改发布/审核/预览方案领域逻辑；不改目录页筛选、移动端 sheet。
- 不改 Tavern 预览工作区面板与私有区 UI。

## Tasks

- [x] T1: 消费投影契约新增条目 `label` 并在投影时提取 — acceptance: overview 与条目页 items 携带 displayName/scriptName 提取的 label，缺失 label 的载荷无法通过当前版本 schema（covers: S2）
- [x] T2: `ReleaseImageGallery` 重写为横向虚拟条带画廊（左右按钮 + 挂载补齐全量 + 灯箱全集导航），controller 资源累积，资源章节移除翻页器 — acceptance: 画廊为横向条带与左右导航按钮，灯箱计数为全集位置，资源章节无「上一页/下一页」（covers: S2）
- [x] T3: 条目章节类型分组 + 展示名标题 + 抽屉内 entry id 元信息 — acceptance: 条目按世界书/角色/正则分组，行标题为展示名，entry id 仅出现在抽屉详情元信息中，分页语义不变（covers: S2; depends: T1）
- [x] T4: 卡片状态移至标题行右端 + 命令状态机编排（failed 时主按钮变「重试」重放 lastIntent，删除独立重试按钮） — acceptance: 卡片标题行右端显示状态文本；命令失败后主按钮为「重试」且点击重放上一意图；status 内无重试按钮（covers: S2）
- [x] T5: Pin/PinOff 图标按钮替换「锁定」词汇（卡片版本选择器 + 详情页固定/取消固定 + 全部消费区文案） — acceptance: 消费区 UI 不再出现「锁定」字样；卡片 Pin 按钮选中版本即固定；详情页为「固定此版本/取消固定」图标按钮（covers: S2; depends: T4）
- [x] T6: `c-pub-back` 留白调整 + `.c-workshop-main` 底部留白 + 章节/芯片顺序调整 — acceptance: 返回链接与页底留白符合设计；包页主栏顺序为图片资源→条目→样式→版本说明，芯片顺序一致（covers: S2）
- [x] T7: 测试更新与全量验证 — acceptance: 受影响 Vitest 套件改写后通过，`pnpm check` 与 Workshop 构建通过（covers: S2; depends: T1, T2, T3, T4, T5, T6）
