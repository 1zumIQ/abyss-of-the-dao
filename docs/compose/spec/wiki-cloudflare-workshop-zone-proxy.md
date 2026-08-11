---
feature: wiki-cloudflare-workshop-zone-proxy
status: in-progress
updated: 2026-08-11
branch: compose/wiki-cloudflare-workshop-zone-proxy
commits: # filled at delivery
---

# Wiki Cloudflare Workshop Zone Proxy

## Report

## [S1] Problem

Cloudflare dev（`pnpm dev`）下 `http://127.0.0.1:3000/workshop` 返回 404，无法通过 wiki
origin 测试 workshop。登录必须在 wiki origin 完成：登录弹窗与 session API 都走同源相对
路径（`/api/auth/discord/start`、`/api/auth/session`），workshop 自身没有任何
`/api/auth/*` 路由，因此直接访问 `http://127.0.0.1:3001/workshop` 无法发起登录。

仓库已有 CF zone 代理机制：`apps/wiki/src/proxy.ts`（Next 16 `proxy.ts`）的 matcher 已
覆盖 `/workshop/:path*`、`/workshop-static/:path*`、`/scripts/:path*`、
`/scripts-static/:path*`，委托给 provider 的 `handleWikiProviderZoneRequest`。CF provider
（`apps/wiki/src/platform/providers/cloudflare/zone-proxy.ts`）目前只处理 scripts zone
（启用且配置 origin 时匿名 proxy `GET`/`HEAD`，实证 `3000/scripts` → 200）；workshop
path 未处理，一律 404（fail closed）。实证基线（当前代码）：`3000/workshop` → 404，
`3000/scripts` → 200，`3001/workshop` 直连 → 200。

## [S2] Design

采用用户选定的机制 B：**next.config rewrites 注册扩展到 cloudflare provider**，
由 vinext 原生 `proxyExternalRequest` 代理外站 destination（`dist/config/config-matchers.js`：
转发 method/headers/body、保留 cookie 与 set-cookie、剥离 hop-by-hop 与内部头、
30s 超时 504、失败 502，Node 与 Workers 均可用）。

### next.config.mjs（workshop 专用，严格 dev-only）

新增 `readCloudflareZoneOrigin`（宽松读取，不 throw）：`DAOYUAN_WORKSHOP_ZONE_ENABLED
=== 'true'` 且 `WORKSHOP_ZONE_ORIGIN` 是合法 bare **loopback HTTP** origin
（`http://127.0.0.1:PORT` / `http://localhost:PORT`，无 pathname/search/hash/userinfo）
时返回 origin，否则 `undefined`。cloudflare provider 下 `workshopOrigin` 用它注册
rewrites（`/workshop`、`/workshop/:path+`、`/workshop-static/:path+`）。

- 不 throw：独立 `pnpm dev:wiki`（zone flag 开但无 origin）不再因配置加载崩溃。
- 仅 loopback http：生产 CF 的 `/workshop*` 由 edge route patterns 分流到 workshop
  worker，wiki worker 保持 fail closed；即使生产 build env 误注入 origin 也不会注册。
- **scripts 在 CF 不注册 rewrites**：CF 的 scripts zone 由既有 `proxy.ts` 机制拥有
  （GET/HEAD 匿名代理），注册 rewrites 是死代码；vercel provider 的 scripts rewrites
  不变。vercel provider 的 workshop rewrites 语义完全不变（https origin 仍允许）。

### proxy.ts / zone-proxy.ts（CF provider）

`cloudflare/zone-proxy.ts` 的 `handleWikiProviderZoneRequest` 对 workshop path
（`/workshop*`、`/workshop-static*`）**无条件透传** `NextResponse.next()`——与 vercel
provider 对称；未配置时落到 Next app router 404（fail closed 保留，wiki 无
`/workshop` 路由）。scripts 分支与头处理完全不变。

### 代码形态

- `apps/wiki/next.config.mjs`：新增 `readCloudflareZoneOrigin`；`workshopOrigin` 按
  provider 选择读取函数；`scriptsOrigin` 保持 vercel-only。
- `apps/wiki/src/platform/providers/cloudflare/zone-proxy.ts`：workshop path 分支
  返回 `NextResponse.next()`。
- 测试：`tooling/platform/zone-rewrites-build-config.test.ts`（spawn 检查
  `config.rewrites()` 的注册门控，沿用 agent-friendly 测试模式）；
  `provider-contracts.test.ts` 更新 workshop 透传断言。

## [S3] Out of Scope

- 不改 `vercel.json`、vercel provider 行为、scripts CF 机制（proxy.ts 匿名
  GET/HEAD、剥离 cookie/`Set-Cookie`）。
- 不实现生产 CF workshop 集成（edge route patterns 分流维持现状）。
- 不改 workshop 自身代码、路由或 cookie 契约。
- 真实 Discord OAuth 登录 E2E 不在本地验证范围（需凭据）；只验证登录入口可达
  （`3000/api/auth/discord/start` 非 404）与代理链路（3000/workshop → 200 透传）。

## Tasks

- [ ] T1: next.config CF workshop rewrites + proxy.ts workshop 透传 — acceptance:
  `zone-rewrites-build-config.test.ts`（loopback 注册 / https 不注册 / 缺 origin
  不崩溃 / scripts 不注册 / vercel 语义不变）与 `provider-contracts.test.ts`
  （workshop 透传、scripts 不变）PASS；`pnpm --filter @daoyuan/wiki typecheck`、
  `lint` PASS (covers: S2)
- [ ] T2: 实证 dev 验证（复用运行中的 dev stack，配置变更触发 vinext 重载后探测）—
  acceptance: `3000/workshop` → 200 且含 `X-Daoyuan-Zone: workshop`；
  `3000/workshop-static` 资产可达；`3000/api/auth/discord/start` 非 404；
  `3000/scripts` 仍 200；移除 origin 配置时仍 404 (covers: S2; depends: T1)
- [ ] T3: 更新架构文档 `project-structure.md` 与 `wiki-cloudflare-runtime.md` §4 路由表
  与段落 — acceptance: 文档描述与新行为一致（workshop dev loopback rewrite 组合，
  生产保持 fail closed；scripts 不变） (covers: S2; depends: T1)
- [ ] T4: 独立 review — acceptance: review 对 spec compliance、correctness、
  codebase consistency 分别给出结论且无 critical finding (covers: S2; depends: T2, T3)
