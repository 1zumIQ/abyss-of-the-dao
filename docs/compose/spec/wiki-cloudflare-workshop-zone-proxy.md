---
feature: wiki-cloudflare-workshop-zone-proxy
status: delivered
updated: 2026-08-11
branch: compose/wiki-cloudflare-workshop-zone-proxy
commits: 07c9b4a8d..518cf7ab7
---

# Wiki Cloudflare Workshop Zone Proxy

## Report

**What was built** — Cloudflare（vinext）dev 下 wiki origin（3000 端口）现在注册
workshop zone 的 next.config rewrites（`/workshop`、`/workshop/:path+`、
`/workshop-static/:path+` → `WORKSHOP_ZONE_ORIGIN`），由 vinext 原生
`proxyExternalRequest` 外站代理（转发 method/headers/body、保留 cookie 与
set-cookie、30s 超时 504、失败 502）。注册门控为严格 dev-only：zone flag 精确
`true` 且 origin 是 bare loopback HTTP，`readCloudflareZoneOrigin` 宽松读取
（缺 origin 不 throw，独立 `pnpm dev:wiki` 照常启动）。CF provider 的
`proxy.ts` 对 workshop path 无条件透传 `NextResponse.next()`（与 vercel provider
对称）；生产 CF 保持失败关闭（edge route patterns 分流 + 非 loopback 不注册 +
未配置时 app router 404）。Scripts 的 CF 机制（`proxy.ts` 匿名 GET/HEAD、剥离
cookie）与 vercel provider 语义完全不变。

结果：`pnpm dev` 下 `http://127.0.0.1:3000/workshop` 可访问，登录链路
（弹窗 `/api/auth/discord/start`、会话 `/api/auth/session`）在 wiki origin 下
可达——此前 3001 直连无法发起登录的路径现在可完整测试。

**Verification** —
- `pnpm --filter @daoyuan/wiki test`（全量，最终态）— PASS（228 文件 /
  1536 passed / 34 skipped：live-Redis provider tests 预期跳过）
- `pnpm --filter @daoyuan/wiki typecheck`（3 个 tsconfig）— PASS
- `pnpm --filter @daoyuan/wiki lint` — PASS（--max-warnings=0）
- pre-commit `pnpm check:affected`（3 次提交）— PASS（module boundaries
  3301 sources）
- 实证 dev（`pnpm dev` 全 zone，最终态）：`GET 3000/workshop` → 200 +
  `X-Daoyuan-Zone: workshop`，渲染「公开目录 · 道渊创意工坊」；
  `GET 3000/workshop-static/registry/v1/current.json` → 200；
  `GET 3000/api/auth/discord/start` → 400（路由存在，非 404）；
  `GET 3000/scripts` → 200（不变）；`POST`/`OPTIONS 3000/workshop` → 200；
  直连 `3001/workshop` → 200（不变）
- 实证无 origin（独立 `dev:wiki`，zone env 清空）：`GET 3000/workshop` →
  404（T2 标准；结构保证：无 rewrite + app router 无 /workshop 路由）
- 基线（改动前）：`3000/workshop` → 404，`3000/scripts` → 200（proxy.ts
  在 vinext dev 下生效）
- 附加观察：独立 `dev:wiki` 且 `.env.local` 提供 origin 但 workshop 未运行时
  `/workshop` → 502（vinext 外站代理上游不可达的原生行为）
- 独立审查：无 critical；采纳 2 条非 critical 建议（测试 env 隔离、S2 措辞修正）

**Journey log** —
1. 机制 pivot：最初按仓库 scripts 先例实现了 A（`proxy.ts` zone-proxy 里加
   workshop handler 全方法 + cookie 双向转发，24 测试通过）；用户询问
   "vinext 有无原生方案" 后确认机制 B——vinext 原生外站 rewrite 代理
   （`dist/config/config-matchers.js` 的 `proxyExternalRequest`），A 的实现全部
   撤销，改为 next.config 注册 + `proxy.ts` 透传。教训：先确认目标平台的原生
   能力再选机制，repo 先例不是唯一答案。
2. `duplex: 'half'` 在 DOM `RequestInit` 类型下不编译（tsc TS2353）；改用缓冲
   body（`arrayBuffer`）后 undici（vitest）与 workerd（dev/生产）都成立，无
   duplex 类型问题。
3. spawn 式 next.config 检查测试：agent-friendly 开关默认启用（unset 即 true）、
   开发 shell 可能导出 zone env——测试必须显式控制（设 `'false'` / delete），
   否则按继承 env 随机 flake；`.env.local` 含 `WORKSHOP_ZONE_ORIGIN`，vitest
   进程本身不加载它，但 spawn 继承的 process.env 需要隔离。
4. vinext worker 内层 env ≠ node 外层 env：外层清空（空串）的变量不会传入
   worker，`.env.local` 会在 worker 内补位（scripts proxy 在"清除"实验中仍激活，
   502）；workshop 因 `proxy.ts` 透传不读 env、且 next.config 在外层评估，无此
   问题，`/workshop` 无 origin → 404 实证成立。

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
  worker，wiki worker 保持 fail closed；生产 build env 即使误注入非 loopback origin
  也不会注册（loopback origin 在 Workers 内 fetch 必然失败 → 502/504，且边缘路由
  仍优先，无实际暴露）。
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

- [x] T1: next.config CF workshop rewrites + proxy.ts workshop 透传 — acceptance:
  `zone-rewrites-build-config.test.ts`（loopback 注册 / https 不注册 / 缺 origin
  不崩溃 / scripts 不注册 / vercel 语义不变）与 `provider-contracts.test.ts`
  （workshop 透传、scripts 不变）PASS；`pnpm --filter @daoyuan/wiki typecheck`、
  `lint` PASS (covers: S2)
- [x] T2: 实证 dev 验证（复用运行中的 dev stack，配置变更触发 vinext 重载后探测）—
  acceptance: `3000/workshop` → 200 且含 `X-Daoyuan-Zone: workshop`；
  `3000/workshop-static` 资产可达；`3000/api/auth/discord/start` 非 404；
  `3000/scripts` 仍 200；移除 origin 配置时仍 404 (covers: S2; depends: T1)
- [x] T3: 更新架构文档 `project-structure.md` 与 `wiki-cloudflare-runtime.md` §4 路由表
  与段落 — acceptance: 文档描述与新行为一致（workshop dev loopback rewrite 组合，
  生产保持 fail closed；scripts 不变） (covers: S2; depends: T1)
- [x] T4: 独立 review — acceptance: review 对 spec compliance、correctness、
  codebase consistency 分别给出结论且无 critical finding (covers: S2; depends: T2, T3)
