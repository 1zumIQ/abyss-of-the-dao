---
feature: mobile-modal-webview-portrait-resize-performance
status: delivered
updated: 2026-08-14
branch: preview-cf
commits: 246fd0b78a30204f98d1bc9d961cc785920cf51f..06d75d90bc45d63b7fa0fb2945d3b0d6bf65c337
---

# 移动端 WebView 画像缩放性能

## Report

### What built

移动端画像比例切换不再动画一个注册且可继承的高度自定义属性。`--modal-mobile-active-media-height` 现在只表达离散目标；modal frame、media、竖向 preview/track/item 与 portrait rail/button/thumb 分别在所属元素上插值原生几何属性，并继续复用 `--modal-media-motion`。这样保留同一目标公式和视觉节奏，同时避免 Android WebView 在每帧沿整棵 modal 子树重算继承依赖。

portrait thumb 的位置与尺寸使用分离的 motion intent：稳定态画像选择和拖拽松手继续复用历史 `260ms cubic-bezier(0.2, 0.8, 0.26, 1)`，只有 modal 明确处于 collapse/expand resize 时，竖向 `top` 才与 media 时间线同步。静态 sibling dimmer、透明动态 backdrop flow、自然高度、`94dvh` 上限、静止 modal 无 transform layer、rail 内 inset thumb、图片交叉淡入及 reduced-motion 行为均保持原边界；桌面端不参与 height transition，也没有增加 UA、Android 或 Tauri 特判。

### Verification

Chromium mobile `390×844`、6 倍 CPU 降速、同一人物画像 `1→3` 的前后采样中，`RecalcStyleDuration` 从 `0.304057s` 降至 `0.080260s`（约 `-73.6%`），超过 `33ms` 的帧从 `5` 降至 `2`，`TaskDuration` 从 `0.682220s` 降至 `0.395912s`。最终 modal/media/preview 几何仍为约 `793.359/583.359/368`；collapse 中 media、rail、digit、thumb size 和 thumb relative top 的逐帧归一化进度保持同步。桌面 `1200×800→1200×600` 的首个新视口帧即保持 modal bottom 在 viewport 内，减少动态模式下所有相关几何 transition 均立即完成。

目标 Playwright `e2e/modal-portrait-switch.spec.ts` 在 `chromium-mobile` 下 `5/5` PASS；相关 modal 组件 Vitest `5` 文件、`129/129` PASS；Wiki typecheck、lint 与 `pnpm check:root` PASS。最终实现提交的 pre-commit affected gate 为 `42/42` tasks PASS，其中 Wiki `1545` tests PASS、`34` skipped，module boundaries 对 `3356` 个 production sources PASS。独立 reviewer 对 `246fd0b78..06d75d90b` 的需求/历史规格、正确性/维护性和测试充分性均判定 PASS，无 finding。

当前环境没有真实 TauriTavern / Android WebView 114 的 GPU 与驱动组合，部署后的真宿主复测仍是必要的最终现场确认。此次未运行 `pnpm build:cloudflare`、`pnpm build:vercel`，也未部署或推送；变更局限于 Wiki modal 样式、一个由既有状态派生的 class 与目标 E2E，完整类型、lint、单元和边界门禁已覆盖本地交付风险。

### Journey

- 对照采样先排除了全屏大图 `transform: scale()`：它只产生一次布局；卡顿只随画像比例高度切换持续出现。
- 根因收敛到注册且可继承的高度属性逐帧插值；删除注册动画并让各 owner 插值原生几何后，样式重算耗时下降约 `73.6%`。
- 首轮独立审查发现竖向 preview 会提前跳变且桌面误继承 height transition，随后补齐 preview 原生几何过渡并把 frame height 严格限制在移动断点。
- 后续审查依次发现 rail/digit 尺寸跳变、reduced-motion specificity 与 thumb 260ms 反馈被 media token 覆盖；最终以同步尺寸过渡、同特异性关闭和 resize-only position token 分离修复。
- 桌面 Chromium 能证明几何、合成边界和近似性能，但不能替代问题宿主的 GPU/tile damage 路径；真实 TauriTavern 复测保留为部署后检查。

