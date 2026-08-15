---
feature: mobile-modal-portrait-height-stability
status: delivered
updated: 2026-08-15
branch: dev-cf
commits: f7601cc7c638903e4b3da47436136c64358fb6a2..6ed93f5b2a0cd5596d91a63d5d490c3a8e837349
base: f7601cc7c638903e4b3da47436136c64358fb6a2
---

# 移动端画像切换弹窗合成稳定性

> 2026-08-15 amendments：本 Report 与 S1–S3 保留历次修复证据；S4–S6
> 取代其中“静态全屏 sibling surface 足以隔离闪烁”和“多个原生几何 transition
> 可以低成本同步”的实现结论。S7–S9 修复首次 intercepted route modal 提交时的
> background slot 生命周期与补丁安装完整性，并补齐三类用户录屏各自独立的行为门禁。
> UI、布局与交互边界不变。

## Report

**What was built** — 移动端 route modal 回到一个普通 fixed stacking context：backdrop
自身同时绘制 dimmer 并承载 modal，删除独立的全屏半透明 sibling surface、恒等
transform、`will-change` 和整屏 paint containment。modal 只保留局部 isolation，因此
optimistic content handoff、画像 resize 与底层 Gallery 不再跨两张强制提升的 viewport
surface 交接。

画像交叉淡化抽成 `CrossfadingPortraitImage`。当前 keyed `ProgressiveImage` 在画像切换时
原位复用为离场层，只动画局部 wrapper opacity 并在原 `320ms` 节奏结束后卸载；不再为
离场动画重新创建、解码和上传一张原尺寸图片。incoming 的 thumbnail、handoff、URL、
加载优先级与错误 fallback 契约保持不变。

普通画像比例切换只由 modal frame 持有 native height timeline；media 从 frame 的实时
content box 推导高度，collapse/expand 才在明确的 `is-media-resizing` 生命周期内开启第二条
media track。vertical controls 与 preview 改为消费 media size container 的 `cqh`，移除
父级每帧 resize 时的 ResizeObserver read/write loop 和没有独立视觉价值的几何 transition。
画像选择仍是 urgent update，装饰性 tap preview 延后两个 paint opportunity 并以 transition
优先级提交；画像无关的详情区采用稳定 memo 边界。最终 frame、media、summary、controls、
preview、桌面布局和交互视觉保持原样。此外，vinext navigation planner 在 canonical
intercepted commit 时复用 preserved layout 下非 proof active slot 的 previous element，首次
modal 提交不再把已揭示 Gallery 替换为 pending Flight element。补丁由原始 beta.5 重新生成，
并携带版本化 capability manifest；Wiki Cloudflare dev/check/typecheck/build 在框架执行前验证
安装态能力。当前 amendment 没有修改应用 UI、布局、静态 JSON 或画像交互契约。

**Verification** — 三段输入录屏已经逐帧量化：Android 真机存在 modal/Gallery tile
回滚；桌面 Chrome mobile emulation 的 Gallery 进入约 `133.334ms` 统一灰面；TauriTavern
WebView 四次切图的新主图延迟为 `181.167–342.322ms`、完全稳定为
`576.611–787.856ms`，并各有 `115.011–131.089ms` 活跃动画停帧。这些证据形成 S4
基线，而不是把视频内容当作实现指令。

新增录屏进一步把首次打开回归量化为 0-based `f176–f185` 共 10 个连续灰面帧：最后可见
Gallery 的 `f175` PTS 为 `3.316667s`，首个灰面 `f176` 为 `3.333333s`，`f186`
在 `3.500000s` 与最终详情同帧恢复，可见灰面持续 `166.667ms`。Network 中静态资源与恢复
时点相关，但 Gallery 与 Changelog 使用相同 JSON；真正差异是 canonical interception transport，
因此静态 JSON 保持不变，只作为确定性的 pending 时序放大器。

