---
feature: node-inspector-content-diff
status: in-progress
updated: 2026-08-22
branch: preview-cf
commits: dad4efd7b523b097db32415ff69c1db3bd0f5b51..
---

# 节点检查器条目卡与内容差异面板重构

## Report

## [S1] Problem

本地配置预览的节点检查器（`LocalPreviewNodeInspector`）中，条目卡与内容差异展示存在四处体验问题：

1. 「查看内容变化」按钮独占条目卡底部一整行（带分隔线的 footer），视觉重量与信息价值不匹配。
2. 内容差异面板以原始 `entryId` 作为标题（等宽字体的 `daoyuan.character.xxx`），对用户没有展示意义。
3. 差异面板渲染在整个检查器最底部（分页之后），与被点击的条目卡完全脱离，从属关系不可见。
4. 差异面板 UI 粗糙：三列 `<pre>` 平铺、无加载骨架、失败态无重试入口、无展开动效，细节度不足。

## [S2] Design

### 信息架构（条目卡）

条目卡提取为独立组件 `LocalPreviewEntryCard`，结构自上而下：

- **头部**：条目标题（由 `entryId` 派生的人类可读名，完整 id 保留为原生 tooltip）+ kind 徽章 + 开关/状态徽章 + 恢复默认按钮。
- **底部行（合并行）**：左侧为变化事实 `dl`，右侧（右下角）为紧凑动作组——「还原原版」（条件出现）与「查看内容变化」披露按钮（`aria-expanded` + 旋转 chevron）。动作组与事实同行右对齐，无分隔线；两者皆无内容时整行不渲染。纯派生逻辑（`entryTitle`/`entryFacts`/`enabledLabel` 等）移入共享纯函数模块 `local-preview-entry.ts`。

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

- [ ] T1: 提取 `local-preview-entry.ts` 纯函数模块与 `LocalPreviewEntryCard` 组件，NodeInspector 组合卡片 — acceptance: 卡片信息架构（标题/徽章/事实/开关）与既有语义等价，检查器仅做编排 (covers: S2)
- [ ] T2: 条目卡底部行合并，动作组右下角对齐，「查看内容变化」为披露按钮（aria-expanded + chevron） — acceptance: 按钮不再独占整行，aria-expanded 正确翻转 (covers: S2)
- [ ] T3: 重写 `LocalPreviewEntryContentDiff` 为卡内联展开面板：人类标题、骨架、失败重试、版本窗格与语义色调 — acceptance: 点击后面板在对应条目卡内展开，收起后 DOM 移除；失败可重试 (covers: S2)
- [ ] T4: 展开期冻结分页自适应 + 检查器滚动兜底 + 展开选择随节点派生失效 — acceptance: 展开不改变每页条数；切节点/翻页/变更成功仍收起；条目或版本缺失时不残留展开态 (covers: S2)
- [ ] T5: 重构 inspector CSS（卡片底部行、展开动效、面板与窗格、骨架 shimmer，双主题与 reduced-motion 适配） — acceptance: 明暗两主题视觉完整，动效遵循 reduced-motion (covers: S2)
- [ ] T6: 更新与新增组件测试（展开/收起、单开互斥、失败重试、既有回归） — acceptance: workshop 相关 vitest 全绿 (covers: S2)
