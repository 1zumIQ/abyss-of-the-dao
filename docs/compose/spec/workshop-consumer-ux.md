---
feature: workshop-consumer-ux
status: in-progress
updated: 2026-08-21
branch: preview-cf
commits: <base-sha>..<head-sha> # filled at delivery
---

# Workshop 消费者页面 UX 重构（目录页 + package/release 页）

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

## [S1] Problem

workshop 公开目录页与 package/release 详情页存在一组互相独立但同域的 UX 缺陷：

1. 图片资源（assets）以纯文本清单形式列在页面最底部（label/path/宽高/字节数），无法预览；条目（世界书/角色）schema 中自带的 `images` 数组完全被详情页忽略。
2. 条目详情把所有设置字段（关键词、备注、插入位置、顺序、概率等）平铺罗列，喧宾夺主；核心的条目正文用 `<p>` 纯文本渲染（`ConsumerReleaseEntryDetailView.tsx:122`），markdown 源码裸露、换行丢失；README 翻页后也掉回 `<pre>` 原文。
3. release 页 hero 的 meta、actions 与 showcase 顶部的内容芯片（c-pub-chips）顺序向下堆叠，占用文档流高度，右上区域空白浪费。
4. 安装文案使用内部实现语言：「当前未安装，调整后不安装」「加入 v1.0.0」「取消加入」「移出配置」「改为自动选择版本」等，用户无法理解。
5. Bug A：详情页「加入 vX」（intent=pin）后点「取消加入」（intent=clear）无效——worker `runtime.ts:924-925` 对 previousIntent=pin 的 clear 只执行 `unlock-package`（摘锁不移除），包仍留在 proposed 方案中；再点一次抛 `PackageSelectionError`。同操作还会触发右下角预览面板莫名其妙展开——Bug B：面板对任何 `transition === 'intent-updated'` 一刀切强制展开（`WorkshopPreviewPanel.tsx:41-54`），不区分操作方向，连幂等早退也展开。
6. 目录卡片在安装（加入）后没有任何取消/卸载入口，只能进详情页，而详情页路径又有 Bug A。

## [S2] Design

总原则：workshop 未上线，本次涉及的所有契约（release document 投影 V1、worker view-state 协议）均为 workshop 独占生产/消费，按 AGENTS.md 未上线政策直接 rebaseline，不留历史读者。UI 追求现代、简洁、高级感；组件化复用，不过度设计。

### D1 资产图片契约（gallery 前置）

`ConsumerReleaseAssetPageV1` 条目增加 `url` 字段：删除 `withoutAssetLocator()`（`release-document-presentation.ts:813-827`），`projectConsumerReleaseAssetPage` 直接输出 `projectAllReleaseAssets` 的结果（`:782-793` 已含 `url: resolveImmutableContentUrl(contentBaseUrl, asset.pathname)`），同步更新 `consumerReleaseAssetPageSchemaV1`（`:313-344`）与相关测试、注释（`:923` 的 "without exposing an immutable locator" 注释删除——客户端会话本就持有 contentBaseUrl，URL 不是秘密）。

### D2 图片画廊与灯箱

新增 `apps/workshop/src/modules/registry/ui/client/` 下的画廊组件（如 `ReleaseImageGallery.tsx` + `ImageLightbox.tsx`，实现时可合并/拆分，职责：缩略图网格 + 全屏浏览）：

- 网格：响应式 `grid`（`auto-fill, minmax`），缩略图定比例裁剪（`aspect-ratio` + `object-fit: cover`），`loading="lazy" decoding="async"`，hover 浮层显示 label；点击打开灯箱。不用 next/image（immutable CDN URL 无 remotePatterns 配置，plain img 即可）。
- 灯箱：基于 `@daoyuan/ui/dialog`（radix 封装，workshop 已依赖 `@daoyuan/ui`）实现全屏查看：大图 `object-fit: contain`、caption（label + 尺寸）、上一张/下一张按钮、键盘 ←/→/Esc、计数器「3 / 12」。该灯箱同时服务 D3 的条目图片。
- `ConsumerReleaseAssetsSection` 由文本清单改为渲染画廊；保留分页器与计数头部。