compositor screencast 动态像素回归 2/2 PASS：首条从 target `_rsc` 释放前连续覆盖 links/
character JSON pending 与 final handoff，modal 外 Gallery 不得语义隐藏或回退为异常灰面；
第二条在画像切换期间拒绝 dialog 内重新出现 Gallery tile。移动画像 E2E 6/6 PASS，覆盖 6×
CPU 响应、图片源/解码、viewport containment、桌面高度收缩、折叠后的 vertical touch drag、
reduced motion，以及 index/variant 的真实 touch；合计定向 E2E 8/8 PASS，有头动态像素 2/2
PASS，Changelog 非 canonical-interception 对照 2/2 PASS。补丁 manifest 单测 4/4 PASS；
陈旧未补丁安装态按预期在启动前失败并给出根目录 `pnpm install` 提示。最终 Wiki Vitest 为
230 files、1548 tests PASS；`pnpm check` 为 43/43 tasks PASS，pre-commit affected gate 为
42/42 tasks PASS，3358 个 production sources 的 module boundaries 通过；
`pnpm build:cloudflare` 为 5/5 tasks PASS，frozen install 与原始 beta.5 patch dry-run 均通过。

6× CPU、端点预热后的四次正式采样中，first visible frame 中位数由 `88.45ms` 降到
`56.65ms`，改善约 `35.95%`；最大 rAF 间隔中位数由约 `68ms` 降到 `42.35ms`；原来
每次 `65–77ms` 的 long task 降为 0。agent-browser 在 `390×844`、真实 `pnpm dev:wiki`
入口下检查 modal 首开、第二张画像和关闭后的 Gallery 恢复，页面 error 为 0，console 只有
开发环境连接信息；连同上一轮初始画像、vertical preview 与折叠详情检查，稳定布局与改动前
基线一致。

上一轮独立 reviewer 对 `a63f5aa173..90ce58078e` 完成画像合成与性能审查；本轮全新 reviewer
对 `54e4156ee4..9972dcaed2` 分别完成 S7–S9 spec compliance、correctness 与 codebase
consistency 审查。两轮均 PASS，Critical、Major、Minor finding 均为 0。当前没有连接 Android
设备，真实 Android Chrome/Edge 与 TauriTavern WebView 的目标 GPU/驱动组合没有由桌面
Chromium 代签，仍需在部署后按同一场景现场复测。

**Journey log** —
- 历史“静态全屏 dimmer sibling + 多条 native geometry transition”在终态几何测试中可以
  通过，却在用户录屏里分别表现为旧 Gallery tile 越层、约 133/167ms 灰面和 WebView 长停帧；
  因此本轮先用相关录屏重新定义呈现帧与响应预算，再修改实现。
- 静态 JSON 只放大 pending 窗口：Gallery 与 Changelog 消费相同资源，只有前者走 canonical
  interception。首开灰面来自非 proof active slot 被 pending Flight element 替换，并叠加了
  lock hash 正确但 virtual-store 实例未应用 patch 的安装漂移；修复因此落在 planner 与安装契约。
- vertical geometry 改为从 live media container 声明式推导后，ResizeObserver 只保留横向
  overflow 所需路径；tap preview 的 pending frame/timer 在 hover、drag、重复点击与卸载时
  都有取消语义，避免性能优化引入旧预览覆盖新交互的竞态。
- 回归保护从内部 class、`data-*` 与 CSS 算术转为用户可见像素序列、可访问语义、图片 decode、
  rAF 和 long task；首开测试还修复了 gate 时机、录制起点与 CSS/device 像素混用，并用
  capability manifest 独立拒绝“测试环境实际未安装补丁”的漂移。
- 自动化证明桌面 Chromium 的像素连续性、布局与可重复主线程预算；部署后的真实设备录屏仍是
  最终硬件合成结论，现场复测边界被保留而没有包装成已验证。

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

## [S4] 2026-08-15 Regression

现有实现同时回归了合成正确性与 WebView 交互响应：

