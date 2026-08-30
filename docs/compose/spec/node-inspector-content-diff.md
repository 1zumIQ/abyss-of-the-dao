---
feature: node-inspector-content-diff
status: delivered
updated: 2026-08-22
branch: preview-cf
commits: dad4efd7b523b097db32415ff69c1db3bd0f5b51..a43b2c00e, 792ec5dd0..b593fe65d
---

# 节点检查器条目卡与内容差异面板重构

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — 节点检查器的条目卡与内容差异展示按 S2 设计完成重构。条目卡提取为 `LocalPreviewEntryCard`，纯派生逻辑（标题/事实/开关文案）移入 `local-preview-entry.ts`；卡底部合并为单行——左侧变化事实、右下角紧凑动作组，「还原原版」与「查看内容变化」（披露按钮，`aria-expanded` + 旋转 chevron + `aria-controls`）不再独占整行。`LocalPreviewEntryContentDiff` 重写为卡内联展开面板：人类可读标题、「内容变化」徽章与信任说明、加载骨架（shimmer）、失败态 `role="alert"` + 重试按钮、按字段的版本窗格（已安装/原版/调整后）带语义状态点（本地修改 warning、待调整 gold）、UTF-8 字节数、缺失值淡色斜体占位与截断提示；展开卡片金色描边高亮，收起即卸载。

展开选择改为 `{nodeId, entryId}` 对的派生态：仅当节点未变、条目仍存在且可构造详情请求时视为展开，回到原节点恢复阅读位置，条目/版本缺失时自动收敛，不会残留冻结或滚动状态。展开期间 `useEntryPageSize` 冻结自适应（含条目总数变化时的 reset），`.nodeInspector` 临时允许纵向滚动兜底桌面固定高列。CSS 模块整体重写：全部使用设计令牌（明暗两主题自动适配），无 px 布局尺寸，≤48rem 窗格纵向堆叠，动效遵循全局 reduced-motion 兜底。数据管线（worker 协议/session/view-model）未动。

**Verification** —

- `pnpm exec vitest run LocalPreviewNodeInspector.test.tsx LocalPreviewSelectedNodeInspector.test.tsx`（apps/workshop）：13/13 通过（含新增展开/收起、单开互斥、失败重试用例）。
- `pnpm test:unit`（apps/workshop 全量单元测试）：497 文件 / 3822 用例全部通过。
- `pnpm typecheck`（apps/workshop 四个 tsconfig）：通过。
- `pnpm lint`（apps/workshop eslint --max-warnings=0）：通过。
- `pnpm build:cloudflare`（apps/workshop 生产构建）：通过。
- pre-commit 钩子全套（turbo 构建/测试 + module boundaries）：通过。
- TSX↔module.css 类名交叉核对：无缺失引用。
- 未做：浏览器视觉走查（双主题实际渲染留待人工作业确认）。

**Journey log** —

- jsdom 下 React act 环境会吞掉 act 外落地的状态更新：同步断言刚触发异步加载的面板会偶发找不到内容，测试必须在点击后 `await findBy*` 再断言，不能依赖同步 `getAllBy*`。
- 分页自适应 hook 与内联展开面板存在高度反馈耦合：不冻结测量时，面板撑高列内容 → 容量收缩 → 展开条目被挤出当前页 → 面板消失。冻结 + 解冻重测是最小正确解。
- `react-hooks/set-state-in-effect` 规则推动了两个更好的形态：retry 的 loading 复位放进事件处理器而非 effect；跨节点的展开选择用 `{nodeId, entryId}` 派生失效替代 effect 清除，顺带消除了 A→B→A 的状态丢失。

## [S1] Problem

本地配置预览的节点检查器（`LocalPreviewNodeInspector`）中，条目卡与内容差异展示存在四处体验问题：

1. 「查看内容变化」按钮独占条目卡底部一整行（带分隔线的 footer），视觉重量与信息价值不匹配。
2. 内容差异面板以原始 `entryId` 作为标题（等宽字体的 `daoyuan.character.xxx`），对用户没有展示意义。
3. 差异面板渲染在整个检查器最底部（分页之后），与被点击的条目卡完全脱离，从属关系不可见。
4. 差异面板 UI 粗糙：三列 `<pre>` 平铺、无加载骨架、失败态无重试入口、无展开动效，细节度不足。

## [S2] Design

### 信息架构（条目卡）

条目卡提取为独立组件 `LocalPreviewEntryCard`，结构自上而下：

