---
feature: workshop-dependency-graph-stability
status: in-progress
updated: 2026-08-23
branch: dev-cf
commits:
---

# Workshop 依赖图布局与加载反馈稳定性

## Report

## [S1] Problem

Workshop 本地配置预览存在三组相互关联的界面问题：

- 依赖图图例偏窄，长说明频繁折行；未安装组件浮层偏宽，展开后遮挡过多图内容。图例中的“悬停或选中可聚焦依赖链”是交互说明，不应作为第五行常驻图例内容。
- 大图首次测量或图结构更新时，React Flow 的同步尺寸观察与额外 `fitView` effect 可能落在同一帧，触发浏览器 `ResizeObserver loop completed with undelivered notifications`；vinext 开发覆盖层会把它呈现为 Unhandled Script Error。
- 依赖图的首次取景回归已修复，但右侧节点检查器仍在自己的 `ResizeObserver` 回调中同步更新分页 state 和被观察 section 的 padding；通知与布局写入形成反馈链，仍可能让同一错误持续出现。
- Workshop 各模块直接渲染 `LoaderCircle`，没有统一动画契约；除拥有局部 CSS 的账户面板外，部分加载图标保持静止。
- 图例收起时约为紧凑单标题宽度，未安装组件收起时固定为展开面板宽度，summary 高度、字号和内边距也不同；图例帮助按钮相对标题过大。页面主标题“本地配置预览”也占用过多横向空间。

## [S2] Dependency graph overlays

- 图例沿用原生 `<details>` 折叠行为和既有线型语义；常驻四项精简为“依赖”“冲突”“警告”“诊断关注”，标题旁继续通过较小的 `WorkshopHelpHint` 按需展示“悬停或选中可聚焦依赖链”。
- 图例与未安装组件继续是画布左上角和右上角的独立 `<details>`。两者收起时复用同一 disclosure 宽度、字体、边框、背景、summary 高度、内边距、hover 和 focus-visible 契约；展开后各自按内容需要使用原有宽度，不改变安装行为、计数或图模型，移动端继续受视口宽度约束。
- 布局调整不改变依赖图节点尺寸、ELK 路由、缩放控件、缩略图、选择和键盘访问契约。

## [S3] Resize lifecycle

- React Flow 自己的 `fitView` 初始化承担首次取景，业务层不在首次挂载时再调用一次 `fitView`。
- 后续仅当节点/边结构签名真正变化时重新取景，并延迟到下一动画帧，让 React Flow 的 ResizeObserver 测量先完成；effect 清理必须取消尚未执行的帧。
- 节点检查器的 `ResizeObserver` 回调只合并并安排一次下一动画帧测量；分页 state 与 padding 写入不得发生在 observer 通知阶段。后续通知替换待执行测量，卸载时取消待执行帧并断开 observer；初次挂载与内容差异解冻仍可立即测量。
- 不捕获、过滤或阻止全局 `ResizeObserver` 错误，也不修改 vinext 开发覆盖层；修复落在产生额外同步布局写入的依赖图生命周期边界。

## [S4] Shared loading icon

- 在 Workshop shell UI 的叶子模块提供单一装饰性加载图标组件，统一使用 `LoaderCircle`、持续旋转动画和 reduced-motion 静止回退；调用方直接导入叶子文件，不扩大 shell barrel 或公共 UI 包的首屏闭包。
- Workshop 中所有表达进行中状态的 `LoaderCircle` 改用该组件；共享账户面板保留其既有且已正确旋转的局部实现，普通刷新、重试、上传等非加载状态图标保持原样。
- 调整只统一视觉反馈，不改变按钮文案、禁用条件、`aria-busy`、提交或请求生命周期。

## [S5] Out of Scope

- 不改变依赖图数据投影、组件安装协议、Tavern 会话、Registry、数据库或任何远程状态。
- 不升级或 patch `@xyflow/react`、vinext、Next.js；不增加全局错误白名单。
- 不重做预览页双列布局、节点卡片或加载 skeleton，也不强制为 reduced-motion 用户播放旋转动画。

## [S6] Configuration page naming

- `/workshop/configurations` 的用户可见页面身份统一为“配置”，覆盖页面元数据标题、桌面 H1、对应帮助提示和移动端 shell 标题；页面 region 的可访问名称同步为“配置”。
- 不重命名路由、源码模块、架构文档中的“本地配置预览”领域术语，也不改变桌面/移动导航的既有“本地预览”“设置”短标签。

## Tasks

- [ ] T5: 隔离节点检查器的 ResizeObserver 写入 — acceptance: observer 通知阶段不更新分页或 section 尺寸，同一帧多次通知只产生一次待执行测量，卸载取消待执行帧且不屏蔽全局错误 (covers: S3)
- [ ] T6: 统一依赖图折叠控件 — acceptance: 图例展示“依赖、冲突、警告、诊断关注”，帮助按钮使用紧凑变体；图例与未安装组件收起时尺寸和交互样式一致，展开内容、计数和安装行为保持 (covers: S2)
- [ ] T7: 缩短配置页身份 — acceptance: 页面元数据、H1、帮助提示、region 与移动端 shell 显示“配置”，路由和导航短标签保持不变 (covers: S6)
- [ ] T8: 回归与浏览器验证 — acceptance: 相关行为测试、Workshop 静态检查与模块边界通过；真实 v5.3 角色卡在桌面和移动视口下加载、选择节点、切换折叠控件和完整取景后，无 ResizeObserver 开发覆盖层且两处收起控件视觉一致 (covers: S2, S3, S6; depends: T5, T6, T7)
