# Workshop Production 内测准入规格

> 状态：Stable / Frozen（D-001 至 D-019 已确认，规范已冻结）
>
> 日期：2026-07-25
>
> 最近更新：2026-07-25
>
> 配套 ADR：[`../decisions/2026-07-25-workshop-production-access-gate.md`](../decisions/2026-07-25-workshop-production-access-gate.md)
>
> 部署边界：[`project-structure.md`](./project-structure.md)
>
> 认证事实源：[`discord-auth-spec.md`](./discord-auth-spec.md)

> 2026-07-27 临时执行状态：质量整改期间，Wiki、Workshop 与 Scripts 均关闭
> `main` 自动 Production。本文保留内测准入的目标设计，但第 8.3 节发布序列与
> D-013 暂停执行；只有
> [`workshop-quality-hardening.md`](./workshop-quality-hardening.md)
> 的门禁完成并再次获得显式授权后才能恢复。现有 deployment 不受该配置变更影响。

本文定义 Workshop 在 Production 初期只向指定 Discord ID 开放的临时产品准入
门禁。它不替代 Discord authentication、Workshop profile/RBAC、资源 ownership
或 private artifact consumer policy，也不把公开 Registry/Blob 改造成私有
内容系统。

本文记录已经冻结的目标设计，不代表 Production 已启用。实现若发现实质性冲突，
必须单独报告，不得静默修改本规范。

## 1. 目标与非目标

### 1.1 目标

1. Workshop 可以部署到 Production，但只有 Vercel Flags 中直接获准的
   Discord ID 能看到和使用产品面。
2. 未登录用户继续看到现有 Workshop shell、左上角设置入口和
   “创意工坊正在准备”主体。
3. 已登录但未获准的用户看到无权限主体，并可通过设置退出或切换账户。
4. 名单增删通过 Vercel Flags 即时完成，不重新构建或部署。
5. 准入结果在用户下一次服务端请求重新评估。
6. 实现集中、错误退化明确、易测试，并能在公开发布时整体删除。

### 1.2 非目标

- 不新增 Workshop profile、角色、grant table 或 entitlement 数据库；
- 不改变普通作者、moderator、admin、banned、ownership 或 CAS 语义；
- 不主动推送撤权、不轮询、不建立 WebSocket；
- 不隐藏 Next.js 框架静态资源、Cron、Workflow 或 public Blob；
- 不对已经加载进浏览器内存的数据做远程擦除；
- 不提供 DRM、逐用户 artifact 加密或 public Registry 双版本；
- 不建立可供其它产品复用的通用 feature-entitlement framework。

## 2. 现有前提

1. Wiki 独占 Discord OAuth 与 session Cookie；Workshop 通过
   `@daoyuan/auth/server/principal` 本地验证相同 JWE。
2. Workshop 普通请求继续使用固定 session source 顺序：
   `primary → embed fallback`。
3. 浏览公开 Workshop 页面不会创建 profile；第一次持久化写操作才惰性创建。
4. Wiki、Workshop 与 Scripts Project 的 `main` 自动部署在质量整改期间均
   关闭；三个项目仍保留 `dev` 自动 Preview。
5. Wiki 只有在 `DAOYUAN_WORKSHOP_ZONE_ENABLED=true` 且
   `WORKSHOP_ZONE_ORIGIN` 合法时才注册 `/workshop/**` rewrite。
6. 2026-07-25 只读核验时，Wiki Production 尚无
   `WORKSHOP_ZONE_ORIGIN`，主域 `/workshop` 返回 Wiki `404`；Workshop 没有
   READY Production deployment，且尚无 `FLAGS` 环境配置。这是单次 deployment
   以 `0%` Rolling Release 安全起步的初始状态，不得在文档中误写为 Workshop
   已上线。
7. Workshop Project 已绑定 Production upstream
   `workshop.daoyuan.mayuworld.com`，Vercel Project Domains API 返回
   `verified: true`。受 Deployment Protection 的 Project deployment URL 仍
   不能替代该 custom domain 作为 Wiki 的稳定 rewrite origin；正式 push 前只需
   再做 HTTPS readiness 检查。
