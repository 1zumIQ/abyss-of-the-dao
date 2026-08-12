---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: c0915801f90414168d939f4c529210397aab254d..c0baa57e08fb8d6272d28437de60fdc65cfe74ea
---

# 移动端画像切换弹窗高度稳定性

## Report

**What was built** — 移动端人物 modal 保留原有“画像比例驱动 media 与外框同步变高/变矮”的动画和居中文档流，不再通过固定外框或固定 content track 掩盖问题。modal 现在拥有隔离且连续的不透明底板；vertical portrait preview/switch 改为跟随实际 media 边界绘制，并移除 resize 期间容易反复重建的 vertical-only mask/filter/backdrop-filter 合成面。vertical preview 不再用 scale 产生与收缩 media 相反的瞬时尺寸变化，但原有透明度、位移、图片交接、时长、缓动和自动消失行为均保留。缺失人物等状态 modal 显式使用自然高度，避免通用比例规则制造大块空白。

**Verification** — 线上 `390×844` 全屏复现经 CDP tracing 捕获 31 个合成帧，确认旧 media/vertical preview 在 resize 中重叠并短暂露出背景；新增 counter-motion 回归在修复前按预期 FAIL（media 收缩时 preview 反向增长 `3.2505px`），修复后目标 Chromium E2E `e2e/modal-portrait-switch.spec.ts` 4/4 PASS，WebKit 代表性 normal-flow/counter-motion 2/2 PASS。相关 4 个 Vitest 文件 126/126 PASS；pre-commit affected gate 42/42 tasks PASS，其中 Wiki 228 files / 1544 tests PASS，module boundaries 覆盖 3310 个 production sources。实浏览器逐帧检查未再看到 modal 内背景穿透；`390×844` 缺失人物路由状态高度为自然 `448px`。独立 reviewer 对 `c0915801f..c0baa57e0` 的规格符合性、正确性与代码库一致性复核均 PASS，无 critical。

**Journey log** —
- 第一版固定 `94dvh` 外框改变了 UI；第二版虽然恢复 `height:auto`，但固定摘要 flex track 仍未修复穿透，并制造首屏底部大块空白，两个方向均被明确撤回。
- 逐帧几何显示：纵向 preview 的 scale enter 在 tall → short 切换开始时会先从约 `353px` 反向增长到 `367px`，同时 vertical switch 的 backdrop-filter 与 preview 的 mask/filter 参与 resize 合成，形成稳定可复现的 counter-motion/重绘窗口。
- 最终方案把“尺寸动画”和“连续底色/合成边界”分开负责：frame/media 继续原动画，modal 底板保证每一帧都有不透明承接面，vertical-only 控件只依赖实际 media 边界和稳定的 opacity/translation 绘制。
- 审查循环发现通用比例高度误伤 `.c-character-modal--state`；通过既有 state modifier 恢复自然高度后，目标回归、完整门禁和同一 reviewer 复核均通过。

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

- [x] T1: 恢复原有 expanded 首屏文档流并建立可复现的绘制回归 — acceptance: modal 高度随画像比例变化，首屏内容不再保留大块空白，测试能捕获 vertical preview 动画期的穿透风险 (covers: S2)
- [x] T2: 重构 vertical preview 的 stacking、裁剪与绘制边界 — acceptance: resize 动画期间 modal 内无背景穿透，preview 与 switch 连续可见，现有动画效果保持 (covers: S2; depends: T1)
- [x] T3: 验证横向/竖向 preview、variant stack、收起态、触摸拖动与桌面布局 — acceptance: 目标浏览器与相关自动化通过，非目标交互和 UI 不回归 (covers: S2; depends: T2)
