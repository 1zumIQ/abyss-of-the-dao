---
feature: modal-portrait-thumbnail-preview
status: delivered
updated: 2026-08-09
branch: compose/modal-portrait-preview
commits: 6b0ab5b0cf772378a13573f20d9573c42b3375a5..e6ba81ada64c0bdf2c69d04b99226bc822f18041
---

# Modal Portrait Thumbnail Preview

## Report

**What was built** — The existing modal portrait preview now adapts only the
numeric picker whose active group exceeds four images on mobile: its shared
switch component changes to a top-to-bottom rail on the media's right edge,
while normal/female/special remains a horizontal switch at bottom-left. The
same discriminated preview state selects a compact vertical five-card filmstrip
for that rail; desktop and mobile groups of four or fewer retain the original
horizontal strip, and variant targets retain the stacked multi-card preview.

The shared drag hook now resolves either X or Y without duplicating gesture
logic. It captures the axis at touch start and preserves threshold, resistance,
flick, preview cleanup, release, cancel, and modal gesture isolation semantics.
The modal reuses its existing viewport signal, its controls layer passes pointer
events only through actual controls, and size-container units compact both rail
and preview inside short media heights. Existing compressed thumbnails, blur
placeholder, decoded-thumbnail handoff, routes, focus order, and modal geometry
remain unchanged.

**Verification** — Test-first work produced two vertical-gesture failures and
four controls-boundary failures before implementation. The final focused suite
passed 7 files and 140 tests; Wiki typecheck and full Wiki lint passed. The
implementation commit's pre-commit gate completed all 41 affected tasks,
including 1,504 passing Wiki tests (34 environment-dependent skips) and module
boundary validation across 3,291 production sources. Real-browser inspection
covered light and dark themes, 390×844 mobile and 1280×800 desktop, seven-image
expanded/collapsed rails, five-card vertical preview, horizontal variant stack,
desktop horizontal strip, a two-image representative for the mobile `≤4`
layout, and 667×375 short-height containment; the console remained clean. The
exact four/five threshold is component-tested. Reduced-motion behavior was
verified from the direct animation/transition overrides rather than a separate
emulated browser run. The existing `modal-opening-layout` Playwright test is
`PRE-EXISTING`: it stops before opening a modal because it expects the obsolete
heading `《道渊》人物小全` instead of the current `道渊 WIKI 人物小全`. A fresh
independent review passed spec compliance, correctness/accessibility, and
codebase consistency with no critical findings.

**Journey log**

- Real v53 data confirmed 李铭 has seven default portraits, making the original
  bottom-row collision deterministic rather than hypothetical.
- The axis was added to the shared drag primitive and only the numeric switch
  received orientation, keeping variant behavior structurally horizontal.
- A full-media pointer-through layer separated bottom-left variants from the
  right rail without changing DOM or Tab order.
- Pre-commit review exposed short-height clipping; existing size containment
  enabled a container-relative fix without scrolling, pagination, or device
  breakpoints.
- Final review approved the recorded commit range with no critical findings.

## [S1] Problem

人物 modal 已支持通过 variant 控件切换男版/女版/特殊版，并在当前立绘类型内通过数字控件点击或触摸拖动切换多张图片，但控件只显示符号或序号。桌面用户在点击前无法辨认候选图片，移动用户拖动时也只能看到滑块位置；无论跨 variant 还是在多图组内切换，都缺少明确的视觉预览与当前项前后文。

预览不能通过加载正式原图来解决：Catalog 主图是规范化的 lossless WebP，直接并行加载会放大网络和解码成本。新交互还必须延续现有 `ProgressiveImage` handoff，避免提交切换时回到空白或重新闪现 blur。

移动端图片组超过四张后，当前 variant、全部数字索引和右侧统计控件继续挤在媒体底部同一横排；真实 v53 数据已经出现七张默认立绘，数字胶囊会遮挡图片并与相邻控件争夺空间。纵向媒体右缘有足够的独立轨道，应在不改变桌面和短图片组的前提下使用这段空间。

