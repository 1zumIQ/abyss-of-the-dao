---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-13
branch: dev-cf
commits: b563942d96b7bb16597364042deb35ac13705a63..e4ef06540b1801e178db5142758514ce2930ed44
---

# 移动端画像切换弹窗合成稳定性

## Report

**What was built** — 移动端 backdrop 现在把纯色 dimmer 拆成无动态子节点的静态 viewport sibling surface；透明的 backdrop 容器继续承载自然文档流，但不再把动态 modal 一起强制进整屏 GPU bitmap。即使 modal 的动态瓦片在真机重栅格时迟到，静态遮罩也不会被 resize damage 失效并直接露出底层页面。

画像比例变化改由类型化的 `--modal-mobile-active-media-height` 单点插值，frame、media、vertical preview 和 rail 共同消费该中间值；modal 外框仍按画像比例自然改变，没有固定高度。vertical thumb 保留原 `260ms` 时长和缓动，但改为 rail 内的 block inset 动画，使底板、数字与 thumb 留在同一个小型 blur surface；横向 switch、preview 视觉、滤镜、交叉淡入及交互均保持不变。

**Verification** — 两段新增录屏逐帧确认第二段约 `4.633s` 出现 rail 底板/数字与 modal 普通瓦片消失、thumb 独存，约 `4.667s` 恢复。目标 Chromium mobile E2E `e2e/modal-portrait-switch.spec.ts` 3/3 PASS；相关 7 个 Vitest 文件 155/155 PASS；Wiki typecheck 与 lint PASS；pre-commit affected gate（各 workspace typecheck/lint/test 与 module boundaries）PASS。Android Chrome `411×789` 检查中，静态 dimmer 在切换前/中/后持续复用同一 `1080×2072` layer 且 `paintCount` 保持 `0`，vertical rail 保持小型 blur layer，thumb 不再拥有独立 layer，modal 仍呈现比例驱动的自然高度且首屏无固定外框空白。独立 reviewer 对 `b563942d9..e4ef06540` 的规格符合性、正确性和代码库一致性均判定 PASS，无 finding。模拟器层树用于证明合成结构和 UI 回归；发生问题的 Android Chrome/Edge 真机仍需在部署后复测。

**Journey log** —
- 固定 `94dvh` 外框与固定摘要轨道都改变了正确的自然高度，其中后者还制造首屏空白；两条路径均已彻底撤回。
- 第三版把问题归因于 vertical preview 的局部 scale/mask/filter，修改了动效却未修复已部署真机；用户录屏中的整块底层页面与底部导航证明根因位于更高层的 Chromium tile/damage 合成边界。
- 第一次合成修复把静态遮罩与动态 modal 一起提升成整屏 surface，只部分缓解问题；新增录屏中独存的 transform thumb 进一步证明 residual flicker 来自绘制/合成表面分裂。
- 最终职责分离为：纯色 dimmer 独立持有静态 viewport layer，比例变化只插值一个共享高度，vertical thumb 回到 rail 内绘制；静止 modal 保持无 transform layer。
- Android 模拟器可验证层树、自然高度和交互不回归，但不能替代发生问题的真机 GPU/驱动组合；部署后应使用同一 Android Chrome/Edge 全屏场景复测。

## [S1] Problem

Android Chrome/Edge 真机全屏下，移动端竖向画像选择器切换不同比例画像时会闪现底层页面。用户录屏逐帧显示，约 `2.366s`、`4.355s`、`6.399s`、`9.064s` 等位置出现仅持续一帧、带硬矩形边界的旧页面瓦片；瓦片同时包含人物列表和固定底部导航，随后下一帧恢复 modal。这不是 modal 文档流真实跳位，也不是 preview 自身透明，而是 resize 动画期间 viewport 顶层合成/损伤区域短暂复用了底层页面内容。

问题集中于真机 Chromium、浏览器全屏、竖向 preview 和大比例高度切换；桌面、横向 preview、地址栏占位的较矮视口以及 Android 模拟器没有稳定复现。前三版分别尝试固定外框、固定内容轨道和修改 preview 局部遮罩/缩放，均未消除已部署环境的闪烁，并曾改变首屏高度或动效。modal 必须继续按画像比例自然改变高度，保留原始 UI/UX 与动画。

首次合成边界修复上线后问题明显减少但没有消失。2026-08-13 的两段真机录屏显示，残余异常仍集中在画像交叉淡入、vertical preview 与高度变化重叠的少数帧；第二段约 `4.633s` 的关键帧中，modal 普通绘制瓦片、vertical switch 底板与数字同时消失，底层人物卡片穿透，但拥有独立 transform 合成提示的金色 thumb 仍然可见；约 `4.667s` 又恢复完整 switch。这证明强制整屏 backdrop 容器成为一个永久 GPU bitmap 只部分有效：该表面既包含静态遮罩又包含动态 modal，真机重栅格时仍会丢失无独立图层的瓦片，而 switch 本身也被拆到不同绘制/合成表面。

## [S2] Design

- modal frame、media 与内容继续由画像比例和自然文档流决定高度；不得固定外框、固定内容轨道或更改现有时长、缓动、缩放、遮罩、滤镜与 switch 视觉。
- 移动端 backdrop 容器只负责文档流和层叠隔离，不得把动态 modal 子树一起强制进整屏 GPU bitmap。纯色 dimmer 必须是无动态子节点的独立静态 viewport surface，使 modal resize damage 不会使遮罩参与重栅格，底层页面也不能在动态瓦片迟到时直接暴露。
- 静止态 modal 不持有恒等 `transform` 合成层；只有路由进入、退出、滑动等实际位移动画状态拥有 modal transform。自然高度变化在稳定 backdrop 表面内重绘，避免动态 modal 图层自身扩缩时暴露陈旧瓦片。
- portrait 比例变化只插值一个类型化 media height；frame、media、vertical preview 与 rail 共同消费该值，避免 frame 与 media 分别运行两条 height transition。frame 仍按画像比例自然改变，不固定高度。
- vertical index switch 的底板、数字和 thumb 必须共享 rail 自己的小型 blur surface。thumb 保留原时长与缓动，但在 vertical variant 中改为 rail 内的 block inset 动画，不再单独建立 transform 合成层；不得改变控件尺寸、布局、背景、blur、阴影或交互。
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
- [x] T4: 以两段新增真机录屏定位残余图层分裂 — acceptance: 规格记录 modal 普通瓦片与 switch 底板/数字消失而 thumb 保留的同帧证据 (covers: S2)
- [x] T5: 分离静态遮罩、统一高度插值并稳定 vertical rail — acceptance: modal 保持自然高度与原有动效，动态 backdrop 容器不再被强制成整屏 bitmap，静态 dimmer 不参与 resize damage，vertical rail 的底板、数字和 thumb 共享局部表面 (covers: S2; depends: T4)
- [x] T6: 验证画像切换与既有 modal 交互 — acceptance: 目标移动端 E2E、相关组件测试、浏览器层/视觉检查及仓库门禁通过，无桌面、横向、收起态、触摸与 preview 回归 (covers: S2; depends: T5)
