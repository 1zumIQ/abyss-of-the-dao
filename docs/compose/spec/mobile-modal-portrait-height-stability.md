---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-17
branch: preview-cf
commits: 308df4d75a3d803c1f7e1e705cf92798a07aaa91..332e2e8baebafee1dcba84c7894c253c217d0615
---

# 移动端画像切换弹窗合成稳定性

> 2026-08-15：本文已恢复到 8 月 13 日第二版（`3f2a88dc60c52ecf1fdfac963a250401dc02e24c`）的
> S1–S3 与 T1–T6 基线。S4–S6 只重开本次真机拒收的两个问题，并取代后续 8 月 15 日对这两个问题的
> “已修复”结论；已经修复的首次 route modal Gallery 清空不在本轮重开范围内。

## Report

### Built

- 根因是 tap preview 被错误挂到主画像 presentation 生命周期上：controls 必须等 crossfade 的离场层经
  `animationend` 或 `1000ms` fallback 清理、完成信号跨 owner 回传后，再等待三个额外 paint 才能反馈。
  本轮删除了这条 callback/state/prop/effect 链，使图片 owner 只负责画像呈现、离场、复用和预热。
- portrait 与 variant 点击继续先执行 urgent selection/geometry/URL 更新；controls 随后同步取消旧调度、
  自动退出 timer 和已挂载 preview，复用共享 `afterNextPaint` 只等待一个完整 committed paint，再以
  `startTransition` 挂载最新目标。快速连续输入因此只有最后目标能够出现。
- 未修改 CSS、画像资源或控件结构。共享高度时间线、静态 dimmer、media/content opaque backing、画像
  owner 隔离、有界 LRU/预热、scroll lock、desktop hover/click、触摸拖动、reduced-motion、`1100ms`
  自动退出与稳定态 UI/layout 均保留；新增的 exact client public entry 只复用既有 paint primitive。

### Verification

- Test-first：改写后的即时反馈回归在旧实现上按预期失败；实现后相关组件 Vitest 共 6 个文件、73 个测试通过，
  覆盖 portrait、variant、即时清除旧反馈、rapid latest-wins、desktop、drag、reduced-motion 与退出行为。
- 最终以单 worker 顺序运行既有 `modal-portrait-switch.spec.ts` 与 `modal-paint-stability.spec.ts` 的
  Chromium mobile project，12/12 通过；该结果只证明桌面 Chromium 的应用侧交互、布局和 page-surface
  presented-pixel 边界。
- `pnpm typecheck:root`、Wiki typecheck、verification typecheck、变更文件 ESLint、模块边界规则 20/20、
  3,389 个 production source 的模块边界 validator 与 `git -c core.fsmonitor=false diff --check` 均通过。
  实现提交的 pre-commit affected gate 为 42/42 tasks 通过。
- Fresh reviewer 对精确实现范围分别审查 Spec compliance、correctness/regression 与 codebase consistency，
  Critical/Major/Minor findings 均为 0，三项结论均 PASS。
- 按本轮边界未运行原失败 Android 真机的 native-display/screenrecord 门禁，也未运行真实 TauriTavern
  WebView PTS 门禁；本轮不能重新签署 Gallery 越层或目标 WebView 性能。未部署、推送或发布。

### Journey

- 改写旧测试后，旧实现会在缺少 presentation 信号时立即挂载 preview，反证原分支同时存在“过早”与
  “依赖完整 presentation 后过晚”两套时序；统一到一个可取消的 next-paint 边界后契约才稳定。
- `afterNextPaint` 作为 modal client 的 exact public entry 注册，并补齐 `'use client'`；没有扩大 client
  barrel，也没有复制 rAF helper。
- 首次 E2E 遇到当前 worktree 的陈旧 Wiki 进程返回 500；清理精确 3000 端口进程后由 Playwright 启动
  同一 worktree 的 Cloudflare Wiki server，完整套件恢复。
