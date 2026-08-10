---
feature: modal-portrait-tap-preview
status: in-progress
updated: 2026-08-10
branch: dev-cf
commits: # filled at delivery
---

# Modal Portrait Tap Preview

## Report

## [S1] Problem

人物 modal 的立绘预览带目前只由桌面悬停（fine pointer）和移动端触摸拖动触发；移动端直接点击序号或 variant switch 切换立绘时，只有主图切换、没有任何视觉确认，用户无法在点击瞬间看到目标立绘的缩略图预览及其切换动画。

同时在真机验证中确认：水平预览已在媒体区底部水平居中、垂直预览已在右缘垂直居中，无需改变预览几何。

## [S2] Design

### S2.1 点击预览

- `ModalPortraitControls` 增加 `TAP_PREVIEW_DURATION_MS = 1100` 常量。移动端（`isMobileViewport` 为真）点击序号（目标序号 ≠ 当前序号）或 variant switch 时，立即显示目标预览并播放现有切换动画，约 1100ms 后自动消失。
- 点击已激活的序号不触发预览（无切换可预览）；variant switch 的点击总是真实切换，总是触发预览。
- 桌面端点击不触发短暂预览：悬停预览已覆盖该交互，行为不变。
- 悬停/拖动预览优先于点击预览：任何悬停或拖动更新预览目标时，取消待定的自动消失计时器；`pointerleave` 清空预览的行为不变。
- 拖动提交（松手）不触发点击预览——拖动期间预览已显示，提交后按原逻辑清空。

### S2.2 状态归属与变体提交

- 预览目标状态继续由 `ModalPortraitControls` 持有，但移除 `CharacterDetailContent` 中按 `effectivePortraitVariant` 重挂载 `ModalPortraitControls` 的 `key`，使点击 variant 提交后短暂预览仍可显示（提交本身通过 `onVariantChange` 完成，主图、分享、路由契约不变）。
- 原 `key` 的清理职责由渲染期派生替代：index 目标只在设置它的 variant 下有意义，`activeVariant` 变化后（如路由导航）在渲染时被丢弃；variant 目标合法地描述「下一个」variant（悬停）或刚提交的 variant（点击确认），始终渲染。不在 effect 中同步状态。
- 组件卸载时清理待定计时器。

### S2.3 组件契约

- `PortraitIndexToggle` 与 `PortraitVariantToggle` 各新增可选回调 `onTapIndexChange?: (index: number) => void` / `onTapVariantChange?: (variant: PortraitVariant) => void`，仅在按钮 `click` 时与既有 `onChange` 一起触发；拖动提交路径仍只走 `onChange`。未传回调时行为不变，其他调用方（如 standalone 人物页）不受影响。

### S2.4 验证边界

- 组件测试覆盖：移动端点击序号显示预览且目标项高亮、约 1100ms 后自动消失；点击已激活序号不显示；移动端点击 variant 显示叠卡预览且提交后保留至计时器到期；桌面端点击不显示；点击后悬停接管并取消计时器；`activeVariant` 变化且与预览目标不符时立即清空。
- 复用既有 hover/拖动/主图切换测试证明未回归；不对 CSS 数值或内部调用顺序做断言。

## [S3] Out of Scope

- 不修改预览几何、动画或 CSS：水平预览保持底部水平居中、垂直预览保持右缘垂直居中（现状已验证满足）。
- 不改变桌面悬停、触摸拖动、键盘、主图切换、分享、路由、收藏等既有行为与契约。
- 不新增预览时长设置项或其他配置面。

## Tasks

- [ ] T1: 在 `PortraitIndexToggle` / `PortraitVariantToggle` 增加点击回调并在 `click` 中触发 — acceptance: 点击序号/switch 同时触发 `onChange` 与新回调；拖动提交只触发 `onChange`；未传新回调时行为不变 (covers: S2.3)
- [ ] T2: 在 `ModalPortraitControls` 实现点击短暂预览（计时器、悬停/拖动接管、卸载清理），并移除 `CharacterDetailContent` 的变体重挂载 key、以 `activeVariant` 不一致清理 effect 替代 — acceptance: 移动端点击序号/variant 显示目标预览约 1100ms 后自动消失；点击已激活序号不显示；桌面点击不显示；变体提交后预览保留至计时器到期；路由式 variant 变化立即清空预览；拖动/悬停行为不变 (covers: S2.1, S2.2; depends: T1)
- [ ] T3: 组件测试 + 定向验证（浏览器移动端点击、真机几何复核）— acceptance: 新增测试覆盖 S2.4 列出的可观察行为并全部通过；Wiki typecheck/lint 通过；390×844 浏览器中点击序号/switch 出现预览、约 1.1s 后消失，水平/垂直预览保持主轴向居中 (covers: S2.4; depends: T2)
