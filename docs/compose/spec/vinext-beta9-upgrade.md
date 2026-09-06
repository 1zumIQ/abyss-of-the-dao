---
feature: vinext-beta9-upgrade
status: in-progress
updated: 2026-09-06
branch: codex/vinext-beta9
---

# Vinext beta9 升级

## Report

## [S1] Problem

Wiki、Workshop 与 Check IP 仍使用 vinext beta5。现有补丁包含上游已接替的缓存与
parallel-slot 行为，也包含尚未被接替的预取、路由归属、浏览器图投影和 purge 失败检查。
直接升级版本或整份移植补丁会丢失行为或覆盖新版的缓存安全边界。

## [S2] Dependencies and patch ownership

- 根 catalog 固定 `vinext@1.0.0-beta.9`、`@vinext/cloudflare@1.0.0-beta.7` 与满足
  beta9 peer contract 的 `@vitejs/plugin-rsc@0.5.34`；其余依赖仅允许必要的传递解析变化。
- 通过 pnpm patchedDependencies 重新生成新版补丁，移除 beta5 补丁文件。
- 保留当前已提交 App Elements layoutIds 的 interception ownership、runtime-owned prefetch
  context（runtime 未就绪时返回 null）、preparedElements mounted-slot 兼容检查与 browser
  route manifest 投影。新 runtime 的 history、interception identity 与安全检查不回退。
- 投影保留 beta9 乐观导航新增读取的 route.paramNames，以及 layout 的 id、patternParts、
  rootBoundaryId；runtime bootstrap 校验必须要求 layouts Map。实际生成的浏览器 manifest
  应能供 loading-shell layout 复用与编码参数推导直接消费；其余服务端 graph 索引不恢复。
- 保留 Cloudflare purge 必须明确 `success: true` 的检查；拒绝畸形/失败结果，保留有限的
  数字错误码诊断，不增加重试器，不暴露 provider 消息。
- 保留应用原有 Cache-Control 的 no-transform 指令。beta9 的共享 header policy 替换会
  丢弃该指令，破坏 Registry current.json 与 Wiki 搜索响应的字节/强 ETag 交付契约；在
  applyCdnResponseHeaders 统一保留该正交指令，不保留旧 public/max-age、不改变 CDN 准入。
- 删除静态 RSC header 补丁、canonical client reuse helper 与旧 intercepted source-slot
  persistence，分别由上游 completed-response admission、canonical RSC 和 navigation
  planner 接替。测试验证外部行为，不以旧 helper 名称作为验收契约。
- 补丁 capability manifest 升至 schemaVersion 6，只列由项目补丁提供的五项能力，校验器
  固定 beta9。该 manifest 是 pnpm 安装内容，与 patch hash/lockfile 一起重建，只有本地构建
  校验器读取，不是浏览器、R2、数据库或 Workshop/Scripts 公共契约；陈旧安装失败并要求
  重装，不增加历史 reader。其他已发布业务协议、数据库与 durable state 不改变。

## [S3] CDN and ISR behavior

- Wiki、Workshop 的既有 cdnAdapter 配置启用上游生产构建 canonical RSC 与完整响应后的
  CDN 准入。普通完整导航不携带 client reuse/source router state；intercepted、mounted-slot
  及其他上下文请求继续保持独立身份并禁止共享缓存。
- 保留现有 Proxy、q-aware Markdown 协商、Vary: Accept、runtime enable flag、访问控制与
  URLs。采用 beta9 的安全规则：Proxy/Middleware 可匹配路径返回 no-store，包含 Wiki
  人物/设定详情与 Workshop 业务路径；不使用额外 patch、header 白名单或 Worker 重写绕过。
- 无 Proxy、无动态使用且完整结束的可缓存响应保留 CDN policy 与 Cache-Tag；动态使用、
  显式 private/no-store、Set-Cookie 或上下文变体不能获得共享缓存。
- 现有 Wrangler 发布命令继续使用无分类 manifest 的运行时准入。上游 adapter 可补充生成
  Wrangler 配置的版本 metadata；本次不接入实验性的两阶段探测、预热与切流。
- 公共发现文档和已有预取预算按真实 beta9 响应身份校验，HTML/Markdown/RSC 不混用。

## [S4] Verification and delivery

先验证实际安装包的补丁契约、interception/prefetch、manifest、purge 与 CDN 准入行为；
执行受影响检查、根 pnpm check、Cloudflare 与 Vercel 构建。用 Cloudflare 本地生产产物验证
Wiki 详情/列表、Gallery modal、前进后退、预取复用和响应缓存策略，以及 Workshop 既有
Cloudflare browser fixture。真实外部 CDN HIT 与发布行为留待独立部署授权，不作为本地
通过声明。所有验证退出后派发全新 reviewer；修复 critical findings 后复核。

基线 `0a816eb4e` 的公开 PreviewPanel 静态导入仅在 embed 分支使用的 Tavern picker，
使其 session 依赖进入普通页面，违反既有 public initial graph 门禁。沿用既有 next/dynamic
模式按需加载 picker；保留反馈、操作和非 embed panel 行为，恢复门禁后继续升级验证。
基线移动端 modal routing E2E 在封面状态直接点击 inert 正文链接；验收流程先通过现有
“展开详情”操作进入正文，人物/版本切换后按需重复，不强制点击隐藏内容或改变产品交互。
单一普通立绘的目标人物按既有规则移除不支持的 portrait 参数；返回支持该参数的源人物时
必须恢复原有选择。资源加载/错误占位视图尚未拥有立绘数据，不得发布 display-path 规范化。
Modal display-path 调度由 hook effect 所有，rerender/unmount 时取消旧 RAF/timeout 及重试，
避免未就绪或过期视图覆盖当前 URL。该修复保持既有 route/history storage 格式不变。
像素测试准备阶段只等待当前视口内仍挂载图片完成解码，不持有虚拟列表已移除节点或等待
屏幕外 lazy 图片；后续像素、背景可见性、布局和最终交接断言不放宽。本地没有周期点赞
数据时，依赖现有榜单条目的点击用例保留待验，不作为本地通过声明。

## [S5] Out of Scope

不 push、部署、预热、purge 远端缓存、修改 Cloudflare rules/资源、迁移数据库或发布 Scripts。
不迁移 Proxy 所有权、不引入新 CDN store/adapter、不放宽访问控制、不修改已发布业务格式。

## Tasks

- [x] T1: 升级依赖并迁移仍需保留的补丁 — acceptance: frozen install、补丁能力校验及保留行为回归通过，旧补丁与上游已替代实现删除 (covers: S2)
- [x] T2: 以新版行为验证 CDN/ISR 并更新运行时说明 — acceptance: canonical 请求、静态准入、动态/Proxy/上下文 veto 与 purge 失败传播具有通过证据 (covers: S3; depends: T1)
- [ ] T3: 完成构建、浏览器与独立审查 — acceptance: S4 检查有最终结果，关键导航/缓存回归通过，review 无未解决 critical findings (covers: S4; depends: T1, T2, T4, T5)
- [x] T4: 恢复基线 Tavern picker 的懒加载边界 — acceptance: 既有 public initial graph 回归通过，应用反馈行为保持 (covers: S4)
- [x] T5: 修复人物资源占位阶段的 URL 投影 — acceptance: pending/error 保留当前 portrait 状态，过期调度不再改写 URL，触屏前进/返回保留源人物选择 (covers: S4)