## [S2] Design

### S2.1 范围与序列

- 预览作用于人物 modal 中现有 variant 控件和当前 variant 的数字控件；男版、女版、特殊版仍是彼此独立的有序数组，variant URL、分享与偏好语义不变。
- 当前组少于两张时不渲染数字切换器，也不会由数字交互打开预览带；variant 预览即使目标组只有一张也要展示。多图组使用图片 URL 作为稳定渲染 key，数组 index 仅表示本次会话中的位置。
- 预览最多同时挂载五张。数字预览以暂态 index 为中心尽量保留前后各两张，位于边缘时平移窗口补足另一侧；variant 预览与既有提交后重置首图的语义一致，从目标组首图开始取窗口。更长数组不假设固定上限。
- 数字索引的响应式阈值严格按当前 variant 的图片数判断：移动端一至四张沿用底部横排，五张及以上改用右缘纵排；桌面无论数量均保持底部横排。variant 切换器始终是左下角横排，不随图片数量改变方向。

### S2.2 hover、拖动与提交

- 桌面 fine pointer 进入数字分段时显示当前 variant 的底部预览带；进入 variant 控件时改为显示点击该控件将切换到的目标 variant 图片组。hover 只更新预览目标和相邻窗口，离开对应控件后关闭预览。
- 移动端沿控件的视觉主轴拖动：底部数字和 variant 控件继续按横向位置解析，右缘纵向数字控件按纵向位置从上到下解析；超过既有拖动阈值后显示预览并更新暂态目标，松手的 nearest-segment、flick、越界阻尼与提交顺序在两个方向一致，`touchcancel` 关闭预览且不切图。
- hover 或拖动中的暂态目标不改变主图。桌面点击、键盘激活或移动端松手继续走现有提交回调；松手的 flick/nearest-segment 规则保持不变。
- 预览带不接管点击、焦点或触摸，标记为装饰性内容；原数字按钮的名称、按下状态与键盘能力继续作为可访问交互面。
- 两类 portrait 控件继续阻止外层 modal 的换角色/折叠手势；variant 变更、控件卸载或手势取消时清理暂态预览。variant 提交继续重置到目标组首图，预览焦点与这一既有语义一致。

### S2.3 缩略图、blur 与 handoff

- 每个预览项使用平台图片适配器和现有 `getImageRequest(progressiveImageThumbnailDimensions(...)).src`，与 modal 已有 portrait thumbnail prefetch 使用同一确定性、压缩后的 WebP 资源；禁止为预览请求正式原图，也不新增静态 thumbnail 字段或数据 schema。
- 缩略图加载时复用 `PortraitAsset.blurDataURL` 作为 blur placeholder；图片解码完成后记录 `original source URL → decoded thumbnail resource URL`。
- 提交切换后，现有 `ProgressiveImage` 先复用 registry 中的已解码缩略图，再淡入正式原图；若预取或预览尚未完成，继续保留现有 blur/fallback 行为。
- 可见窗口以外不因预览组件额外挂载图片；既有 modal 低优先级预取策略保持不变，并与相同 URL 的可见请求由浏览器合并。

### S2.4 视觉与布局

