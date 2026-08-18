---
feature: lore-cdn-client-navigation
status: delivered
updated: 2026-08-19
branch: preview-cf
commits: 9cfdce596, 2c57c7481
---

# 设定词条 CDN 客户端导航

## [S1] Problem

设定目录中的词条使用原生文档链接。点击时浏览器重新请求并替换完整 HTML，因而根布局、
目录与正文一起重载，而不是让 App Router 保留已挂载的设定布局并只提交目标词条 RSC。

直接改成 Next `Link` 仍不满足交付条件：Vinext 当前只按公开 URL pattern 判断 intercepted
route 的来源。根级 `(route-modal)` group 是 URL 透明的，其 source pattern 可以匹配 `/`；
因此并不属于该 group 的 Lore route 也会错误携带 `X-Vinext-Interception-Context`。该上下文
会把原本可由 Cloudflare CDN 缓存的 canonical RSC 变成隔离的 `no-store` 变体。
即便去掉错误的 interception context，Vinext 的普通点击还会发送
`X-Vinext-Client-Reuse-Manifest`，让服务端依据当前可见 layout 裁剪响应；该响应同样依赖
客户端状态，不能作为 canonical RSC 进入共享缓存。

## [S2] Design

- 设定目录词条使用 `Link prefetch={false}`。密集目录在 viewport、pointer、键盘 focus 或
  touch intent 下都不产生按词条数量增长的 RSC fan-out；点击只请求一次 canonical RSC，
  使用客户端导航并保留 `q` 查询参数。
- Vinext 的 manifest interception resolver 同时校验 URL pattern 与 route-group 所有权。
  当 interception 声明 `ownerLayoutId` 时，只有当前已提交页面的 App Elements metadata
  `layoutIds` 包含该 owner 才能产生 interception context；没有 owner 的既有规则继续按原
  pattern 语义工作。这里使用实际渲染 metadata，而不是把具体 route id 反查 pattern manifest，
  因为动态参数展开后的 route id 与 manifest pattern 并不具有相同身份。
- 普通与 middleware-rewrite 两条首跳解析使用同一所有权判据。当前已提交 metadata 无法
  证明 owner 时 fail closed 为非拦截导航，避免把 canonical 请求误标成上下文变体。
- 无 interception context 且无 mounted slot 的普通导航不发送 client reuse manifest，服务端
  返回完整 canonical RSC，客户端在提交阶段继续复用相同 layout；已私有化的 intercepted 或
  mounted 导航继续发送复用清单并获得裁剪响应。这样缓存身份不依赖可见客户端状态，也不把
  复用清单扩展成高基数 CDN `Vary` 维度。
- canonical RSC 继续使用既有浏览器再验证与一年 CDN policy；mounted/intercepted RSC 继续
  `Cache-Control: no-store`，不删除 variant header、不合并 cache key，也不让上下文响应进入
  公共缓存。
- 现有 Gallery、Rankings、Changelog 与 Share 的 route-modal URL、slot、History 和 dialog
  语义不变：它们的当前 route 仍包含 `(route-modal)` owner layout，因此继续产生正确的
  interception context。

## [S3] Verification

测试先锁定两个边界：密集目录词条必须是 demand-driven Next link；Vinext resolver 对同一个
根 source pattern，在 owner layout 缺失时返回 `null`、存在时返回当前 pathname，并保留
无 owner interception 的旧语义。生产 artifact 浏览器预算随后证明：空闲和 hover 目录均无
RSC fan-out；点击只请求目标词条；请求不携带 client reuse manifest、mounted slot 或
interception context；响应具有 canonical CDN policy；点击不产生新的 document request，
并在原页面 shell 内显示目标正文。

完成 focused tests、Wiki typecheck/lint、模块边界与 Cloudflare build。Local Wrangler 可以
证明真实点击选择了可缓存变体和正确响应头，但不能生成 Cloudflare edge 的
`CF-Cache-Status: HIT`；现网只读基线已证明相同 canonical RSC 重复请求为 HIT，新构建部署后
仍需用 edge 只读探针确认最终 HIT。

交付前证据（2026-08-18）：

- 4 个 focused test files 共 37 tests 通过；Wiki typecheck、lint、3398 个 production sources
  的 module boundaries 与 Cloudflare build 通过。
- production artifact 上 Wiki prefetch budget 与 Gallery modal routing 共 13 个 Chromium
  mobile E2E 通过；目标 Lore 点击是 1 个无上下文 RSC、0 个 Document 请求。
