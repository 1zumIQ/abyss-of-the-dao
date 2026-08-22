---
feature: workshop-dependency-graph-stability
status: in-progress
updated: 2026-08-23
branch: codex/workshop-dependency-graph-stability
commits:
---

# Workshop 依赖图布局与加载反馈稳定性

## Report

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

- [ ] T1: 调整图例与未安装组件浮层 — acceptance: 图例更宽且交互说明通过标题旁可聚焦帮助提示按需出现；未安装组件浮层更窄，折叠、计数和安装行为不变 (covers: S2)
- [ ] T2: 稳定 React Flow 重新取景生命周期 — acceptance: 首次挂载不产生业务层重复 `fitView`；结构更新在下一动画帧取景并可在卸载时取消，不屏蔽浏览器错误 (covers: S3)
- [ ] T3: 提供并采用共享加载图标 — acceptance: Workshop 的进行中 `LoaderCircle` 均由同一叶子组件渲染，默认持续旋转且 reduced-motion 下静止，不扩大公共首屏依赖闭包 (covers: S4)
- [ ] T4: 回归与浏览器验证 — acceptance: 相关组件测试、UI 包与 Workshop 类型检查/代码检查通过；桌面与移动视口下浮层不遮挡主要操作，依赖图加载和交互后无 ResizeObserver 开发覆盖层，加载图标动画状态可观察 (covers: S2, S3, S4; depends: T1, T2, T3)
