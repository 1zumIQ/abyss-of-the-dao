---
feature: workshop-client-dependency-isolation
status: in-progress
updated: 2026-08-10
branch: compose/workshop-cloudflare-flagship
commits: 5e11328c6979fbbcd5994a2cc920fb73ed4b7acf..HEAD
---

# Workshop Client Dependency Isolation

## Report

## [S1] Problem

Workshop 的 consumer `not-found` 客户端入口静态聚合所有公开详情恢复页面，使仅由详情页使用的 `react-markdown` 可能因 Turbopack chunk 布局进入公开目录的初始 JavaScript。相同源码的不同干净构建可能得到不同 chunk 归属，导致生产构建边界校验不稳定，并存在其他详情依赖横向污染轻量路由的同类风险。

## [S2] Design

公开路由特殊文件只导入自己实际渲染的窄入口，不通过聚合 barrel 连接其他页面。404 恢复入口保留现有 pathname 解码、Registry pinned recovery 和 fallback 行为，但按匹配到的 publisher、package 或 exact-release URL 动态加载唯一对应的客户端页面。既有 Preview action 与 admin HTTP adapter 的非所有者 root barrel 导入也改用边界配置登记的精确 public entry，避免客户端或服务端图横向扩张。

版本 README 的 Markdown 渲染器在版本内容展开且存在可渲染 preview 时才加载；空说明、分页文本、按钮、错误和可访问性语义保持不变。生产构建必须继续证明 directory 与 configurations 初始 JavaScript 不含其既有禁止依赖，并检查其他路由没有出现同类非所有者重依赖。

## [S3] Out of Scope

不修改公开 URL、Registry 数据契约、404 恢复规则、Markdown 输出与安全策略，也不调整构建预算阈值或依赖版本。

## Tasks

- [ ] T1: 隔离 consumer 特殊入口与详情恢复页面 — acceptance: directory 初始入口不再因 not-found 静态图包含任一详情恢复页面，三类 404 pinned recovery 行为继续通过（covers: S2）
- [ ] T2: 延迟加载版本 Markdown 渲染器 — acceptance: `react-markdown` 只在版本说明实际渲染时请求，现有 Markdown 行为保持通过（covers: S2）
- [ ] T3: 修复并验证同类依赖污染 — acceptance: 现有 Preview 与 admin adapter 的混合 root barrel 违规清零；干净 Vercel production build 的 Workshop 结构边界通过，既有 forbidden markers 在轻量路由中均无违规，相关测试、类型检查和 lint 通过（covers: S2; depends: T1, T2）