8. `vercel env ls production` 只展示 Project-level 变量，不是 Project 的完整
   effective env inventory。Team Shared Environment Variables API 已确认
   Production `DAOYUAN_AUTH_SESSION_SECRET` 与 `DAOYUAN_AUTH_ORIGIN` 均为
   encrypted，并同时链接 Wiki 与 Workshop 两个 Project；现有 session secret
   无需恢复、复制或轮换。后续配置审查必须分别检查 Project env 与 Team Shared
   Environment Variables，不能再从前者缺少 key 推断运行时缺失。
9. Wiki 当前 Rolling Release stages 为手动 `0% → 10% → 100%`。`0%` 只表示
   默认流量为零；知道 Vercel 强制 canary 查询参数的访问者仍可命中新版本，
   因此它不是鉴权或保密边界。

## 3. Flags contract

### 3.1 定义

| 字段 | 规范值 |
| --- | --- |
| provider | Vercel Flags |
| SDK | `flags` v4+ 与 `@flags-sdk/vercel` |
| key | `workshop-production-access` |
| kind | boolean |
| Production fallback | `false` |
| Production allow | direct target `user.id → true` |
| Preview / Development | 保持当前开放行为 |

flag 定义只能存在于 server-only Workshop runtime。不得把 SDK key、完整 targeting
配置、evaluation context 或 raw Discord ID 发送到客户端。

定义与调用必须满足：

- Production 在读取非空 `FLAGS` 后显式创建 adapter；缺失时直接返回
  `unavailable`，不得让 SDK 隐式选择其它 credential；
- flag 定义不设置 `defaultValue`，避免 provider 错误被 SDK 静默折叠成
  普通 `false`；
- evaluation 显式传入 entities 和一个不含 Cookie 的精简 Request，不把
  `__Host-daoyuan-session`、`__Host-daoyuan-embed-session` 或
  `vercel-flag-overrides` 交给 SDK；
- 不开放 Flags discovery endpoint，不配置浏览器可用的 `FLAGS_SECRET`；
- adapter 保持 `config.reportValue=false`；应用日志只记录固定故障类别，不记录
  subject、entity、target、rule 或 provider payload。

Production targeting 由用户直接在 Vercel Dashboard 维护。仓库只声明 flag key、
boolean options 与 server-only entity contract；raw Discord ID 不进入 Git、
`.env*`、终端命令、测试 fixture、部署日志或本对话。部署前自动化只读确认 flag
存在、fallthrough 为 `false` 且至少存在一个 direct target，不打印 target ID。

### 3.2 Evaluation context

Production 唯一允许的 context 为：

```ts
type WorkshopAccessEntities = Readonly<{
  user?: Readonly<{
    id: string;
  }>;
}>;
```

`user.id` 必须是 `readVerifiedAuthSession` 已验证的
`session.principal.subject`。读取 session 前没有 user entity；客户端不得通过
body、query、header、local storage、profile 或公开 `publisherId` 自报或覆盖
Discord ID。

本项目明确接受 raw Discord ID 持久化于 Vercel Flags targeting 配置。该例外
只覆盖 Vercel Flags 控制面与服务端 evaluation context，不放宽以下禁止项：

- 不进入 HTML、RSC、客户端 DTO、URL 或 BroadcastChannel；
- 不进入 Workshop PostgreSQL、Redis key/value 或 public artifact；
- 不进入应用日志、Analytics、Web Analytics annotation 或错误消息；
- 不通过 Flags Explorer 向普通客户端发出 flag value 或 entity。

### 3.3 Freshness

应用不得缓存某个用户的准入 boolean。每次新的受保护服务端请求重新调用 flag；
provider 自身的配置同步与 SDK 内部配置读取属于 Vercel Flags 运行语义，不再
叠加应用 TTL、`unstable_cache`、Runtime Cache、CDN cache 或浏览器 storage。

完整审查确认，当前 Vercel adapter 会通过 streaming 接收配置，并可在控制面
不可达时继续使用进程内最后已知配置；Vercel 还可在 build 时嵌入 flag definition
作为冷启动 fallback。正常情况下控制面修改会快速传播，但这意味着“删除 target
后下一次请求绝对撤权”不是标准 Flags SDK 能保证的安全性质。