- 现网只读 canonical RSC 探针在同一 URL 上依次返回 `CF-Cache-Status: MISS`、`HIT`，第二次
  `Age: 1`；两次均保留一年 `CDN-Cache-Control`。该证据确认 cache key/policy 可命中，不代表
  未部署的新 artifact 已在 edge 生效。

## [S4] Implementation journey

- 从原生 `<a>` 触发 Document navigation 定位到目录链接所有权，把词条迁移为
  demand-driven Next link，避免密集目录的预取 fan-out。
- 初版客户端导航暴露了根级 URL-transparent route group 的错误 interception 匹配；修复由
  当前 App Elements metadata 的 `layoutIds` 证明 owner，而不是只匹配公开 URL。
- 验证发现即使没有 interception context，普通导航携带的 client reuse manifest 仍会使响应
  依赖客户端可见布局并落入 `no-store`；最终让 canonical 导航请求完整、可共享缓存的 RSC，
  上下文导航继续请求私有裁剪响应。
- Gallery 回归测试捕获了把具体动态 route id 与 manifest pattern 当成同一身份的错误；最终
  直接使用已提交渲染树的 metadata，避免反查和路径特例。

## [S5] Independent review

新鲜 reviewer 独立审查
`dfa7455b65bc0e96b8a172015c7bcebe15b547bf..2c57c7481af504b931a669d3ec7eb506b23b4b4a`，
结论为无 findings。审查覆盖链接导航、interception/mounted/reuse 请求身份、动态 route id 与
manifest pattern 边界、middleware rewrite、RSC cache policy、Vinext patch 完整性以及现有
modal/history 行为；独立重跑 focused tests 为 37/37，并额外证明合法 interception context 的
Lore RSC 返回 `Cache-Control: no-store` 且不携带共享 CDN 缓存头。

reviewer 未重复运行完整 Cloudflare build 与 13 个浏览器 E2E；这些证据来自交付前验证并由
源码和产物交叉核对。新 artifact 未部署，部署后的 edge HIT 仍需只读探针确认。

2026-08-19 的后续审查发现：runtime 尚未注册 owner-aware resolver 时，旧 manifest fallback
缺少当前 `layoutIds` 仍会继续解析 interception。修复删除该无权威证据的重复解析路径；shim
只接受 runtime 解析结果，runtime 不可用或返回 `undefined` 时 fail closed 为 `null`。新增测试
覆盖只有 bootstrap、尚无 runtime resolver 的窗口，并继续由既有测试覆盖 owner 内外、
middleware rewrite、ownerless interception 与 canonical client reuse 边界。

后续修复验证为 focused tests 38/38、Wiki 全套 1577 tests、typecheck、目标 lint、Vinext patch
校验与 Cloudflare build 通过；构建已消费更新后的 patch 与 lockfile。未重复运行
production artifact 浏览器预算、线上 edge 探针或部署。

## [S6] Out of scope

- 不部署、不推送、不 purge 或预热 Cloudflare cache，不修改 DNS、Worker route 或缓存规则。
- 不把 mounted/intercepted RSC 改为 public cache，不移除 route modal，不改变公开 URL。
- 不把所有 Wiki 文档链接批量迁移为客户端导航；本切片只修复用户触发问题的设定目录词条
  和造成其 CDN BYPASS 的通用框架所有权缺陷。
- 不引入新的链接组件、缓存存储、路径白名单、UA 分支或定时器。

## Tasks

- [x] T1: 增加词条链接与 interception owner 回归 — acceptance: 现有实现分别因原生文档链接和忽略 owner layout 而失败 (covers: S2, S3)
- [x] T2: 让目录词条使用按需客户端链接，并让 Vinext 按 route layout ownership 解析 interception、按上下文边界发送 client reuse manifest — acceptance: 点击使用客户端导航，非 modal Lore route 请求完整 canonical RSC，modal surface 的私有裁剪与交互语义保持 (covers: S1, S2; depends: T1)
- [x] T3: 验证 canonical CDN 变体与导航预算 — acceptance: focused tests、Wiki checks、模块边界、Cloudflare build 和 production-artifact 浏览器预算通过；本地明确记录 edge HIT 的外部验证边界 (covers: S3; depends: T2)
- [x] T4: 完成独立审查与交付记录 — acceptance: 新鲜 reviewer 对 spec、正确性和代码库一致性无未解决 blocking finding，文档记录 reviewed commits 与证据 (covers: S3, S5; depends: T3)
