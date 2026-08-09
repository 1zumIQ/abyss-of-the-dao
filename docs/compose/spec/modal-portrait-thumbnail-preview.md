---
feature: modal-portrait-thumbnail-preview
status: delivered
updated: 2026-08-09
branch: compose/modal-portrait-preview
commits: 07427f180..544cecf52
---

# Modal Portrait Thumbnail Preview

## Report

**交付内容** — 移动端当前图片组超过四张时，原有
`PortraitIndexToggle` 通过唯一的 `vertical?: boolean` 开关切换为图片
右缘纵向 rail；四张及以下的移动组和所有桌面组仍为底部横向。
normal/female/special 保持左下角水平切换和多卡叠放预览，不受数字
rail 方向影响。

水平与纵向切换复用同一套 threshold、flick、越界阻尼、thumb 跟手、
preview 清理、cancel 和 commit 路径，仅在手势开始时根据 `vertical`
捕获主轴。同一个 `ModalPortraitPreview` 以独立的 `vertical` 布尔值把
index 胶片轨切为纵向，预览保持最多五张、压缩 WebP、blur placeholder
和 decoded-thumbnail handoff。共享 side-zone 变量让 rail 贴合图片右缘，
预览位于其内侧，并在 expanded/collapsed 媒体高度内收敛。

**验证** — 重构前的新契约测试出现 9 项预期失败；实现后控件定向测试
37/37、modal 回归测试 104/104、Wiki typecheck、Wiki lint 和根 E2E lint
全部通过。Pixel 5 Chromium 的专用 Playwright 回归以真实 CDP touch
从第 1 项拖到第 4 项，验证 Y 轴 thumb 跟手、纵向五图暂态预览、松手后
才提交，并对 expanded/collapsed 复用 rail/preview 容器、右缘和不相交
几何断言，1/1 通过。

真实浏览器手检覆盖 390×844 暗/亮主题的展开与折叠、1280×800
桌面横向七图组、variant 叠卡预览和 reduced-motion，控制台无警告/错误。
667×375 中新 rail/preview 仍包含在媒体内；该极端横屏下既有 modal
本身仅约 94px 宽且原控件已重叠，记为 `PRE-EXISTING` 密度边界，本次不扩展
为横屏 modal 重构。两次实现提交的 pre-commit gate 均为 41/41 tasks，
Wiki 1,505 项通过、34 项环境跳过，模块边界覆盖 3,291 个生产源。

**独立审查** — 新审查者对 `07427f180..b163deb61` 的 spec compliance、
手势正确性、React/Next 可维护性、CSS 级联和截图回归约束给出 PASS，无
critical blocker。审查发现的 collapsed vertical 卡片宽度优先级分叉已在
`544cecf52` 修正；聚焦测试、真实触摸 E2E 和完整 pre-commit gate 重新通过，
审查者对追加 diff 再次给出 PASS。

**Journey log**

- 用户截图暴露了根因：旧纵向实现由 orientation、data attribute、preview
  presentation 和两套响应式 CSS 拼装，并非原组件的完整 variant。
- 方向 API 收敛为原组件上的 `vertical?: boolean`，共享 hook 只切换坐标、
  pitch 和 thumb transform 主轴。
- modal 只决定 `>4` 阈值和右缘 slot，variant、短组与桌面不分叉。
- 浏览器关系几何测试会直接拒绝截图中“向内多推一列”的旧位置，CDP
  touch 同时锁定了暂态预览和松手提交时序。
- 独立审查发现唯一非阻断的 CSS specificity 分叉，交付前收敛为同一纵向
  尺寸变量并完成复审。

## [S1] Problem

人物 modal 已支持通过 variant 控件切换男版/女版/特殊版，并在当前立绘类型内通过数字控件点击或触摸拖动切换多张图片，但控件只显示符号或序号。桌面用户在点击前无法辨认候选图片，移动用户拖动时也只能看到滑块位置；无论跨 variant 还是在多图组内切换，都缺少明确的视觉预览与当前项前后文。