- 并发 E2E 在高宿主负载下出现过一次 modal locator timeout 与一次 6x CPU frame gate 波动；没有改阈值或
  测试，隔离重跑通过，最终以 `--workers=1` 顺序运行 12/12 通过，避免性能门禁与 paint suite 争用 CPU。
- 实现提交 `332e2e8ba` 通过仓库强制门禁后才交给 fresh reviewer；最终文档提交保持在已审查实现范围之外。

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

S2/S3 是恢复后的 8 月 13 日历史约束。本轮用户明确允许在 UI/layout 完全不变、效果近似的前提下优化
性能，因此 S5 对普通画像 resize/crossfade 时长、blend 方向与 tap preview 挂载时序的明确设计取代
S2/S3 中“绝对不改动这些细节”的旧约束；除此以外，S2/S3 继续有效。

## [S4] 2026-08-15 Rejection And Root Cause

本轮输入的两段视频都是原速录屏。`Android 真机.mp4` 为 `720×1582`、450 帧、
`8.024022s`；`Android 真机-tauritavern-webview.mp4` 为 `720×1582`、368 帧、
`9.600322s`。它们分别拒绝了当前实现的合成正确性和切图响应：

- Android 真机第 65 帧 PTS 为 `1.109811s`。该帧中主画像与顶部 sticky 标题仍在，modal 的普通
  content/canvas、画像控件底板等瓦片缺失，Gallery 人物卡片与固定底部导航以硬矩形边界出现在 modal
  区域；第 60、65、69 帧形成同一次 resize 期间的失败簇。这不是合法 z-index、透明色或真实布局位移，
  而是 modal 不同绘制表面没有在同一 presented frame 就绪时，最终 display 复用了底层旧 tile。
- 8 月 13 日生效的 `e4ef06540b1801e178db5142758514ce2930ed44` 同时具备两个条件：静态 dimmer
  sibling，以及由一个注册的 `--modal-mobile-active-media-height` 驱动 frame/media/controls 的共享
  时间线。8 月 14 日的 `fea00121f0` 首先以多个 native geometry transition 替换了该属性，随后问题 1
  回归；当前 `73e80763b4` 只恢复了静态 dimmer，没有恢复共享时间线。历史差分因此把“共享几何时间线”
  锁定为 8 月 13 日成功版本与当前失败版本之间最小的有效判别项；静态 dimmer 单独存在并不足够。
- TauriTavern WebView 的四次切换分别为
  `f97 3.027922s → f112 3.336689s → f120 3.799389s`、
  `f162 4.490489s → f171 4.754478s → f176 5.166444s`、
  `f213 5.775033s → f223 5.956200s → f230 6.351644s`、
  `f245 6.782822s → f260 7.125144s → f266 7.570678s`。从控件首次反馈到目标特征可辨为
  `181.167–342.322ms`，到旧图残影消失并连续稳定至少三帧为 `576.611–787.856ms`；活跃动画内
  最大 presented-frame 间隔为 `115.011–131.089ms`。这些间隔来自原视频 PTS，不含慢放换算。

Pixel 10 模拟器的 Chrome `151.0.7922.83` / WebView `150.0.7871.181` 在 `/v53` 可稳定放大
问题 2，但不能复现问题 1 的目标 GPU tile 回滚。一次不带屏幕录制的冷切图 trace 中，主线程 click
handler 为 `115.266ms`，其中 React click dispatch 为 `90.791ms`；诊断窗口累计 style update
`100.865ms`、layout `44.368ms`、paint `24.494ms`，并出现一次 `185.319ms` 的原始 WebP decode。
GPU task 共 `2042.329ms`、最大 `206.191ms`。CPU profile 还显示 modal 存续期间的 scroll lock
无条件 `requestAnimationFrame` 轮询自身消耗约 `39.783ms`。这推翻了“可继承属性是 WebView
卡顿的唯一根因”这一旧假设：继承范围确实可缩小，但原图解码/GPU 上传、点击提交中的重复工作和常驻
逐帧轮询才是当前停顿的主要成本。

