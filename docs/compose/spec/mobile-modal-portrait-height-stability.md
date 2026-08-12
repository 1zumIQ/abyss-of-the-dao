---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: e0c4907a46e9d4dc68dcfcaa0bf5a12e835cec25..fb398a6b9a9b0662a459ab400978367c35cad031
---

# 移动端画像切换弹窗合成稳定性

## Report

**What was built** — 移动端人物 modal 保留画像比例驱动的自然高度、居中文档流和全部原有动画。真机录屏中的单帧硬边矩形包含底层人物列表与固定底部导航，因而修复边界从 modal/preview 局部调整到整屏 backdrop：移动端 modal 会话现在由一个稳定的 viewport 合成/绘制表面承载，画像高度变化只在该表面内部产生损伤。

静止态 modal 不再保留恒等 transform 合成层；只有路由进退场与触摸滑动继续使用实际 transform。上一版新增的 modal 伪底板、vertical switch 不透明化以及对 preview scale/mask/filter 的删除均已撤销，错误的 counter-motion 测试也随之移除，因此本次没有用改 UI/UX 来掩盖渲染问题。

**Verification** — 用户真机录屏逐帧定位到约 `2.366s`、`4.355s`、`6.399s`、`9.064s` 的底层页面瓦片泄漏。目标 Chromium mobile E2E `e2e/modal-portrait-switch.spec.ts` 3/3 PASS；相关 4 个 Vitest 文件 126/126 PASS。Android Chrome `411×869` 全屏检查中，LayerTree 在动画中持续复用同一 `1080×2282` backdrop layer，modal 高度与 media 高度正在过渡时 modal 仍为 `transform: none` 且没有独立 layer；模拟器未稳定复现用户真机 GPU bug，因此该结果用于证明目标合成边界和 UI 回归，不冒充真机现场结论。pre-commit affected gate 42/42 tasks PASS，其中 Wiki 228 files / 1544 tests PASS，module boundaries 覆盖 3310 个 production sources。独立 reviewer 对 `e0c4907a4..fb398a6b9` 的规格符合性、正确性和代码库一致性均判定 PASS，无 critical。

**Journey log** —
- 固定 `94dvh` 外框与固定摘要轨道都改变了正确的自然高度，其中后者还制造首屏空白；两条路径均已彻底撤回。
- 第三版把问题归因于 vertical preview 的局部 scale/mask/filter，修改了动效却未修复已部署真机；用户录屏中的整块底层页面与底部导航证明根因位于更高层的 Chromium tile/damage 合成边界。
- 最终职责分离为：viewport backdrop 持有会话期稳定合成面，静止 modal 在其中正常重绘；modal 只有真正移动时才拥有 transform layer。
- Android 模拟器可验证层树、自然高度和交互不回归，但不能替代发生问题的真机 GPU/驱动组合；部署后应使用同一 Android Chrome/Edge 全屏场景复测。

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

- [x] T1: 以用户录屏重新建立根因与回归边界 — acceptance: 规格记录可定位的底层瓦片证据，并删除会强制改变正确动效的伪回归 (covers: S2)
- [x] T2: 将移动端 resize 合成职责收敛到 viewport backdrop — acceptance: modal 保持自然高度和原有 preview/switch 动效，静止态 resize 不再由独立 modal transform 图层承担 (covers: S2; depends: T1)
- [x] T3: 验证全屏比例切换与非目标交互 — acceptance: Android 全屏检查无 UI/UX 回归，目标 E2E、相关组件测试及仓库门禁通过 (covers: S2; depends: T2)