预览不能通过加载正式原图来解决：Catalog 主图是规范化的 lossless WebP，直接并行加载会放大网络和解码成本。新交互还必须延续现有 `ProgressiveImage` handoff，避免提交切换时回到空白或重新闪现 blur。

移动端图片组超过四张后，当前 variant、全部数字索引和右侧统计控件继续挤在媒体底部同一横排；真实 v53 数据已经出现七张默认立绘，数字胶囊会遮挡图片并与相邻控件争夺空间。纵向媒体右缘有足够的独立轨道，应在不改变桌面和短图片组的前提下使用这段空间。

## [S2] Design

### S2.1 范围与序列

- 预览作用于人物 modal 中现有 variant 控件和当前 variant 的数字控件；男版、女版、特殊版仍是彼此独立的有序数组，variant URL、分享与偏好语义不变。
- 当前组少于两张时不渲染数字切换器，也不会由数字交互打开预览带；variant 预览即使目标组只有一张也要展示。多图组使用图片 URL 作为稳定渲染 key，数组 index 仅表示本次会话中的位置。
- 预览最多同时挂载五张。数字预览以暂态 index 为中心尽量保留前后各两张，位于边缘时平移窗口补足另一侧；variant 预览与既有提交后重置首图的语义一致，从目标组首图开始取窗口。更长数组不假设固定上限。
- 数字索引的响应式阈值严格按当前 variant 的图片数判断：移动端一至四张沿用底部横排，五张及以上改用右缘纵排；桌面无论数量均保持底部横排。`PortraitIndexToggle` 只暴露默认关闭的 `vertical?: boolean` 作为方向 API，调用方不组合 orientation 字符串、DOM data 属性或独立纵向组件。variant 切换器始终是左下角横排，不随图片数量改变方向。

### S2.2 hover、拖动与提交

- 桌面 fine pointer 进入数字分段时显示当前 variant 的底部预览带；进入 variant 控件时改为显示点击该控件将切换到的目标 variant 图片组。hover 只更新预览目标和相邻窗口，离开对应控件后关闭预览。
- 移动端沿控件的视觉主轴拖动：底部数字和 variant 控件继续按横向位置解析，右缘纵向数字控件按纵向位置从上到下解析；超过既有拖动阈值后显示预览并更新暂态目标，松手的 nearest-segment、flick、越界阻尼与提交顺序在两个方向一致，`touchcancel` 关闭预览且不切图。共享 drag primitive 在手势开始时从 `vertical` 捕获主轴，纯交叉轴移动不应触发暂态目标或提交。
- `vertical` 只旋转主轴：纵向版必须复用水平版的 button size、gap、padding、thumb、hover/focus/active、dragging、回弹与 reduced-motion 反馈；除容器高度确实不足时的统一密度收敛外，不得另设一套字号、间距或命中节奏。
- hover 或拖动中的暂态目标不改变主图。桌面点击、键盘激活或移动端松手继续走现有提交回调；松手的 flick/nearest-segment 规则保持不变。
- 预览带不接管点击、焦点或触摸，标记为装饰性内容；原数字按钮的名称、按下状态与键盘能力继续作为可访问交互面。
- 两类 portrait 控件继续阻止外层 modal 的换角色/折叠手势；variant 变更、控件卸载或手势取消时清理暂态预览。variant 提交继续重置到目标组首图，预览焦点与这一既有语义一致。

### S2.3 缩略图、blur 与 handoff

- 每个预览项使用平台图片适配器和现有 `getImageRequest(progressiveImageThumbnailDimensions(...)).src`，与 modal 已有 portrait thumbnail prefetch 使用同一确定性、压缩后的 WebP 资源；禁止为预览请求正式原图，也不新增静态 thumbnail 字段或数据 schema。
- 缩略图加载时复用 `PortraitAsset.blurDataURL` 作为 blur placeholder；图片解码完成后记录 `original source URL → decoded thumbnail resource URL`。
- 提交切换后，现有 `ProgressiveImage` 先复用 registry 中的已解码缩略图，再淡入正式原图；若预取或预览尚未完成，继续保留现有 blur/fallback 行为。
- 可见窗口以外不因预览组件额外挂载图片；既有 modal 低优先级预取策略保持不变，并与相同 URL 的可见请求由浏览器合并。