- Android 真机录屏第 65 帧（PTS `1.109811s`）中，modal 其余区域仍在，但右下方出现带人物卡片和固定底部导航的 Gallery 硬边矩形瓦片；相邻第 64、66 帧恢复正常。相同录屏第 60、68–69 帧也存在 modal 内容退场或底层瓦片回滚。这是跨 surface 的旧 tile 被错误合成到 modal 上方，不是透明背景或真实布局位移。
- 桌面 Chrome 移动模拟录屏第 298–305 帧（PTS `6.033333–6.150000s`）中，optimistic modal 骨架持续存在，但原本可见的 dimmed Gallery 连续约 `133.334ms` 变成统一灰色；第 306 帧 Gallery 与详情内容同帧恢复。这是独立全屏 dimmer surface 与底层 Gallery surface 在路由内容交接时发生的重栅格/合成空窗。
- Android TauriTavern WebView 录屏存在四次可定位的画像切换停顿。以“控件首次反馈 → 主图中目标特征可辨 → 旧图残影消失且后续至少 3 个解码帧稳定”为口径，四次分别为 `f97 3.027922s → f112 3.336689s → f120 3.799389s`、`f162 4.490489s → f171 4.754478s → f176 5.166444s`、`f213 5.775033s → f223 5.956200s → f230 6.351644s`、`f245 6.782822s → f260 7.125144s → f266 7.570678s`；首个新图延迟 `181.167–342.322ms`，完全稳定耗时 `576.611–787.856ms`，最长单次相邻解码帧间隔 `115.011–131.089ms`。其中既有两张画像的横向 index/stack preview，也有 variant 切换，说明卡顿不只属于五张以上画像的 vertical preview observer；共享热路径是同步 frame/media 几何、重建离场大图和挂载预览绘制层。

回归链与代码相符：当前移动 backdrop 人工提升一个 `100dvh` 半透明 sibling；modal resize 则把同一高度目标扇出给 frame、media、vertical preview/track/item、rail/button/thumb 多条原生 transition。画像切换还会卸载已经解码并正在显示的 ProgressiveImage，再为离场动画新建一个原尺寸 `<img>`。这降低了继承样式重算，却增加了布局时间线、GPU 纹理/绘制层和跨 surface 交接；前两类视频说明合成边界仍不可靠，第三类视频说明 WebView 主线程与栅格成本仍不可接受。

本地 Chromium mobile `390×844`、6 倍 CPU、预热后的“李铭”画像 `1↔3` 六次基线中，选择语义在 `0.7–7.0ms` 内更新，但首个可见高度帧要 `81.7–91.9ms`；每次均出现约 `65–77ms` long task，最大 rAF 间隔中位数约 `68ms`。因此测试不能再只检查终态几何或 class：终态正确并不代表用户看到的帧序列正确，也不代表点击后及时出帧。

## [S5] 2026-08-15 Design

