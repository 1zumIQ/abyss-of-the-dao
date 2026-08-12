---
feature: local-preview-check-failure
status: in-progress
updated: 2026-08-12
branch: compose/workshop-management-mobile-nav
commits: 4eeee8d73..4eeee8d73 # filled at delivery
---

# 本地预览检查失败修复

## Report

**What was built** — 修复本地配置预览检查在 dev 与 preview 均报"检查没有完成，部分内容加载失败，请重试"的缺陷集群：(1) Registry 快照条件请求改为无条件拉取并按内容寻址复用 LKG，消除对浏览器 HTTP 缓存补全 304 body 的依赖；(2) dev 服务器下 Worker 构造因动态 chunk 的 `import.meta.url` 解析为 `file://` 而跨源失败，改为由静态 Provider 提供环境分支的 Worker 工厂；(3) Worker 脚本缺少客户端 `process.env` shim 导致 Registry trust root 为空，改为 Vite transform 插件内联 trust root，并与 Next 构建共享同一 trust root 计算模块。

**Verification** — registry 模块 504 tests PASS；local-preview 模块 382 tests PASS；typecheck PASS；eslint 0 error 0 warning；pre-commit 全量 42 tasks PASS（registry 修复提交时）。headless Chrome + CDP 全链路验证：current.json 无条件 200、Worker 创建成功、bootstrap-registry 往返成功、页面 alert 消失、分析状态回到"请选择角色卡"待卡片状态。

**Journey log** — 1) 304 现象跨 dev/preview 复现但引擎行为不同：Chrome 151 直接暴露 304 给 JS，WebKit 与部分 Chromium 拒绝该 fetch——条件请求协议本身不可移植。2) dev 与 preview 的失败链不同：preview 纯为 304 问题，dev 还有 worker URL 与 trust root 两个独立缺陷，被 304 问题掩盖。3) vinext dev 不采用 vite `define` 与 `compiler.define` 的模块转换注入，最终用 transform 插件内联，经 curl 转换产物验证生效。

## [S1] Problem

本地配置预览页面在 dev（127.0.0.1:3001）与 preview 均稳定失败，alert 显示"检查没有完成，部分内容加载失败，请重试"。三个相互独立的根因叠加：

1. **Registry 条件请求依赖浏览器 HTTP 缓存**：`snapshot-client` 在存在 LKG 时对 `current.json` 发送调用方 `If-None-Match` + `cache: 'no-cache'`。服务端对匹配 ETag 返回 304，其 body 只能由浏览器 HTTP 缓存补全；WebKit 与部分 Chromium 在该场景直接拒绝 fetch（console "Fetch failed loading"），导致 Registry 会话加载失败。该协议正确性依赖浏览器缓存状态，跨引擎不可移植。
2. **dev 下 Worker 构造跨源**：`create-workshop-preview-session.ts` 被动态 import，vinext dev 在动态 chunk 中把 `import.meta.url` 解析为 `file://` 路径，`new Worker(new URL('../../worker/…', import.meta.url))` 因此跨源抛错，`start()` 在创建 Worker 前失败。
3. **dev 下 Worker 缺少 trust root**：`getWorkshopRegistryBuildTrustRoot()` 读取 `process.env.NEXT_PUBLIC_…`，主线程由 Next 客户端 shim 提供，Worker 脚本没有该 shim，Worker 侧 Registry 验签失败（`REGISTRY_INVALID`）。

## [S2] Design

- **Registry 快照无条件拉取 + 内容寻址复用**：`fetchCurrentSnapshot` 不再发送 `If-None-Match`，始终无条件 `GET`（`cache: 'no-cache'`）；验签后若 `descriptorSha256` 与 LKG 指针一致，直接复用已验证快照并跳过 Index 二次请求。LKG 指针 schema 移除冗余 `currentEtag`（zod 剥离未知字段，旧缓存读取自动兼容）。服务端 ETag/304 与 CDN 缓存策略保持不变。
- **Worker 工厂由静态 Provider 提供**：`createBrowserWorkshopPreviewSession` 的 Worker 工厂改为参数注入；`WorkshopPreviewProvider`（被消费端布局静态引用）定义工厂，dev 分支使用模块根绝对路径（`/src/…/workshop-preview.worker.ts`），生产分支保留 `new Worker(new URL(…, import.meta.url))` 供打包器识别。
- **trust root 共享计算 + transform 内联**：`readRegistryBuildTrustRoot()` 提取到 `registry-build-trust-root.mjs`，next.config 与 vite.config 共用。Vite transform 插件把两个 `process.env.NEXT_PUBLIC_…` 表达式替换为构建期字面量，主线程与 Worker 脚本一致生效；Next 生产构建通过 `compiler.define` 注入同一值。

## [S3] Out of Scope

- 不改变服务端 ETag/304 与 CDN `s-maxage` 缓存语义；其他消费者仍可使用条件请求。
- 不修改 Registry 签名验证、freshness 或 LKG 失效策略。
- 不处理 vinext 对 `define` 注入的框架级缺陷（以 transform 插件规避，不改框架）。
- 不涉及 Tavern 嵌入模式的桥接逻辑（其 Worker 创建复用同一工厂路径，本次未单独验证 embed 流）。

## Tasks

- [x] T1: Registry 快照改为无条件拉取并按内容寻址复用 LKG — acceptance: snapshot-client 测试全绿；请求永不含调用方条件头；descriptor 未变化时不请求 Index (covers: S2)
- [x] T2: Worker 工厂参数化并由静态 Provider 提供 — acceptance: dev 下 Worker 构造成功且 URL 为服务器绝对路径 (covers: S2)
- [x] T3: trust root 共享模块 + Vite transform 内联 — acceptance: worker 依赖模块转换后 `process.env.NEXT_PUBLIC_…` 替换为字面量；Worker 侧 Registry 验签通过 (covers: S2; depends: T2)
- [x] T4: headless 全链路验证 — acceptance: current.json 200、Worker 创建、bootstrap 往返、页面无 alert (covers: S1; depends: T3)