### S2.4 视觉与布局

- 预览使用当前墨绿/绢纸面板、暖金描边、柔和阴影与克制的 backdrop blur。`ModalPortraitPreview` 保留 `presentation?: 'strip' | 'stack'` 表达单图序列与 variant 叠卡，另以默认关闭的 `vertical?: boolean` 只控制 strip 主轴；调用方不再把 vertical 塞进 presentation 三态。底部数字预览使用横向胶片轨道；右缘纵向数字控件打开的同一预览组件同步改为纵向胶片，候选窗口顺序从上到下并放在控件内侧，暂态项尺寸与亮度更强、相邻项按距离逐级收敛。normal/female/special 的组预览仍在底部使用首图置顶、其余图片向两侧错位露出的叠卡牌面，表达“切换整组”而不是“指向单张”。
- 桌面与移动端沿用 `45rem` 断点。移动宽度、边距和高度只使用 `rem`、viewport-relative 单位、百分比或 `clamp()`，不新增移动布局 `px` 边界。
- portrait controls 使用覆盖媒体区但不截获事件的统一定位容器，使左下 variant、短横排数字和右缘长纵排数字可以复用同一套控件而独立排布；只有控件自身可接收指针事件，DOM 与 Tab 顺序不因视觉位置改变。通用 `.c-portrait-switch--vertical` 只负责组件轴向，modal 的右缘位置由语义化 index slot 单独负责。
- 右缘索引与右上 close、右下 applause 对齐到同一图片右缘操作轴，在两者之间的可用纵向带内居中；避让只从上下 clearance 取得，不能通过向图片中央横移一整个控件列来解决。纵向预览放在 rail 的图片内侧并复用同一 side-zone 锚点，二者间距从 rail 外尺寸与统一 gap 派生，不能分别猜测多个 control width。
- 右缘索引和纵向预览必须留出媒体边距，不能越出图片、遮住右上关闭按钮、右下 applause 或左下 variant；预览窗口仍最多五张，并在 expanded/collapsed 媒体高度内收敛。常规移动视口维持与水平版相同的控件密度，只有可用纵向带不足时才按共享尺寸变量整体收敛。两者不改变 modal 的媒体比例、expanded/collapsed 高度、loading shell 几何或 applause 控件位置，不产生外层布局跳动。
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

- [x] T8: 将数字切换器方向 API 收敛为 `vertical?: boolean`，并让共享 drag/thumb primitive 仅按该属性切换主轴 — acceptance: 默认水平行为不变；开启 vertical 后原组件自身形成纵向布局，Y 拖动完整复用 preview/threshold/flick/阻尼/清理/提交，纯 X 移动不触发 (covers: S2.1, S2.2, S2.5)
- [x] T9: 将 modal 长索引与暂态 preview 接到同一个 vertical 事实和右缘 side zone，移除分叉的纵向视觉参数 — acceptance: 390×844 的七图 rail 与 close/applause 同轴贴近图片右缘，纵向 preview 位于内侧并有与水平版一致的清晰拖动反馈；四图移动、桌面长组与 variant 均保持水平，压缩缩略图、blur 与 handoff 不变 (covers: S2.1-S2.4; depends: T8)
- [x] T10: 运行定向行为测试、Wiki typecheck/lint 与真实浏览器移动/桌面矩阵并完成独立审查 — acceptance: expanded/collapsed、暗/亮、390×844 移动视口中 rail/preview 均不遮挡边角控件且交互同步；短高视口中 rail/preview 仍收敛在媒体区内，不扩展本次范围去重构既有横屏 modal 密度；所有相关验证完成，基线失败明确标记 `PRE-EXISTING` (covers: S2.5; depends: T8, T9)
