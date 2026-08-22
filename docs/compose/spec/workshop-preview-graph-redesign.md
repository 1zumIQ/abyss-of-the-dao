---
feature: workshop-preview-graph-redesign
status: in-progress
updated: 2026-08-22
branch: workshop/preview-graph-redesign
commits: <base-sha>..<head-sha> # filled at delivery
---

# Workshop 预览依赖图画布重构

## Report

## [S1] Problem

Workshop 本地配置预览页的依赖解析关系图当前存在三个用户可见问题：

1. 每条健康依赖边都常驻"依赖关系"文字标签，标签互相遮挡连线，画布嘈杂。
2. 共同依赖（高扇入的共享目标）汇聚的边交叉严重， smoothstep 曲线缠在一起，
   无法分辨谁依赖谁。
3. 节点卡片大、间距松、无全局导航，信息密度低，稍大的配置就铺成一大片。

视图模型与数据契约没有问题，问题集中在画布渲染层（布局算法、边渲染、
节点视觉与交互）。

## [S2] Design

完全重写画布渲染层，不沿用旧视觉结构。视图模型
`LocalPreviewGraphViewModelV2`（worker 投影契约）保持不变。

### 渲染栈

- 继续用 `@xyflow/react` 做画布渲染与交互（缩放/平移/键盘可达性/MiniMap/Controls，
  已是懒加载 chunk）。
- 布局引擎从 Dagre 换成 **elkjs**（注册进根 pnpm catalog，仅 `apps/workshop`
  声明）：`elk.layered` 算法 + `ORTHOGONAL` 边路由。ELK 输出节点坐标与边拐点，
  自定义边按拐点渲染正交折线；高扇入共享依赖的边因此汇入整齐的正交通道，
  配合层级交叉最小化，替代缠绕的曲线。布局为异步纯函数适配层
  （view-model → Flow nodes/edges），图规模有 profile 上限（128 节点/1024 边），
  主线程布局足够快。
- 方向保持 dependent → dependency 从左到右，箭头在 target 端。

### 节点

- 紧凑卡片：状态点 + 类型图标 + 标题（溢出截断） + 版本号单行布局，
  尺寸量级约 172×48（画布布局几何，非移动布局尺寸，不受 px 约束限制）。
- attention/change 用状态点颜色、左边框强调与小图标表达，不再堆叠文字 chip；
  节点带未解析依赖（unresolvedRelations）时显示计数标记。
- 保持键盘可聚焦、Enter/空格选择、`accessibleText` 播报。

### 边

- **永久文字标签全部移除**。健康依赖边 = 细实线；conflict = 虚线 + error 色；
  attention≠none 的边按语义着色并在中点绘制小标记。
- 悬停/选中边时在指针旁浮出小卡片：源标题 → 目标标题、关系类型、版本范围、
  满足状态。信息从常驻标签改为按需浮层。

### 共享依赖可读性

- 正交路由 + 交叉最小化（布局层）。
- **邻域聚焦**：悬停或选中节点时，其一阶邻域（相连边与对端节点）全亮，
  其余元素降低透明度；点击空白或 ESC 退出。选中共享依赖节点即可直接看清
  "谁依赖它"。

### 密度与导航

- 收紧节点尺寸与层间距；MiniMap + 缩放控制 + 定位选中项；画布高度按内容
  包围盒收缩（`clamp()`/`dvh`）。
- 画布角落提供可折叠图例，说明线型（实线依赖/虚线冲突）与颜色语义，
  替代被删除的常驻标签的解释职能。

### 可达性

- 保留 sr-only 线性摘要、键盘选择、ariaLabelConfig 中文文案、
  非颜色冗余编码（线型 + 图标 + tooltip/inspector 文字）。

### 保持不变的契约

- `LocalPreviewGraphProps` 接口、懒加载边界（`WorkshopPreviewGraphSurface`）、
  `onSelectedNodeIdChange` 选择契约、未安装组件折叠区、空态、线性摘要、
  诊断 overlay 挂载点、`compact` 模式。
- 不改 view-model/domain/worker/Schema；不新增持久化或跨进程契约。

### 结构

- 新目录 `ui/components/dependency-graph/`：`DependencyGraph.tsx`（画布+交互）、
  `DependencyGraphNode.tsx`、`DependencyGraphEdge.tsx`、`DependencyGraphLegend.tsx`、
  `DependencyGraphTooltip.tsx`、`dependency-graph-layout.ts`（ELK 适配纯函数）、
  `dependency-graph-focus.ts`（邻域计算纯函数）、`dependency-graph.module.css`。
- `LocalPreviewGraph.tsx` 收缩为壳（标题/统计/overlay/空态/未安装区/摘要），
  嵌入新画布；删除 `LocalPreviewGraphNode.tsx`、`LocalPreviewGraphEdge.tsx`、
  `local-preview-graph-layout.ts` 及其测试，行为测试在新组件层重建。

## [S3] Out of Scope

- 不改依赖解析、求解、投影、视图模型或任何持久化/跨进程契约。
- 不改检查器（inspector）、诊断 overlay、未安装组件安装流程的内部实现。
- 不部署、不发布 Registry、不改数据库或远端对象。

## Tasks

- [ ] T1: 引入 elkjs 并实现布局适配层 — acceptance: 根 catalog 注册 elkjs、
  workshop 声明依赖；`dependency-graph-layout.ts` 把 view-model 映射为带 ELK
  坐标与正交拐点的 Flow nodes/edges，单测验证依赖边源在左目标在右、节点不重叠、
  布局确定性 (covers: S2)
- [ ] T2: 实现新画布组件族与交互 — acceptance: 紧凑节点、无边文字标签、
  悬停边浮层、邻域聚焦、图例、MiniMap 均在画布可见；CSS module 复用主题令牌，
  移动尺寸用 clamp/dvh (covers: S2; depends: T1)
- [ ] T3: 重写壳并删除旧实现 — acceptance: `LocalPreviewGraph.tsx` 嵌入新画布，
  props 契约不变；旧 node/edge/layout 文件与测试删除；`LocalPreviewGraphSurface`
  懒加载边界与消费方 (`WorkshopPreviewGraphExplorer`) 无需改动 (covers: S2; depends: T2)
- [ ] T4: 重建测试并完成验证 — acceptance: 画布行为测试（无"依赖关系"常驻标签、
  图例、悬停浮层内容、邻域聚焦、选择回调、空态、线性摘要）通过；workshop
  typecheck、改动文件 lint、local-preview 相关测试套件通过 (covers: S2; depends: T3)