D-015 接受 Vercel 标准同步语义：下一请求重新评估，但 provider 暂时中断时
允许 SDK 使用仍可评估的最后已知/构建期配置。本次不增加第二权威、自建连接
freshness 检测、额外同步任务或禁用 SDK 标准 fallback；没有任何可用配置或
evaluation 抛错时才按 `unavailable` 失败关闭。

名单移除后：

- 下一次页面导航、刷新或用户 API 请求重新判定；
- 已加载页面不主动消失；
- 后续 API 一旦拒绝，客户端不得用 stale SWR/RSC 结果继续提交 mutation；
- 不新增 session revoke、push channel 或后台 polling。

## 4. 准入状态机

内部 policy 至少保留以下穷尽结果；具体命名可以随实现调整，但不得把状态折叠成
一个可误用的 truthy 值：

| 环境/会话/flag | 页面主体 | 用户 API |
| --- | --- | --- |
| Development 或 Preview | 正常 Workshop | 保持现有行为 |
| Production，无有效 session | 创意工坊正在准备 | `401 no-store` |
| Production，有 session，flag `false` | 无权限 | `403 no-store` |
| Production，有 session，flag `true` | 正常 Workshop | 继续既有 API 鉴权 |
| Production，Flags 无可用配置或评估抛错 | 创意工坊正在准备 | `503 no-store` |

页面拒绝态必须保留：

```text
WorkshopBrowserAuthProvider
└─ WorkshopShell
   ├─ WorkshopHeader
   │  └─ 设置按钮与既有 AccountSettingsDialog
   └─ main
      └─ Preparing 或 AccessDenied
```

不得创建第二套登录按钮状态机。准备中页面如需显式登录动作，只能复用现有
`WorkshopLoginAction` / browser auth facade。

现有独立 `WorkshopLoginAction` 会在认证成功后刷新 route，但左上角设置使用的
`WorkshopAccountSettingsDialog` 目前只更新客户端 auth snapshot，登录、退出
或切换账户后不会自动触发 Server Component 重新取数。拒绝态内必须挂载一个
很小、可随 gate 删除的 refresh bridge：只监听既有 auth facade 的认证终态变化
并调用 `router.refresh()`。它不得创建第二套登录流程，也不得把 Discord subject
加入 browser session contract。刷新后的新请求重新读取 session 与 flag。

### 4.1 非 Production 完全绕过

准入 policy 必须在任何认证或 provider I/O 前解析部署环境：

- `VERCEL_ENV === "production"`：执行本规格的 session + Flags 判断；
- `VERCEL_ENV === "preview"` 或 `"development"`：立即放行；
- 本地未设置 `VERCEL_ENV`：立即放行；
- 非空但不是上述枚举值：配置错误并失败关闭。

Preview、Development 与本地不要求 `FLAGS`，不产生 flag request，也不把公开
页面/API 改成登录后可用。现有匿名 Registry、本地预览、Cookie/DPoP fallback、
测试 fixture 和错误语义全部保持不变。这里的“完全放开”只描述临时 Production
access gate；`DAOYUAN_WORKSHOP_ZONE_ENABLED`、既有 API authentication/RBAC 和
其它环境配置仍按各自事实源执行。

## 5. 请求边界

### 5.1 门禁范围

- `/workshop` 与 `/workshop/**` 用户 document；
- `/workshop/api/**` 中由浏览器用户调用的公开、作者、审核和管理 API；
- 精确的 `/workshop-static/registry/v1/current.json` 产品 Registry 发现入口；
- 同一路径的 direct Workshop upstream 请求。

后续监控分层 ADR 把精确的
`GET|HEAD /workshop/api/registry/packages` 定义为匿名 L1 用户可用性读取。
这是临时 Production gate 的唯一产品 API 例外；query 不改变路径分类，其它
method、Registry 子路径和 discovery JSON 仍在门禁内。

页面门禁只决定是否让正常 route 执行。正常页面和所有用户 API 仍执行已有
session、profile、RBAC、origin、CSRF、DPoP、limiter、CAS 与资源隐藏检查。

### 5.2 明确排除