- backdrop 回归单一、常规的 fixed stacking context：backdrop 自己绘制 dimmer 并承载 modal，不再插入或强制提升独立的全屏半透明 sibling，也不使用恒等 transform、`will-change` 或整屏 paint containment。modal 保持不透明 canvas 与局部 stacking isolation；路由 optimistic/reveal 只动画 modal wrapper，不改变 dimmer 的绘制所有权。
- 已解码的当前画像由一个可复用的 crossfade layer 组件持有。画像变化时，同一个 keyed ProgressiveImage DOM/解码资源转为离场层，只在淡出结束后卸载；不得为了淡出重新创建原尺寸图片。incoming thumbnail/original 与 outgoing layer 共享一个局部 media stacking context，离场只动画 wrapper opacity，不改变图片 URL、加载优先级、handoff 或既有 `320ms` 视觉节奏。
- 展开态画像比例变化只保留一个 native layout timeline：frame 是高度 transition owner，media 高度从 frame 当前实际 content box 推导，而不是对同一离散目标再运行第二条 height/max-height transition。collapse/expand 因 frame 与 media 目标并非同一差值，可保留显式 resize intent，但只在 `is-media-resizing` 生命周期内启用同步的 media transition；静止展开态和普通画像切换不得继承该额外时间线。
- preview 与 portrait rail 的最终尺寸、位置、遮罩、滤镜、阴影和时长保持不变；依赖 media 高度的可用区优先从实际 containing block 推导，移除重复的 `max-height` 和无变化的几何 transition。vertical strip 仍可为横向溢出/视口变化做一次测量，但不得因父 media 的每一帧 resize 执行交错 DOM read/write；true control feedback（thumb position、hover/tap scale/opacity）继续动画。
- 不以固定 modal 高度、删除交叉淡入、隐藏 Gallery、改成不透明整屏占位、降低图片质量、取消 preview 或平台/UA 特判换取性能。最终 frame/media/summary、portrait controls 和 preview 的稳定几何必须与修改前一致，桌面与 lore modal 不参与移动画像高度重构。
- 视觉回归使用动态基线而非设计值或 DOM 内部：路由打开时通过 CDP screencast 观察 modal 外区域，稳定 dimmed Gallery 一旦出现就不得回退成统一灰面；画像切换时以同坐标 Gallery 截图识别大块旧页面 tile，不写死颜色、class、z-index 或 layer 数。交互/性能回归只通过 dialog、group、button、`aria-pressed`、目标图片可见与 rAF/long-task 结果验收。
- 本地 6 倍 CPU 的同场景正式采样以多次切换中位数抵抗噪声：首个可见 frame 需比本次约 `87.5ms` 基线至少改善 `15%` 且不超过 `75ms`，最大 rAF 间隔与 long task 不得恶化。桌面 Chromium 只能证明可重复的视觉/主线程边界；Android Chrome 与 TauriTavern WebView 的最终现场结论必须明确标为部署后复测，不能由模拟器代签。

## [S6] 2026-08-15 Out of Scope

- 不更改 Gallery intercepted-route 保持挂载的架构，不通过 canonical navigation 或背景卸载规避 tile 问题。
- 不更改画像资源、R2/Image provider、prefetch/handoff 公共契约、portrait URL/fragment、选择状态或自动消失窗口。
- 不重做 modal 视觉、内容滚动、展开/收起手势、图片全屏预览、桌面布局或 lore modal。
- 不在单元测试中断言 BEM class、内部 `data-*`、DOM 节点身份、CSS 声明/设计值或模拟合成器；真实 GPU 缺陷由可观察像素序列和现场录屏验收。

## [S7] 2026-08-15 Intercepted Slot Persistence Regression

修复交付后的新录屏仍能在 `pnpm dev:wiki` 下看到首次 route modal 打开时的 Gallery 清空。
以解码帧为准，0-based `f175`（PTS `3.316667s`）仍是 Gallery 可见与 modal 骨架并存；
`f176`（`3.333333s`）是人物卡片层首次变成平坦灰面的帧，`f176–f185` 连续清空；
`f186`（`3.500000s`）中 Gallery 与最终人物详情同帧恢复。可见灰面持续 `166.667ms`，
失败包络为 `183.333ms`。标题、顶部控件与移动底部导航一直存在，因此不是整页卸载或录屏停帧。
录屏左右侧条与底部可见区的灰度标准差由可见态约 `43.6–49.0` 降到约 `2.6–6.3`，恢复帧
回到原量级；这些是录屏像素证据，不作为 CSS 设计值。

Network 面板显示人物静态 JSON 与灰面边界相关，但它只放大了时序，并不拥有 Gallery 状态。
Gallery 与 Changelog 都消费相同的版本化 character/links JSON；区别是 Gallery 点击 canonical
`/v53/characters/...` 并由 `(.)` interception proof 保持源页面，Changelog 先导航隐藏的
`/modal/v53/characters/...` 再投影地址栏，不走同一 canonical interception commit。vinext 在
canonical intercepted payload 提交时会为 preserved layout 下的非 proof active slot 放入新的
pending Flight element；若不复用旧 slot，React 会隐藏已经揭示的 Gallery Suspense DOM 并短暂
显示 fallback，静态 asset 完成后才随详情一起恢复。