最终的 Android display A/B 又补齐了两个仅看 trace 无法看到的根因：

- 8 月 15 日结构让 resize 中的外层 modal 成为 content 唯一的实色 backing；画像、文字/cards 与父层
  canvas 因而可落入不同的 WebView presented tile。没有 content backing 的产物
  `/tmp/daoyuan-android-modal-e2e/2026-08-15T20-16-43.977Z` 在 rapid 动作检测到 Gallery ratio
  `0.3375` / 27 个 connected blocks；只删除外层 `isolation` 的
  `/tmp/daoyuan-android-modal-e2e/2026-08-15T20-20-47.153Z` 仍为 `0.5581` / 72 blocks。
  给 direct content 增加自己的 opaque canvas、同时保留 media 既有 opaque backing 后，最终 WebView 六个动作的 Gallery ratio
  全为 `0`，最多只有 1 个离散 block。这说明独立内容画布是修复问题 1 的必要应用侧边界；删除无必要的
  modal stacking context 是结构清理，不能单独解释修复。
- index state 虽已离开 shell，却仍在 356 行 detail owner 顶层，画像点击会重跑整段标题/markdown/cards；
  两次 rAF 后启动的 warmup 仍与 `280–320ms` 主动画重叠，旧 tap preview 在快速后续输入时也继续覆盖
  主画像。将画像 owner 真正独立、把 warmup/preview 推迟到 presentation 完成，并在下一次 tap 时立即
  释放旧 preview 后，最终 Chrome rapid 稳定时间从中间产物约 `498ms` 降到 `234.378ms`。

现有门禁有两处假阴性。画像性能测试预先点击并温热两端点，再把 dialog height 变化、DOM `src`、
`complete` 或 decode 当作首个可见帧；这些信号都能在最终 display 仍停顿或仍显示 outgoing layer 时
提前成功。Gallery tile 测试只分析桌面 CDP page surface；目标 Android compositor 可以在该 surface
正确后仍把 stale underlay tile 送到最终 display。因此新门禁必须直接分析 presented pixels，并把桌面、
模拟器与目标真机的结论分层。

## [S5] 2026-08-15 Revised Design

- UI、稳定态 layout、自然高度、画像资源和既有 easing 保持不变。普通画像高度变化原为 `450ms`，
  crossfade 原为 `320ms`；两者收敛到同一条 `280ms` 时间线，属于用户允许的近似动效优化。进入层位于
  outgoing 上方并从 `0.58` 淡入到 `1`，使第一张 presented frame 已含目标特征；不改变稳定态像素、
  资源质量或控件布局。展开/收起的 `780ms`/`840ms` 编排保持不变。保留 8 月 13 日已经证明有效的
  静态 dimmer sibling：它不含动态子节点，backdrop parent 只负责 fixed stacking、事件和文档流；
  静止 modal 不建立恒等 transform 或整屏 bitmap。
- 恢复“一个类型化高度值、一条普通画像时间线”，但不恢复 8 月 13 日的全子树继承成本。运行时验证表明
  Chromium 会把 `inherits: false` 注册属性在 media 上的显式 `inherit` 计算为初始值，因此采用语义化的
  窄继承：modal frame 插值；直属 media 可以直接消费，结构性 detail wrapper 只把值透传给其 media。
  modal 的其他直系子树、detail 的非 media 内容和 media 子节点立即重置该属性。该边界不假定所有 modal
  状态都具有 detail wrapper，media 后代继续从既有 size container / containing block 声明式推导。
  普通画像切换不得再
  并行运行 frame/media/preview/rail 的独立 geometry transition；collapse/expand 保留当前独立 frame
  目标与视觉节奏，但同样不能把属性传播到整个内容子树。
- media 与 content 分别拥有既有 `panel-soft` 和新增 `modal-canvas` 实心 backing；外层 modal 不再创建额外 `isolation`
  stacking context。该职责边界不增加新的 fixed/GPU layer，也不通过提高透明度掩盖 Gallery；即使父层
  resize tile 迟到，动态内容区域仍有自己的 opaque backing。
