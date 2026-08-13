---
feature: workshop-direct-origin-auth-testing
status: delivered
updated: 2026-08-13
branch: preview-cf
commits: 58e8c9eac34ae75a2fefc98b2459ca0dba709c93..02546b01ca7f1e1231ecc0eadfde5c487a092d80
---

# Workshop Direct-Origin Auth Testing

## Report

**What was built** — Workshop 现在允许 Development 的精确 3001 loopback origin 与 Preview
的 HTTPS self-origin 发起同源 browser mutation，同时保留规范 Wiki origin。Production、
非法/冲突环境、HTTP Preview、错误端口和跨源请求继续失败关闭；session、profile、处罚、
RBAC 与业务 capability 仍完整执行。

Workshop 新增只读 `/workshop/api/auth/session`，使 Development/Preview 直连页面能够识别
手工注入的合法环境 Cookie。共享 browser Auth 仅在默认 `/api/auth/session` 返回 `404` 时
回退到该同源端点；Production 不暴露该端点，Wiki 默认行为不变。README 与架构事实源已
同步记录手工 Cookie、OAuth 和 access-gate 边界。

**Verification** — `pnpm --filter @daoyuan/auth exec vitest run
src/browser/default-adapters.test.ts` PASS（20 tests）；Workshop 三个定向测试文件 PASS
（93 tests）；Auth 全量 PASS（211 tests）；Workshop unit PASS（443 files / 3422 tests）；
Auth/Workshop typecheck 与 lint PASS；`pnpm validate:module-boundaries` PASS（3312 sources）；
`pnpm --filter @daoyuan/workshop build:cloudflare` PASS。3001 HTTP 实证确认 session endpoint
返回 current v2/no-store、同源 POST 越过 origin guard、错误端口返回 `403`；agent-browser
确认页面非空、关键导航存在且当次验证无 error overlay/page error。实现提交的 pre-commit
门禁 PASS（42/42 affected tasks，含完整测试与模块边界）。独立 reviewer 对 spec compliance、
correctness、codebase consistency 均给出 PASS，无 critical finding。

**Journey log**

- 旧的 3001 进程运行已构建 artifact，不会吸收源码改动；Cloudflare build 后改用仓库的
  environment-aware development command 完成运行态验证。
- 直接运行 `wrangler dev --local` 因 Hyperdrive 缺少本地连接串而失败；既有开发编排会从
  受控环境文件提供该连接并正确启动 vinext。
- 开发服务器与完整 pre-commit 测试并行会触发 vinext HMR/临时 tsconfig 噪声；浏览器验证
  在门禁前完成，审查前已停止服务器，后续验证与 review 严格串行。

## [S1] Problem

Workshop 的 development 直连入口 `http://127.0.0.1:3001` 与 Preview 直连入口能读取
公开页面，也能在服务端看到手工注入的合法会话 Cookie，但无法完成真实的本地开发测试：

- 浏览器 mutation guard 只接受 `PUBLIC_SITE_ORIGIN`（Wiki 用户入口），因此从 Workshop
  直连页面发出的编辑、提交、审核和管理写请求会以 `403` 拒绝。
- Workshop 的 browser Auth facade 固定读取 Wiki 拥有的 `/api/auth/session`；直连
  Workshop 不拥有该路由，所以客户端会把已经通过 Cookie 验证的用户显示为未登录，
  并阻止依赖客户端会话快照的数据加载。

开发者需要在 development 或 Preview 的 Workshop origin 手工写入一枚由相同环境密钥
签发的 Cookie，然后直接测试完整的 Workshop 编辑和审核流程。现有 Wiki 同源入口必须
继续工作，Production 的 direct-origin mutation 边界不能随之放宽。

## [S2] Design

### Direct-origin mutation policy

保留 `PUBLIC_SITE_ORIGIN` 作为所有环境都接受的规范 mutation origin，并增加严格的
非生产 direct-origin 分支：

- `development`：额外接受 `http://127.0.0.1:3001` 与
  `http://localhost:3001`。
- `preview`：额外接受当前请求自身的 canonical HTTPS origin，以覆盖稳定 Preview
  域名和 Provider 生成的 Preview deployment 域名。
- `production`、环境缺失、环境冲突或非法环境值：不接受 direct origin。

direct-origin 分支同时要求请求 `Origin` 精确等于获准的 direct origin；若
`Sec-Fetch-Site` 存在，仍必须精确为 `same-origin`。它不接受跨源请求、HTTP Preview、
任意 development 端口或无 `Origin` 的 browser mutation。规范 Wiki origin 的既有行为
保持不变。