仓库已经声明过对应的 vinext active-slot persistence patch，但本次运行时的三个 peer variant
均没有该逻辑，`apps/wiki/node_modules/vinext` 也没有补丁能力标记；lockfile 中的 patch hash 与
patch 文件 hash 却一致。对原始 `vinext@1.0.0-beta.5` 执行 dry-run 时，旧 patch 在
`dist/shims/navigation.js` 的 interception-context hunk 失败，而 `pnpm install --force` 因
lockfile 未变化没有重建这个陈旧 virtual-store 实例。问题因此同时包含路由 slot 生命周期缺陷
和“声明已补丁、实际未应用却仍可启动”的依赖完整性缺口。

旧 `route modal paint` 测试也存在三处假阴性：网络 gate 在 Gallery 加载后才注册，Link 可能已
预取 RSC；录制只从最终 asset release 开始，遗漏 `_rsc → JSON pending` 交接；`boundingBox()`
的 CSS 像素直接与 2× CDP screencast 设备像素混用，实际分析了错误区域。旧测试在本次坏运行时
仍为 PASS，因此不能再单独承担硬件合成回归结论。

## [S8] 2026-08-15 Intercepted Slot Persistence Design

- 修复必须位于 vinext navigation planner 的 intercepted commit 边界：对非 history restore 的
  canonical interception，preserved layout 下已有内容的 active slots 复用 previous element；
  interception proof slot 继续提交新 modal。不得通过 Gallery 自己复制状态、隐藏背景、改成
  canonical hard navigation 或延长 skeleton 掩盖框架生命周期错误。
- 以 `pnpm patch --ignore-existing` 从精确的原始 `vinext@1.0.0-beta.5` 重新生成完整 patch，
  保留既有 static RSC cache headers、runtime interception context 与 mounted-slot prefetch
  compatibility。patch 内新增 Envelope v2 capability manifest，明确 package version 和四项
  必需能力；reader 从 `unknown` 经 Zod 解码，未知未来版本、缺失 manifest 或能力不全均失败关闭。
- Wiki Cloudflare dev、vinext check、typecheck 与 Cloudflare build 必须在框架执行前验证已安装
  manifest，并给出同步 lockfile 后从仓库根运行 `pnpm install` 的可执行提示。Vercel build 不消费
  vinext runtime，不额外扩大该 provider 的启动边界。
- 首开视觉测试在首次 Gallery 请求前注册 gate，分别控制 intercepted `_rsc`、links JSON 与
  character JSON；从 `_rsc` release 前连续录制到 asset pending 稳定，再录制 final handoff。
  modal 外与 dialog 内的 CSS bounds 必须按实际 viewport 映射到 screencast 设备像素；使用真实
  link、可访问语义、未过滤 Gallery 与动态参考帧，不断言 BEM、私有 route phase、固定颜色或
  录屏坐标。
- 三类回归拥有互不替代的门禁：manifest/首开 screencast 拒绝 Gallery slot 清空；画像切换
  screencast 拒绝 dialog 内出现 Gallery tile；6× CPU 画像切换拒绝首帧延迟、长帧与 long task
  回归。有头桌面 Chromium 验证最终画面，无头测试验证 CI 行为；两者都不冒充 Android/Tauri
  WebView 的目标 GPU，真实设备仍需部署后按同一场景复测。

## [S9] 2026-08-15 Intercepted Slot Persistence Out of Scope

- 不移除或合并 immutable JSON asset，不改变 asset codec、Envelope、revision、缓存键、URL、
  prefetch 或错误/重试契约；JSON 是可见时序边界，不是本次状态修复点。
- 不改造 coordinator、route-local loading dialog、Gallery/Changelog 虚拟化、modal history、
  focus/scroll lock、lore modal、画像视觉或布局；这些现有 owner 不是新录屏差异的根因。
- 不在应用源码或测试中读取 vinext 私有 slot 结构、函数名或源码文本；唯一显式框架集成契约是
  patch 自带的版本化 capability manifest，最终行为仍由可观察路由与像素序列证明。

