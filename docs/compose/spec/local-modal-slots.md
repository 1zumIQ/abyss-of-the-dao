---
feature: local-modal-slots
status: delivered
updated: 2026-08-09
branch: compose/local-modal-slots
commits: f092ef8b3..eae665069
---

# Wiki 局部 Modal Slots

## Report

**What was built** — Wiki 根布局不再声明或渲染 `modal` prop。一个 URL 透明的
`(route-modal)` route group 现在共同拥有 Gallery、Rankings、Changelog、Share 与单份
`@modal` tree；其它 Wiki routes 留在该 group 之外。Gallery 移动后通过共享的
`VersionNotFound` 保持原 not-found UI，公开 URL、canonical interception、Changelog
hidden transport、Share composition 与 Embed 独立 modal surface 均未改变。稳定架构文档
同步记录了新的 slot 所有权及 modal surface 内普通导航仍可能 `no-store` 的边界。

**Verification** — test-first 的 Preview 基线在 `/v53/lore` 到 `/v53/fortunes` intent
导航上观察到 `X-Vinext-Mounted-Slots: slot:modal:/` 并按预期失败；重构后的本地
Cloudflare production artifact 通过全部 3 项请求预算测试，非 modal 导航的 mounted slot
为 `null`，canonical/mounted cache policy 仍保持隔离。Gallery modal handoff、Changelog
history、Rankings character modal 与 Share background/modal 的代表性浏览器验证通过；完整
Wiki Vitest 为 1508 passed / 34 skipped。`pnpm check` 完成 42/42 tasks，模块边界覆盖
3296 个 production sources；Cloudflare vinext build 与 Vercel Next build 均通过，后者生成
9069 个静态页面。完整旧 Gallery E2E 中依赖 `?q=` 初始搜索状态的断言在现有线上 Preview
也同样失败，记录为 PRE-EXISTING，未扩张本切片修复范围。独立审查未发现 blocking
finding；其指出的旧 Changelog 物理路径和重复 Gallery 冒烟测试已在 `eae665069` 修正。

**Journey log**

- 先以生产请求捕获证明根 slot 令无关导航继承 mounted variant，再实施结构重组。
- 将四个 modal-capable surfaces 放入同一 route group，避免复制 character、lore、share
  与 hidden transport adapters。
- Gallery 不再继承原 `[version]` segment 后，提取共享 `VersionNotFound`，保持两棵
  `[version]` route tree 的缺失版本体验一致。
- 双平台 route inventory 证明 route group 只改变物理所有权，不改变公开 route closure。
- 新鲜独立审查确认实现与缓存目标一致，并促成最后一处文档路径和重复测试清理。

## [S1] Problem

Wiki 当前在根布局声明 `@modal`。vinext 会把根命名 slot 记录为
`X-Vinext-Mounted-Slots: slot:modal:/`，因此即使当前导航与弹框无关，所有 Wiki App
Router 页面也拥有 mounted-slot RSC 变体；Cloudflare provider 为保证 parallel slot
正确性而对该变体发送 `no-store`。

真正依赖 route modal 的背景 surface 是 Gallery、Applause Rankings、Changelog 与
Share。其它页面不应仅因根布局存在 slot 而进入 modal RSC 变体。本切片先收紧 slot
所有权，不改变 vinext 对仍位于 modal surface 内的普通导航策略：例如排行榜期次切换仍
可能携带 mounted slot 并旁路 CDN。

## [S2] Design

新增一个 URL 透明的根级 route group，作为 Wiki route modal surfaces 的共同父布局：

- route group 只拥有 Gallery、`/applause/rankings/**`、`/changelog` 与 `/share/**`；
- 父布局以 `children + modal` 组合内容，现有根布局继续独占全局 providers、HTML/body、
  analytics 和 runtime chrome，但不再接收或渲染命名 slot；
- 现有 `@modal` route tree 整体迁入该 group 并保持单份实现，不为每个 surface 复制
  character、lore、hidden transport 或 share route adapter；
- route group 不产生 URL segment。所有 document URL、canonical URL、route params、
  metadata、SSG/ISR 策略、Cloudflare `/modal/**` document boundary 与公开 404 行为保持；
- Gallery canonical `(.)` interception、Rankings 人物 canonical interception、Changelog
  `/modal/**` hidden transport、Share 背景与 modal 并行渲染、modal 内 linked navigation、
  Back/Forward 和关闭语义保持；
- `/embed/**` 继续使用独立 embed modal composition，不加入 route modal group；未列入的
  Wiki 页面不再挂载 route modal slot，其普通 RSC 请求不得携带
  `X-Vinext-Mounted-Slots`；
- 更新稳定架构与 modal ADR，把“根级 parallel slot”改为“route-modal surface group 的
  局部 parallel slot”，不复制实现细节。

测试只覆盖可观察合同：生产 artifact 下，从非 modal surface 发起普通导航时 mounted slot
header 缺失；Gallery 与 Changelog 的现有端到端 modal/history 回归保持通过；Rankings
人物链接仍打开 dialog；Share 的直接入口继续得到 Gallery 背景与 modal。文件物理位置由
build、typecheck 和 route E2E 证明，不新增源码文本断言。

## [S3] Out of Scope

- 不修改 vinext、Cloudflare CDN adapter、RSC cache key、`no-store` 策略或依赖版本。
- 不承诺 modal surface 内的普通 RSC（如 W30 → W29）恢复 CDN 缓存。
- 不把 route modal 改成客户端 portal/JSON-only modal，不改变 prefetch、History 或 URL
  projection 协议。
- 不改 Workshop、Scripts、API、Auth、Redis、Catalog 数据、CSS 或视觉设计。
- 不部署、不推送、不执行远端 cache purge。

## Tasks

- [x] T1: 增加生产导航回归，证明非 modal surface 的普通 RSC 不携带 mounted slot，同时保留 canonical/mounted cache-policy 基线 — acceptance: 新断言在现有根 slot 上因观察到 `slot:modal:/` 失败，重构后通过 (covers: S2)
- [x] T2: 建立单一 route-modal surface group，迁移 Gallery、Rankings、Changelog、Share 与现有 `@modal` tree，根布局移除 slot prop；同步窄范围命名与注释 — acceptance: 既有 URL 与 route exports 不变，wiki typecheck 和相关 route/unit tests 通过 (covers: S2; depends: T1)
- [x] T3: 更新稳定架构与 intercepted-modal ADR，记录局部 slot 所有权及本切片不解决 modal-surface 内 RSC BYPASS 的边界 — acceptance: 文档与最终 route topology 一致且没有继续声明根布局拥有 parallel slot (covers: S2; depends: T2)
- [x] T4: 验证 Wiki 的 modal surfaces 与双平台构建 — acceptance: Gallery、Rankings、Changelog、Share 的代表性 modal/history E2E 通过，wiki test/typecheck/lint、module-boundary validation、Cloudflare build 与 Vercel build 全部 PASS；基线问题标注 PRE-EXISTING (covers: S2; depends: T2, T3)
