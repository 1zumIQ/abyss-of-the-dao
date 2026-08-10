---
feature: workshop-client-dependency-isolation
status: delivered
updated: 2026-08-10
branch: compose/workshop-cloudflare-flagship
commits: aebac6f43c272f8f2fb515b75422cd39a3fb5f24..f23ce6f041f517a288acf99d706b15c203515955
---

# Workshop Client Dependency Isolation

## Report

**What was built** — Workshop consumer 的 `not-found` 特殊入口现在使用独立 public entry，三类 pinned recovery 页面按实际 URL 动态加载；版本 README 的 `react-markdown` 也只在用户展开并实际渲染说明时加载。由 Turbopack chunk 布局触发的 directory 初始依赖污染已消除。

扫描同时发现并修复了 Preview action 与两个 admin HTTP adapter 的三处既有混合 root barrel 导入；相应精确入口已登记到模块边界配置。公开 URL、404 恢复、Registry 契约、Markdown 安全输出与 admin 错误语义均未改变。

**Verification** — `pnpm --filter @daoyuan/workshop build:vercel` 通过两次全新 production build；`verify:next-build-budgets --assume-fresh` 显示 directory 与 configurations forbidden dependencies 均为 none；全 page client-reference manifest 扫描未发现七类受关注重依赖进入任何 page 初始 entry；Wiki route runtime boundary 扫描保持预期。`pnpm check` 42/42 Turbo tasks 通过，包含 Workshop 438 files / 3372 tests、verification 7 files / 71 tests、全仓 typecheck、lint、测试与 3300 production sources 模块边界验证。独立审查对规格符合性、正确性和代码库一致性均无 findings。

**Journey log**

- 同一 SHA 的两个干净构建产生不同 route chunk 归属，证明问题来自静态客户端图与 Turbopack 分块交互，而非预算工具误报。
- `not-found` 虽只命名导入一个 barrel export，仍通过恢复组件静态连接全部详情页；仅替换 import path 不足以隔离依赖，恢复分支本身也必须动态加载。
- 全仓边界测试暴露三处同类既有 root barrel 导入，改为正式登记的精确 public entry 后一并清零。

## [S1] Problem

Workshop 的 consumer `not-found` 客户端入口静态聚合所有公开详情恢复页面，使仅由详情页使用的 `react-markdown` 可能因 Turbopack chunk 布局进入公开目录的初始 JavaScript。相同源码的不同干净构建可能得到不同 chunk 归属，导致生产构建边界校验不稳定，并存在其他详情依赖横向污染轻量路由的同类风险。

## [S2] Design

公开路由特殊文件只导入自己实际渲染的窄入口，不通过聚合 barrel 连接其他页面。404 恢复入口保留现有 pathname 解码、Registry pinned recovery 和 fallback 行为，但按匹配到的 publisher、package 或 exact-release URL 动态加载唯一对应的客户端页面。既有 Preview action 与 admin HTTP adapter 的非所有者 root barrel 导入也改用边界配置登记的精确 public entry，避免客户端或服务端图横向扩张。

版本 README 的 Markdown 渲染器在版本内容展开且存在可渲染 preview 时才加载；空说明、分页文本、按钮、错误和可访问性语义保持不变。生产构建必须继续证明 directory 与 configurations 初始 JavaScript 不含其既有禁止依赖，并检查其他路由没有出现同类非所有者重依赖。

## [S3] Out of Scope

不修改公开 URL、Registry 数据契约、404 恢复规则、Markdown 输出与安全策略，也不调整构建预算阈值或依赖版本。

## Tasks

- [x] T1: 隔离 consumer 特殊入口与详情恢复页面 — acceptance: directory 初始入口不再因 not-found 静态图包含任一详情恢复页面，三类 404 pinned recovery 行为继续通过（covers: S2）
- [x] T2: 延迟加载版本 Markdown 渲染器 — acceptance: `react-markdown` 只在版本说明实际渲染时请求，现有 Markdown 行为保持通过（covers: S2）
- [x] T3: 修复并验证同类依赖污染 — acceptance: 现有 Preview 与 admin adapter 的混合 root barrel 违规清零；干净 Vercel production build 的 Workshop 结构边界通过，既有 forbidden markers 在轻量路由中均无违规，相关测试、类型检查和 lint 通过（covers: S2; depends: T1, T2）