- `/workshop-static/**` 中 Next.js 构建生成的 JS、CSS、字体和图片资产；
- `/.well-known/workflow/**`；
- `/workshop/api/internal/maintenance/**` 的现有 Cron/Bearer 入口；
- 精确的 `/workshop/api/internal/blob/upload-completed` Vercel Blob
  signed callback；不得把该例外扩大为 `/workshop/api/internal/**`；
- `/workshop/api/registry/dymod-keys` 的 CORS `OPTIONS` 预检；同路径实际
  `GET`/`HEAD` 仍属于门禁范围；
- 精确的 `GET|HEAD /workshop/api/registry/packages` 匿名只读 L1；不得扩大到
  POST、package 子路径或其它 Registry API；
- public Blob origin 上已经发布的 Index、ReleaseDocument、README 和图片；
- provider private Blob 的短期签名 URL；
- Wiki 拥有的 `/api/auth/**`。

排除 machine routes 只保留现有独立 credential，不获得用户准入能力。任何新增
Workshop route 都必须在架构 drift test 中明确分类为 user-gated、framework
asset、isolated machine 或 public external artifact，不能默认漏过。
上述排除只针对临时 Production 用户准入；集中 Proxy 仍先对所有 Workshop
surface（包括 `/.well-known/workflow/**`）严格检查
`DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`，关闭时在任何 route、认证或 provider
I/O 前返回 404。

### 5.3 集中实现约束

采用 Workshop `src/proxy.ts` 集中覆盖用户 route：

- 非 Production 在任何 session/Flags I/O 前直接 `NextResponse.next()`；
- Production page 获准时继续原 route；未登录、未获准或准入服务不可用时，
  分别 rewrite 到 `/workshop/access-gate/preparing` 或
  `/workshop/access-gate/denied` 内部页面。rewrite 保留浏览器原始 URL，
  内部页面继续经过 Workshop 根 layout/shell/header；
- internal gate routes 自身在 Proxy 中旁路，直接访问它们最多只能看到拒绝态，
  不获得任何权限；
- `/workshop/api/**` 和 Registry discovery JSON 在同一边界直接返回
  `401`、`403` 或 `503` JSON/空响应，不 rewrite HTML；
- matcher 精确覆盖 `/workshop/:path*` 与 Registry discovery JSON；Next.js
  build/static 资产通过 matcher 排除，maintenance subtree 与单个 Blob callback
  machine route 通过显式分类旁路。

最终实现需满足：

- 不使用“已验证 principal”或“access granted”内部 request header，避免
  客户端伪造和跨边界复用；
- 不在每个 Route Handler 复制 flag call；
- 不能只在 layout 隐藏页面而让用户 API 绕过；
- Next.js Proxy 只承担临时产品准入，现有高风险 API 仍在数据边界执行真实
  authentication/authorization；Proxy 解密一次 JWE、Route Handler 再独立
  解密一次是有意的边界，不共享 principal；
- matcher 由测试枚举，新增 route 不得静默落在门禁外；
- Production 中没有有效 Cookie session 的 artifact 请求由准入层失败关闭，
  不进入现有 DPoP verifier。

### 5.4 Blob token 与 signed callback 分离

Vercel Blob 的浏览器 `handleUploadUrl` 与 token 中的 `callbackUrl` 是独立概念。
D-016 将现有 union HTTP endpoint 拆为两个严格 route，同时复用现有
`@vercel/blob` adapter、request service 与业务状态机：

| route | 唯一接受的 event | 鉴权 |
| --- | --- | --- |
| `POST /workshop/api/assets/uploads` | `blob.generate-client-token` | Proxy Discord session + Production flag；随后既有 mutation actor |
| `POST /workshop/api/internal/blob/upload-completed` | `blob.upload-completed` | `@vercel/blob` 对原始 JSON 的 provider signature |

浏览器 route 正常位于 Proxy 门禁内；它的严格 Zod schema 在进入现有
`handleUpload` adapter 前拒绝 callback event。生成 token 时
`onBeforeGenerateToken` 显式返回
`${PUBLIC_SITE_ORIGIN}/workshop/api/internal/blob/upload-completed`，不再依赖
SDK 从 browser `handleUploadUrl` 推导 callback path，也不新增 callback origin
环境变量。

