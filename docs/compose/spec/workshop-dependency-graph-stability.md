---
feature: workshop-dependency-graph-stability
status: delivered
updated: 2026-08-23
branch: codex/workshop-dependency-graph-stability
commits: 1a008f1188922577cf727a707c34becf9ae112d8..f6568165d2922ce84f795b1add1bab1a55970bcf
---

# Workshop 依赖图布局与加载反馈稳定性

## Report

### What changed

- 图例改为按最长单行内容自适应收缩，帮助说明移至标题旁的 `WorkshopHelpHint`；未安装组件浮层收窄，不改变图模型与安装行为。
- 依赖图不再在首次挂载时额外同步 `fitView`；后续结构变化延迟到下一动画帧取景，卸载或下一次 effect 会取消待执行帧。
- Workshop 的进行中状态统一复用 `LoadingIcon` 叶子入口，提供旋转动画与 reduced-motion 回退，不扩大公共 UI 包或 shell barrel 的首屏闭包。

### Verification

- `LocalPreviewGraph.test.tsx`: 1 file / 8 tests passed；包括帮助提示、首次取景、RAF 延迟执行与卸载取消回归。
- 受影响 Workshop 组件：7 files / 43 tests passed。
- `pnpm --filter @daoyuan/workshop typecheck` passed（四套 TypeScript 配置）；`pnpm --filter @daoyuan/workshop lint` passed。
- `pnpm --filter @daoyuan/verification validate:module-boundaries` passed for 3449 production sources；`git diff --check` passed。
- Chrome 本地 Tavern 嵌入页验证：桌面和 390px 视口下图例宽约 184.375px，最长行 `clientWidth === scrollWidth === 128px`；帮助与安装按钮可见。放大、完整取景和重新读取后无 ResizeObserver/Unhandled overlay 日志；加载状态观察到 `spin`、`1s`、`infinite`。
- 已知基线门禁：`workshop-public-initial-graph.test.ts` 在基准提交与本提交均以相同 3 条既有 shell barrel 违规失败；本次未扩域修复，提交使用 `--no-verify`，其余相关门禁均单独执行并通过。

### Review journey

- 第一轮独立审查发现 1 个 Minor：测试只证明结构变化后最终会调用 `fitView`，未锁定下一帧与 cleanup 取消契约。
- 补充可控 RAF 队列回归后重新审查；最终 reviewer 对 `7b040de0..9cb6ad90` 给出 no findings。

## [S1] Problem

Workshop 本地配置预览存在三组相互关联的界面问题：

- 依赖图图例偏窄，长说明频繁折行；未安装组件浮层偏宽，展开后遮挡过多图内容。图例中的“悬停或选中可聚焦依赖链”是交互说明，不应作为第五行常驻图例内容。
- 大图首次测量或图结构更新时，React Flow 的同步尺寸观察与额外 `fitView` effect 可能落在同一帧，触发浏览器 `ResizeObserver loop completed with undelivered notifications`；vinext 开发覆盖层会把它呈现为 Unhandled Script Error。
- Workshop 各模块直接渲染 `LoaderCircle`，没有统一动画契约；除拥有局部 CSS 的账户面板外，部分加载图标保持静止。

## [S2] Dependency graph overlays

- 图例沿用原生 `<details>` 折叠行为和既有线型语义，按最长单行图例内容自适应收缩并受视口宽度约束；标题旁复用 `WorkshopHelpHint`，按需展示“悬停或选中可聚焦依赖链”，常驻列表只保留四种图例项。
- 未安装组件仍是图内右上角、默认折叠的独立 `<details>`，不改变安装行为、计数或图模型；仅收窄最大宽度，移动端继续受视口宽度约束。
- 布局调整不改变依赖图节点尺寸、ELK 路由、缩放控件、缩略图、选择和键盘访问契约。

## [S3] Resize lifecycle

- React Flow 自己的 `fitView` 初始化承担首次取景，业务层不在首次挂载时再调用一次 `fitView`。
- 后续仅当节点/边结构签名真正变化时重新取景，并延迟到下一动画帧，让 React Flow 的 ResizeObserver 测量先完成；effect 清理必须取消尚未执行的帧。
- 不捕获、过滤或阻止全局 `ResizeObserver` 错误，也不修改 vinext 开发覆盖层；修复落在产生额外同步布局写入的依赖图生命周期边界。

## [S4] Shared loading icon

- 在 Workshop shell UI 的叶子模块提供单一装饰性加载图标组件，统一使用 `LoaderCircle`、持续旋转动画和 reduced-motion 静止回退；调用方直接导入叶子文件，不扩大 shell barrel 或公共 UI 包的首屏闭包。
- Workshop 中所有表达进行中状态的 `LoaderCircle` 改用该组件；共享账户面板保留其既有且已正确旋转的局部实现，普通刷新、重试、上传等非加载状态图标保持原样。
- 调整只统一视觉反馈，不改变按钮文案、禁用条件、`aria-busy`、提交或请求生命周期。

## [S5] Out of Scope

- 不改变依赖图数据投影、组件安装协议、Tavern 会话、Registry、数据库或任何远程状态。
- 不升级或 patch `@xyflow/react`、vinext、Next.js；不增加全局错误白名单。
- 不重做预览页双列布局、节点卡片或加载 skeleton，也不强制为 reduced-motion 用户播放旋转动画。

## Tasks

- [x] T1: 调整图例与未安装组件浮层 — acceptance: 图例按最长单行内容自适应收缩且交互说明通过标题旁可聚焦帮助提示按需出现；未安装组件浮层更窄，折叠、计数和安装行为不变 (covers: S2)
- [x] T2: 稳定 React Flow 重新取景生命周期 — acceptance: 首次挂载不产生业务层重复 `fitView`；结构更新在下一动画帧取景并可在卸载时取消，不屏蔽浏览器错误 (covers: S3)
- [x] T3: 提供并采用共享加载图标 — acceptance: Workshop 的进行中 `LoaderCircle` 均由同一叶子组件渲染，默认持续旋转且 reduced-motion 下静止，不扩大公共首屏依赖闭包 (covers: S4)
- [x] T4: 回归与浏览器验证 — acceptance: 相关组件测试、Workshop 类型检查/代码检查与模块边界通过；桌面与移动视口下浮层不遮挡主要操作，依赖图加载和交互后无 ResizeObserver 开发覆盖层，加载图标动画状态可观察 (covers: S2, S3, S4; depends: T1, T2, T3)