- 画像选择仍是 urgent update，但 index state、media 与 controls 收敛在独立
  `CharacterPortraitMedia` owner；同一提交先通过 layout effect 把 active portrait 的三个几何变量写入
  shell modal，再只重渲染画像/控件局部。variant 因 URL/share 契约继续由 shell 持有；variant 或角色
  切换必须从非首图直接恢复 index 0 的可见几何。全屏预览显式接收打开时的当前画像，不依赖 shell index。
- crossfade owner 最多保留三个已加载/解码的原图 strong references，presented LRU 与 decode LRU 同步；
  淘汰优先丢未呈现 warm candidate，并保护三个最近已呈现 URL。相邻 index 与一个候选 variant 只在当前
  presentation 完成后串行、低优先级预热；角色/版本变化、下一次切换或卸载立即取消。首次选择在动画期间
  先呈现输入前已解码的 `640px` backing，动画结束后才允许原图加入；最近已呈现且仍持有 decode reference
  的 URL 可直接复用，但 backing 始终保留，因此 cache/browser 回收或原图错误不能留下 broken/空图。
  不得保留多个全尺寸休眠 DOM layer：该实验在 Android 上造成严重 mosaic，已撤销。
  同样撤销 View Transition 实验，因为其 snapshot 建立本身增加 `166–238ms`。不降低质量、不改 URL、
  不并发预热全部原图，也不引入无界 GPU 内存。
- thumbnail handoff 继续使用现有公共契约，但预取队列只在角色画像集合变化时启动，逐个 decode，并可取消
  当前请求；portrait URL 变化不再重启队列。点击产生的装饰性 tap preview 只有在对应 URL 的新
  presentation sequence 完成后才延迟三个 paint、以 transition 优先级挂载；任何后续 tap 立即卸载旧
  preview。它仍显示 `1100ms` 并保留原退出视觉，但不得以 fallback timer 在主动画未完成时抢跑。减少
  动态效果时同一次提交直接呈现所选画像，再以两个 paint 的非阻塞边界显示 feedback。
- page scroll lock 保留 primed offset、`overflow: clip`、`min-height`、capture scroll 修正和释放前的
  双 paint 保护，但删除 modal 生命周期内无条件运行的 rAF 轮询。获取锁、真实 scroll 事件和路由 settle
  边界各自执行一次幂等 re-pin；页面不移动时不占用画像动画的每一帧预算。
- 默认桌面 E2E 用动态 old/new/Gallery reference 识别实际截图像素，不把 DOM source、decode 或高度变化
  当作成功。最终 reference 必须在 preview 卸载后建立；stable 同时要求 substantial final match、目标
  特征支配 old endpoint 且连续三帧。可见 bounds 另外证明首图→不同比例非首图→直接 variant reset 的
  实际高度关系，避免 stale geometry 让“错误终态 reference”自证通过。
- 新增默认不进入 CI 的 Android display E2E。命令使用可配置的 ADB、serial、Chrome/WebView 调试 socket
  与 base URL，固定进入 `/v53`，通过可访问语义驱动切换，同时以原生 display 分辨率的
  `screenrecord`/设备截图而不是仅 page surface 取证；离线分析才下采样。预挂 marker surface 在真实
  `click` 时只改色，rapid 的 marker 以最后一次输入为起点。index 首个目标特征上限 `100ms`、variant
  上限 `120ms`，warm 连续三帧稳定上限 `400ms`，受控 cold-original 稳定上限 `1200ms`，任一活跃
  presented-frame gap 上限 `100ms`。cold 动作必须在输入前证明 exact raw target 被阻断、对应 optimizer
  backing 已完成 `decode()`；runner 不清除宿主全局 cache。
