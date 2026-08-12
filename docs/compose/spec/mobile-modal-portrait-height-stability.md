---
feature: mobile-modal-portrait-height-stability
status: in-progress
updated: 2026-08-12
branch: dev-cf
commits:
---

# 移动端画像切换弹窗合成稳定性

## Report

## [S1] Problem

Android Chrome/Edge 真机全屏下，移动端竖向画像选择器切换不同比例画像时会闪现底层页面。用户录屏逐帧显示，约 `2.366s`、`4.355s`、`6.399s`、`9.064s` 等位置出现仅持续一帧、带硬矩形边界的旧页面瓦片；瓦片同时包含人物列表和固定底部导航，随后下一帧恢复 modal。这不是 modal 文档流真实跳位，也不是 preview 自身透明，而是 resize 动画期间 viewport 顶层合成/损伤区域短暂复用了底层页面内容。

问题集中于真机 Chromium、浏览器全屏、竖向 preview 和大比例高度切换；桌面、横向 preview、地址栏占位的较矮视口以及 Android 模拟器没有稳定复现。前三版分别尝试固定外框、固定内容轨道和修改 preview 局部遮罩/缩放，均未消除已部署环境的闪烁，并曾改变首屏高度或动效。modal 必须继续按画像比例自然改变高度，保留原始 UI/UX 与动画。

## [S2] Design

- modal frame、media 与内容继续由画像比例和自然文档流决定高度；不得固定外框、固定内容轨道或更改现有时长、缓动、缩放、遮罩、滤镜与 switch 视觉。
- 移动端已打开的 backdrop 是 modal 会话唯一稳定的 viewport 尺寸合成/绘制边界。画像高度动画、preview 和 switch 在该边界内部更新，底层页面不得参与 modal 子层尺寸变化时的逐帧合成。
- 静止态 modal 不持有恒等 `transform` 合成层；只有路由进入、退出、滑动等实际位移动画状态拥有 modal transform。自然高度变化在稳定 backdrop 表面内重绘，避免动态 modal 图层自身扩缩时暴露陈旧瓦片。
- 撤销上一版针对 vertical preview/switch 的局部视觉规避，让竖向与横向控件继续复用既有动画语言；不得以删除缩放、mask、filter 或提高背景不透明度代替根因修复。
- 回归边界以可观察行为为准：比例切换继续改变 modal 高度，vertical preview/switch、触摸拖动、variant stack、收起态、横向 preview 和桌面布局保持原样。硬件合成器缺陷无法由桌面 E2E 直接证明时，以用户真机录屏的瓦片特征作为根因证据，并用 Android 全屏检查与现有交互测试排除 UI 回归。

## [S3] Out of Scope

- 不修改画像、交叉淡入、preview、展开/收起动画的视觉、时长、缓动或自动消失行为。
- 不改变桌面端 modal 的比例驱动宽度重排。
- 不改变画像 URL、选择状态、手势、全屏大图预览、内容数据或路由契约。
- 不针对地址栏状态、浏览器品牌或设备型号增加运行时平台特判。
- 不把无法在桌面软件栈稳定复现的 GPU 瓦片错误伪装成几何或 CSS 声明级自动化测试。

## Tasks

- [ ] T1: 以用户录屏重新建立根因与回归边界 — acceptance: 规格记录可定位的底层瓦片证据，并删除会强制改变正确动效的伪回归 (covers: S2)
- [ ] T2: 将移动端 resize 合成职责收敛到 viewport backdrop — acceptance: modal 保持自然高度和原有 preview/switch 动效，静止态 resize 不再由独立 modal transform 图层承担 (covers: S2; depends: T1)
- [ ] T3: 验证全屏比例切换与非目标交互 — acceptance: Android 全屏检查无 UI/UX 回归，目标 E2E、相关组件测试及仓库门禁通过 (covers: S2; depends: T2)
