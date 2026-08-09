---
feature: modal-portrait-thumbnail-preview
status: delivered
updated: 2026-08-09
branch: compose/modal-portrait-preview
commits: fc972c4a6ed3db1dfbe96c635a20cee05a216e11..a0a96d85cb2f0a90341e82947d09eba70f582874
---

# Modal Portrait Thumbnail Preview

## Report

**What was built** — 人物 modal 的数字切换器现在会在桌面 hover 与移动拖动时显示最多五张压缩缩略图组成的底部胶片预览，暂态项居中强化并保留前后图片上下文。normal/female/special 的切换器使用目标分组首图置顶、其余图片向两侧露出的叠卡预览；单图目标也有预览，多图目标最多展示五张。hover/拖动不改变主图，点击或松手仍沿用原提交语义，variant 提交仍从目标组首图开始。

预览状态被隔离在 modal-local controls 子树中，不触发正文或主图的暂态重渲染。缩略图复用平台图片适配器生成的确定性压缩 WebP URL、Catalog blur placeholder 与 decoded-thumbnail handoff registry；提交后现有 `ProgressiveImage` 可直接承接已经解码的缩略图，再淡入正式原图。预览 DOM 为装饰性、不可点击且不接管焦点或触摸，视觉沿用双主题的墨绿/绢纸、暖金描边、玻璃面板和克制叠卡层次。

**Verification** — 五个定向 Vitest 文件共 130 tests 通过，覆盖数字/variant hover、drag、release、cancel、单图与五图窗口、压缩 URL、blur 和 handoff；Wiki typecheck、Wiki lint、`pnpm check` 与 `git diff --check` 均通过。实现提交及审查修复提交的 pre-commit affected gate 均完成 41/41 tasks；最终 gate 包含 1,498 个 Wiki tests（另 34 skipped）与 3,291 个 production sources 的 module-boundary validation。真实浏览器审看覆盖暗/亮主题的桌面 1280×800 与移动 390×844：数字胶片、两图和五图 variant 叠卡、暂态不提交、点击提交后的原图 handoff、媒体区边界与 console 均正常；移动 native TouchEvent 的 release/cancel 行为由组件测试验证。

`e2e/modal-opening-layout.spec.ts` 在打开 modal 前因已有标题断言失败：测试仍期望 `《道渊》人物小全`，当前基线页面为 `道渊 WIKI 人物小全`。本变更未触碰标题或该测试，记为 `PRE-EXISTING`。独立审查最初发现预览卡片还 transition 了描边与阴影，违反 S2.4；`a0a96d85c` 移除这两项后，窄复核确认 spec compliance、correctness 与 codebase consistency / maintainability 全部通过，无剩余 critical finding。

**Journey log**

- 沿用既有 portrait switch 与拖动阈值，只增加暂态预览信号，避免引入 carousel 或改变 URL、键盘、flick 与手势隔离契约。
- 数字切换使用以候选项为中心的胶片窗口；需求扩展到 normal/female/special 后，目标分组改用叠卡表达“切换整组”，并保留分组首图提交语义。
- 暂态状态下沉到 `ModalPortraitControls`，使高频 hover/drag 不重渲染主图、Markdown 或详情内容。
- 缩略图与 modal 既有 prefetch 共用压缩请求与 handoff registry，从而保留 blur 加载和正式原图接力。
- 独立审查捕获了非 opacity/transform 的视觉过渡；修复后再次通过 affected gate 与独立窄复核。

## [S1] Problem

人物 modal 已支持通过 variant 控件切换男版/女版/特殊版，并在当前立绘类型内通过数字控件点击或触摸拖动切换多张图片，但控件只显示符号或序号。桌面用户在点击前无法辨认候选图片，移动用户拖动时也只能看到滑块位置；无论跨 variant 还是在多图组内切换，都缺少明确的视觉预览与当前项前后文。

预览不能通过加载正式原图来解决：Catalog 主图是规范化的 lossless WebP，直接并行加载会放大网络和解码成本。新交互还必须延续现有 `ProgressiveImage` handoff，避免提交切换时回到空白或重新闪现 blur。

## [S2] Design

### S2.1 范围与序列

- 预览作用于人物 modal 中现有 variant 控件和当前 variant 的数字控件；男版、女版、特殊版仍是彼此独立的有序数组，variant URL、分享与偏好语义不变。
- 当前组少于两张时不渲染数字切换器，也不会由数字交互打开预览带；variant 预览即使目标组只有一张也要展示。多图组使用图片 URL 作为稳定渲染 key，数组 index 仅表示本次会话中的位置。
- 预览最多同时挂载五张。数字预览以暂态 index 为中心尽量保留前后各两张，位于边缘时平移窗口补足另一侧；variant 预览与既有提交后重置首图的语义一致，从目标组首图开始取窗口。更长数组不假设固定上限。

### S2.2 hover、拖动与提交