- **头部**：条目标题（优先 PackageRelease 原始条目标题，见下方「标题来源」；完整 id 保留为原生 tooltip）+ kind 徽章 + 开关/状态徽章 + 恢复默认按钮。
- **底部行（合并行）**：左侧为变化事实 `dl`，右侧（右下角）为紧凑动作组——「还原原版」（条件出现）与「查看内容变化」披露按钮（`aria-expanded` + 旋转 chevron）。动作组与事实同行右对齐，无分隔线；两者皆无内容时整行不渲染。纯派生逻辑（`entryTitle`/`entryFacts`/`enabledLabel` 等）移入共享纯函数模块 `local-preview-entry.ts`。
- **标题来源（同日修订）**：世界书类条目使用不透明 `entry_<ulid>` id，id 派生会退回原始 id。真实标题存在于 worker 侧 `originalSource`（发布文档原始记录：世界书 `comment` / Regex `scriptName`；本地已安装副本的 comment 可能已被标记串替换，不可用）。贯通路径：清单条目契约新增 `title`（≤256 字符，可为空串）→ 交互条目视图模型新增可空 `title`（已装版本清单优先、建议版本清单次之、空串跳过、缺失为 null）→ UI `entryTitle()` 优先投影标题。Workshop 未发布，两条 worker→UI postMessage 契约随本修订原子更新，无历史读取方与迁移。

### 从属展开（差异面板）

- `LocalPreviewEntryContentDiff` 重写为**条目卡内联展开面板**：点击某条目的「查看内容变化」时，面板在该条目卡内部（底部行之下）展开，卡片以 `data-detail-open` 金色描边高亮；再次点击或点击面板右上角关闭按钮收起。同一时间最多展开一个（沿用 `selectedDetailEntryId` 单选状态）。
- 面板标题使用条目的人类可读标题 + 「内容变化」徽章；保留「仅比较可安全显示的内容」信任说明。
- 面板内部状态机保留：requestKey 失效防护、AbortController、Zod 校验；新增失败态「重试」按钮（重新触发加载）与加载态骨架屏（shimmer，`prefers-reduced-motion` 下静止）。
- 字段展示重构为「版本窗格」：每窗格 = 状态点 + 角色标签（已安装/原版/调整后）+ 字节数 + 等宽预览块。语义色调——本地修改的「已安装」窗格用 warning 点、「调整后」窗格用金色点、「原版」为中性点；缺失/不可确认值为淡色斜体占位；截断提示保留。桌面三窗格并排，窄屏（≤48rem）纵向堆叠。

### 分页与滚动安全

- 展开期间**冻结** `useEntryPageSize` 自适应（ResizeObserver 回调直接跳过，解冻后立即重测一次），防止面板高度反馈振荡把展开条目挤出当前页。
- 展开期间 `.nodeInspector` 允许 `overflow-y: auto`（仅桌面固定高列需要），保证面板不被裁剪；收起后恢复原状。
- 切换节点、翻页、变更成功的既有收起行为保留。展开选择以 `{nodeId, entryId}` 对派生失效：仅当节点未变、条目仍存在且可构造详情请求时视为展开；回到原节点且条目仍在时恢复展开（保留阅读位置），条目消失或版本缺失时自动收敛为收起，不会残留「展开中」的冻结/滚动状态。

### 错误行为

- 详情加载失败：面板内 `role="alert"` 提示 + 重试按钮；重试沿用同一 request 与中止防护。
- 变更（开关/还原等）成功后仍自动收起面板（状态已变化）。

### 测试边界

- 组件测试（jsdom）：展开/收起与 `aria-expanded`、单开互斥、失败→重试成功、既有操作/分页/标题语义回归。
- 分页冻结与滚动为浏览器行为，靠 typecheck + 构建 + 视觉验证，不写 jsdom 断言。

## [S3] Out of Scope

- 不改动详情数据管线（worker 协议、session、view-model schema）与 `detailAvailable` 判定。
- 不改动节点头部（`WorkshopSectionHead`）、分页导航结构、图表面与抽屉（`LocalPreviewInspectionDrawer`/`LocalPreviewUnifiedDiff`）。
- 不改动桌面双列布局断点与列高模型，仅新增展开期的滚动兜底。

## Tasks

- [x] T1: 提取 `local-preview-entry.ts` 纯函数模块与 `LocalPreviewEntryCard` 组件，NodeInspector 组合卡片 — acceptance: 卡片信息架构（标题/徽章/事实/开关）与既有语义等价，检查器仅做编排 (covers: S2)
- [x] T2: 条目卡底部行合并，动作组右下角对齐，「查看内容变化」为披露按钮（aria-expanded + chevron） — acceptance: 按钮不再独占整行，aria-expanded 正确翻转 (covers: S2)
- [x] T3: 重写 `LocalPreviewEntryContentDiff` 为卡内联展开面板：人类标题、骨架、失败重试、版本窗格与语义色调 — acceptance: 点击后面板在对应条目卡内展开，收起后 DOM 移除；失败可重试 (covers: S2)
- [x] T4: 展开期冻结分页自适应 + 检查器滚动兜底 + 展开选择随节点派生失效 — acceptance: 展开不改变每页条数；切节点/翻页/变更成功仍收起；条目或版本缺失时不残留展开态 (covers: S2)
- [x] T5: 重构 inspector CSS（卡片底部行、展开动效、面板与窗格、骨架 shimmer，双主题与 reduced-motion 适配） — acceptance: 明暗两主题视觉完整，动效遵循 reduced-motion (covers: S2)
- [x] T6: 更新与新增组件测试（展开/收起、单开互斥、失败重试、既有回归） — acceptance: workshop 相关 vitest 全绿 (covers: S2)