该变化只扩展 CSRF 来源策略，不改变 Workshop zone enable flag、Preview access flag、
Cookie 解密、session source 优先级、profile provisioning、publisher identity、处罚状态、
角色或 capability 检查。编辑仍要求合法 session 和作者权限，审核仍要求 moderator/admin
权限。唯一的 access-gate 例外是下述只读 session introspection 本身；它只能回显请求 Cookie
的认证状态，不能访问 Workshop 页面、数据或 mutation。

### Workshop session introspection

Workshop 新增只读 `GET /workshop/api/auth/session`，复用共享 Auth session codec 和
verifier，从 primary/embed 固定优先级读取当前请求 Cookie，并返回当前版本的
`AuthSessionResponse` envelope。响应始终 `private, no-store`、`nosniff`；缺失或非法
Cookie 返回已编码的 unauthenticated response，运行时配置非法返回 `503`，Production 返回
`404`。该端点不签发、刷新、清除或迁移 Cookie，也不提供 OAuth、avatar proxy 或 DPoP
授权。

共享 browser Auth 默认 adapter 增加可选的 session fallback endpoint。默认配置仍只读取
`/api/auth/session`，Wiki 行为不变；Workshop 配置
`/workshop/api/auth/session` 作为仅在默认 session endpoint 返回 `404` 时使用的 fallback。
因此 Wiki 用户入口继续使用 Wiki 的完整 session response，而 development/Preview 直连
入口会在本地路由缺失后读取 Workshop introspection endpoint，识别手工注入的合法 Cookie。
其它失败状态不得触发 fallback，避免掩盖认证、权限或服务故障。

### Documentation and verification

Workshop README 与稳定架构文档明确：development/Preview direct origin 是手工 Cookie
开发测试入口；OAuth 登录仍由 Wiki 独占；Production direct mutation 仍失败关闭。测试在
最窄层覆盖 origin 环境矩阵、session fallback 条件、Workshop session response 和既有
规范 origin 回归；类型检查、lint 与 Workshop/Auth 定向测试作为交付门禁。

## [S3] Out of Scope

- 不在 Workshop direct origin 实现 Discord OAuth、登录弹窗成功链路、logout、avatar
  proxy、Cookie 签发或 Cookie 安全属性降级。
- 除只读 session introspection 自身外，不绕过 Preview access flag、Workshop profile、处罚、
  RBAC、审核角色或任何业务 capability。
- 不放开 Production direct-origin mutation，也不改变 Production/Preview 域名、路由、部署
  或远端配置。
- 不改变 Blob/R2、数据库、Registry、Workflow、持久化 schema 或跨进程 JSON contract。
- 不保证只启动 3001、完全不启动 Wiki 时的 OAuth 或图片上传 callback；本功能只保证手工
  Cookie 下的 Workshop 页面会话识别和浏览器鉴权 API mutation 可用。

## Tasks

- [x] T1: 扩展 browser mutation guard 的 development/Preview direct-origin policy 并补充
  环境矩阵回归测试 — acceptance: development 的 3001 loopback 与 Preview HTTPS self-origin
  通过；Production self-origin、Preview HTTP、其它 development 端口、跨源和非法环境失败；
  规范 `PUBLIC_SITE_ORIGIN` 继续通过 (covers: S2)
- [x] T2: 增加 Workshop session introspection endpoint 和 codec/verifier 测试 — acceptance:
  合法手工 Cookie 返回 authenticated current-version envelope；缺失/非法 Cookie 返回明确的
  unauthenticated envelope；配置错误返回 `503`；Production 返回 `404`；响应禁止缓存
  (covers: S2)
- [x] T3: 为共享 browser Auth adapter 增加 opt-in session fallback，并由 Workshop 启用 —
  acceptance: 默认 session endpoint 成功时不请求 fallback；仅默认 endpoint `404` 时请求
  `/workshop/api/auth/session`；401/403/5xx/无效响应不 fallback；Wiki 默认行为不变
  (covers: S2; depends: T2)
- [x] T4: 更新 Workshop README 与稳定架构事实源 — acceptance: 文档明确
  development/Preview direct-origin 手工 Cookie 测试、Production 失败关闭及 OAuth/RBAC
  不变 (covers: S2; depends: T1, T2, T3)
- [x] T5: 运行定向测试、typecheck、lint 与可行的本地 HTTP 实证 — acceptance: 所有相关命令
  PASS，或将无法执行的外部/凭据依赖验证准确记录为未验证 (covers: S2; depends: T1, T2, T3)
- [x] T6: 独立 review — acceptance: reviewer 分别确认 spec compliance、correctness 与
  codebase consistency，且无 critical finding (covers: S2; depends: T4, T5)