callback route 是公网可达的 isolated machine route，不是网络内部接口。Proxy
只旁路这个精确 pathname；handler 的严格 Zod schema 拒绝
`blob.generate-client-token`，但必须保留验证前原始对象及其 property order。
现有 adapter 使用 private Blob token 对 `x-vercel-signature` 覆盖的
`JSON.stringify(rawBody)` 验证成功后，才调用 `recordUploadCallback`。不得在
Proxy 或 handler 中以“存在 signature header”代替 SDK 验签。

现有 persistence 对同一 metadata 的重复 callback 已幂等，符合 Vercel 的失败
重试语义。用户从 Flags targets 移除后，已经签发的上传仍可完成该 callback：
它只确认先前授权的 upload intent，不签发新 token 或用户能力；随后
normalize、attach 与其它用户请求仍重新经过 Production gate。

### 5.5 Production DPoP 临时限制

现有 `workshop.artifact-download.v1` DPoP grant/access token 只携带用途隔离的
假名 subject，固定 30 天 grant 不包含 raw Discord ID。Production access flag
按 raw `user.id` targeting，准入层不能从 DPoP subject 还原 evaluation context。

本次不新增映射或修改 token schema：

- Production 内测中，artifact 请求只有在现有
  `primary → embed fallback` 找到有效 Cookie session 且 flag 为 `true` 时才
  进入原 artifact service；
- 只有 DPoP credential、没有有效 Cookie session 的 Production 请求按未认证
  失败，不调用 DPoP verifier、limiter、计数或 Blob signer；
- Preview 与 Development 绕过 Production 准入层，继续保留现有
  `Cookie → DPoP fallback`；
- 不修改既有 30 天 grant、300 秒 access token、proof、replay 或 browser
  persistence contract；
- 稳定公开时删除准入层即可恢复 Production DPoP，不需要迁移 credential。

## 6. 与 RBAC 的关系

准入和 Workshop authorization 是串联且完全独立的两次判断：

```text
有效 Discord session
  → Production access flag
    → Workshop profile（只在既有时读取，写操作才可惰性创建）
      → status / ownership / moderator / admin / CAS
```

- flag `true` 不创建 profile；
- flag `true` 不增加 role；
- flag `false` 不撤销或修改已有 profile/role；
- flag target 的变更不写 Workshop audit table；
- 角色运维命令不修改 Vercel Flags；
- Vercel Flags 管理者不能通过 flag 获得 review/admin capability。

### 6.1 鉴权审查结论

集中 gate 可以直接复用 `@daoyuan/auth/server/principal`：

```ts
readVerifiedAuthSession(request, environment, {
  sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK,
});
```

该 verifier 只从请求 Cookie 读取 session，并验证既有 JWE 的固定算法、issuer、
audience、版本、`iat`/`exp` 与 Zod claims；最终 Discord subject 不是客户端
自报值。

Production 行为固定为：

1. 缺少或格式错误的 `VERCEL_ENV` /
   `DAOYUAN_AUTH_SESSION_SECRET` 是配置故障，不是匿名用户；
2. verifier 返回 `null` 才表示没有有效 session；
3. source 顺序保持 `primary → embed fallback`，不得由 query/header 改写；
4. 只有 `session.principal.provider === "discord"` 的已验证 subject 进入 Flags
   entities；
5. Proxy 只作产品准入预筛，不能向 Route Handler 传递可复用 principal；
6. authoring、moderation、administration、private assets 与 artifact routes
   继续在现有 owning service/handler 内独立认证并执行 profile/RBAC/ownership；
7. flag `true` 只允许请求抵达这些既有边界，不能把匿名请求升级成用户，也不能
   绕过 banned、moderator、admin 或资源隐藏规则。

同一请求在 Proxy 与高风险 Route Handler 各解密一次 JWE 是可接受且刻意保留的
小额成本：它避免把临时 gate 变成新的认证事实源，也让公开发布时删除 Proxy
不会改变业务授权边界。

Production 上线前必须用真实主域 Cookie 完成三类会话验收：

- 没有 Cookie：page preparing，用户 API `401`；
- 有效 Cookie、flag false：page denied，用户 API `403`；
- 有效 Cookie、flag true：进入现有页面/API，随后仍可能被 profile/RBAC 拒绝。

