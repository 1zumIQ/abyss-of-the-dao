---
feature: mobile-modal-webview-portrait-resize-performance
status: in-progress
updated: 2026-08-14
branch: preview-cf
commits: pending
---

# 移动端 WebView 画像缩放性能

## Report

## [S1] Problem

人物 modal 在 Android 移动端 WebView（已知宿主为 TauriTavern）切换不同比例画像时，图片与外框的缩放过渡明显变慢并伴随卡顿。相同移动视口的本地 Chromium 对比表明，全屏大图的 `transform` 缩放只产生一次布局；画像比例切换则持续触发样式重算与布局。在 6 倍 CPU 降速的同场景采样中，画像切换 1 秒内出现 5 个超过 33ms 的长帧，样式重算约占 304ms。

回归来自移动端高度稳定方案使用的可继承注册自定义属性：该属性每帧插值并被 modal、media、竖向 preview 与 rail 共同消费，Android WebView 会沿动态 modal 子树反复解析依赖。几何与合成稳定方案本身仍然正确，修复不能撤销独立静态 dimmer、自然高度、竖向 rail 同表面绘制或现有视口上限，否则会重新引入底层页面穿透、首屏空白或控件错位。

## [S2] Design

- `--modal-mobile-active-media-height` 只表达当前移动端目标 media 高度，不再作为可继承的逐帧动画时间线；删除其注册属性动画，避免 WebView 在每个动画帧递归重算 modal 子树。
- modal frame 与 media 改由浏览器原生 `height`/`max-height` transition 插值，并继续共享唯一的 `--modal-media-motion` 时长和缓动 token。frame、media 的目标值仍由同一组画像比例、移动宽度、摘要窗口和 `94dvh` 上限公式产生；切换期间必须保持同方向、同节奏，最终高度不得改变。
- 画像原图/缩略图交叉淡入、竖向 preview、variant stack、rail thumb、展开/收起与 reduced-motion 行为保持现状。全屏大图 `transform` 缩放不是本次画像比例回归的根因，不修改其交互或视觉。
- 保留 `ModalBackdrop` 的静态 sibling dimmer、透明动态 flow、静止 modal 无 transform layer，以及竖向 rail 的 inset thumb。原生高度插值只能在该稳定合成边界内重排，不能重新把动态 modal 提升为整屏 bitmap，也不能固定 modal 外框或摘要轨道。
- 性能验证使用相同人物、视口、目标画像和 CPU 降速条件做前后对比：样式重算耗时应至少下降一半，长帧数量不得恶化。功能验证以既有移动端 E2E 的逐帧几何、竖向控件、触摸拖动、收起态和 tap preview 结果为准，并补充浏览器视觉检查确认静态 dimmer 与自然高度未回归。

## [S3] Out of Scope

- 不增加 TauriTavern、Android、浏览器品牌或 User-Agent 运行时特判。
- 不改变图片 URL、加载、预取、解码 handoff、交叉淡入时序或画像选择状态。
- 不重新设计 modal、画像 preview、全屏预览、手势或导航。
- 不声称桌面 Chromium 可以完全证明 Android WebView 114 的 GPU/驱动表现；真实宿主仍需部署后复测。

## Tasks

- [ ] T1: 建立画像比例切换与全屏 transform 缩放的对照性能基线 — acceptance: 相同降速条件下记录帧节奏、样式重算和布局数据，并确认画像高度动画是主要回归路径 (covers: S2)
- [ ] T2: 将移动画像高度插值改回共享 token 的原生高度 transition — acceptance: 注册继承动画被移除，frame/media 在自然布局内同步到达原有目标高度，静态 dimmer 与竖向 rail 合成边界不变 (covers: S2; depends: T1)
- [ ] T3: 验证 WebView 近似性能与历史 modal 回归边界 — acceptance: 同场景样式重算耗时至少下降一半，目标 E2E、相关组件测试、Wiki typecheck/lint 及移动视觉检查通过 (covers: S2; depends: T2)