## [S1] Problem

人物 modal 在 Android 移动端 WebView（已知宿主为 TauriTavern）切换不同比例画像时，图片与外框的缩放过渡明显变慢并伴随卡顿。相同移动视口的本地 Chromium 对比表明，全屏大图的 `transform` 缩放只产生一次布局；画像比例切换则持续触发样式重算与布局。在 6 倍 CPU 降速的同场景采样中，画像切换 1 秒内出现 5 个超过 33ms 的长帧，样式重算约占 304ms。

回归来自移动端高度稳定方案使用的可继承注册自定义属性：该属性每帧插值并被 modal、media、竖向 preview 与 rail 共同消费，Android WebView 会沿动态 modal 子树反复解析依赖。几何与合成稳定方案本身仍然正确，修复不能撤销独立静态 dimmer、自然高度、竖向 rail 同表面绘制或现有视口上限，否则会重新引入底层页面穿透、首屏空白或控件错位。

## [S2] Design

- `--modal-mobile-active-media-height` 只表达当前移动端目标 media 高度，不再作为可继承的逐帧动画时间线；删除其注册属性动画，避免 WebView 在每个动画帧递归重算 modal 子树。
- modal frame 与 media 改由浏览器原生 `height`/`max-height` transition 插值，并继续共享唯一的 `--modal-media-motion` 时长和缓动 token。frame、media 的目标值仍由同一组画像比例、移动宽度、摘要窗口和 `94dvh` 上限公式产生；切换期间必须保持同方向、同节奏，最终高度不得改变。
- 竖向 preview、track、item 以及 rail、digit、thumb size 在各自所属元素上插值原生几何属性。稳定态 thumb position 保留原 `260ms` 交互反馈；只有 collapse/expand resize 期间，竖向 `top` 才跟随 media 时间线，避免位置或尺寸提前跳到终态。
- 画像原图/缩略图交叉淡入、竖向 preview、variant stack、rail thumb、展开/收起与 reduced-motion 行为保持现状。全屏大图 `transform` 缩放不是本次画像比例回归的根因，不修改其交互或视觉。
- 保留 `ModalBackdrop` 的静态 sibling dimmer、透明动态 flow、静止 modal 无 transform layer，以及竖向 rail 的 inset thumb。原生高度插值只能在该稳定合成边界内重排，不能重新把动态 modal 提升为整屏 bitmap，也不能固定 modal 外框或摘要轨道。
- 性能验证使用相同人物、视口、目标画像和 CPU 降速条件做前后对比：样式重算耗时应至少下降一半，长帧数量不得恶化。功能验证以既有移动端 E2E 的逐帧几何、竖向控件、触摸拖动、收起态和 tap preview 结果为准，并补充浏览器视觉检查确认静态 dimmer 与自然高度未回归。

## [S3] Out of Scope

- 不增加 TauriTavern、Android、浏览器品牌或 User-Agent 运行时特判。
- 不改变图片 URL、加载、预取、解码 handoff、交叉淡入时序或画像选择状态。
- 不重新设计 modal、画像 preview、全屏预览、手势或导航。
- 不声称桌面 Chromium 可以完全证明 Android WebView 114 的 GPU/驱动表现；真实宿主仍需部署后复测。

## Tasks

- [x] T1: 建立画像比例切换与全屏 transform 缩放的对照性能基线 — acceptance: 相同降速条件下记录帧节奏、样式重算和布局数据，并确认画像高度动画是主要回归路径 (covers: S2)
- [x] T2: 将移动画像高度插值改回共享 token 的原生高度 transition — acceptance: 注册继承动画被移除，frame/media 在自然布局内同步到达原有目标高度，静态 dimmer 与竖向 rail 合成边界不变 (covers: S2; depends: T1)
- [x] T3: 验证 WebView 近似性能与历史 modal 回归边界 — acceptance: 同场景样式重算耗时至少下降一半，目标 E2E、相关组件测试、Wiki typecheck/lint 及移动视觉检查通过 (covers: S2; depends: T2)