## Tasks

- [x] T1: 以用户录屏重新建立根因与回归边界 — acceptance: 规格记录可定位的底层瓦片证据，并删除会强制改变正确动效的伪回归 (covers: S2)
- [x] T2: 将移动端 resize 合成职责收敛到 viewport backdrop — acceptance: modal 保持自然高度和原有 preview/switch 动效，静止态 resize 不再由独立 modal transform 图层承担 (covers: S2; depends: T1)
- [x] T3: 验证全屏比例切换与非目标交互 — acceptance: Android 全屏检查无 UI/UX 回归，目标 E2E、相关组件测试及仓库门禁通过 (covers: S2; depends: T2)
- [x] T4: 以两段新增真机录屏定位残余图层分裂 — acceptance: 规格记录 modal 普通瓦片与 switch 底板/数字消失而 thumb 保留的同帧证据 (covers: S2)
- [x] T5: 分离静态遮罩、统一高度插值并稳定 vertical rail — acceptance: modal 保持自然高度与原有动效，动态 backdrop 容器不再被强制成整屏 bitmap，静态 dimmer 不参与 resize damage，vertical rail 的底板、数字和 thumb 共享局部表面 (covers: S2; depends: T4)
- [x] T6: 验证画像切换与既有 modal 交互 — acceptance: 目标移动端 E2E、相关组件测试、浏览器层/视觉检查及仓库门禁通过，无桌面、横向、收起态、触摸与 preview 回归 (covers: S2; depends: T5)
- [x] T7: 以三段回归录屏和当前实现建立新基线 — acceptance: 规格记录 Gallery 越层、约 133ms 灰面、四次 WebView 切图停顿及可重复的 6 倍 CPU 响应基线 (covers: S4)
- [x] T8: 以动态像素与语义响应重写回归保护 — acceptance: screencast 能拒绝 Gallery tile/灰面回退，画像测试通过可访问语义和首帧响应预算验收，不再用内部 class/几何算术替代合成与性能结果 (covers: S5; depends: T7)
- [x] T9: 收敛 backdrop、crossfade 与画像高度职责 — acceptance: 无强制全屏 sibling surface；离场图复用已解码层；普通画像切换只有 frame layout timeline，最终 UI/layout 与资源契约不变 (covers: S5; depends: T8)
- [x] T10: 验证视觉、响应与非目标交互 — acceptance: 定向单元/E2E、6 倍 CPU 对比、移动/桌面浏览器视觉、typecheck/lint 与仓库门禁通过，并如实记录真机未覆盖边界 (covers: S5, S6; depends: T9)
- [x] T11: 独立审查并交付 amendment — acceptance: reviewer 分别确认规格符合性、正确性/维护性与验证充分性，无未解决 finding；Report 回填证据并提交最终文档 (covers: S5, S6; depends: T10)
- [x] T12: 以新录屏、安装态取证和连续资源交接建立回归边界 — acceptance: 规格记录 `f175–f186`、canonical interception 生命周期、旧像素测试三处假阴性，陈旧安装态由 capability verifier 稳定拒绝 (covers: S7)
- [x] T13: 恢复 intercepted active slot persistence 并关闭补丁漂移 — acceptance: 基于原始 beta.5 重新生成 patch，installed manifest 经版本化 decoder 验证，Cloudflare dev/check/typecheck/build 在缺失能力时启动前失败 (covers: S8; depends: T12)
- [x] T14: 验证三类独立回归与非目标入口 — acceptance: 首开 Gallery 连续性、dialog 内 Gallery tile 防护、6× CPU 画像响应分别通过；相关单元、路由、视觉、typecheck/lint 与仓库门禁通过并如实记录真机边界 (covers: S8, S9; depends: T13)
- [x] T15: 独立审查并交付静态资源 amendment — acceptance: 新 reviewer 分别确认规格符合性、正确性/维护性与三类测试充分性，无未解决 finding；Report、commit range 与验证证据完成回填 (covers: S8, S9; depends: T14)
