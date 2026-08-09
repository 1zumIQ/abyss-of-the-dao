---
feature: main-navigation-intent-prefetch
status: delivered
updated: 2026-08-10
branch: codex/main-navigation-intent-prefetch
commits: 54d3f3cb0c719364dd83948226ac394ccf24d878..e81c16b4a4038c7e88c7449449de5c1f6eaa863b
---

# Main Navigation Intent Prefetch

## Report

### What shipped

`IntentPrefetchLink` 现在把意图策略与意图生命周期分开：普通链接继续使用 Next.js 自动预取，
Wiki 主导航在 mouse、keyboard 或 touch 意图期间请求完整路由。目标 `href` 变化会重建内部
状态，意图结束会撤销后续预取资格，同时保留框架已经写入 Router Cache 的响应供点击复用。

触摸交互额外识别浏览器在 `touchend` 后合成的 `mouseenter` 与 `focus`，避免一次 tap 把
持久导航链接重新留在 active 状态；真实 blur 或 mouseleave 会恢复后续键盘和鼠标意图。
生产预取预算 E2E 覆盖移动端 Changelog → Fortunes 的 tap、hover、click 完整链路。

### Verification

- PASS — `pnpm --filter @daoyuan/wiki exec vitest run src/shared/ui/IntentLink.test.tsx src/shared/ui/WikiMainNavigationLink.test.tsx src/app/testing/integration/detail-route-prefetching.test.tsx`（3 files，34 tests）
- PASS — `pnpm check`（42/42 tasks）；最终 affected 提交钩子再次通过（41/41 tasks，Wiki 1512 passed、34 skipped）
- PASS — `pnpm --filter @daoyuan/wiki build:cloudflare`
- PASS — `pnpm --filter @daoyuan/wiki build:vercel`（一次 `fonts.gstatic.com` 瞬时下载失败后重试通过）
- PASS — Cloudflare 生产产物上的 `wiki-prefetch-budget.spec.ts --project=chromium-mobile`（3/3）
- PASS — 真实浏览器网络记录：Changelog → Fortunes 仅 1 个完整 Fortunes RSC，0 个 Changelog RSC
- PASS — `git diff --check`

### Journey

1. HAR 显示 Fortunes 首个 11.4 KB RSC 带 segment-prefetch headers，只是 loading shell；点击后又请求约 79.3 KB 的完整 RSC。
2. 两个多余 Changelog RSC 响应体完全相同，只是 mounted-slot 上下文不同，指向持久导航中的残留意图状态。
3. Next.js 16 本地文档确认 `prefetch={null}` 遇到 `loading.tsx` 只到 loading boundary，`prefetch={true}` 才强制完整路由。
4. 实现改为主导航 full intent prefetch，并通过目标级重建与触摸来源门控关闭状态复活、兼容 mouse/focus 两个边界。
5. 全新上下文的独立审查在两轮修正后确认规格、正确性与代码库一致性均无 critical findings。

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

- [x] T1: 为意图链接增加可复用的活跃生命周期与 `auto`/`full` 策略 — acceptance: 链接在无意图时为 `prefetch={false}`，活跃意图期间按策略分别为 `null`/`true`，意图结束或目标变化后回到 `false`，且调用方事件处理器保持生效 (covers: S2)
- [x] T2: 将 Wiki 主导航接入意图触发的完整路由预取 — acceptance: 主导航在 intent 前不预取，intent 后请求完整目标路由，点击可复用该响应而无需第二个目标 RSC (covers: S2; depends: T1)
- [x] T3: 验证 Changelog → Fortunes 请求时序回归 — acceptance: 离开 Changelog 后不因残留意图产生 Changelog RSC，并保留键盘、鼠标和触摸导航语义 (covers: S2; depends: T1, T2)
