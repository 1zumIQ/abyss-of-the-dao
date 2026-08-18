---
feature: lore-cdn-client-navigation
status: in-progress
updated: 2026-08-18
branch: preview-cf
commits: pending
---

# 设定词条 CDN 客户端导航

## [S1] Problem

设定目录中的词条使用原生文档链接。点击时浏览器重新请求并替换完整 HTML，因而根布局、
目录与正文一起重载，而不是让 App Router 保留已挂载的设定布局并只提交目标词条 RSC。

直接改成 Next `Link` 仍不满足交付条件：Vinext 当前只按公开 URL pattern 判断 intercepted
route 的来源。根级 `(route-modal)` group 是 URL 透明的，其 source pattern 可以匹配 `/`；
因此并不属于该 group 的 Lore route 也会错误携带 `X-Vinext-Interception-Context`。该上下文
会把原本可由 Cloudflare CDN 缓存的 canonical RSC 变成隔离的 `no-store` 变体。

## [S2] Design

- 设定目录词条复用现有 `IntentPrefetchLink`：初始 `prefetch={false}`，只在 pointer、键盘
  focus 或 touch intent 后启用 Next 的自动预取。密集目录在空闲状态不产生按词条数量增长
  的 RSC fan-out；点击使用客户端导航并保留 `q` 查询参数。
- Vinext 的 manifest interception resolver 同时校验 URL pattern 与 route-group 所有权。
  当 interception 声明 `ownerLayoutId` 时，只有当前 route 的 manifest `layoutIds` 包含该
  owner 才能产生 interception context；没有 owner 的既有规则继续按原 pattern 语义工作。
- 普通与 middleware-rewrite 两条首跳解析使用同一所有权判据。当前 route 无法在 manifest
  中证明 owner 时 fail closed 为非拦截导航，避免把 canonical 请求误标成上下文变体。
- canonical RSC 继续使用既有浏览器再验证与一年 CDN policy；mounted/intercepted RSC 继续
  `Cache-Control: no-store`，不删除 variant header、不合并 cache key，也不让上下文响应进入
  公共缓存。
- 现有 Gallery、Rankings、Changelog 与 Share 的 route-modal URL、slot、History 和 dialog
  语义不变：它们的当前 route 仍包含 `(route-modal)` owner layout，因此继续产生正确的
  interception context。

## [S3] Verification

测试先锁定两个边界：密集目录词条必须是意图触发的 Next link；Vinext resolver 对同一个
根 source pattern，在 owner layout 缺失时返回 `null`、存在时返回当前 pathname，并保留
无 owner interception 的旧语义。生产 artifact 浏览器预算随后证明：空闲目录无 RSC fan-out；
一次 intent 只请求目标词条；请求不携带 mounted slot 或 interception context；响应具有
canonical CDN policy；点击不产生新的 document request，并在原页面 shell 内显示目标正文。

完成 focused tests、Wiki typecheck/lint、模块边界与 Cloudflare build。Local Wrangler 可以
证明真实点击选择了可缓存变体和正确响应头，但不能生成 Cloudflare edge 的
`CF-Cache-Status: HIT`；现网只读基线已证明相同 canonical RSC 重复请求为 HIT，新构建部署后
仍需用 edge 只读探针确认最终 HIT。

## [S4] Out of scope

- 不部署、不推送、不 purge 或预热 Cloudflare cache，不修改 DNS、Worker route 或缓存规则。
- 不把 mounted/intercepted RSC 改为 public cache，不移除 route modal，不改变公开 URL。
- 不把所有 Wiki 文档链接批量迁移为客户端导航；本切片只修复用户触发问题的设定目录词条
  和造成其 CDN BYPASS 的通用框架所有权缺陷。
- 不引入新的链接组件、缓存存储、路径白名单、UA 分支或定时器。

## Tasks

- [ ] T1: 增加词条链接与 interception owner 回归 — acceptance: 现有实现分别因原生文档链接和忽略 owner layout 而失败 (covers: S2, S3)
- [ ] T2: 让目录词条复用意图预取链接并让 Vinext 按 route layout ownership 解析 interception — acceptance: 点击使用客户端导航，非 modal Lore route 不再发送 interception context，modal surface 语义保持 (covers: S1, S2; depends: T1)
- [ ] T3: 验证 canonical CDN 变体与导航预算 — acceptance: focused tests、Wiki checks、模块边界、Cloudflare build 和 production-artifact 浏览器预算通过；本地明确记录 edge HIT 的外部验证边界 (covers: S3; depends: T2)
- [ ] T4: 完成独立审查与交付记录 — acceptance: 新鲜 reviewer 对 spec、正确性和代码库一致性无未解决 blocking finding，文档记录 reviewed commits 与证据 (covers: S3; depends: T3)