- 预览使用当前墨绿/绢纸面板、暖金描边、柔和阴影与克制的 backdrop blur。底部数字预览使用横向胶片轨道；右缘纵向数字控件打开的预览同步改为纵向胶片，候选窗口顺序从上到下并放在控件内侧，暂态项尺寸与亮度更强、相邻项按距离逐级收敛。normal/female/special 的组预览仍在底部使用首图置顶、其余图片向两侧错位露出的叠卡牌面，表达“切换整组”而不是“指向单张”。
- 桌面与移动端沿用 `45rem` 断点。移动宽度、边距和高度只使用 `rem`、viewport-relative 单位、百分比或 `clamp()`，不新增移动布局 `px` 边界。
- portrait controls 使用覆盖媒体区但不截获事件的统一定位容器，使左下 variant、短横排数字和右缘长纵排数字可以复用同一套控件而独立排布；只有控件自身可接收指针事件，DOM 与 Tab 顺序不因视觉位置改变。
- 右缘索引和纵向预览必须留出媒体边距，不能越出图片、遮住右上关闭按钮或左下 variant；预览窗口仍最多五张，并在 expanded/collapsed 媒体高度内收敛。两者不改变 modal 的媒体比例、expanded/collapsed 高度、loading shell 几何或 applause 控件位置，不产生外层布局跳动。
- 动画只使用 opacity/transform；`prefers-reduced-motion: reduce` 下取消位移和缩放过渡。暗色、亮色均从现有 tokens 派生，不引入独立色彩体系。

### S2.5 验证边界

- 组件测试覆盖可观察行为：数字与 variant 的桌面 hover 暂态切换且不提交、离开清理；两类触摸拖动预览并在松手提交、取消不提交；variant 单图目标与最多五张的前后窗口；缩略图使用确定性压缩 URL、blur placeholder，并在 decode 后形成 handoff。
- 复用现有 modal/图片切换测试证明主图的 variant/index、focus、route 与渐进加载行为未回归；不对精确 CSS 数值或内部 hook 调用顺序做断言。
- 组件测试增加严格阈值与方向行为：四张仍为移动横排候选，五张启用移动纵排；纵向触摸按 Y 位置预览、取消、松手提交，而 variant 仍按 X 位置工作。预览组件验证横/纵布局信号不改变五张窗口、压缩 URL、blur 与 handoff 契约。
- 真实浏览器至少检查暗/亮主题下的桌面 fine-pointer hover，以及 390×844 移动端的四张与七张组：确认桌面长组仍横排、移动长组从上到下排列，纵向预览与候选同步，二者在 expanded/collapsed 状态均不溢出媒体区或遮挡关闭/variant/applause 控件，reduced-motion 可接受。

## [S3] Out of Scope

- 不把男版、女版、特殊版合并为一条图片序列，不改变 `?portrait=`、分享或图片 index 的持久化语义。
- 不修改 Catalog artifact、Image Manifest、R2 资产、图片同步 profile 或部署配置。
- 不改全屏图片预览的 zoom/pan，也不新增主图 swipe、pinch zoom、键盘画廊或通用 carousel 框架。
- 不改变 modal opening handoff、角色前后导航、外层卡片 swipe、loading shell 或 standalone 人物页。
- 不为极端数量引入滚动、分页、虚拟列表或通用二维 carousel；本次沿用当前数据规模和最多五张的预览窗口，只改变移动端长数字组的排列方向。

## Tasks

- [x] T5: 让共享 portrait drag hook 按控件实际主轴解析触摸位置，并为数字切换器增加移动端纵向布局能力 — acceptance: 横向既有行为通过，纵向代表性拖动会按 Y 位置暂态预览、先清理再提交，取消仅清理；variant 继续保持横向语义 (covers: S2.1, S2.2, S2.5)
- [x] T6: 重构 modal portrait controls 定位层并接入五张阈值、右缘纵排数字与同步纵向缩略图预览 — acceptance: 四张移动组仍在左下横排，五张及以上移动组位于图片右缘从上到下排列且预览在其内侧纵排；桌面长组、variant 横排、压缩缩略图、blur 与 handoff 均保持原行为 (covers: S2.1-S2.4; depends: T5)
- [x] T7: 运行定向测试、Wiki typecheck/lint、相关 modal 浏览器矩阵与必要的全仓 gate，记录实际结果 — acceptance: 所有相关验证完成，任何基线失败明确标记 `PRE-EXISTING` (covers: S2.5; depends: T5, T6)