- Android Gallery oracle 使用 modal 打开后、只隐藏 dialog section 所得到的 dimmed Gallery reference，
  并在每个动作前后重算/校验 page-to-display mapping。Gallery 与 stable-surface 候选覆盖不足、非竖屏、
  未命中 mobile breakpoint、画像数不超过 4、目标切换未产生至少 `5%` 高度变化或配置值非法时都失败关闭。
  套件覆盖 Gallery tile/空洞、冷暖往返、variant 与快速连续输入；失败保存设备视频、原始 PTS/指标 JSON、
  最坏帧和 mask。Pixel 10 模拟器用于应用侧 A/B；只有原始失败真机通过才能签署问题 1，只有真实
  TauriTavern WebView 通过同一 PTS 门禁才能签署问题 2 的目标环境结论。

## [S6] 2026-08-15 Revised Out of Scope

- 不重新打开已经修复的首次 route modal Gallery 清空、vinext active-slot persistence、patch manifest、
  静态 JSON schema、asset codec/cache 或 Gallery/Changelog 路由差异。
- 不固定 modal/media 高度，不以 scale/clip 伪造自然布局，不卸载/隐藏 Gallery，不删除交叉淡入、preview、
  mask、filter、shadow 或交互反馈；除 S5 明确记录的普通画像 `280ms` resize/crossfade、blend 方向和
  preview 调度外，不改变展开/收起时长、缓动、图片 URL、分辨率、质量和 loading fallback。
- 不重做桌面 modal、lore modal、内容滚动、展开/收起手势、图片全屏预览或公开组件/API 契约。
- 不以 UA、Android 版本、设备型号、GPU 品牌或 TauriTavern 名称做运行时特判；这些只允许作为测试元数据。
- 不把 CDP LayerTree、CSS stacking、DOM 终态、模拟器 PASS 或 `img.decode()` 包装成目标真机最终合成结论。

## [S7] 2026-08-16 Loading Portrait Regression Amendment

当前 loading modal 仍渲染既有 `ProgressiveImage`、opening portrait、decoded handoff 与 portrait
skeleton，但其 media 是 modal 的直接子节点。8 月 15 日为 resolved modal 增加的继承截断把“不是 detail
wrapper 的 modal 直系子节点”全部重置为注册属性初始值，因而也误中了 loading media；移动端
`height`/`max-height` 消费 `0px` 后，图片和 skeleton 虽仍在 DOM 中，却没有可呈现区域。

本次修复必须把唯一高度 owner 与消费者边界表达为结构语义，而不是某一状态的 DOM 偶然形状：

- `.c-character-modal` 继续是 `--modal-mobile-active-media-height` 的唯一权威来源；expanded、collapsed 与
  比例切换继续复用现有宽度、画像比例、摘要窗口和 `dvh` cap 公式。
- `.c-character-modal__media` 无论是 modal 直属子节点，还是位于结构性 detail wrapper 内，都是合法高度
  consumer；detail wrapper 只负责透传，不拥有或重算高度。
- controls、content、detail 的非 media 子树以及 media 内部图片/controls/fallback 子树停止继承，保留高度
  插值期间避免无关深层样式重算的性能目标。
- loading modal 继续复用 `getModalMediaStyle`、`ProgressiveImage`、opening image handoff 和现有 skeleton。
  有 decoded handoff 时必须立即绘制画像；无 handoff、请求失败或无 portrait 元数据时，skeleton/fallback
  必须占满同一非零 media 区域；resolved modal 接管后布局与图片保持连续。
- 在既有 delayed-route paint E2E 上增加最小公开 loading portrait harness。门禁验证区域可见且非零、handoff
  对最终像素有实际贡献、无 handoff/失败时 skeleton 真实占位，以及 resolved 接管；不读取自定义属性精确值，
  不依赖私有 BEM 层级、内部 image layer marker 或硬编码设计尺寸。

## [S8] 2026-08-16 Amendment Out of Scope

- 不增加第二套高度公式、media style helper、同步动画轨道或 loading 专用硬编码尺寸。
- 不移除注册属性、不禁用画像高度动画、不恢复全子树继承，也不改变桌面端、画像 URL、handoff、fallback、
  thumbnail backing、variant/index 状态或 Android presented-pixel 门禁。
