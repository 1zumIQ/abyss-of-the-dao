# ADR：Workshop Production 使用 Vercel Flags 控制内测准入

> 状态：Accepted historical；provider 与环境范围已由 2026-08-10 修订
>
> 日期：2026-07-25
>
> 详细规格：[`../architecture/workshop-production-access-gate.md`](../architecture/workshop-production-access-gate.md)
>
> 部署上位 ADR：[`2026-07-16-monorepo-turborepo-multi-zone.md`](./2026-07-16-monorepo-turborepo-multi-zone.md)
>
> 认证事实源：[`../architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md)

> 2026-09-11 状态补充：Cloudflare 生产已全量放行有效 Discord 会话；只读核验的 flag
> 默认 `on=true`，无账户定向规则。本文内测名单与默认拒绝描述保留为历史背景，不能用于
> 判断当前线上权限。核验依据与仍保留的认证/准入机制见
> [当前准入规格 §0](../architecture/workshop-production-access-gate.md#0-当前线上状态与核验依据)。

> 2026-08-10 修订：当前门禁同时覆盖 Preview 与 Production；Vercel 继续使用
> Vercel Flags，Cloudflare 使用原生 Flagship binding，两端都直接以 verified raw
> Discord ID targeting。当前事实源见
> [`workshop-production-access-gate.md`](../architecture/workshop-production-access-gate.md)
> 与
> [`workshop-cloudflare-flagship-access`](../compose/spec/workshop-cloudflare-flagship-access.md)。
> 本文以下 Vercel-only、Production-only 内容保留为历史决策背景，不再描述当前完整实现。

> 2026-07-27 临时执行状态：质量整改期间，Wiki、Workshop 与 Scripts 均关闭
> `main` 自动 Production。本文保留内测准入的目标设计，但发布序列与 D-013
> 暂停执行；只有
> [`workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
> 的门禁完成并再次获得显式授权后才能恢复。现有 deployment 不受该配置变更影响。
>
> 2026-07-28 的
> [`workshop-monitoring-layering`](./2026-07-28-workshop-monitoring-layering.md)
> 决策进一步将精确的
> `GET|HEAD /workshop/api/registry/packages` 定义为匿名 L1 用户可用性读取。
> 该只读例外取代本文对应的门禁范围；其它 Registry 路径和方法继续失败关闭。

## Context

Workshop 当前有三层相互独立的上线门禁：

1. Workshop 与 Wiki 只有在 `DAOYUAN_WORKSHOP_ZONE_ENABLED` 严格等于
   `true` 时才物化 Workflow runtime 或注册 Multi-Zone rewrite；
2. `apps/workshop/vercel.json` 当前允许 `dev` 自动部署 Preview，但明确禁止
   `main` 自动部署 Production；
3. Workshop 消费者目录与本地预览目前按公开产品设计，页面和 Registry 读取
   不要求 Workshop profile 或 RBAC。

2026-07-25 对 Vercel 只读核验得到的 Production 基线是：

- Wiki 当前有一个 READY Production deployment，但主域 `/workshop` 仍由 Wiki
  返回 `404` 与 `X-Daoyuan-Zone: wiki`；
- Wiki Production 尚未配置 `WORKSHOP_ZONE_ORIGIN`，因此即使单独存在 enable
  变量也无法注册 Workshop rewrite；
- Workshop 当前最新 READY deployment 是 Preview；`main` 触发的 Production
  deployment 被项目内 `vercel.json` 明确取消；
- Workshop Production runtime 变量已经存在，但尚未接入 Vercel Flags，环境
  变量列表中没有 `FLAGS`；
- Workshop Project 已绑定规范 Production upstream
  `workshop.daoyuan.mayuworld.com`，Vercel Project Domains API 返回
  `verified: true`；
- `vercel env ls production` 只列 Project-level 变量，不能据此判断 Team
  Shared Environment Variables 是否缺失。Shared Environment Variables API
  已确认 Production `DAOYUAN_AUTH_SESSION_SECRET` 与
  `DAOYUAN_AUTH_ORIGIN` 均为 encrypted，并同时链接 Wiki 与 Workshop 两个
  Project；本次不需要恢复或轮换 session secret；
- Wiki 已配置手动 `0% → 10% → 100%` Rolling Release，但 `0%` canary
  仍可通过 Vercel 的强制 canary 查询参数访问，因此 rollout 只负责流量切换，
  不能替代 Workshop 自身的准入门禁。

现有 zone enable flag 是构建/部署级开关，只能整体开启或关闭，不能让
Production 中少量 Discord 用户先行使用。Workshop profile 又只在第一次持久化
写操作时惰性创建；把准入依赖 profile 会造成尚未获准用户无法先建立准入身份的
循环。`moderator`、`admin` RBAC 也表达高风险业务权限，不应被复用为产品内测
名单。

产品希望把 `dev` 合并到 `main` 并上线 Production，但 Production Workshop
仍只对即时维护的少量 Discord ID 开放。未登录用户继续看到完整 Workshop
shell 和“创意工坊正在准备”主体，保留左上角设置入口及既有 Discord 登录；
已登录但不在名单中的用户看到无权限状态。

## Decision drivers

- 修改范围小、行为稳定，并能在 Workshop 稳定开放后完整删除；
- 名单可以即时增删，不要求重新构建或部署；
- 不增加数据库、profile bootstrap、第二套角色或长期同步任务；
- 只信任服务端验证后的 Discord session，不接受客户端自报身份；
- 准入与现有 profile/RBAC 完全独立；
- 保留现有 Workshop layout、设置弹窗和认证生命周期；
- Flags 缺失或故障时的退化必须明确、可测试且不能扩大高风险权限；
- 不把临时内测门禁扩张为公开内容 DRM 或 Blob 私有化工程。

## Considered options

### 1. 继续禁止 Workshop Production 部署

拒绝。它无法让指定真实用户通过 Production 域名验收完整 Multi-Zone、Cookie、
Registry、创作和管理链路。

### 2. Production 环境变量保存 HMAC allowlist

拒绝。它实现简单，但名单变更必须重新部署；本地又不能取得 Production HMAC
密钥，无法把已知 Discord ID 转成 Production 标识后交给控制面。

### 3. Workshop profile 或 RBAC 表达准入

拒绝。未获准用户没有 profile，首个持久化操作前也不应为了准入创建 profile。
复用 `moderator` / `admin` 会把产品准入和高风险业务授权错误耦合。

### 4. Vercel Flags 以 Discord ID 直接定向

接受。Flags SDK 使用服务端已验证 session 中的 Discord subject 作为
`user.id` evaluation context；Production 通过 direct targets 即时维护名单，
未匹配用户得到 `false`。

该选择是对现有隐私边界的显式、窄例外：原始 Discord ID 会持久化在 Vercel
Flags 的 targeting 配置中。它仍不得进入客户端 DTO、HTML/RSC、URL、Cookie
外的浏览器存储、应用日志、Analytics、错误文本或 Workshop 数据库。

## Decision

1. 新增一个 server-only boolean flag，规范 key 为
   `workshop-production-access`。使用当前 Flags SDK 的 `flags` package 与
   `@flags-sdk/vercel` adapter；不得使用旧的 `@vercel/flags` API。
2. Production evaluation context 只包含
   `{ user: { id: verifiedDiscordSubject } }`。该 subject 必须来自现有
   `readVerifiedAuthSession`，客户端请求体、query、header 或 profile snapshot
   都不能提供或覆盖它。
3. Production 的 flag fallthrough 固定为 `false`；名单使用 `user.id` direct
   targets 返回 `true`。增加、移除 target 不需要重新部署。
4. 本次需求只约束 Production。Development 与 Preview 保持当前行为，不因缺少
   Flags 配置而阻塞开发和稳定 Preview 验收。
5. Flags 只回答“是否可以进入 Workshop 产品面”。获准用户继续按当前普通作者
   规则使用 Workshop；`moderator`、`admin`、profile status、ownership、CAS
   与每次 mutation RBAC 完全由现有数据库权限系统决定。
6. 页面拒绝态继续复用当前根 layout、`WorkshopBrowserAuthProvider`、
   `WorkshopShell` 和 `WorkshopHeader`。未登录主体显示“创意工坊正在准备”，
   已登录但 flag 为 `false` 时主体显示无权限；设置按钮继续负责登录、退出和
   切换 Discord 账户。
7. 本次是产品准入门禁，不是内容保密改造。用户可见 Workshop 页面、用户 API
   与 Registry 入口属于门禁范围；Next.js JS/CSS 等框架静态资源、Cron、
   Workflow 内部入口和既有 public Blob 对象不属于门禁范围。private
   `.dymod` 继续保留现有 Cookie/DPoP 与短期 URL 鉴权。
8. 每次新的受保护服务端请求都重新调用 flag evaluator。不得增加客户端轮询、
   WebSocket、主动踢下线或应用级准入结果缓存；已经加载到浏览器内存的页面
   不承诺被远程擦除。接受 Vercel 标准同步语义：SDK 在控制面不可达时可以继续
   使用最后已知或构建期配置；“下一请求重新评估”不等于绝对同步撤权。本次不
   增加第二权威、自建 freshness 检测或禁用 SDK 标准 fallback。
9. 准入实现集中在一个小型 server-only policy、Workshop `src/proxy.ts` 和一个
   拒绝态展示组件中。Proxy 在正常 page/Route Handler 执行前读取并验证 session，
   再调用 Flags；页面拒绝通过 rewrite 到内部 preparing/denied route，保持原始
   URL 与现有根 layout，不向下游传递可伪造的“已验证用户”header。不得在每个
   page 复制 Flags 判断、创建通用 entitlement framework，或把临时 flag 写入
   Workshop profile/RBAC schema。
10. Workshop 稳定公开时，删除集中准入 policy、拒绝态组件、相关 matcher /
    tests 和 flag；不需要迁移 profile、角色、Registry 或发布数据。
11. Production 中 `FLAGS` 缺失、SDK 初始化失败，或没有可用配置时评估抛错，
    统一失败关闭。页面复用“创意工坊正在准备”主体；用户 API 返回
    `503`、`private, no-store`，不得回退开放。flag 定义不得设置
    `defaultValue`，adapter 必须显式使用非空 `FLAGS`，避免把 provider 故障
    静默折叠成普通 `false` 或隐式切到其它凭证。SDK 仍可评估的最后已知或构建期
    配置属于可用配置；只有没有任何可用配置或 evaluation 抛错时才返回 `503`。
12. Production 内测期间，Cookie-less DPoP artifact 请求不能提供 Flags 所需的
    raw Discord ID，因此在准入层失败关闭。不得为临时门禁把 raw subject
    加入 DPoP claims、增加假名到原始 ID 映射，或让 Wiki 读取 Workshop Flags。
    Preview 与 Development 保持现有 Cookie/DPoP fallback；稳定公开并删除
    Production 准入层后，现有 DPoP 路径自然恢复。
13. 正常页面拒绝继续使用现有 document 并返回 `200 private, no-store`。用户
    API 缺少有效 session 时返回 `401 private, no-store`；session 有效但 flag
    为 `false` 时返回 `403 private, no-store`；Flags 异常仍按第 11 项返回
    `503`。
14. Production gate 只在 `VERCEL_ENV === "production"` 时运行。Preview、
    Development 与本地未设置 `VERCEL_ENV` 时在读取 session 或调用 Flags SDK
    前直接放行，页面、匿名 API、Cookie/DPoP 和现有测试行为全部保持不变。
    非空但不受支持的 `VERCEL_ENV` 是配置错误并失败关闭；zone 自身仍必须满足
    `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`。
15. Proxy 覆盖 `/workshop/**` 用户页面/API 与精确的 Registry discovery JSON；
    既有 Route Handler 仍在原数据边界重新执行 authentication/profile/RBAC，
    Proxy 不替代高风险授权，也不把解析出的 principal 传给下游复用。
    `/workshop/api/assets/uploads` 只接受 browser
    `blob.generate-client-token`，正常经过 Proxy 的 session + Flags gate，随后
    再执行既有 mutation actor 权限检查。
16. Flags evaluation 显式传入
    `{ user: { id: verifiedDiscordSubject } }` 与不含 Cookie 的精简 Request。
    这样既不把 Workshop session Cookie 交给 Flags SDK，也不接受
    `vercel-flag-overrides` Toolbar Cookie 绕过准入。该 gate 不暴露 Flags
    discovery endpoint，不配置浏览器可用的 `FLAGS_SECRET`，并关闭逐次 value
    reporting；应用日志只允许固定故障类别。
17. 保留设置按钮意味着必须处理现有行为差异：独立
    `WorkshopLoginAction` 会 `router.refresh()`，但
    `WorkshopAccountSettingsDialog` 登录、退出或切换账户后只更新客户端 auth
    snapshot。拒绝态内增加一个可随 gate 一起删除的小型 refresh bridge，
    监听既有 auth facade 的终态变化并刷新当前 route；不得创建第二套登录流程，
    也不得把 Discord subject 加入客户端 session contract。
18. 新增精确 machine route
    `/workshop/api/internal/blob/upload-completed`，只接受
    `blob.upload-completed`。client token 的 `callbackUrl` 显式指向该 route，
    与浏览器 `handleUploadUrl` 分离。Proxy 只旁路这个精确 callback path，不
    旁路 `/workshop/api/internal/**`；既有
    `/workshop/api/internal/maintenance/**` 仍按自己的 Cron/Bearer 分类处理。
19. 两个 HTTP routes 使用各自严格的 Zod event schema，但把验证过且未重建
    property order 的原始对象交给现有 `@vercel/blob` adapter。callback route
    不读取用户 Cookie 或 Flags；adapter 必须先使用 private Blob token 验证
    `x-vercel-signature` 覆盖的原始 JSON，成功后才调用现有幂等
    `recordUploadCallback`。header 的存在本身不构成鉴权。
20. target 被移除后，已经签发的 Blob 上传仍可完成 signed callback。回调只
    收尾先前授权的 upload intent，不签发用户能力；后续 normalize、attach 与
    其它用户请求仍重新经过 Flags gate。该有限延续不属于撤权绕过。
21. Vercel Flags targeting 控制面由用户直接在 Dashboard 维护。原始 Discord ID
    不进入仓库、本地 `.env`、终端命令、测试 fixture 或本对话；实现只声明 flag
    key、boolean options 与服务端 entity contract。部署前只读确认 Production
    flag 存在、fallthrough 为 `false` 且已有初始 target，不输出 target ID。

采用一次 GitHub Production deployment 配合 Wiki Rolling Release，不增加
第二次 deployment、额外发布脚本或编排系统：

1. 合并前复核已绑定且 Vercel 已验证的
   `workshop.daoyuan.mayuworld.com` 能通过 HTTPS 到达 Workshop；
   deployment URL 受 Vercel Protection，不能充当 Wiki rewrite upstream；
2. 复核 Team Shared Environment Variables 中 Production
   `DAOYUAN_AUTH_SESSION_SECRET` 与 `DAOYUAN_AUTH_ORIGIN` 仍同时链接 Wiki /
   Workshop；不得为本次 gate 复制、替换或轮换这些既有值；
3. 在 Workshop Project 创建 Production flag、保持 fallthrough
   `false`、加入至少一个核对过的 Discord ID target，并确认 Production
   `FLAGS` 已注入；
4. 同一次 push 前，预先给 Wiki Production 配置
   `WORKSHOP_ZONE_ORIGIN`，并把 `DAOYUAN_WORKSHOP_ZONE_ENABLED` 设为
   `true`；
5. 随实现把 Workshop Project 的 `main` deployment gate 打开，合并并 push
   `main`。既有 GitHub integration 自动为 Workshop 与 Wiki 各创建一次
   Production deployment；
6. Wiki 的这次新 deployment 以 Rolling Release `0%` 流量开始。旧 Wiki
   Production 继续承载 `100%` 用户，因此新版本中的 Workshop rewrite 尚未
   进入默认流量；`0%` 仍可被强制 canary 访问，所以新版本本身必须从第一刻就
   失败关闭；
7. 等待 Workshop Production READY，并验证上游健康、失败关闭与独立 machine
   route；通过后手动完成同一次 Wiki Rolling Release，把流量从 `0%` 推进到
   `100%`，不重新构建、不创建第二个 Wiki deployment；
8. 用未登录、获准和未获准三个真实会话验收。Workshop 未就绪或验收失败时，
   Wiki rollout 保持 `0%` 或取消；完成后需要回滚时恢复旧 Wiki Production，
   再独立处理 Workshop。

不新增跨 Project orchestration、临时 release command 或自建部署状态机。

## Consequences

### Positive

- Production 可以在同一正式 URL 上进行小范围真实用户验收；
- 名单更新不触发部署；
- 不新增数据库或把准入混入 RBAC；
- 现有 layout、认证弹窗、Cookie source policy 与业务权限保持原所有权；
- 稳定开放后的清理集中且可枚举。

### Costs

- Workshop Production 增加 Flags SDK 依赖和 flag request 成本；
- 原始 Discord ID 成为 Vercel Flags targeting 配置中的持久数据；
- 每个受保护的服务端请求增加一次准入评估；
- 打开的页面不会在 target 被移除时主动消失；
- Production 内测期间，Cookie-less DPoP artifact 下载不可用。

### Guardrails

- 不得把 Flags 返回值当作 `moderator`、`admin` 或资源所有权；
- 不得只在客户端隐藏 UI；用户 API 继续执行既有认证、profile 与 RBAC；
- 不得把 Proxy 验证结果作为下游高风险 Route Handler 的替代凭证；
- 不得把 raw Discord ID 发送到客户端或写入应用日志/Analytics；
- 不得接受 Toolbar override Cookie 或客户端 header 覆盖准入结果；
- 不得为此改造 public Blob、Registry publication 或 CDN；
- 不得让 Preview/Development 因 Production flag 配置缺失而不可用；
- 不得在准入结果上增加超过 provider 配置同步语义的应用缓存；
- 不得把本 ADR 的 Accepted 状态描述成已部署事实。

## Decision log

| ID | 问题 | 状态 | 结果/推荐 |
| --- | --- | --- | --- |
| D-001 | 未登录与拒绝态是否保留 Workshop layout | Accepted | 保留 shell 与设置入口；主体分别显示准备中和无权限 |
| D-002 | 名单是否需要无部署即时维护 | Accepted | 使用 Flags SDK 与 Vercel Flags |
| D-003 | Flags 中保存原始还是假名 Discord ID | Accepted | 显式接受原始 Discord ID targeting，并修改隐私契约 |
| D-004 | 准入是否授予 Workshop 角色 | Accepted | 完全独立；不授予或改变任何 RBAC |
| D-005 | 是否把公开 Blob 纳入门禁 | Accepted | 否；只做最小产品准入门禁 |
| D-006 | 移除 target 是否主动踢出已打开页面 | Accepted | 否；下一次服务端请求重新评估，provider 新鲜度按 D-015 |
| D-007 | 实现是否允许扩张为通用 entitlement 系统 | Accepted | 否；集中、可删除、最小实现 |
| D-008 | Flags 缺失、SDK 初始化失败或无可用配置时评估异常如何退化 | Accepted | Production 失败关闭；页面准备中，用户 API `503 no-store` |
| D-009 | Cookie-less DPoP artifact credential 如何服从即时名单 | Accepted | Production 内测失败关闭；不扩张 Flags 或身份协议 |
| D-010 | 页面与 API 的拒绝状态码和缓存头 | Accepted | 页面 `200 no-store`；API 未登录 `401`、未获准 `403` |
| D-011 | Preview、Development 与本地是否经过准入层 | Accepted | 完全绕过；不读取 session、不调用 Flags，现有行为不变 |
| D-012 | Workshop/Wiki Production 的安全发布顺序 | Accepted | 两个 Wiki env 预置后 push 一次；Wiki rollout 先保持 `0%`，Workshop READY 后完成同一次 rollout |
| D-013 | Wiki 是否关闭 GitHub 自动 Production | Accepted | 保留；Workshop 与 Wiki 都由同一次 push 触发 GitHub Production deployment |
| D-014 | 用户页面与 API 的准入判断放在哪里 | Accepted | Workshop `proxy.ts` 集中保护，业务 Route Handler 保留独立鉴权 |
| D-015 | Flags 控制面中断时是否接受 SDK 最后已知/构建期配置 | Accepted | 接受 Vercel 标准同步语义，不增加第二权威或 freshness 检测 |
| D-016 | Blob token 与 provider callback 是否拆成独立 HTTP routes | Accepted | 浏览器 token 正常门禁；精确 machine callback 仅以 provider 签名鉴权 |
| D-017 | Production auth env 是否缺失 | Accepted | 否；它们来自同时链接两个 Project 的 Team Shared Environment Variables |
| D-018 | Workshop Production custom domain 是否仍需创建 | Accepted | 否；已绑定 Workshop Project 且 Vercel 验证通过 |
| D-019 | 谁维护 Production Discord ID targets | Accepted | 用户在 Vercel Dashboard 直接维护；ID 不经过仓库、终端或对话 |
