---
feature: gallery-ranked-url-state
status: delivered
updated: 2026-08-12
branch: codex/gallery-ranked-url-state
commits: 742e7e41c6b1b157e57a97955484a1dc85866ecd..8ef4b2db6
---

# Gallery 周榜 URL 状态恢复

## Report

**What was built** — Gallery 现在在自己的客户端边界内使用 nuqs 浏览器适配器，从真实 `window.location.search` 恢复和更新筛选、排序与 `fromHome` 状态，不再依赖 force-static 下必然为空的 Next `useSearchParams()`。直接打开 `?sort=ranked` 会立即选中周榜；切到随机会清除参数，随后可以直接切回周榜，无需先经过 legacy。现有 `dynamic = 'force-static'`、一周 revalidate、Redis 数据流和根布局 Next 适配器均保持不变。

**Verification** — `pnpm --filter @daoyuan/wiki exec vitest run src/modules/catalog/gallery/client/GalleryClient.test.tsx 'src/app/(route-modal)/[version]/(gallery)/page.test.tsx'`：2 files / 27 tests PASS；`pnpm --filter @daoyuan/wiki test`：228 files passed / 5 skipped、1541 tests passed / 34 skipped；Wiki typecheck、零警告 lint、`pnpm validate:module-boundaries`（3306 production sources）及 `pnpm --filter @daoyuan/wiki build:cloudflare` PASS。本地 Wrangler 响应保留 `CDN-Cache-Control: public, max-age=604800`；浏览器实测 ranked 首开、随机、再切 ranked 的 URL 与控件状态一致且无控制台告警。提交前根 `check:affected` 的唯一失败为基线已有的 Workshop 依赖图违规 `apps/workshop/src/app/workshop/error.tsx:3 -> @/modules/shell/ui`，不在本功能 diff；独立审查三项结论均无 findings。

**Journey log** — ① 之前的修复只覆盖“重置筛选时保留排序”，真正回归来自之后新增的 Gallery `force-static`：Next.js 会主动把 `useSearchParams()` 置空。② 地址栏与 React 状态使用不同来源时，`sort=ranked` 会让再次点击 ranked 被 URL 层判定为无变化；修复必须统一状态所有权，而不是在点击处理器里强制刷新。③ 保留 ISR 的最小边界是仅在 Gallery 内嵌套浏览器适配器；全站 Next 适配器无需替换。④ 回归测试必须把 Next 查询参数和真实浏览器 URL 故意分离，才能覆盖 force-static 的生产语义。

## [S1] Problem

Gallery 路由为保留一周 lazy ISR 使用 `dynamic = 'force-static'`。Next.js 在该模式下会让 `useSearchParams()` 返回空值，但 Gallery 的 nuqs 筛选与排序状态仍由 Next App Router 适配器读取，因此直接打开 `?sort=ranked` 时地址栏仍为周榜、客户端状态却初始化为随机。再次点击周榜会与地址栏中的既有值冲突而无法恢复；先切换到传统排序改写 URL 后才可再次选择周榜。

现有回归测试把 `useSearchParams()` 模拟成真实 `window.location.search`，没有覆盖 force-static 的运行时契约，所以此前“从 URL 恢复 ranked”用例无法发现该回归。

## [S2] Design

- 保留 Gallery 的 `dynamic = 'force-static'`、`revalidate = 604800`、Redis 数据流和现有 CDN 缓存边界。
- Gallery 内部所有浅层查询状态由一个 Gallery 专属 URL 状态边界统一托管。该边界使用 nuqs 的浏览器适配器，从 `window.location.search` 初始化并通过 History API 同步筛选、排序和返回/前进导航；根布局的 Next 适配器继续服务其它路由。
- `fromHome` 也通过同一 Gallery URL 状态边界读取，避免在 force-static 页面继续混用必然为空的 Next `useSearchParams()`。既有默认版本重定向和清理参数行为保持不变。
- 回归测试显式模拟 force-static：Next `useSearchParams()` 返回空参数，但浏览器地址为 `?sort=ranked`。Gallery 必须选中周榜、按周榜排序，并允许直接切换随机后再切回周榜；URL 与界面始终一致。
- 测试保持在 Gallery 客户端集成层，不为适配器内部实现或 CSS 增加断言。

## [S3] Out of Scope

- 不移除或放宽 Gallery 的 force-static ISR 策略，不更改缓存头、周榜请求、排序算法或 featured Top N 行为。
- 不替换全站 nuqs 适配器，不改变其它页面的查询参数所有权。
- 不改变公开 URL、筛选参数名称、modal 路由作用域、浏览器历史策略或视觉样式。

## Tasks

- [x] T1: 增加 force-static URL 回归场景 — acceptance: Next 查询参数为空且地址栏为 `?sort=ranked` 时，现有实现的测试先因界面错误选中随机而失败 (covers: S2)
- [x] T2: 引入 Gallery 专属浏览器 URL 状态边界，并让 `fromHome` 使用同一来源 — acceptance: T1 通过，直接打开 ranked、切换随机、再切回 ranked 时 URL、控件与排序结果一致；既有 Gallery 测试通过 (covers: S2; depends: T1)
- [x] T3: 验证缓存与工程契约 — acceptance: Gallery 路由缓存测试、Wiki typecheck/lint、模块边界及相关测试通过，force-static 与 604800 秒 revalidate 保持不变 (covers: S2; depends: T2)
