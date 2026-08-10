---
feature: modal-portrait-tap-preview
status: delivered
updated: 2026-08-10
branch: dev-cf
commits: a4e5a052c..f149090f4
---

# Modal Portrait Tap Preview

## Report

**What was built** — 移动端点击序号或 variant switch 切换立绘时，立即显示目标预览并播放既有切换动画，约 1.1s 后自动消失；点击已激活序号不显示，桌面点击不显示（悬停预览已覆盖），拖动提交不触发。悬停/拖动预览接管时取消待定的自动消失计时器；组件卸载时清理计时器。水平/垂直预览保持既有的贴边锚定（底部水平居中 / 右缘垂直居中），几何与动画 CSS 未改动。

实现上，`PortraitIndexToggle` / `PortraitVariantToggle` 新增仅由 click 触发的 `onTapIndexChange` / `onTapVariantChange`（与 `onChange` 并列），使点击预览与拖动提交可区分。`ModalPortraitControls` 持有计时器；`CharacterDetailContent` 上的重挂载 key 收敛为「版本:角色」，变体提交后点击确认预览可存活，角色/版本切换仍清空暂态预览，variant 轴的陈旧 index 预览由渲染期派生过滤丢弃（不引入 effect 同步）。

**追加修正** — 用户报告 variant switch 弹出的叠卡预览未居中：根因是 strip 视口按 fade 宽度收窄自身（`calc(100% - fade×2)`），stack 规则未复位该宽度，导致叠卡 grid 在容器内偏左（390 视口偏移约 32px）。修复为 stack 视口 `width: 100%`，叠卡 grid 恢复以媒体区为轴居中（两卡叠牌按设计保留 ±0.625rem 的错位露出）。

**Verification**

- vitest 角色 modal/ui 套件 227/227 通过；Wiki 全量 1522 通过、34 环境跳过（`pnpm --filter @daoyuan/wiki test`）
- `pnpm check`（全工作区 typecheck/lint/test）42/42 通过
- `pnpm test:e2e e2e/modal-portrait-switch.spec.ts` 2/2 通过（新增真实 CDP touch 点击预览 e2e 与叠卡居中断言；并修正了一条与「预览容器含 fade padding 可探入 rail 下方」设计矛盾的陈旧几何断言）
- 真实浏览器：点击后预览约 1.1s 消失（时间轴采样 250/800/1150ms）；垂直预览 cy 与媒体区一致、水平预览 cx 与媒体区一致；variant 点击后叠卡预览出现并按时消失；修复后叠卡 rail/激活卡 cx 与媒体区一致（移动端 195/205±10px，桌面 318/330±12px）
- `e2e/modal-opening-layout.spec.ts` 中 1 项失败原标记 `PRE-EXISTING`：断言标题「《道渊》人物小全」，应用实际渲染「道渊 WIKI 人物小全」（头部文案差异，与本改动无关）；已将该断言对齐为实际渲染标题「道渊 WIKI 人物小全」

**Journey log**

- 需求 1（水平/垂直预览主轴向居中）经浏览器实测确认现状已满足（水平 cx、垂直 cy 均与媒体区一致），Grill 后用户选择「保持现状贴边锚定」，本次不改变几何。
- 移动端点击预览必须存活于 variant 提交：原按 variant 重挂载的 key 会立即杀死预览，因此 key 收敛为「版本:角色」，配合渲染期派生过滤承接路由式 variant 变化的陈旧清理。
- `react-hooks/set-state-in-effect` 规则否决了 effect 同步状态方案，改用渲染期派生（`effectivePreviewTarget`）——lint 驱动的小型重构。
- 独立审查发现 key 移除丢失了角色/版本轴的预览重置（modal 在角色内导航时保持挂载）；以身份维度 key 恢复，并新增 rerender 回归测试（其通过依赖 key 变化，过滤器单独无法清掉该预览）。
- 浏览器模拟的鼠标点击会因悬停事件污染点击预览的计时（真机触摸无此问题）；以 CDP touch e2e 证明真实移动端路径（含 active 序号无预览、variant 叠卡存活至计时器到期）。
- 叠卡未居中根因不是容器定位（`left:50%` 一直成立），而是 strip 视口的 fade 宽度收窄泄漏进 stack 布局；以浏览器几何测量定位，修复一行 CSS 并加 e2e 居中断言（修复前偏移 22px 会失败）。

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

- 预览目标状态继续由 `ModalPortraitControls` 持有；`CharacterDetailContent` 上的重挂载 `key` 从「版本:角色:variant」收敛为「版本:角色」，使点击 variant 提交后短暂预览仍可显示（提交本身通过 `onVariantChange` 完成，主图、分享、路由契约不变），同时保留角色/版本切换时清空暂态预览的语义（modal 在角色内导航时保持挂载）。
- variant 轴的清理由渲染期派生替代：index 目标只在设置它的 variant 下有意义，`activeVariant` 变化后（如路由导航）在渲染时被丢弃；variant 目标合法地描述「下一个」variant（悬停）或刚提交的 variant（点击确认），始终渲染。不在 effect 中同步状态。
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

- [x] T1: 在 `PortraitIndexToggle` / `PortraitVariantToggle` 增加点击回调并在 `click` 中触发 — acceptance: 点击序号/switch 同时触发 `onChange` 与新回调；拖动提交只触发 `onChange`；未传新回调时行为不变 (covers: S2.3)
- [x] T2: 在 `ModalPortraitControls` 实现点击短暂预览（计时器、悬停/拖动接管、卸载清理），并将重挂载 key 收敛为「版本:角色」、以渲染期派生过滤 variant 轴 — acceptance: 移动端点击序号/variant 显示目标预览约 1100ms 后自动消失；点击已激活序号不显示；桌面点击不显示；变体提交后预览保留至计时器到期；路由式 variant 变化立即丢弃失配的 index 预览；角色/版本切换清空预览；拖动/悬停行为不变 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 组件测试 + 定向验证（浏览器移动端点击、真机几何复核）— acceptance: 新增测试覆盖 S2.4 列出的可观察行为并全部通过；Wiki typecheck/lint 通过；390×844 浏览器中点击序号/switch 出现预览、约 1.1s 后消失，水平/垂直预览保持主轴向居中 (covers: S2.4; depends: T2)