Workshop custom origin 不会收到 Wiki 主域的 host-only `__Host-` Cookie，因而
direct-origin 验收只能证明健康、静态资源和失败关闭；真正的登录/准入验收必须
经过 `https://daoyuan.mayuworld.com/workshop/**` rewrite。

## 7. HTTP 与缓存

页面 preparing/denied rewrite 固定返回 `200 private, no-store`。用户 API 使用
以下状态：

- 没有有效 Production Workshop session：`401 private, no-store`；
- session 有效但 flag 为 `false`：`403 private, no-store`；
- Flags 不可用或评估异常：`503 private, no-store`。

所有受门禁保护的响应（包括获准响应）必须至少带
`Vercel-CDN-Cache-Control: no-store`，不得由 CDN 在用户之间共享；所有拒绝
响应还必须满足：

- 响应必须 `private, no-store`；
- 必须继续带 `X-Daoyuan-Zone: workshop`；
- Production 内测期间必须 `X-Robots-Tag: noindex, nofollow, noarchive`；
- CDN 不得按 URL 共享某个用户的准入结果；
- API 拒绝不得返回 raw Discord ID、flag target、规则或 provider error；
- Flags 故障不得被客户端解释成已有 RBAC 权限。

`FLAGS` 缺失、SDK 初始化失败或没有可用配置时 flag evaluation 抛错，统一视为
准入服务不可用。页面不能显示无权限以误导用户，也不能渲染正常 route；
用户 API 固定返回空的 `503`，并使用 `private, no-store`、
`Vercel-CDN-Cache-Control: no-store` 与稳定 `Retry-After`。服务端只允许记录
不含 subject、target 或规则的固定故障分类。provider 暂时中断但 SDK 仍有
最后已知/构建期配置时，按已接受的 D-015 继续完成标准 evaluation。

## 8. 配置与部署

### 8.1 Workshop Project

Production 至少需要：

- `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`；
- 当前完整 Workshop Production runtime 配置；
- 与 Wiki 完全相同的 `DAOYUAN_AUTH_SESSION_SECRET`，以及 auth/DPoP 规格要求的
  canonical `DAOYUAN_AUTH_ORIGIN`；
- Vercel 自动注入的 Production `FLAGS` SDK key；
- `workshop-production-access` flag 的 Production fallback `false`；
- 至少一个经人工核对的 `user.id → true` target；
- 已绑定且 DNS 正常的
  `https://workshop.daoyuan.mayuworld.com` Production custom domain；
- `main` Production deployment gate 在代码与 flag 已准备好后才开启。

### 8.2 Wiki Project

Production 至少需要：

- `DAOYUAN_WORKSHOP_ZONE_ENABLED=true`；
- `WORKSHOP_ZONE_ORIGIN=https://workshop.daoyuan.mayuworld.com`；
- 与 Workshop 完全相同的 `DAOYUAN_AUTH_SESSION_SECRET`；
- `DAOYUAN_AUTH_ORIGIN=https://daoyuan.mayuworld.com`；
- Discord Production callback 与主域名 Cookie 保持当前契约。

### 8.3 发布序列

D-012 接受以下单次 GitHub deployment + Wiki Rolling Release；不新增第二次
deployment、发布脚本、跨 Project orchestration 或自建部署状态机：

1. **复核鉴权基线**：通过 Team Shared Environment Variables API 确认
   Production `DAOYUAN_AUTH_SESSION_SECRET` 与 `DAOYUAN_AUTH_ORIGIN` 仍同时
   链接 Wiki / Workshop；不得为本次 gate 复制、替换或轮换这些既有值；
2. **复核稳定 upstream**：Vercel 已确认
   `workshop.daoyuan.mayuworld.com` 绑定 Workshop Project 且 verified。push
   前只需确认 HTTPS readiness 与正确 zone response；不得把受 Protection 的
   `.vercel.app` deployment URL 填入 Wiki env；
3. **预置 Flags**：在 Workshop Project 创建 Production
   `workshop-production-access`，fallthrough 设为 `false`，加入至少一个人工
   核对的 `user.id → true` target，并确认 Production `FLAGS` 已注入；
