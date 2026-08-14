---
feature: workshop-vinext-auth-artifact-preview
status: delivered
updated: 2026-08-11
branch: dev-cf
commits: 579176488
---

# Workshop vinext Auth Artifact Preview

## Report

**What was built** — `preview:workshop:vinext-auth` 先构建 Workshop vinext
Cloudflare artifact，再以本地 Wrangler Worker 连接 Preview remote bindings 于 3001，
最后启动 Wiki vinext 于 3000 并通过既有 multi-zone rewrites 提供同源 Workshop 与
认证。运行期凭据仅以 `0600` 写入 artifact `.dev.vars`，所有退出路径清理；根编排器
固定端口、校验 Workshop 的成功 zone 响应，并拥有两棵进程树的信号与失败清理。
Preview public R2 CORS 已显式加入本地 3000 origin，Production 未改变。

**Verification** — PASS — 根命令真实启动后，3000 `/workshop` 为 Workshop zone；
61 个 CSS/JS 全部位于 `/workshop-static/**` 且返回 200，无 `/src/**`、`/@id/**`；
Registry current 为 200/schema v1/593 bytes；session 为 200，登录入口返回带 state
cookie 的 Discord 302。隔离 Chrome 中目录与登录页可用且 console 无 warning/error。
PASS — `pnpm check:affected`（42/42 tasks，3301 个 production sources module-boundary
验证）；verification 77/77；最终 shutdown 后 3000/3001 与两处 `.dev.vars` 均清理。
PASS — 独立 review 的 spec compliance、correctness、codebase consistency 三轴均
通过，无 critical finding。

## [S1] Problem

现有 `dev:workshop:vinext-auth` 将 Wiki 的 3000 origin 代理到 Workshop vinext
dev server。Workshop 的 HTML 使用 Vite 开发期根路径资源（例如 `/src/**`、
`/@id/**`），浏览器会从 Wiki origin 请求这些路径，而 Wiki 不拥有这些资源，最终
返回 404。通过修改 Vite `base`、`server.origin` 或额外代理 Vite 私有路径会耦合
vinext/Vite 的开发协议，且容易与 Wiki 自身资源冲突。

本地认证测试需要保持单一浏览器 origin：Wiki 提供登录与 session API，Workshop
页面和静态资源通过 Wiki 的既有 multi-zone rewrites 访问。Workshop 仍需使用
Cloudflare/vinext 产物，并复用 Preview 数据、R2 与密钥，但认证和站点 origin 必须
是 `http://127.0.0.1:3000`。

## [S2] Design

新增根命令 `preview:workshop:vinext-auth`，采用一次构建、无 HMR 的本地组合预览：

1. 启动前检查 `127.0.0.1:3000` 和 `127.0.0.1:3001`；任一端口被占用则失败，
   禁止 vinext/Vite 自动漂移端口。
2. Workshop 使用 `cloudflareDevelopmentEnvironment`：读取
   `.env.cloudflare.preview` 的 Preview 运行时配置，仅用
   `.env.cloudflare.development` 覆盖本地认证和公开站点 origin，并启用 Workshop
   zone。
3. 在同一隔离环境下通过 process env 准备 Cloudflare source、执行 `vinext build`；
   构建时不创建 `.dev.vars`，避免 vinext 把凭据复制进 artifact。仅在 Wrangler
   运行期间于 `dist/server/.dev.vars` 以 `0600` 独占创建运行时变量，再用生成的
   `dist/server/wrangler.json` 启动本地 `wrangler dev` 于 3001，使配置中的远程
   R2 binding 保持生效，结束时总是清理。
4. Preview public R2 CORS 期望策略允许同源入口
   `http://127.0.0.1:3000` 读取签名描述符固定的 Index；该规则仍通过既有显式
   plan/apply/readback 命令管理，Production 策略不变。
5. Wiki 使用 Cloudflare/vinext dev 于 3000，并显式设置
   `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`、
   `WORKSHOP_ZONE_ORIGIN=http://127.0.0.1:3001`。既有 rewrites 代理
   `/workshop`、`/workshop/**`、`/workshop-static/**`。
6. 根编排器通过 PATH 启动 pnpm，并以独立 process group 管理两个长驻进程树：任一
   失败或收到终止信号时停止另一棵进程树，并保留非零退出状态。Workshop 就绪必须
   通过 `/workshop` 的 `X-Daoyuan-Zone: workshop` 确认；Wiki 启动前再次预检 3000，
   且 Wiki Vite `strictPort` 禁止最后竞态导致端口漂移。

