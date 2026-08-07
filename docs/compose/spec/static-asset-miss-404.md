---
feature: static-asset-miss-404
status: in-progress
updated: 2026-08-08
branch: compose/static-asset-miss-404
commits: 9d849954b..<head-sha> # filled at delivery
---

# 静态资源缺失返回真实 404

## Report

## [S1] Problem

Cloudflare 部署下，任何缺失的 `/_next/static/*` 请求（wrangler `not_found_handling: "none"` + assets-first 路由）都会落到 Worker，经 vinext 处理器渲染出**完整 HTML 应用外壳并以 HTTP 200 返回**（实测 `/_next/static/chunks/does-not-exist-ABC123.js` → `200 text/html`，243KB 外壳）。

部署窗口（如 V5.3-0807 上线时旧 chunk 删除、新文件未就绪）内，浏览器对旧 chunk 的动态 `import()` 拿到的是 `text/html`，WebKit 抛出 `TypeError: 'text/html' is not a valid JavaScript MIME type`，`next/dynamic` 的 `Lazy`（生产站 /v53 的 `CatalogAccountSettingsDialog`）渲染失败，用户看到 React 错误边界日志。

## [S2] Design

在 Cloudflare Worker 入口对 `/_next/static/*` 缺失请求直接返回 404，不再落进 vinext 处理器：

- **判定不变式**：wrangler `run_worker_first` 只含 `/_daoyuan/catalog-search*` 与 `/applause-character-registry.json`；`/_next/static/*` 请求能到达 Worker，即必然未命中 ASSETS（存在的文件由 ASSETS 直接返回，不进入 Worker）。因此纯 pathname 判定即可，无需 `ASSETS.fetch` 往返。此不变式写入代码注释。
- **匹配范围**：`pathname === '/_next/static'` 或 `pathname.startsWith('/_next/static/')` → 404；其余路径返回 `null` 继续后续流程。与 `rejectDirectCatalogSearchAssetRequest` 的匹配写法一致。
- **响应**：`404`，body 为空，`Cache-Control: no-store` + `Cloudflare-CDN-Cache-Control: no-store`（与 `rejectDirectModalRouteRequest` 相同，避免边缘缓存 HTML 形态的 404）。
- **复用重构**：`modal-route-boundary.ts` 与新增文件需要相同的 `NO_STORE_HEADERS` + `notFoundResponse()`，抽取到共享的 `cloudflare/boundary-response.ts`，两个 boundary 文件共同引用；行为不变（`provider-contracts.test.ts` 对 modal 边界的两条 header 断言原样通过）。
- **测试**：在 `provider-contracts.test.ts` 追加叶子契约用例——静态路径缺失（含裸前缀 `/_next/static`）→ 404 + 两条 no-store header；非静态路径（`/v53`、`/share/abc`、`/api/...`）→ `null`。
- **Worker 接线**：`cloudflare-worker.ts` 的 fetch 流程中，与既有 reject 并列、置于 vinext `handler.fetch` 之前。

## [S3] Out of Scope

- 不改 `wrangler.jsonc` 的 `not_found_handling: "none"`（动态路由 `/v53`、`/share/*` 依赖缺失路径落到 Worker 才能渲染）。
- 不改 Vercel 部署（平台对缺失静态文件原生返回 404，无此问题）。
- 不改 `/_next/image`、`/cdn-cgi/image` 图片优化路径与 `serveCharacterRegistryAsset` 等既有分支。
- 不处理部署窗口的瞬时 502（Worker 冷启动/源站抖动，非本文范围）。
- 不新增对应用级资源（`/favicon.ico` 等）缺失的 404 处理——它们若缺失同样落 Worker，但不在本次 MIME 报错链路内。

## Tasks

- [ ] T1: 抽取 `cloudflare/boundary-response.ts` 共享 `notFoundResponse()`（含两条 no-store header），`modal-route-boundary.ts` 改为引用 — acceptance: `provider-contracts.test.ts` 全部通过，modal 边界 404 行为与 header 断言不变 (covers: S2)
- [ ] T2: 新增 `cloudflare/static-asset-boundary.ts` 导出 `rejectMissingStaticAssetRequest`，在 `cloudflare-worker.ts` 中与既有 reject 并列接线；`provider-contracts.test.ts` 追加静态缺失/非静态放行的叶子用例 — acceptance: 缺失 `/_next/static/*`（含裸前缀）返回 404 且带两条 no-store header，`/v53`、`/share/*` 等返回 `null`；Worker 接线在 `handler.fetch` 之前 (covers: S2; depends: T1)
- [ ] T3: 验证：wiki `provider-contracts` 测试、wiki typecheck、lint、`build:cloudflare` — acceptance: 全部 PASS；失败项标注 PRE-EXISTING 并给出标识 (covers: S2; depends: T2)