4. **预置 Wiki env**：在 push 前一次性给 Wiki Production 增加
   `WORKSHOP_ZONE_ORIGIN`，并把 `DAOYUAN_WORKSHOP_ZONE_ENABLED` 设为
   `true`。环境变量只进入即将构建的新版本，不改变当前承载流量的旧
   deployment；
5. **一次 push**：随代码把 Workshop `main` deployment gate 打开，合并并
   push `main`。保留两个 Project 的 GitHub 自动 Production，由这次 push
   分别创建 Workshop 与 Wiki 的新 Production deployment；
6. **Wiki 保持 0%**：Wiki 新 deployment 的 Rolling Release 初始默认流量固定
   为 `0%`，旧 Wiki Production 继续承载 `100%` 用户。强制 canary 参数仍可
   命中新版本，所以 gate、auth 与 no-store 必须从 deployment 创建时就正确，
   不能把 `0%` 当作安全边界；
7. **上游验收**：等待 Workshop Production READY，确认 build/runtime、准备中响应、
   `no-store`/`noindex`、静态资源和既有 isolated machine routes 正常；精确
   Blob callback route 必须拒绝缺签名/伪造签名。此时 direct origin 缺少主域
   Cookie，只用于健康与失败关闭验证；
8. **完成同一次 rollout**：Workshop 验证通过后，手动把这次 Wiki Rolling
   Release 从 `0%` 完成到 `100%`。不得为接通 Workshop 重新构建或创建第二个
   Wiki deployment；
9. **主域验收**：在规范主域验证未登录、获准 Discord ID、未获准 Discord ID、
   target 移除、完整 client upload + signed callback 和 Preview 完全开放；
10. **回滚优先级**：Workshop 未就绪时把 Wiki rollout 保持在 `0%` 或取消；
   rollout 完成后需要回滚时，先恢复上一个不含 Workshop rewrite 的 Wiki
   Production，再独立回滚或停用 Workshop Production。不要以删除 targets
   代替接入层回滚。

不得只因 `main` 已合并就声称 Workshop 已上线；必须分别验证 Workshop
upstream、Wiki rewrite、主域名 Cookie、允许/拒绝账户和回滚路径。

## 9. 验证要求

### 9.1 Unit / integration

- Development、Preview 绕过 Production gate；
- 非 Production 短路时不读取 session、不调用 flag evaluator；
- 本地缺少 `VERCEL_ENV` 与 `FLAGS` 时保持现有开放行为；
- 非空且未知的 `VERCEL_ENV` 失败关闭；
- Production 无 session → preparing；
- Production target false → denied；
- Production target true → existing children；
- Flags 缺失、SDK 初始化失败与无可用配置时的评估异常均显示准备中或返回
  `503`；
- 设置弹窗登录、退出、账户切换均经 refresh bridge 触发新服务端判断；
- raw Discord ID 不进入页面 props、响应、日志或测试快照；
- 客户端 `vercel-flag-overrides` Cookie 与伪造 identity/access header 均不能
  覆盖服务端结果；
- Proxy 与既有高风险 handler 各自验证 session，handler 不消费 Proxy
  principal；
- flag true 不改变普通作者、moderator、admin 或 banned 结果；
- direct upstream 与 Multi-Zone 用户入口使用相同 gate；
- maintenance machine routes、Registry CORS `OPTIONS` 与 framework assets
  不被误拦；
- `/workshop/api/assets/uploads` 只接受 browser token event，且必须通过
  session、flag 与既有 mutation actor；
- 精确 callback route 只接受 `blob.upload-completed`；缺失/伪造 signature
  被既有 verifier 拒绝，真实 Vercel callback 无 Cookie 仍成功；
- browser route 拒绝 callback event，callback route 拒绝 token event；
- route schema 验证不重建 callback body，SDK 仍对原始 JSON 验签；
- 同一 callback 重试保持幂等；
- target 移除不阻断已签发上传的 signed callback，但阻断其后
  normalize/attach；
- route drift test 拒绝未分类的新入口；
- Production artifact 的 Cookie + allowlisted 路径成功；
- Production 只有 DPoP credential 时失败关闭且不调用下游；
- Preview/Development 的 DPoP fallback 保持现状。

