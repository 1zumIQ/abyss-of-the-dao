---
feature: mobile-modal-portrait-height-stability
status: in-progress
updated: 2026-08-12
branch: dev-cf
commits:
---

# 移动端画像切换弹窗高度稳定性

## Report

## [S1] Problem

移动端竖向画像选择器切换不同比例画像时，modal 与 vertical portrait preview/switch 会同时大面积闪烁。可见现象不只是几何位移：动画帧中页面背景会短暂穿透到 modal 顶层，说明 vertical preview 的遮罩、滤镜或合成层与 resize 中的 modal/media 绘制顺序失稳。全屏竖屏视口允许更大的高度差，因此更容易触发；横向 preview、桌面端和地址栏压缩后的较矮视口没有稳定复现。

前两版修复分别固定外框、强制摘要为固定 flex track，均未消除穿透；后者还造成首屏内容底部出现大块空白。expanded modal 必须继续按画像比例自然改变高度，并恢复原有首屏内容高度与底部间距。桌面端比例驱动的横向宽度重排属于既有设计。

## [S2] Design

- 恢复 expanded modal 原有的比例驱动 frame/media 高度与自然内容轨道；不得固定外框、不得为摘要内容保留多余高度，首屏底部间距与修复前设计一致。
- 为 modal 建立明确且连续的不透明底板与 stacking context。resize 动画期间，页面背景不能出现在 modal 边界内；图片交接、vertical preview 与 switch 始终绘制在底板上方。
- vertical preview 的裁剪与边缘衰减不能依赖会在 modal/media resize 中反复重建的 mask/filter 合成面。保留现有进入、退出、激活和高度动画，但将裁剪、定位与绘制职责拆到稳定层级。
- vertical switch 与 preview 使用同一实际媒体边界定位；横向 preview、variant stack、收起态、触摸拖动和桌面端布局保持原样。
- 回归验证同时覆盖最终首屏高度/间距、动画期背景不穿透、vertical switch/preview 可见且稳定，以及既有交互行为。

## [S3] Out of Scope

- 不修改画像、交叉淡入、preview、展开/收起动画的时长、缓动或自动消失行为。
- 不改变桌面端 modal 的比例驱动宽度重排。
- 不改变画像 URL、选择状态、手势、全屏大图预览、内容数据或路由契约。
- 不针对地址栏状态或具体浏览器增加运行时平台特判。

## Tasks

- [ ] T1: 恢复原有 expanded 首屏文档流并建立可复现的绘制回归 — acceptance: modal 高度随画像比例变化，首屏内容不再保留大块空白，测试能捕获 vertical preview 动画期的穿透风险 (covers: S2)
- [ ] T2: 重构 vertical preview 的 stacking、裁剪与绘制边界 — acceptance: resize 动画期间 modal 内无背景穿透，preview 与 switch 连续可见，现有动画效果保持 (covers: S2; depends: T1)
- [ ] T3: 验证横向/竖向 preview、variant stack、收起态、触摸拖动与桌面布局 — acceptance: 目标浏览器与相关自动化通过，非目标交互和 UI 不回归 (covers: S2; depends: T2)