### D3 条目详情重构

`ConsumerReleaseEntryDetailView.tsx` 重排信息层级（世界书/角色与正则共用骨架）：

- 直接显示（核心）：标题 + 状态徽章行；主关键词 chips（紧凑一行可换行）；**正文用 markdown 渲染**——复用 `SafeReadme` 的 react-markdown 管线（`apps/workshop/src/modules/registry/ui/SafeReadme.tsx`），若其与 readme 语义耦合则抽取通用 `SafeMarkdown` 组件、SafeReadme 改为薄包装；条目正文图片白名单 = 该条目 `entity.images[].url`；条目 `images` 以画廊缩略图带渲染（点击进 D2 灯箱）。
- 二次折叠（次要）：次要关键词、备注、插入位置、插入顺序、触发概率（正则：作用于、深度范围）收进 `<details class="c-pub-entry-detail__settings">`「详细设置」折叠区。正则的查找/替换 `<pre>` 属核心内容，保持直接显示。
- 超长分页条目的原文回退（`ConsumerReleaseTextFragment`）保持不变。
- `ConsumerReleaseReadmeSection.tsx`：翻页后的 continuation 片段同样走 markdown 渲染，不再 `<pre>` 裸露源码。

### D4 Hero 布局

`ConsumerReleaseView.tsx` + `registry.css` 的 `.c-pub-hero*` 区块改为桌面端两列网格：左列 badges + 标题 + 摘要；右列新增 `c-pub-hero__aside` 容器，依次放 `c-pub-hero__meta`（发布者/日期/大小）、`c-pub-hero__actions`（安装操作）、内容芯片。移动端自然纵向堆叠。内容芯片从 `ConsumerReleaseShowcase` 顶部锚点条迁移到 hero aside（数据用 `release.contentCounts`，无需等文档加载，消除布局位移；showcase 各分区锚点 id 保持不变），showcase 删除 chips 条。`ConsumerPackageWithoutInstallableReleaseView` 复用同一 hero 结构（无 chips）。

### D5 安装动作与文案系统

抽取纯推导逻辑到 `apps/workshop/src/modules/local-preview/ui/session/` 下的新模块（如 `package-install-model.ts`）：输入 `ConsumerPackageSelection` + 当前版本上下文，输出 `{ statusText, primary: {label,intent,disabled} | null, secondary: [{label,intent,tone}] }` 视图模型；`DirectoryPackageIntentAction` 与 `ExactReleaseIntentActions` 改为消费该模型的纯展示组件，消除两份重复的 intent/文案推导。

文案词汇表（全站统一，替换所有「加入/取消加入/移出配置/当前未安装，调整后不安装」类文案）：

- 未安装：`安装`（release 页 `安装 v{x}`；已装其他版本时 `切换到 v{x}`）
- 已在方案/已安装：状态 `已安装 v{x}`；proposed 非 actual 时状态 `将安装 v{x}`（自动选择版本：`将安装（自动选择版本）`；版本待检查：`将安装，版本待确认`）
- 已安装且版本将切换：`已安装 v{a}，将切换到 v{p}`
- 待移除（actual && !proposed）：状态 `已安装 v{a}，将卸载`，主按钮 `撤销卸载`
- 操作按钮：卸载/取消统一为——actual 包 `卸载`（remove intent），仅方案内包 `取消安装`（clear intent），均进 `secondary`；锁定语义：`锁定此版本` / 锁定后 `解除锁定`（替换「改为自动选择版本」）
- 反馈与横幅：「正在调整本地方案…」→「正在更新安装方案…」；「未能更新本地方案。重试调整」→「更新失败。」+「重试」；RegistryStatus 横幅与 aria-label 中的「本地方案」同步改为「安装方案」；「当前角色卡版本暂不支持调整扩展」→「当前角色卡版本暂不支持安装扩展」；`ConsumerReleaseView` 空态「不能再加入或锁定这些版本」→「不能再安装或锁定这些版本」，yanked 提示「仍可在本地预览中移除」→「仍可卸载」。

