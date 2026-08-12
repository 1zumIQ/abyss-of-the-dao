---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: c9387f64774c4d94adae8b297f02dce7a77626e1; f072a38d8
---

# 移动端画像切换弹窗高度稳定性

## Report

**What was built** — 移动端 expanded 人物 modal 恢复按当前画像比例自然改变高度，不固定外框。媒体区域成为唯一高度动画源，固定高度的摘要轨道通过正常文档流撑起 modal；收起态继续沿用既有 `94dvh` 交互。vertical portrait switch 与 preview 不再依赖正在动画的 container-query 高度，而是共用当前目标媒体高度；媒体边界用 layout/paint containment 隔离持续 resize 的重排和重绘，且移除了无法合成、长期生效的 `will-change: height`。画像交叉淡入、preview 动画、桌面端宽度重排和最终 UI 尺寸均保持不变。

**Verification** — 本地 Cloudflare Wiki 下完整 `e2e/modal-portrait-switch.spec.ts` 3/3 PASS；新增逐帧回归证明 modal 与 media 在切换过程中单调同步变化、两者高度差固定、vertical rail 的尺寸与右侧锚点稳定。相关 modal 组件测试 3 文件 / 103 测试 PASS；Wiki typecheck、Wiki lint、根 typecheck 与 E2E ESLint PASS。`390×844` Chromium 和 WebKit 检查中，第 1/3/8 张画像的 modal 最终高度分别约为 `623/793/730px`，WebKit 全程测得 `modalHeight - mediaHeight = 210px`、rail 高度 `198px`、右侧 inset `10px`。提交前 affected gate 的 Wiki 228 个测试文件 / 1544 条断言全部通过，随后仍由未改动的 `useModalRouteSession.test.tsx` RAF mock 触发既有 `Maximum call stack size exceeded` 未处理错误。

**Journey log** —
- 第一版将 expanded 外框固定为 `94dvh`，改变了原有 UI/UX，而且 media 本身仍在做布局动画，无法消除同一绘制上下文里的闪烁；该方案已被本次实现完整取代。
- 原布局让 frame 与 media 分别拥有同一比例变化的高度状态，同时 media 还是一个永久 `will-change: height` 的 size container；vertical rail、preview 的 `cqh` 几何与 ResizeObserver 因而持续参与 resize 帧。
- 修复改为单一高度源：media 继续执行原动画，expanded frame 由 media 加固定摘要轨道自然撑开。控件几何直接读取目标媒体高度，不再跟随每个中间帧重新求 container-query 尺寸。
- 回归测试不再断言外框不变，而是验证用户真正需要的行为：modal 高度确实随比例变化，同时 frame/media 文档流关系、动画方向和 rail 锚点在每一帧都连续稳定。

## [S1] Problem

移动端竖向画像选择器切换不同比例画像时，media 高度动画会让同一容器内的图片、vertical rail、preview mask/阴影和 container-query 尺寸持续重排、重绘。全屏竖屏视口允许不同比例产生更大的高度差，因此更容易出现整块闪烁；地址栏压缩视口后，多个比例可能同时命中高度上限而掩盖问题。

固定 expanded modal 外框不属于可接受修复，因为原设计要求 modal 高度跟随画像比例自然变化。桌面端比例驱动的横向宽度重排也属于既有设计。

## [S2] Design

- expanded modal 保持原有比例驱动高度：media 是唯一高度动画源，摘要内容使用固定 flex track，外框通过正常文档流自然跟随。
- 收起态继续使用既有视口高度、媒体高度、滚动锚点和展开/收起 choreography，不改变交互语义。
- vertical rail 与 preview 通过一个语义化的 active media height token 获得目标几何，不依赖正在动画的 size container；ResizeObserver 只处理实际目标几何或视口变化。
- media 使用 layout/paint containment 隔离内部重排与绘制；不为不可合成的 `height` 设置长期 `will-change`。
- 自动化逐帧验证 modal/media 的固定结构关系、单调高度变化以及 rail 的稳定尺寸和锚点，而非固定 modal 尺寸。

## [S3] Out of Scope

- 不修改画像、交叉淡入、preview、展开/收起动画的时长、缓动、视觉层级或自动消失行为。
- 不改变桌面端 modal 的比例驱动宽度重排。
- 不改变画像 URL、选择状态、手势、全屏大图预览、内容数据或路由契约。
- 不针对地址栏状态或具体浏览器增加运行时平台特判。

## Tasks

- [x] T1: 撤回固定 expanded 外框并建立 media 单一高度动画源 — acceptance: 不同比例画像产生不同 modal 高度，frame 与 media 在每个动画帧保持固定结构关系 (covers: S2)
- [x] T2: 稳定 vertical rail 与 preview 的动画期布局/绘制边界 — acceptance: 控件不依赖动画中的 container-query 高度，尺寸与锚点逐帧稳定 (covers: S2; depends: T1)
- [x] T3: 更新回归测试并完成 Chromium/WebKit、单元、类型与 lint 验证 — acceptance: 可观察行为验证通过，原画像与展开/收起交互不回归 (covers: S2; depends: T1, T2)
