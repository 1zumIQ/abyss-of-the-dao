---
feature: main-navigation-intent-prefetch
status: in-progress
updated: 2026-08-10
branch: codex/main-navigation-intent-prefetch
commits:
---

# Main Navigation Intent Prefetch

## Report

## [S1] Problem

主导航在用户 hover、键盘聚焦或触摸时把 Next.js `Link` 从
`prefetch={false}` 切换为默认的 `prefetch={null}`。对于带 `loading.tsx`
边界的 `/[version]/fortunes`，默认预取只取得 loading shell，点击后仍需第二次
RSC 请求才能取得完整页面。与此同时，意图状态一旦开启便持续到组件卸载；持久导航或
切换期间保留的路由树会在后续导航刷新可见链接时重新预取已经离开的 Changelog，造成
相同页面在不同 mounted-slot 上下文中的冗余 RSC 请求。

## [S2] Design

保留 `IntentPrefetchLink` 作为统一的意图链接组件，并让它显式支持两种启用策略：

- `auto`（默认）在意图期间传递 `prefetch={null}`，继续遵循 Next.js 对普通目录与正文链接的
  自动静态/动态路由策略。
- `full` 在意图期间传递 `prefetch={true}`，用于少量高价值主导航目的地，确保包含
  `loading.tsx` 的路由也取得可被点击导航直接复用的完整 RSC。

未发生意图时两种策略都传递 `prefetch={false}`，不恢复视口批量预取。意图生命周期以当前
交互为界：鼠标进入、键盘聚焦或触摸开始时启用；鼠标离开、失焦、触摸结束或取消时停用。
停用只解除链接的后续可见性预取资格，不取消已开始的框架请求或清空 Router Cache，因此
随后点击仍可复用已经完成或正在完成的完整预取。组件必须继续组合调用方已有的对应事件
处理器，并在 `href` 变化时重建目的地级意图状态，不把旧目的地的激活状态带到新目的地。
触摸结束后浏览器合成的兼容鼠标进入与聚焦事件不能重新激活预取；失焦或离开链接后，后续
真实键盘或鼠标意图仍按正常交互处理。

`WikiMainNavigationLink` 统一选择 `full`；其桌面主导航、移动端标签栏和 Gallery 操作入口
共享这一策略。普通 `IntentPrefetchLink` 使用者保持 `auto`，避免扩大完整预取扇出。

## [S3] Out of Scope

- 不改变页面 URL、路由结构、loading UI、modal slot 或静态数据契约。
- 不修改 vinext/Next.js 的全局预取缓存、mounted-slot 兼容规则或 Cloudflare Speed Brain。
- 不部署 Preview/Production；远端 Preview 仅用于读取现状和复现。

## Tasks

- [ ] T1: 为意图链接增加可复用的活跃生命周期与 `auto`/`full` 策略 — acceptance: 链接在无意图时为 `prefetch={false}`，活跃意图期间按策略分别为 `null`/`true`，意图结束或目标变化后回到 `false`，且调用方事件处理器保持生效 (covers: S2)
- [ ] T2: 将 Wiki 主导航接入意图触发的完整路由预取 — acceptance: 主导航在 intent 前不预取，intent 后请求完整目标路由，点击可复用该响应而无需第二个目标 RSC (covers: S2; depends: T1)
- [ ] T3: 验证 Changelog → Fortunes 请求时序回归 — acceptance: 离开 Changelog 后不因残留意图产生 Changelog RSC，并保留键盘、鼠标和触摸导航语义 (covers: S2; depends: T1, T2)