目录卡片（req 6）：卡片动作区在 split 按钮旁增加次要取消入口——仅方案内（add-unlocked 或 pin）显示 `取消安装`（clear）；actual 显示 `卸载`（remove）；removed 状态主按钮即 `撤销卸载`。复用 D5 模型，不新造逻辑。

### D6 Bug A：clear-after-pin 只解锁不移除

`apps/workshop/src/modules/local-preview/worker/runtime.ts:916-929`：`previousIntent?.operation === 'pin'` 分支按该包是否在实际安装集内区分（参照 `#applyUnsupportedPackageIntent` 用 `#actualReleases.has(packageId)` 的既有做法）——已实际安装 → `unlock-package`（保留现状语义：解除锁定）；未实际安装 → `remove-package`。补回归测试：pin 加入 → clear 后 proposed 为空；actual+pin → clear 后仅摘锁保留安装。

### D7 Bug B：预览面板按操作方向展开

worker view-state 协议（`worker/protocol.ts`，workshop 独占）为 intent 广播增加方向信息（如 `lastPackageIntentDirection: 'install' | 'uninstall' | null`，或等价的 transition 细分；实现者选最小改动）：add/pin/撤销移除类记 `install`，remove/取消安装类记 `uninstall`，幂等早退不触发方向更新。`WorkshopPreviewPanel.tsx` 仅在新广播为 install 方向时自动展开，uninstall 方向保持当前展开状态。更新 `WorkshopPreviewPanel.test.tsx:201-217` 的既有断言为方向化语义并补 uninstall 用例。

## [S3] Out of Scope

- 不改目录页的搜索/筛选/虚拟滚动结构与卡片信息架构（仅动作区与文案）。
- 不改安装状态机本身（actual/proposed/intent 模型）、不改任何 HTTP API 与持久化数据。
- 不做样式（CSS）详情的语法高亮、不做正则测试器等增强。
- 不动 wiki 灯箱实现；不把它下沉到 packages/ui（本次只在 workshop 内新建）。
- 不处理条目超长分页回退体验的重新设计（保留原文视图）。

## Tasks

- [ ] T1: 资产契约暴露 `url`（schema、projection、注释、既有测试）— acceptance: `projectConsumerReleaseAssetPage` 输出项含可用 https `url`，相关单测通过 (covers: D1)
- [ ] T2: 画廊 + 灯箱组件并替换 assets 文本清单 — acceptance: assets 分区渲染缩略图网格，点击开灯箱可前后浏览/键盘操作/Esc 关闭 (covers: D2; depends: T1)
- [ ] T3: 条目详情重构 + README continuation markdown — acceptance: 世界书/角色条目正文以 markdown 渲染、条目图片可预览进灯箱、次要设置折叠进「详细设置」；README 翻页后仍渲染 markdown (covers: D3; depends: T2 共享灯箱)
- [ ] T4: Hero 两列网格 + chips 迁移 — acceptance: 桌面端 meta/actions/chips 位于 hero 右上 aside，不增加文档流高度；showcase 无 chips 条且锚点仍可跳转 (covers: D4)
- [ ] T5: 安装模型抽取 + 文案统一 + 目录卡取消按钮 — acceptance: 全站无「加入/取消加入/移出配置/当前未安装，调整后…」文案；卡片在安装后显示可用的取消/卸载按钮 (covers: D5)
- [ ] T6: Bug A 修复 + 回归测试 — acceptance: 详情页 pin 安装后取消安装真正移除（proposed 清空）；已安装锁定包 clear 仅解除锁定 (covers: D6)
- [ ] T7: Bug B 方向感知展开 + 测试更新 — acceptance: 取消安装/卸载不展开面板；安装/锁定/撤销卸载仍自动展开；幂等操作不展开 (covers: D7)
- [ ] T8: 全量验证 — acceptance: `pnpm check`、workshop 相关单测、`pnpm build:cloudflare` 全绿；记录命令与结果 (covers: D1-D7; depends: T1, T2, T3, T4, T5, T6, T7)
