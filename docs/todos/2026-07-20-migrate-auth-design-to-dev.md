# TODO：将嵌入认证设计迁移到 `dev`

- 状态：已完成
- 记录日期：2026-07-20
- 完成日期：2026-07-20
- 来源提交：`0ff0015e7ff71a366adb086a66435b2e79195f1f`（`feat: implement partitioned cookie support for cross-site embed authentication with fallback sync`）
- 目标分支：`dev`
- 记录时的目标基线：`060e08ebdac3456fbbcc3c0ccb4603378f081678`
- 实际迁移基线：`71221427db7db59c8d6d1477294c24ad75011766`

## 目标

在 `dev` 当时的最新架构上重新落地来源提交中的 auth 设计与行为契约。迁移对象是认证设计，不是对来源提交做整包 cherry-pick；实施前必须重新确认 `dev` 的模块边界、测试框架和已有认证改动。

## 需要迁移的设计

- 主站会话与第三方 iframe 的 partitioned fallback 会话分工，以及主会话优先的读取规则。
- `PUT /api/auth/embed/fallback`：只从已验证的主会话同步同一个 token；主会话无效时清除陈旧 fallback，禁止反向提升 fallback。
- `DELETE /api/auth/embed/fallback`：继续作为显式清退当前分区 fallback 的兼容接口。
- Storage Access 授权后的 fallback 同步，以及顶层页面刷新、活动 Storage Access 重置后的被动会话恢复。
- OAuth 完成时必须等待登录前的同步探测结束，再同步当前主会话，避免旧账号的延迟 `Set-Cookie` 覆盖新账号。
- Cookie、路由和会话响应继续遵守 `HttpOnly`、`Secure`、`SameSite=None`、`Partitioned` 与 `private, no-store` 契约。

## 来源范围

- `apps/wiki/src/modules/auth/client/AuthProvider.tsx`
- `apps/wiki/src/modules/auth/session/server/session.ts`
- `apps/wiki/src/app/api/auth/embed/fallback/route.ts`
- 对应的 server exports、组件测试、route/session 测试与 embed 集成测试
- `e2e/partitioned-embed-session.spec.ts`
- [`docs/architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md)

## 迁移要求

- 以迁移时 `dev` 的代码为准，复用其现有模块结构；不要恢复已经被 `dev` 淘汰的目录或测试写法。
- 按 `dev` 当前的 Vitest 约定重写测试，不直接搬回 Jest 专用代码。
- 保持现有 URL、OAuth、会话、logout、embed grant 和浏览器来源校验契约不变，除非另有明确决策。
- 先比较来源提交与 `dev` 的 merge base，逐项映射 auth 行为，避免把来源提交中的无关内容带入 `dev`。

## 完成条件

- fallback 同步、无有效主会话时的清理、主会话优先读取均有服务端测试。
- 覆盖“旧主会话同步请求尚未完成，OAuth 已切换到新账号”的竞态回归。
- 覆盖已有 Storage Access、Storage Access 被拒绝、popup 结果通道不可用和顶层页面刷新后的恢复路径。
- 浏览器测试通过真实 `Set-Cookie` 与后续请求的 `Cookie` 头验证 partitioned Cookie，而不是用内存布尔值模拟持久化。
- `dev` 的聚焦测试、typecheck、lint 与相关浏览器测试全部通过。
- 迁移完成后更新或删除本 TODO，避免它长期失真。

## 实施结果

- 复用 `@daoyuan/auth/session/server` 已有的 primary-only source policy，在 Wiki adapter 中提供语义化的主会话读取入口，没有把来源提交迁移前的 session 实现复制回 app。
- 新增 `PUT /api/auth/embed/fallback`，只同步已验证主会话的原 token；无有效主会话时返回 `401` 并清除当前分区 fallback，保留 `DELETE` 兼容接口。
- Storage Access 恢复流程改为同步 partitioned fallback；OAuth 完成路径会等待登录前探测结束并再次同步当前主会话，避免旧账号响应最后写入。
- 按 Vitest 约定迁移 route、session、composition 与 embed integration 覆盖；新增真实浏览器 `Set-Cookie` / `Cookie` 头 CHIPS 持久化测试。Safari 的 per-page Storage Access 生命周期由 Vitest 覆盖，真实 Cookie 持久化由 Chromium Playwright 覆盖，不声明 Playwright WebKit 的 CHIPS 能力。
- 已通过 Wiki auth 聚焦测试、共享 Auth 测试、root/Wiki typecheck、root/Wiki lint、模块边界检查及相关 Playwright 测试。