Workshop 构建产物使用 `/workshop-static/**` 的稳定资源路径，不代理 `/src/**`、
`/@id/**` 或其他 Vite 开发端点。每次运行命令先重新构建；源码变化后由开发者重启
命令，不增加文件监听重建器。

代码结构采用小范围复用：Workshop 的 Cloudflare development 环境解析和
`.dev.vars` 生命周期由共享 helper 拥有，现有 `dev:cloudflare` 与新的 artifact
preview runner 共用，避免复制密钥处理逻辑。正式 Preview/Production 构建、发布
和部署路径不变。

## [S3] Out of Scope

- 不为 Workshop artifact preview 提供 HMR 或文件监听重建。
- 不修改 Vite `base`、`server.origin`、HMR 协议或根资源路径。
- 不新增 `/src/**`、`/@id/**` 等开发端点代理。
- 不修改生产与远程 Preview 的部署配置、路由或凭据。
- 不执行真实 Discord OAuth 授权；本地验证覆盖登录入口、session 路由与 cookie
  可转发的同源代理链路。

## Tasks

- [x] T1: 实现 Workshop Cloudflare development runtime helper 与 artifact preview
  runner — acceptance: 使用 development + zone enabled 构建；Wrangler 从生成产物
  在固定 3001 启动；`.dev.vars` 独占创建且所有退出路径清理 (covers: S2)
- [x] T2: 实现根组合编排与命令迁移 — acceptance:
  `preview:workshop:vinext-auth` 构建后同时运行 Wiki vinext 与 Workshop artifact；
  3000/3001 占用时启动前失败；任一子进程退出会停止另一个；旧
  `dev:workshop:vinext-auth` 及 workspace 别名移除 (covers: S2; depends: T1)
- [x] T3: 补充最窄层测试和用户文档 — acceptance: 环境、命令契约与端口/进程
  行为由针对性测试覆盖；README/架构文档明确一次构建、无 HMR、Preview 资源与
  本地 origin 边界 (covers: S2; depends: T1, T2)
- [x] T4: 真实组合验证 — acceptance: 3000 `/workshop` 返回 Workshop zone；页面
  资源仅使用 `/workshop-static/**` 且成功；不存在 `/src/**`、`/@id/**` 请求；
  `/workshop-static/registry/v1/current.json` 经 route handler 从 Preview R2 返回有效
  current pointer；Workshop 目录进入可用状态；
  `/api/auth/discord/start` 与 `/api/auth/session` 非 404；3001 仅作为代理上游
  (covers: S2; depends: T1, T2)
  - Evidence: Workshop artifact 在 3001 构建并运行；`/workshop` 与抽样静态资源 200，
    浏览器观察到 60 个 CSS/JS 全部位于 `/workshop-static/_next/static/**`，无
    `/src/**`、`/@id/**` 且 console 无 error；Ctrl-C 后 3001 与 `.dev.vars` 已清理。
  - Evidence: Registry 请求已确认进入 route handler；Preview private R2 的 current
    pointer 存在。移除会禁用 remote bindings 的 Wrangler `--local` 后，3001 与经
    Wiki 转发的 3000 endpoint 都返回有效 593-byte schema v1 pointer。
  - Evidence: Preview public R2 CORS 已经授权写入并精确 readback 为 `VERIFIED`；实际
    Index GET 对 `Origin: http://127.0.0.1:3000` 返回匹配 ACAO。隔离 Chrome 从该
    origin 打开目录与登录页均成功，console 无 warning/error；session 为 200，完整
    登录入口返回带 state cookie 的 Discord 302。真实 Discord 授权按 S3 不执行。
  - Evidence: 经授权停止另一工作目录占用 3000 的 Wiki dev 后，本分支根命令完整
    拉起两棵进程树。3000 Workshop zone 返回 200；枚举到 61 个 CSS/JS，全部仅位于
    `/workshop-static/**` 且返回 200，无 `/src/**`、`/@id/**`；Registry 为 200、
    schema v1、593 bytes；session 为 200；登录 start 返回带 state cookie 的 Discord
    302。Ctrl-C 后 3000/3001 与 source/artifact `.dev.vars` 均清理。
- [x] T5: 独立 review — acceptance: 对 spec compliance、correctness、codebase
  consistency 分别给出结论，且无 critical finding (covers: S1, S2; depends: T3, T4)