- 桌面 fine pointer 进入数字分段时显示当前 variant 的底部预览带；进入 variant 控件时改为显示点击该控件将切换到的目标 variant 图片组。hover 只更新预览目标和相邻窗口，离开对应控件后关闭预览。
- 移动端沿现有数字或 variant 控件横向拖动：超过既有拖动阈值后显示预览带，并按当前拖动位置更新暂态 index 或 variant；`touchcancel` 关闭预览且不切图。
- hover 或拖动中的暂态目标不改变主图。桌面点击、键盘激活或移动端松手继续走现有提交回调；松手的 flick/nearest-segment 规则保持不变。
- 预览带不接管点击、焦点或触摸，标记为装饰性内容；原数字按钮的名称、按下状态与键盘能力继续作为可访问交互面。
- 两类 portrait 控件继续阻止外层 modal 的换角色/折叠手势；variant 变更、控件卸载或手势取消时清理暂态预览。variant 提交继续重置到目标组首图，预览焦点与这一既有语义一致。

### S2.3 缩略图、blur 与 handoff

- 每个预览项使用平台图片适配器和现有 `getImageRequest(progressiveImageThumbnailDimensions(...)).src`，与 modal 已有 portrait thumbnail prefetch 使用同一确定性、压缩后的 WebP 资源；禁止为预览请求正式原图，也不新增静态 thumbnail 字段或数据 schema。
- 缩略图加载时复用 `PortraitAsset.blurDataURL` 作为 blur placeholder；图片解码完成后记录 `original source URL → decoded thumbnail resource URL`。
- 提交切换后，现有 `ProgressiveImage` 先复用 registry 中的已解码缩略图，再淡入正式原图；若预取或预览尚未完成，继续保留现有 blur/fallback 行为。
- 可见窗口以外不因预览组件额外挂载图片；既有 modal 低优先级预取策略保持不变，并与相同 URL 的可见请求由浏览器合并。

### S2.4 视觉与布局

- 预览悬浮在媒体区域底部、现有 controls 上方，使用当前墨绿/绢纸面板、暖金描边、柔和阴影与克制的 backdrop blur。数字预览使用横向胶片轨道，中心暂态项尺寸与亮度更强、相邻项按距离逐级收敛；normal/female/special 的组预览使用首图置顶、其余图片向两侧错位露出的叠卡牌面，表达“切换整组”而不是“指向单张”。
- 桌面与移动端沿用 `45rem` 断点。移动宽度、边距和高度只使用 `rem`、viewport-relative 单位、百分比或 `clamp()`，不新增移动布局 `px` 边界。
- 预览带不改变 modal 的媒体比例、expanded/collapsed 高度、loading shell 几何、applause 控件或 portrait controls 位置，不产生外层布局跳动。
- 动画只使用 opacity/transform；`prefers-reduced-motion: reduce` 下取消位移和缩放过渡。暗色、亮色均从现有 tokens 派生，不引入独立色彩体系。

### S2.5 验证边界

- 组件测试覆盖可观察行为：数字与 variant 的桌面 hover 暂态切换且不提交、离开清理；两类触摸拖动预览并在松手提交、取消不提交；variant 单图目标与最多五张的前后窗口；缩略图使用确定性压缩 URL、blur placeholder，并在 decode 后形成 handoff。
- 复用现有 modal/图片切换测试证明主图的 variant/index、focus、route 与渐进加载行为未回归；不对精确 CSS 数值或内部 hook 调用顺序做断言。
- 真实浏览器至少检查暗/亮主题下的桌面 fine-pointer hover 与移动触摸拖动，确认预览不溢出媒体区、不遮挡现有控件且 reduced-motion 可接受。

## [S3] Out of Scope

- 不把男版、女版、特殊版合并为一条图片序列，不改变 `?portrait=`、分享或图片 index 的持久化语义。
- 不修改 Catalog artifact、Image Manifest、R2 资产、图片同步 profile 或部署配置。
- 不改全屏图片预览的 zoom/pan，也不新增主图 swipe、pinch zoom、键盘画廊或通用 carousel 框架。
- 不改变 modal opening handoff、角色前后导航、外层卡片 swipe、loading shell 或 standalone 人物页。

## Tasks

- [x] T1: 扩展数字与 variant 立绘切换器的暂态预览信号，覆盖桌面 hover 与移动拖动，并保留点击/松手才提交的既有语义 — acceptance: 两类控件的组件测试均观察到 hover/drag 更新候选但不调用提交，click/release 提交，leave/touchcancel 清理 (covers: S2.2, S2.5)
- [x] T2: 新增 modal-local 图片组预览组件，支持 variant 单图目标与最多五张的相邻窗口，并以确定性优化 URL + blur placeholder 渲染缩略图、decode 后登记 handoff — acceptance: 单图与代表性首/中/尾窗口、压缩 URL、blur 和 registry handoff 测试通过，DOM 不请求正式原图 (covers: S2.1, S2.3, S2.5; depends: T1)
- [x] T3: 将数字与 variant 预览接入人物 modal 媒体区并完成双主题、响应式与 reduced-motion 样式 — acceptance: 两类控件的桌面 hover 与移动拖动均可见精致的底部图片组预览，暂态不切主图，提交后主图沿现有 handoff 渐进切换且 modal 几何不变 (covers: S2.1-S2.4; depends: T1, T2)
- [x] T4: 运行定向单测、Wiki typecheck/lint、相关 modal 浏览器检查与必要的全仓 gate，记录实际结果 — acceptance: 所有相关验证完成，任何基线失败明确标记 `PRE-EXISTING` (covers: S2.5; depends: T1-T3)