- 不机械回滚 `af7451419` 或 `3f2a88dc6`，不改变 resolved modal、Gallery、路由或公开组件契约。

## [S9] 2026-08-17 Immediate Tap Preview Amendment

移动端 tap preview 原本是画像选择后的轻量反馈，但 8 月 15 日性能修复把它重新解释为主画像完成后的
装饰层：`CrossfadingPortraitImage` 在离场层被 `animationend` 或 `1000ms` fallback 清除后上报
presentation sequence，`CharacterPortraitMedia` 为此维护额外状态，`ModalPortraitControls` 再匹配目标
URL 并延迟三个 paint。该链路让输入反馈继承了主画像 `280ms` presentation、动画事件与 fallback 的尾延迟，
也让 crossfade owner 承担了不属于图片生命周期的 controls 调度职责。

本次把 tap preview 重新定义为即时交互反馈，并保持主画像工作优先：

- portrait index 与 variant 点击继续先同步提交 urgent 画像、geometry、URL 与 variant 更新。preview 不与
  这次提交同批挂载，而是复用现有 `afterNextPaint`，只等待 urgent UI 完整绘制一帧，随后通过
  `startTransition` 挂载正确目标；不得等待主画像 presentation、`animationend`、presentation 后额外 paint
  或 crossfade fallback。
- 每次 tap 都必须同步取消上一调度、自动退出 timer 与已挂载 tap preview，再为当前目标建立唯一的
  next-paint 调度。取消句柄同时覆盖两个 rAF；卸载也执行同一清理。快速连续输入只能由最后一个未取消目标
  挂载 preview，迟到的 rAF 或退出事件不得恢复或卸载较新的反馈。
- 删除 presentation-preview 专用信号链：`CrossfadingPortraitImage` 不再向 controls 上报完成回调，
  `CharacterPortraitMedia` 不再维护 presentation sequence，`ModalPortraitControls` 不再接收完成 prop、保存
  pending URL 或监听完成 effect。crossfade 仍独立拥有离场层 `animationend`/fallback、`640px` backing、
  presented/decode LRU 与 settle 后低优先级预热；preview 不改变这些图片职责。
- hover preview、桌面 click、触摸拖动提交与退出、reduced-motion 的既有 next-paint 边界、`1100ms` 自动退出、
  退出动画、稳定态 UI/layout、画像 URL/质量和可访问语义保持不变。本次不修改 CSS、动画视觉或控件结构。

## [S10] 2026-08-17 Amendment Out of Scope

- 不改变 S5–S8 的共享高度时间线、静态 dimmer、media/content opaque backing、画像 owner 隔离、滚动锁、
  有界图片复用/预热、loading takeover 或 presented-pixel oracle。
- 不增加 timer、多个全尺寸图片层、View Transition、并行实现、依赖或任何平台、设备、浏览器特判。
- 不重新签署 Gallery 越层或 WebView 目标设备性能；桌面 Chromium 组件/E2E 只证明应用侧回归边界，不能替代
  原失败 Android 真机或真实 TauriTavern 的 display/PTS 验收。

## Tasks