### 9.2 Browser / deployment

- 未登录 Production 显示准备中并能从设置完成 Discord 登录；
- allowlisted 账户登录后无需新 deployment 即可进入；
- 非 allowlisted 账户登录后显示无权限并可退出/切换；
- target 被移除且 provider 配置已经同步后，下一次导航、刷新或 API 请求被拒绝；
- Preview 保持当前完整可用；
- `/workshop-static/**` 正常加载，页面无样式/脚本死锁；
- Workshop Project direct origin 不能因缺少主域 Cookie 获得访问；
- Workshop Production custom domain 仍由 Vercel 标记 verified，且 HTTPS
  readiness 检查通过；
- Wiki 主域 `/workshop/**` 返回 Workshop zone header；
- Team Shared Production auth variables 仍同时链接 Wiki 与 Workshop；
- Wiki 签发的 Production session 可由 Workshop 用共享 secret 验证；
- 完整 client upload 把 callback 发到独立 machine route 并正确推进 intent；
- 强制 canary 访问 Wiki `0%` deployment 时 gate 仍然成立；
- 搜索引擎响应保持 noindex；
- rollback 可以先关闭 Wiki rewrite，再独立回滚 Workshop。

## 10. 决策登记

| ID | 状态 | 结论 |
| --- | --- | --- |
| D-001 | Accepted | 拒绝态保留现有 Workshop layout、header 与设置入口 |
| D-002 | Accepted | 使用 Vercel Flags；名单即时更新、无需 deployment |
| D-003 | Accepted | raw Discord ID 作为 `user.id` target；同步修改隐私契约 |
| D-004 | Accepted | Flags 准入与 profile/RBAC 完全独立 |
| D-005 | Accepted | public Blob 不进入临时门禁 |
| D-006 | Accepted | 下一次服务端请求重新评估，不主动踢出；provider 新鲜度按 D-015 |
| D-007 | Accepted | 最小集中实现，稳定公开后整体删除 |
| D-008 | Accepted | Production 异常失败关闭；页面准备中，用户 API `503 no-store` |
| D-009 | Accepted | Production 内测禁用 Cookie-less DPoP；Preview/Development 不变 |
| D-010 | Accepted | 页面 `200 no-store`；API 未登录 `401`、未获准 `403` |
| D-011 | Accepted | Preview/Development/本地完全绕过临时 gate，且不调用 Flags |
| D-012 | Accepted | 两个 Wiki env 预置后 push 一次；Wiki rollout 保持 `0%`，Workshop READY 后完成同一次 rollout |
| D-013 | Accepted | 保留 Wiki GitHub 自动 Production；两个 Project 由同一次 push 触发部署 |
| D-014 | Accepted | Workshop `proxy.ts` 集中保护，业务 Route Handler 保留独立鉴权 |
| D-015 | Accepted | 接受 Vercel 标准同步语义，不增加第二权威或 freshness 检测 |
| D-016 | Accepted | Blob browser token 与 signed machine callback 使用两个严格 HTTP routes |
| D-017 | Accepted | Production auth env 来自同时链接 Wiki / Workshop 的 Team Shared Environment Variables |
| D-018 | Accepted | Workshop Production custom domain 已绑定 Project 且 Vercel 验证通过 |
| D-019 | Accepted | Production Discord ID targets 由用户在 Vercel Dashboard 维护，不经过本地或对话 |

## 11. 稳定公开后的清理

公开发布只需要：

1. 从集中 request gate 删除 Production access policy；
2. 删除 preparing/access-denied 临时主体及其测试；
3. 删除 `workshop-production-access` flag definition、provider adapter 和只为
   本功能存在的依赖/环境说明；
4. 删除 Vercel Flags 中的 raw Discord ID targets 和 flag；
5. 恢复 Production public indexing policy；
6. 保留独立 Blob callback route：它是 HTTP 协议内聚改进，不依赖 Flags，也不
   需要随临时准入层回退成 union endpoint；
7. 把本 ADR/spec 标为 Superseded，并在稳定架构文档记录公开日期。

不得为清理迁移 Workshop profile、role、Registry、Blob 或发布数据；若需要，
说明临时门禁已错误侵入持久业务模型，应先修正边界。