- [x] T1: 以用户录屏重新建立根因与回归边界 — acceptance: 规格记录可定位的底层瓦片证据，并删除会强制改变正确动效的伪回归 (covers: S2)
- [x] T2: 将移动端 resize 合成职责收敛到 viewport backdrop — acceptance: modal 保持自然高度和原有 preview/switch 动效，静止态 resize 不再由独立 modal transform 图层承担 (covers: S2; depends: T1)
- [x] T3: 验证全屏比例切换与非目标交互 — acceptance: Android 全屏检查无 UI/UX 回归，目标 E2E、相关组件测试及仓库门禁通过 (covers: S2; depends: T2)
- [x] T4: 以两段新增真机录屏定位残余图层分裂 — acceptance: 规格记录 modal 普通瓦片与 switch 底板/数字消失而 thumb 保留的同帧证据 (covers: S2)
- [x] T5: 分离静态遮罩、统一高度插值并稳定 vertical rail — acceptance: modal 保持自然高度与原有动效，动态 backdrop 容器不再被强制成整屏 bitmap，静态 dimmer 不参与 resize damage，vertical rail 的底板、数字和 thumb 共享局部表面 (covers: S2; depends: T4)
- [x] T6: 验证画像切换与既有 modal 交互 — acceptance: 目标移动端 E2E、相关组件测试、浏览器层/视觉检查及仓库门禁通过，无桌面、横向、收起态、触摸与 preview 回归 (covers: S2; depends: T5)
- [x] T7: 恢复 8 月 13 日第二版并建立拒收基线 — acceptance: 规格保留 S1–S3，记录两段原速视频 PTS、历史最小判别项、Pixel 10 trace/profile 与旧 oracle 假阴性 (covers: S4)
- [x] T8: 先建立 presented-pixel 回归门禁 — acceptance: 默认桌面与显式 Android suite 分别拒绝 Gallery tile/空洞、冷暖切图延迟/长帧和快速连续输入，Android 失败产物可复盘 (covers: S5; depends: T7)
- [x] T9: 恢复轻量共享高度时间线 — acceptance: 注册属性只沿 frame/detail wrapper/media 结构边界传播并在动态子树前重置，静态 dimmer、自然高度、collapse/expand、controls/preview 与稳定 UI/layout 不变 (covers: S5; depends: T8)
- [x] T10: 收敛画像与滚动锁热路径 — acceptance: 有界画像复用/预热覆盖录屏往返，thumbnail/preview 不制造重复同步工作，scroll lock 无空转 rAF，资源与交互契约不变 (covers: S5; depends: T8)
- [x] T11: 完成分层验证 — acceptance: 定向测试、Pixel 10 前后 A/B、相关 typecheck/lint、`pnpm check` 与 Cloudflare build 通过；目标真机/WebView 未执行时明确保留对应边界 (covers: S5, S6; depends: T9, T10)
- [x] T12: 独立审查并交付 — acceptance: fresh reviewer 审查规格符合性、正确性/维护性、测试 oracle 与证据边界；修复全部 finding 后回填 Report、commit range 与验证结果并提交最终文档 (covers: S5, S6; depends: T11)
- [x] T13: 建立 loading portrait 可观察回归门禁 — acceptance: delayed route 在当前坏实现上因零高度失败，并分别证明 decoded handoff 实际绘制、无 handoff/失败 fallback 占据可见区域、resolved 接管完成 (covers: S7)
- [x] T14: 收敛 modal 高度继承所有权边界 — acceptance: direct 与 detail-wrapped media 都消费同一 active height，只有无关内容和动态后代停止继承，expanded/collapsed、viewport cap、桌面与 Android 合成修复不变 (covers: S5, S7, S8; depends: T13)
- [x] T15: 完成分层验证与独立审查 — acceptance: 定向单元、typecheck、lint、受影响移动 E2E、`/v53` 真实截图检查和可用 Android 路径通过，fresh reviewer 无 critical finding；不可用环境明确记录 (covers: S7, S8; depends: T14)
- [x] T16: 重写即时 tap preview 回归契约 — acceptance: portrait 与 variant 点击在一次完整绘制边界后、主画像 presentation 完成前显示正确反馈；后续输入立即清除旧反馈，快速输入只有最后目标可出现 (covers: S9)
- [x] T17: 解耦 preview 与主画像 presentation — acceptance: controls 只拥有 latest-wins next-paint 调度，presentation callback/state/prop/effect 被删除；主画像 urgent 更新与 S5–S8 图片、合成、布局职责不变 (covers: S9, S10; depends: T16)
- [x] T18: 完成窄范围验证与独立审查 — acceptance: 相关组件测试、既有 modal portrait/paint E2E、相关 typecheck/lint 与 `git diff --check` 通过，fresh reviewer 无 critical finding；未执行目标设备验证被明确记录 (covers: S9, S10; depends: T17)
