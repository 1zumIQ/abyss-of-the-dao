# Monorepo、Multi-Zone 与模块边界规范

> 状态：当前稳定架构
>
> 决策日期：2026-07-16
>
> 最近更新：2026-10-12
>
> 适用范围：Wiki、Workshop、Scripts、Check IP、Catalog、Catalog Data、Auth、Monitoring、Redis、Widget、测试、tooling 与部署
>
> 决策依据：[`2026-07-16-monorepo-turborepo-multi-zone.md`](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md)、[`2026-07-19-vitest-and-workflow-testing.md`](../decisions/2026-07-19-vitest-and-workflow-testing.md)、[`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)、[`2026-07-20-workshop-local-resolver-backend-checkpoint.md`](../decisions/2026-07-20-workshop-local-resolver-backend-checkpoint.md)、[`2026-07-23-capability-driven-auth-flow.md`](../decisions/2026-07-23-capability-driven-auth-flow.md)、[`2026-07-29-wiki-vinext-cloudflare.md`](../decisions/2026-07-29-wiki-vinext-cloudflare.md)、[`2026-07-30-workshop-vinext-cloudflare.md`](../decisions/2026-07-30-workshop-vinext-cloudflare.md)、[`2026-07-31-independent-check-ip-app.md`](../decisions/2026-07-31-independent-check-ip-app.md)、[`2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)、[`2026-08-04-check-ip-vinext-cloudflare.md`](../decisions/2026-08-04-check-ip-vinext-cloudflare.md)
>
> 被取代的单包决策：[`2026-07-15-modular-monolith.md`](../decisions/2026-07-15-modular-monolith.md)

本文是仓库当前稳定架构的事实源。后续演进不得重新讨论已确认边界；实现与文档不一致时，先修正文档，再扩大边界。

Workshop 已于 2026-08-30 发布。Production 中的数据库 migration、Registry/R2 artifact、
公开 API、浏览器/Tavern durable state 与 Workshop/Scripts 跨交付单元协议均是已发布兼容面；
后续演进遵循 [`schema-evolution.md`](./schema-evolution.md) 与
[`2026-08-30-workshop-post-launch-compatibility.md`](../decisions/2026-08-30-workshop-post-launch-compatibility.md)，
不再适用全局 pre-launch/current-only 重基线例外。

Wiki 与 Workshop 迁移到 vinext/Cloudflare Workers 的决策已接受并完成；Production
ingress 已切换到 `daoyuan.mayuworld.com`，Workshop Registry 公开对象使用
`workshop-objects.daoyuan.mayuworld.com`。Vercel Production deployment 保留原版本，
但不再承接正式域名流量。Workers Builds/GitHub 发布控制面已接受；Wiki/Workshop
Preview Workers Builds projects 已连接 `dev-cf`，Production Workers Builds projects
与 `main-cf` triggers 尚未配置。实现规格与边界分别见
[`wiki-vinext-cloudflare-migration-spec.md`](./wiki-vinext-cloudflare-migration-spec.md)
和 [`wiki-cloudflare-runtime.md`](./wiki-cloudflare-runtime.md)，Workshop 对应文档，
以及跨 app 的
[`cloudflare-git-deployment-spec.md`](./cloudflare-git-deployment-spec.md) 与
[`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)。
`dev-cf` 只用于 Cloudflare Preview，`main-cf` 只用于 Cloudflare Production；两者都不
部署或修改任何现有 Vercel deployment、domain、environment、canonical 或 redirect，
也不迁移旧 Wiki 域名和浏览器本地数据。Cloudflare 线路分别部署独立 Wiki 与 Workshop
Workers，由 Workshop 更具体的 paths 在 ingress 分流；两个 app 不互相 source import 或
application proxy，生产 Worker 保持 Workshop 失败关闭。仅本地 loopback dev 例外：
CF Wiki 在显式启用且配置 loopback `WORKSHOP_ZONE_ORIGIN` 时注册 next.config rewrites
组合 `/workshop/**`（vinext 原生外站代理），未配置时照常 404。Scripts 保持
Vercel-only：CF Wiki 在显式启用并配置
`SCRIPTS_ZONE_ORIGIN` 时仅把 `/scripts/**`、`/scripts-static/**` 的 `GET`/`HEAD`
匿名只读 proxy 到该 origin，否则失败关闭 404；两个 zone 都不进入 CF Wiki
readiness/runtime graph。
Wiki 源码在临时双轨期间使用严格的
`DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel|cloudflare` 单选：Vercel 构建继续生成
Next.js `.next`、组合 Multi-Zone、读取现有 `NEXT_PUBLIC_ASSET_CDN_BASE_URL`，并保留
Vercel CDN headers、Analytics、Speed Insights 与采样事件；Cloudflare 构建生成 vinext
`dist`、对 Workshop zone 失败关闭、按配置可选匿名 proxy Scripts zone，并选择 Cloudflare
assets、cache headers、Web Analytics 与 Image Provider。Character UI 只依赖统一图片
入口：Vercel adapter 委托 `next/image`，Cloudflare adapter 使用 Unpic 生成响应式 URL，
再由 Wiki Worker 的私有 endpoint、`IMAGES` binding 与 Workers Cache 完成转换和缓存；
详细安全与缓存契约只见
[`wiki-cloudflare-runtime.md`](./wiki-cloudflare-runtime.md#61-图片交付)。
变量缺失或非法时构建失败，运行时不存在平台 fallback，也不得把两组 adapter 同时打包。

Workshop 迁移到独立 vinext/Cloudflare Worker、R2、Images 与 Cloudflare Workflows
的本地双 Provider 实现已经落地；远端 Preview/Production 资源、Workflow/Images E2E、
空 Production Registry/R2 重建与正式域名切换已经完成。所有平台能力采用
Provider Pattern：业务层只依赖窄 capability ports，源码同时保留 Vercel 与
Cloudflare adapters，构建入口必须显式单选一组实现。Vercel 只作为可构建的历史实现
与行为参考；迁移允许停机，不设计双写、并行运行、线上任务搬迁或运行时 fallback。
目标规格与运行时边界分别见
[`workshop-vinext-cloudflare-migration-spec.md`](./workshop-vinext-cloudflare-migration-spec.md)
和 [`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)。目标明确排除用
Cloudflare Pipelines 代替 durable execution，也不迁移 Upstash。Neon 的现有 schema、
表、约束和 migration lineage 在本次迁移中冻结，不允许生成或修改数据库迁移。

Workshop 的临时 access gate 同时覆盖 Preview 与 Production。业务 policy 只依赖
`WorkshopAccessFlagProvider` 窄端口：Vercel adapter 通过 Vercel Flags 的 `user.id`，
Cloudflare adapter 通过 `WORKSHOP_ACCESS_FLAGS` Flagship binding 的 `userId`，两者都
直接使用当前请求已验证的 raw Discord ID 和兼容 key
`workshop-production-access`。Cloudflare Preview/Production 共用一个 Flagship app，
2026-09-11 只读核验确认生产 Worker 绑定该 app，flag 已启用、默认 `on=true`、无
targeting rule，生产已向所有有效 Discord 会话全量放行，无 Discord 身份组或测试名单
要求。代码仍保留 session + flag 判断和 `false` 失败兜底；全量放行不替代业务 RBAC。
Development/未设置环境在 Auth 与 flag I/O 前放行；不存在 KV 兼容读取、双写或运行时
provider fallback。核验证据、适用范围与完整边界见
[`workshop-production-access-gate.md`](./workshop-production-access-gate.md)。

## 1. 架构原则

2026-10-12 缓存运行时更新：Cloudflare 三个应用统一使用 vinext 1.1.0；Wiki 与
Workshop 使用官方 `responseStoreAdapter({ mode: 'self-contained' })`，各自 Worker
拥有独立的 `CACHE_BODIES` R2 bucket 和 `CACHE_METADATA` SQLite Durable Object。
默认入口关闭 Workers Cache，以逐请求执行现有访问控制与路由；官方生成的
`ResponseStoreBinding` 与 Wiki 的公开图片入口 `WikiImageBinding` 启用 Workers Cache。
图片入口复用现有规范 URL 校验与转换，仅缓存公开不可变图片。Preview/Production 的缓存资源隔离，
开发使用本地模拟存储；Check IP 保持按访客生成的 no-store 语义，不接入共享响应缓存。
保留 Wrangler JSONC、现有发布命令和独立交付拓扑，不新增缓存服务 Worker、分片或
自研缓存层。远端 bucket 创建与部署仍需显式授权。
2026-10-12 已经授权创建四个缓存 bucket，并启用 Wiki/Workshop Preview；Production
bucket 仅预建，Production Workers 和 Scripts channel 未在本次变更中发布。

1. 仓库是单 lockfile 的 pnpm monorepo，workspace 来自 `apps/*`、`packages/*` 与 `tooling/*`。
2. `apps` 是独立部署或交付单元；`packages` 是至少有两个真实消费者的共享代码或数据；`tooling` 是不参与部署的验证与开发工作区。
3. Wiki、Workshop 与 Scripts 独立构建、独立部署、独立回滚，通过同一用户域名组成 Multi-Zones；Check IP 是不接入 Multi-Zone rewrite 的独立诊断服务。
4. Catalog domain、contracts、routes 与 protocol 不依赖 React、Next、数据实现或 app。
5. 业务 UI 跟随领域；通用 UI 进入 `packages/ui`，Catalog UI 进入 `packages/catalog/src/<capability>/ui`。
6. Catalog Data 依赖 Catalog domain，不允许 Catalog 反向依赖生成物或数据 adapter。
7. Widget runtime 属于 Scripts 交付单元；共享的 Term/Applause contract 留在 Catalog。
8. Auth 签发流程由 Wiki 独占；Wiki、Scripts 与 Workshop 通过 `@daoyuan/auth`
   共享 browser-safe contract，Wiki 与 Workshop 另共享 session verifier。
   当 Workshop artifact 成为第二个 DPoP resource consumer 时，两 app 还共享
   server-only policy definition 与 token/proof verifier primitive；Workshop
   Registry、下载能力 Envelope、Blob 签发、应用 limiter、Project Firewall
   和 RBAC 仍完全属于 Workshop。
9. 所有跨 workspace import 使用显式 package exports；禁止 app-to-app import、filesystem deep import 和总 barrel。
10. 路由、环境变量、任务、缓存、发布权限和模块边界必须由配置与验证工具执行。

## 2. 行为保持契约

迁移不得修改：

- Wiki 页面 URL、route params、metadata、SSG、缓存、parallel route 或 intercepted modal 行为。
- API response body、status、headers、Auth、浏览器 attestation 和限流语义。
- Redis keyspace、TTL、Lua、原子操作、数据格式和兼容读取。
- Catalog 原始数据、生成字段、顺序、查询结果和公开 registry 内容。
- Widget 文件名、CDN 路径、global API、自定义元素、attributes、events、parts 和消息协议。
- DOM 语义、BEM class、CSS selector、视觉结果、焦点、手势和响应式行为。
- 环境变量的现有业务含义、公开 pnpm command 名称和正式 CDN 发布顺序。
- `/applause-character-registry.json` 等公开路径。

允许变化：

- 内部 workspace、import path、module ID、chunk 名与构建 hash。
- 测试、配置、tooling 与生成器的物理位置。
- Vercel Project 拆分、内部 origin 与本地端口。
- 被明确标记为测试用途的 Scripts zone 缓存和索引策略。

## 3. 顶层目录

```text
apps/
├── wiki/
├── workshop/
├── scripts/
└── check-ip/

packages/
├── auth/
├── catalog/
├── catalog-data/
├── cloudflare-waf/
├── config/
├── monitoring/
├── rule-engine/
├── schema/
├── search/
├── ui/
└── webmcp/

tooling/
├── cli/
├── codex/            # Codex 工作树初始化脚本（非 workspace）
├── dev/
└── verification/

e2e/                  # 非部署的浏览器验收 workspace
├── *.spec.ts         # 根级 Wiki/Workshop 浏览器验收
├── android/          # Android WebView 模态验收
├── cross-zone/       # Multi-Zone rewrite 与响应头
└── fixtures/

artifacts/            # 本地构建产物（如开局创建器），Git 忽略
assets/
docs/
patches/
third-party/
AGENTS.md
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
turbo.json
```

`packages/auth` 已在 Workshop 成为第二个真实服务端鉴权消费者时创建；后续共享 package 仍须满足至少两个独立交付单元真实消费的门槛。`packages/search`、`packages/webmcp` 与 `packages/rule-engine` 遵循同一门槛：分别由 Wiki/Workshop 共享 Catalog 搜索能力、共享 browser-safe 工具注册 primitive、以及 Workshop 作者编辑器与 Scripts 安装校验共同消费，详细边界见下文第 6 节。

`packages/cloudflare-waf` 在 Wiki、Workshop 与 Scripts 三个交付单元共享 WAF fingerprint 引擎、Cloudflare rules 规划核心、WAF client 与 Cloudflare phase 同步编排（`./sync` 的 `syncCloudflareWafPhases`，按 app 的 rule toolkit 参数化）时创建；各 app 保留规则集、emergency 语义、refs 与 CLI/provider dispatch。`tooling/cli` 为 tooling 脚本提供基于 cac 的声明式参数解析（`@daoyuan/cli/parse`）；脚本自身的值校验与 usage 文案保留在脚本内。

## 4. Apps

### 4.1 Wiki

`apps/wiki` 是当前站点与默认 zone，拥有：

- `/*` 中未被更具体 zone 接管的路径。
- `/api/auth/**`、`/api/v1/**` 与其它全局公开 API。
- Catalog Gallery、Character Detail、Modal、Changelog、Publishing 与 Wiki 专属 UI。
- 版本化 Catalog client-data 使用 Wiki app-local SWR provider、cache 与 fetcher；带内容 revision 的资源 URL 同时作为唯一 cache key，避免另维护一套平行身份。本阶段不得导入或复用 Workshop client-data，只有出现第二个真实交付单元消费者后才可提取共享 package。
- Catalog 搜索 API 使用 Wiki app-local `#wiki/provider/catalog-search` 交付边界：Vercel 从
  Catalog Data Node loader 读取生成物，Cloudflare 从 build-local ASSETS 投影读取相同字节，
  两者复用 Catalog 的同一资源校验器；内部 ASSETS pathname 不构成公开 API。
- Agent 知识搜索固定为 Wiki-owned `GET /api/v1/catalog/agent/search`：server adapter
  复用同一 manifest/hash/closure/Orama/fallback/ranking owner，只投影已发布人物和设定的
  canonical public fields，并受 Agent-friendly 开关控制。Wiki 与 Workshop 浏览器工具只
  调用该公开同源 API，再通过既有人物/设定 URL 的 `Accept: text/markdown` 内容协商读取正文；
  Workshop 不导入 Wiki source，也不新增 server proxy、第二索引或 Markdown renderer。
- Discord OAuth、session cookie 签发/清除、Embed Auth，以及短期 Tauri external attempt 状态机。
- Applause、Sharing 等服务端 composition 与 Redis Repository。
- `/embed/**`、`/share/**`、Markdown、sitemap、robots 和 llms 表达。
- Wiki 站内 route-modal 与 Wiki embed 使用 `@daoyuan/catalog/modal/frame`、`modal/media`
  和同一 Wiki content renderer；站内关闭仍归 router/history modal session，embed 关闭与
  lifecycle 统一交给共享 `embed/ui/modal-bridge`。Wiki character 的 content-addressed
  ModalAsset v4 仍由 Wiki app-local writer、manifest 与 reader 完整重建和读取。
- Wiki 与 Workshop 通过 `@daoyuan/ui/image` 共享中性的客户端 Image contract、
  responsive adapter primitive、thumbnail/progressive 组件与 Next/vinext adapter；
  底层 `Image` 只加载单个资源，`ProgressiveImage` 负责 thumbnail 到 original 的
  decode 后交接。Wiki 的私有 Catalog source 映射、Cloudflare endpoint、Images
  binding、Workers Cache 与 modal 画像缩略图预取仍归 Wiki app-local。
- Vercel Provider 的 Multi-Zone rewrites，以及两个 Provider 各自的主域名 canonical。
- Cloudflare Production 与 Preview Wiki 用户入口的 CN 地理访问限制；两者覆盖主站及同入口下的 Workshop 路径，具体规则和只读同步契约见 [`wiki-main-site-geo-redirect.md`](../compose/spec/wiki-main-site-geo-redirect.md)。
- URL 透明的 `(route-modal)` surface group 局部拥有 parallel modal slot，只覆盖 Gallery、
  Rankings、Changelog 与 Share；根布局不挂载命名 slot。Gallery 直接使用 canonical `(.)`
  intercepted route，背景版本与筛选只属于当前导航上下文；Changelog 继续使用
  `/modal/{targetVersion}/**` 单层隐藏 transport。详细契约见
  [`2026-08-06-gallery-canonical-intercepted-modal-routes.md`](../decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md)。

`apps/wiki/src/app` 仍只承担 App Router delivery adapter，不实现 Redis、session、业务规则或可复用页面组件。
Wiki 的 workspace `build` 必须经平台选择器分派到 `next build` 或 `vinext build`；
`apps/wiki/vercel.json` 显式选择 Vercel，根级 Cloudflare 验证构建显式选择 Cloudflare。
本地根 `pnpm dev` 启动 Cloudflare 各 zone（当前默认平台）；历史 Vercel Multi-Zone 组合使用
`pnpm dev:vercel`，Wiki 单区开发使用 `pnpm dev:wiki`。

### 4.2 Workshop

`apps/workshop` 是独立的双目标 zone：Cloudflare 目标由 vinext/Vite 构建为 custom
Worker，历史 Vercel 目标仍可由 Next.js 构建。它拥有：

```text
/workshop
/workshop/**
/workshop/api/**
/workshop-static/**
```

配置：

```text
assetPrefix = /workshop-static
DAOYUAN_WORKSHOP_ZONE_ENABLED = true | false
```

历史 Vercel build 应用 Workflow SDK，并生成 `/.well-known/workflow/**` 框架内部
路由；共享 proxy matcher 与 Vercel route classifier 继续覆盖该路径。Cloudflare
build 显式选择 Cloudflare Workflows Provider，构建前删除该 ignored generated
route tree，Cloudflare classifier 恒为 false，vinext route inventory 不包含 WDK
handlers。该路径不是用户可见的 Multi-Zone 所有权，Wiki 不为它注册 rewrite，业务
代码也不得在该前缀下增加公开 API。集中 access Proxy 在任何 route、认证或 provider
I/O 前严格检查 `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`，关闭的 deployment 即使
包含编译产物也只返回 404。生成目录不得提交 Git。
无应用环境变量的 disabled local verification build 只有在 zone flag 不为 `true` 且 Registry
公钥注册表与 public Blob origin 同时省略时才使用空 build trust root；enabled
build 的 trust root 缺失、无效或 environment 不匹配必须在 Next config 阶段失败。

Workshop 的 Turbo workspace build 使用
`DAOYUAN_WORKSHOP_PLATFORM_PROVIDER=vercel|cloudflare` 严格单选；远端 deployment CLI
则从命令参数严格解码 Provider 与 `preview|production`，不读取隐含 deployment selection。
根级 `build` 显式选择 Cloudflare 作为当前主验证 artifact，Vercel `vercel.json` 显式选择
历史 Vercel Provider，两者都通过 Turbo 构建 `@daoyuan/workshop...` 完整依赖图。根级
`workshop:deploy:{prepare,publish,check}:<provider>:<target>` 与
`workshop:deploy:<provider>:<target>` 是唯一部署编排入口；
普通 build 不读取平台 token、不发布远端资源，也不运行 Neon migration。详细 lifecycle
与 secret boundary 只维护在
[`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)。

发布 runtime 额外读取 `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` 作为当前环境 public Blob Store 的信任边界。Production 与 Preview 使用同名变量但注入各自不同的值，本地开发只使用 Preview 值；该值必须是没有 path、query、fragment 或尾部 `/` 的 canonical HTTPS origin。runtime 不能从 Blob token、Store ID 或对象返回 URL 猜测 origin，也不能跨环境回退。

Workshop Blob 的纯 URL 身份策略由 browser-safe 的 `@/platform/blob/url-policy` 显式入口拥有；
它不依赖 Provider SDK、环境变量或 I/O。Publication 持久化契约与 Blob server adapter 必须共享
该入口来判断 public exact pathname 和 private provider namespace suffix，不能在领域 schema 与
storage readback 中分别实现 URL/pathname 规则。其余 Blob pathname 生成、端口与 Provider runtime
仍保持 server-only，Publication domain 不获得 Blob I/O 能力。

Workshop exact entry embed document 位于
`/workshop/embed/packages/[packageId]/releases/[version]/entries/[entryId]`，使用独立 `(embed)`
route group，不继承普通 Workshop Shell。它通过 read-only `modal-entry` composition leaf 固定一代
已验签 Registry Index、核验 exact immutable ReleaseDocument 后，只把一个 character/worldbook
entity 编码为 ModalAsset v4 RSC 输入；当前指针复用 provider-selected `blob-read` 只读能力，静态闭包
不包含 Blob put/CAS、Publication、Draft、Validation、Worker/WASM、Tavern apply 或数据库写入。
页面只组合共享 Frame、Media、EmbedModalBridge 与 Workshop SafeMarkdown renderer；允许任意 Tavern
parent framing 并明确 noindex，`/workshop/admin/**` 的反嵌入响应保持不变。
该 exact embed path 与 exact release path 的 canonical builder 由
`@daoyuan/catalog/embed/protocol/workshop-entry-index` 精确入口共同拥有，供 Workshop route adapter 与
Scripts term source presentation 使用；两个 app 不互相导入源码，也不各自复制 URL template。公开 entry
index 只携带 identity/metadata，不携带 URL；term source 在 origin admission 后派生的导航链接不改变本页
的 Registry 验签、访问、404、CSP、noindex 或 iframe lifecycle 边界。

Workshop 不拥有 Discord OAuth routes，不争用 Wiki 的 `/api/**`。服务端通过共享 principal verifier 本地验证 Cookie，不通过 HTTP 回调 Wiki Auth API；当前 source/risk policy 只维护在 [`discord-auth-spec.md`](./discord-auth-spec.md)。

直接 Workshop origin 不继承 Wiki 域名的 `__Host-` Cookie，且不得为调试降低该属性。
真实 OAuth 与主域名 Cookie 流程必须通过 Wiki 用户入口 `/workshop/**`。作为明确的非生产
开发例外，Development 的 `127.0.0.1:3001` / `localhost:3001` 与任意 HTTPS Preview
direct origin 可以接受自身同源的 browser mutation，并通过只读
`/workshop/api/auth/session` 识别开发者手工注入的对应环境合法 Cookie。该例外不签发、
刷新或清除 Cookie，不提供 OAuth/avatar proxy；session introspection 是唯一不经过 Preview
access flag 的只读端点，它不授予页面、数据或 mutation 访问能力，zone flag、profile、处罚、
RBAC 与 capability 仍照常执行。Production 不暴露该 session endpoint，direct-origin
mutation 继续失败关闭。

Workshop 拥有 `/workshop/admin` 与 `/workshop/admin/**` document 的顶层页面边界。Workshop 响应统一发送含 `frame-ancestors 'none'` 的单一 `Content-Security-Policy` 和 `X-Frame-Options: DENY`；Wiki Multi-Zone 用户入口不得剥离、覆盖或放宽 upstream 头。允许嵌入的 Workshop 页面把管理入口渲染为受约束站内 href、`target="_blank"` 与 `rel="noopener noreferrer"`，在不替换 Tavern 宿主页面的情况下创建隔离 opener 的新顶层页面。这只是 document 反嵌入：Cookie principal、Workshop profile/RBAC、同源 mutation guard 与 `/workshop/api/admin/**` 的精确来源检查继续由原边界执行。

该新顶层页面只读取 primary Cookie。Tavern 分区的 embed Cookie 不通过 opener/message、URL grant、Cookie 复制或新增服务端 relay 提升为 primary；缺少 primary 时调用 Wiki 顶层登录并以受约束 `returnTo` 回到精确管理路径，随后重新读取 Workshop profile/RBAC。

Workshop 的本地配置预览是 browser-owned 匿名能力：用户选择的角色卡、`LocalSnapshot`、SourceBinding 实际匹配值、正文与临时方案不得进入 `/workshop/api/**`、服务端日志或任何持久存储。Workshop 对所有用户只发布相同的 signed `RegistrySnapshot`：一个全量 Registry Index、每个精确 PackageRelease 的按需 ReleaseDocument 和独立 `.dymod` artifact。浏览器首次进入 Workshop 消费者界面时自行获取、验签并固定一代 Index；目录卡片、package/release 详情、可展开的“预览”面板和配置详情共享一个标签页内存状态与一个按需 Worker，全部依赖在同一合并图中检查。公开 SSR 可以独立读取当时的当前 generation，但水合后由浏览器固定 Index 统一投影；不使用 Lease、URL、Cookie 或服务端 session 强绑，也不存在运行时用户求解 API。详细边界见 [`workshop-local-configuration-preview.md`](./workshop-local-configuration-preview.md) 与 [`2026-07-20-workshop-local-preview-and-registry-index.md`](../decisions/2026-07-20-workshop-local-preview-and-registry-index.md)。

Patch 1 的 private `.dymod` 交付完全属于 Workshop delivery unit：
`apps/workshop/src/modules/registry` 拥有 current Registry authority、专用下载能力
Envelope、subject limiter、计数、private object fact 与 signer composition；
canonical 首跳以 `200` Envelope 返回短期能力，浏览器再以无
Cookie/Auth/DPoP headers 的独立请求读取 Blob。`apps/workshop/tooling` 拥有
Workshop provider-specific exact-route method rule、network characteristics `50/10s` edge limit 和
Preview/Production 两条默认关闭 emergency stop 的本地 manifest、dry-run、
sync 与 readback 验证。rate-limit Firewall 通过目标 Project 的 Firewall
CLI/API 管理，不放入 `vercel.json`、Wiki 或共享 Auth package；任何远端 apply
仍需要对应环境的独立授权。

本地版本求解器仍只属于 Workshop delivery unit：`apps/workshop/solver` 保存固定 Rust toolchain、Cargo workspace 与 PubGrub WASM bridge 源码，`apps/workshop/generated/resolver` 保存提交到 Git 的可复现 browser artifact。普通 Next/Vercel build 只消费生成物，不安装 Rust；显式 resolver build/verify command 才能再生并比对 artifact。TypeScript/Zod/semver adapter、Worker/session 与 UI 保持在 `apps/workshop/src/modules/local-preview`。只有未来出现第二个真实交付单元消费者时，稳定 contract 或纯 adapter 才能提取到 `packages/*`。

### 4.3 Scripts

`apps/scripts` 是最小 Next.js zone，当前拥有静态测试资产，并为未来动态页面和 Vercel Functions 预留 runtime：

```text
/scripts/**
/scripts/api/**
/scripts-static/**
```

它拥有：

- Term Widget 与 Applause Widget runtime、custom elements 与 SillyTavern adapters。
- Workshop Tavern Host 的唯一 content attempt、随机 Character projection、冻结
  `DaoyuanWorkshopAPI`（精确 `open + getEntry + getImages`）以及同 scan entry / ImageIndex snapshot。
- Term Widget 的 channel-aware loader composition：Production loader 只安装 Widget；Preview loader 在复用同一 runtime 的同时挂载可拖动、可复制的宿主页面诊断面板。
- Term Widget、Applause Widget 与 Workshop Tavern Host 共用的 Tauri external Auth host adapter；它只校验 capability/open 消息并调用宿主导航端口，不拥有 OAuth、attempt secret 或 Cookie。
- Widget entrypoints、esbuild、term-index、manifest 与 contract validation。
- Fixture、性能测试页面与浏览器 E2E。
- R2/CDN release、promotion、purge CLI。

正式 CDN 将 `/scripts/{channel}/releases/{releaseId}/**` 作为不可变事实，使用一年
`immutable` 缓存；`/scripts/{channel}/latest/**` 只是可变指针，浏览器必须每次重新验证，
Cloudflare edge 最多缓存 1 天。CDN zone 必须用仓库托管的两条 Cache Rule 将 `latest` 与
`releases` 路径的所有文件类型显式设为 cache eligible，并将 Edge TTL 与 Browser TTL 设为
`respect_origin`；不得让 Cloudflare 默认文件扩展名资格排除 JSON，也不得让 zone 级 Browser
TTL 覆盖源站响应。`sync:script:cdn-cache` 默认只生成 dry-run 计划，只有显式 `--apply` 才更新
规则并执行 readback 验证。每次 publish 都必须在写完 latest 后成功 purge 对应 channel 的
`latest/**`，再从无 query 的公网 URL 验证全部 latest 文件的字节、Content-Type 与
Cache-Control；purge 或验证失败即发布失败，不提供跳过入口。

Term Widget 的 Preview 诊断能力属于 loader 变体，不复制或分叉 runtime。`preview` 的可读与压缩
loader、不可变 release 和 latest 指针都必须包含诊断标记；`prod` 的两个 loader 必须不含诊断代码。
`build:script` 在生成产物后验证该隔离，`publish:script` 在任何上传或 promotion 写入前再次验证，
因此旧的无诊断 Preview release 不能重新 promotion 到当前 latest。诊断面板只读取当前浏览器中的
公开运行时状态、DOM 计数和公开 term-index，不上传聊天正文；它直接挂载到可访问的宿主页面，使用
独立命名空间、低于“道渊配置小助手”的层级和隔离的点击/拖拽事件。

三个 Scripts 交付面（Term Widget、Applause Widget、Workshop Tavern）跑在同一段浏览器里，因此共享
一条引擎基线：**Chrome/Edge 111+、Firefox 111+、Safari 16.4+**，即它们所嵌入的 Next 构建 app 的
官方支持面（`apps/workshop/node_modules/next/dist/docs/03-architecture/supported-browsers.md`）。
低于该档不承诺支持，也不再为基线之内的能力（`structuredClone`、`signal.reason`、
`AbortSignal.timeout`、`PointerEvent`、Custom Elements/Shadow DOM/MutationObserver）另加 gate 或
降级。浏览器能力事实的唯一共享来源是 `apps/scripts/src/modules/catalog/embed`（`capabilities.ts`
的 `readEmbedCapabilities`，及其上层的 `abort-timeout.ts`、`random-id.ts` 降级原语）；它只回答
“这个引擎有什么”，各脚本自己的需求集与缺失后的行为（分类通知、静默降级或回退）仍由各脚本在
自己模块内决定，需求集内的局部判定（如 Applause 的顶层 popover 支持）也留在各自模块。探测结果只用于诊断自证：Term Widget 的 `[运行时能力]` 区块、Workshop 失败恢复卡
的运行时能力与浏览器字段，都必须能在截图里直接定级，不上传、不当作鉴权或兼容性事实来源。

Term Widget 先从静态 Wiki TermIndex 安装现有单一 matcher / streaming controller / MutationObserver，
再把 `DaoyuanWorkshopAPI.getEntry()` 的 accepted current revision 作为动态 overlay 合并进同一 record
registry。相同 API identity + revision 不重编 matcher 或重扫 DOM；缺 API、非法 envelope、origin 拒绝、
读取失败、stale 或 uninstall 只移除 Workshop records 并回到 Wiki-only。Workshop entry 复用同一
popover、来源 badge、大类样式和 exact embed modal；签名作品 `packageDisplayName` 生成右对齐来源署名，
entry `displayName` 与受控物理 entry 的主 keys 进入同一 literal-term matcher，不使用 secondary keys、
正文或 Regex。不新增第二 Widget、popover、CSS skin、modal
renderer、轮询器或公开 subscription。合法空 `entries` 仍更新 source identity / revision；若当前已经
Wiki-only，则不替换 registry / matcher、不关闭 popover，也不触发 page reconciliation。

Scripts zone 部署继续为 fixture 同时物化 `prod` 与 `preview` 两套本地测试资产，但只有与
`VERCEL_ENV` 匹配的 channel 可以嵌入 Workshop `.dymod` 公钥注册表：
Production 对应 `prod`，Preview 与 Development 对应 `preview`。另一个 channel 的 controller
显式嵌入空信任根并在应用 `.dymod` 时失败关闭，不能读取或回退到另一环境的注册表。两个 Vercel
环境使用同名 `DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY`，各自注入本环境的值；Production
构建不依赖 Preview 变量，Preview 构建也不依赖 Production 变量。显式 CDN release 只构建命令选择的
channel，并要求调用环境提供匹配注册表：release CLI 按环境变量 →
`apps/scripts/.env.{channel}.local` → `apps/workshop/.env.cloudflare.{channel}` 的顺序解析，
注册表缺失时在任何构建步骤前失败关闭。

Workshop 错误报告由用户在设置中主动开启。Scripts 的可选 Sentry SDK 是同一 channel
Manifest 声明的独立资产，仅在当前 Tavern 会话收到用户同意后加载。Scripts release 使用与
Workshop 浏览器构建相同 channel 的公开 `NEXT_PUBLIC_SENTRY_DSN`；缺失时只保留本地控制台
诊断。普通 build/deploy 仍不发布 CDN，只有显式 `release:script:*` 才会发布该资产。

Streaming browser smoke 只从 `public/scripts/prod/latest/manifest.json` 的当前 channel root
派生 Widget、runtime 和 term-index，并验证 manifest identity 与必需文件闭包；不保留历史
worktree comparator、scratch bundle fallback 或 `no-llm-baseline` term summary 放行入口。

配置：

```text
assetPrefix = /scripts-static
DAOYUAN_SCRIPTS_ZONE_ENABLED = true | false
```

关闭时，页面、测试静态资源与 Functions 全部返回 404。启用时允许匿名只读访问，但所有测试响应必须 `no-store`、`noindex`。任何 Vercel build/deploy 都不得自动发布 CDN。

### 4.4 Check IP

`apps/check-ip` 是独立交付单元（Vercel/Cloudflare 双线），不属于 Wiki Multi-Zone，也不由
Wiki rewrite。它在 Production 使用 `https://check-ip.mayuworld.com`，拥有：

```text
/
```

根路径 `/` 返回按请求生成的 Shields 风格 SVG，展示请求到达 `mayuworld.com`
域名链路时观察到的出口 IP 与中文国家名。嵌入 `status.mayuworld.com` 时，左侧固定标识
`mayuworld.com`；非 CN IP 显示白边圆底绿色对号与绿色背景，CN IP 显示琥珀橙警告色背景与警告符号，
方便用户判断代理软件针对 `mayuworld.com` 域名的出口 IP 是否通过。Vercel 直连使用
`@vercel/functions` 的 IP 与 geolocation headers；Cloudflare 代理链路仅在同时
存在 Cloudflare request marker 时优先使用 `CF-Connecting-IP` /
`CF-Connecting-IPv6` 与 `CF-IPCountry`。所有 IP 在进入 SVG 前由
`ipaddr.js` 验证和规范化，SVG 由 `badge-maker` 生成。

该结果只用于用户自助诊断，不能作为鉴权、限流、审计或其它安全事实。服务不读取
Cookie、不持久化数据、不调用外部 IP 数据库，也不导入其它 app source。成功与失败
都返回可显示的 SVG；所有响应必须 `no-store`、`noindex`、允许跨源作为图片嵌入并
发送 `X-Content-Type-Options: nosniff`。

Check IP 保留 Vercel 与 Cloudflare 双线。Production 域名由 Cloudflare Worker
`daoyuan-check-ip`（vinext 构建）经 custom domain 承载；Vercel Project `check-ip`
保留但不再持有生产域名。Check IP 是轻量诊断服务，不设 Cloudflare Preview Worker。
远程构建部署目标复用 Workers Builds GitHub 集成（`main-cf`→Production；Production
Workers Builds Production project 与 trigger 尚未连接，见
[`2026-08-04-check-ip-vinext-cloudflare.md`](../decisions/2026-08-04-check-ip-vinext-cloudflare.md)），
远端入口为 `cloudflare-builds:{prepare,deploy}`；本地手动入口为根
`deploy:check-ip:check`（dry-run）与 `deploy:check-ip`（需显式授权）。

### 4.5 App Router 与 Route Shell 边界

详细动机、取舍、实施范围与验收规则见
[`2026-07-28-route-owned-app-router-boundaries.md`](../decisions/2026-07-28-route-owned-app-router-boundaries.md)
（状态：Frozen；首个实施切片与回归门禁自 2026-07-28 起已落地，持续切片中）。

- `page.tsx` 与 `layout.tsx` 默认保持 Server Component，负责 route params、
  metadata、服务端读取与路由级策略；只有需要 hooks、浏览器 API 或交互状态的
  精确叶子声明 `"use client"`。跨边界只传 React 可序列化数据，或以
  `children`/命名 slot 组合服务端渲染结果。服务端读取默认属于 `page.tsx`
  或页面内 Server section；只有所有子路由都需要且语义应跨导航保持的数据，
  才上移到 owning layout。
- route shell 由各 app 的 owning layout 组合。`@daoyuan/ui` 只共享
  provider-neutral 的 shell/chrome、slot 与 link contract；pathname 解释、
  导航项、同 zone `Link`/跨 zone anchor 选择和业务状态由 app client adapter
  注入。
- 优化目标是最小化长期客户端边界的依赖图，不是禁止根 layout 挂载 Client
  Provider。Auth、Preferences、navigation history 等真正全局的 Provider
  可以保留，但必须使用 leaf import，并通过 `children`/slot 保持页面主体由
  Server Component 渲染；不得从全局边界导入页面专属浏览器 runtime。
- Barrel 按边界管理，不一律禁止。`page.tsx`、layout、全局 Provider 与 Client
  Component 使用 leaf import；模块内部同一运行时的轻量 primitives 可以保留
  窄 barrel。无外部消费者的 app 内宽 barrel 在更新调用方和测试后删除；公开
  `@daoyuan/*` API 使用明确 subpath exports，真实旧消费者只通过有迁移期限的
  一对一 leaf re-export 兼容。
- Wiki 性能判断必须区分暖缓存网络、冷访问或新 deployment 的首次传输，以及
  完整刷新时的执行、初始化与 hydration。带内容哈希的共享 chunk 在同一
  deployment 内可长期缓存，客户端导航也不会重新挂载共享 root layout；因此
  不得仅以“减少页面切换时的重复下载”为理由重构现有 Wiki root composition。
  修复范围优先覆盖明显的横向页面耦合，以及 Markdown parser/renderer 等
  页面专属重依赖误入无关 route；不得为了暖缓存中的共享基础设施做大规模重构。
  其它现有组合只有在 bundle 分析或线上指标证明冷启动或主线程成本明显时才
  拆分。新增页面专属重依赖不得静态进入根布局；浏览器专用且非首屏必需的
  编辑器、图、Worker/WASM 等按所属 route 或首次真实交互加载。实际修复的
  链路使用现有 import graph 与 fresh production build 检查建立精确门禁，
  不新增通用依赖图框架。import graph 断言随 `pnpm check` 运行；manifest
  断言在 `verify:local` 构建验证中运行，并对 `.next` 产物做新鲜度检查
  （源码晚于产物即失败并要求先跑 Vercel 线 `build:vercel`）。Wiki
  与 Workshop 分开实施；每个切片只处理一条已证明的链，优先处理页面专属
  重 runtime 误入，并在同一切片加入相应门禁。Markdown 隔离不自动触发
  服务端迁移；只有无客户端交互且能保持安全、DOM/CSS、可访问性与渲染语义
  的展示才迁到 Server Component，编辑与实时预览继续使用 route-owned
  Client Component leaf。
- Wiki 的 Catalog、Modal、Preferences、Auth 与 Workshop 的 Registry、
  Preview、Browser Auth、private data scope 保持各自的 provider/runtime
  生命周期，并挂在最窄的 owning layout。本阶段不提取统一 session、provider
  或 runtime；只有相同运行时语义出现第二个真实 delivery-unit 消费者时再评估。

## 5. Zone 路由与域名

当前 Cloudflare 的公开 Workshop 路由与 Wiki 共用主站域名，由 Worker route 分发；
以 `apps/wiki/wrangler.jsonc` 和 `apps/workshop/wrangler.jsonc` 的当前环境配置为准。
本地／历史 Vercel Multi-Zone rewrite 只有在 enable flag 为 `true` 且 origin 有效时才注册。

本地：

```text
Wiki       http://127.0.0.1:3000
Workshop   http://127.0.0.1:3001
Scripts    http://127.0.0.1:3002
Check IP   http://127.0.0.1:3003
```

当前 Cloudflare 公开入口：

| 环境 | Wiki | Workshop |
| --- | --- | --- |
| Preview | `https://preview.daoyuan.mayuworld.com` | `https://preview.daoyuan.mayuworld.com/workshop` |
| Production | `https://daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com/workshop` |

Workshop 的 `/workshop*` 与 `/workshop-static*` 请求分别由对应环境的 Workshop Worker 承接。
供浏览器使用的 `workshopOrigin`／`appOrigin` 只填上述主站 origin，不包含 `/workshop` 路径。
例如生产开局创建器必须使用 `--workshop-origin https://daoyuan.mayuworld.com`，
预设通信页面为 `https://daoyuan.mayuworld.com/workshop/embed/opening-presets`。

早期 Multi-Zone 文档中的 `workshop.daoyuan.mayuworld.com`、
`preview.workshop.daoyuan.mayuworld.com` 及 Scripts zone 子域名是历史 upstream 配置，
不能据此推断当前浏览器可达性，也不能作为创建器的生产／预览访问地址。
历史拓扑保留于 [Multi-Zone ADR](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md#5-稳定-origins-与-canonical)。
Scripts CDN 资产使用 `https://cdn.daoyuan.mayuworld.com`，与 Workshop 页面 origin 分别配置。
开局创建器的构建、导入与线上回读见 [开局创建器发布操作](../operations/character-creator-release.md)。

Wiki 用户可见 canonical 始终使用 Wiki 域名。Zone origin 不进入 metadata、分享链接或 sitemap。
Check IP 使用 `https://check-ip.mayuworld.com`，是可直接嵌入 `status.mayuworld.com` 的独立图片 origin，不参与 canonical
或 sitemap。

跨 zone 链接必须是普通 anchor；共享组件通过 render slot、`asChild` 或 app adapter 接收链接实现，不导入 Next router。

每个交付单元返回：

```text
X-Daoyuan-Zone: wiki | workshop | scripts | check-ip
```

## 6. Packages

### 6.1 `@daoyuan/schema`

提供所有交付单元共享的纯文本边界、RFC 8785 规范 JSON、JSON Envelope 与版本化 codec：

```text
@daoyuan/schema/canonical-json
@daoyuan/schema/text
@daoyuan/schema/versioned-envelope
```

`text` 入口只提供 well-formed Unicode 检查与可组合 Zod 字符串边界；`canonical-json` 入口以成熟 `canonicalize` 依赖实现 RFC 8785，并在输入与实际输出上强制 I-JSON Unicode 前提。NFC、LF、长度和业务语义仍由消费领域叠加。该 package 只依赖 Zod 与纯 JSON serializer，不拥有 Catalog、Auth、Redis 或 Widget 业务 schema，不读取 env，也不依赖 React、Next、Node 或 server-only。业务 schema、历史版本联合与迁移函数跟随所属领域或 adapter 共置。详细规则见 [`schema-evolution.md`](./schema-evolution.md)。

### 6.2 `@daoyuan/config`

公开入口：

```text
@daoyuan/config/eslint/next
@daoyuan/config/postcss
@daoyuan/config/testing/fail-on-unexpected-console
@daoyuan/config/testing/flush-pending-updates
@daoyuan/config/testing/install-synchronous-animation-frame
@daoyuan/config/testing/intersection-observer
@daoyuan/config/testing/vitest-setup
@daoyuan/config/tsconfig/base.json
@daoyuan/config/tsconfig/next.json
```

不提供 Next runtime、zone rewrite、Vercel 或 app env schema。
共享测试 setup 的公开子路径保持稳定；会改变完整测试运行环境的传递实现归入
`packages/config/testing/setup/**`。各应用同样将自身的全局 setup 实现归入
`tooling/testing/setup/**`，使受影响测试的强制重跑边界由职责目录表达，而不是
在消费端维护易漂移的文件名清单。普通测试 helper 仍由 Vitest 依赖图追踪。

### 6.3 `@daoyuan/ui`

拥有：

- shadcn/Radix 基础组件。
- `cn()`。
- semantic tokens。
- Wiki 与 Workshop 共用的中性 topbar 外观与栏目弹出控件（`@daoyuan/ui/topbar`、`@daoyuan/ui/topbar.css`）；品牌、链接、搜索、账户动作与页面布局仍由各 app 组合。共享的 `@daoyuan/ui/grid-reflow` 只处理浏览器布局过渡，`@daoyuan/ui/page-scroll-progress` 只读取页面滚动进度；各 app 持有侧栏状态与列表数据。 Workshop 的条目检索复用已验签的 ReleaseContent session，仅检查公开名称和关键词；最多 2 份文档并发读取，自动检查完当前范围并逐批显示进度与匹配结果。失败项由用户显式重试，一次重试遍历全部失败项，不自动循环重试。作品元数据匹配独立完成，条目失败与未完成范围显式提示，查询切换取消旧批次，不另建持久化搜索索引。
- Wiki 正文、Workshop 公开内容与 README 编辑预览共用的中性 Markdown
  renderer、页面安全标题映射、GFM 基线与品牌排版；各 app/package 继续拥有链接、
  图片、词条、高亮、复制、资源上限与 raw HTML 等信任和业务策略。
- Wiki 与 Workshop 共用的 provider-neutral 账户设置弹窗纯 UI。
- Wiki 与 Workshop 共用的 App Router/TanStack window virtualizer 生命周期；
  业务 grid、测量参数、fallback markup 与 presentation 仍由消费 app 拥有。
- Wiki Gallery 与 Workshop 公开目录共用的稳定随机原语：`@daoyuan/ui/stable-random`
  提供 `mixUint32` 与每个 `Document` 一次的 uint32 seed，显式 client-only 的
  `@daoyuan/ui/use-document-shuffle-seed` 把它作为 `number | null` 交给消费侧；
  score 函数、tie-break、排序词表与 seed 未知时的展示顺序仍由各 app 拥有。

公开入口为逐组件子路径（例如 `@daoyuan/ui/button`、`@daoyuan/ui/dialog`、`@daoyuan/ui/account-settings-dialog`、`@daoyuan/ui/legal-consent`、`@daoyuan/ui/field`、`@daoyuan/ui/markdown`）、显式 client-only 的 `@daoyuan/ui/window-virtualizer` 与 `@daoyuan/ui/use-document-shuffle-seed`，以及 `@daoyuan/ui/stable-random`、`@daoyuan/ui/cn`、`@daoyuan/ui/tokens.css`、`@daoyuan/ui/markdown.css`、`@daoyuan/ui/dialog.css`、`@daoyuan/ui/account-settings-dialog.css`、`@daoyuan/ui/legal-consent.css`。不提供根 barrel，也不预建尚无实现的 hooks 入口。

不拥有：

- Catalog、Auth、Applause 等业务概念。
- `html`、`body`、页面背景、站点 Header 或应用布局。
- app route 选择、导航状态机、环境变量或数据加载。

共享 UI 使用源码直出的 JIT package，不生成 `dist`。交互组件逐文件声明 `"use client"`。组件自带的基础样式（如 `dialog.css` 的 `c-dialog__*`，以及 provider-neutral 的账户设置呈现）保持业务中性，随包发布；app 侧只在模块 CSS 中叠加业务变体（如 Wiki 的 `c-auth-dialog__content--prompt` 与赞数补充信息）。账户设置组件只接收已解码的展示 DTO、文案和动作/链接，不读取 Auth API、Cookie 或环境变量。

### 6.4 `@daoyuan/search`

已实施的共享搜索能力由
[`catalog-search-provider-spec.md`](./catalog-search-provider-spec.md) 与
[`2026-07-29-shared-catalog-search-provider.md`](../decisions/2026-07-29-shared-catalog-search-provider.md)
定义，冻结架构现已成为生产基线。browser-safe 的
`packages/search`，承载 provider-neutral contract、fallback 编排、排名比较器、
拼音 query 规范化以及通用 substring/Orama adapter，并要求 Wiki 与 Workshop 各有
真实生产 consumer。Orama 与 artifact fallback chain 只用于 Catalog；Workshop
公开 Registry 目录只使用 substring adapter 包装现有查询。共享包不拥有 Catalog
或 Registry 文档 schema，也不拥有 app 的 fetch、cache、route、筛选、分页和 UI
状态。

公开入口：

```text
@daoyuan/search/provider
@daoyuan/search/ranking
@daoyuan/search/query
@daoyuan/search/query/pinyin
@daoyuan/search/orama
@daoyuan/search/substring
```

公开入口必须显式注册；不提供 `@daoyuan/search` 根入口。所有入口不读取 env，不导入
React、Next、SWR、Node builtin、app source 或领域 DTO。`pinyin-pro` 不进入该包的
浏览器依赖图。

### 6.5 `@daoyuan/catalog`

Catalog 专用搜索文档、scope、manifest 与 artifact Zod codec 位于
`@daoyuan/catalog/search`，并依赖 `@daoyuan/search` 的通用 runtime。Gallery、
Lore 与 Fortune 共享该 Catalog contract；Workshop Registry Search 不依赖
`@daoyuan/catalog`，也不新增搜索 artifact lineage；它只对固定 generation 的现有
Registry Index substring 查询做 provider 形状适配。Wiki 的 Gallery、Lore 与
Fortune 使用在同一文档闭包融合完整 substring 命中的 Orama primary，并保留
deterministic substring fallback；
Workshop 不读取 Catalog 搜索资源。

该入口同时拥有 browser/workerd-safe 的有限字节解码与 SHA-256 校验 primitive，供
Catalog Data Node loader 和 Wiki Cloudflare ASSETS adapter 复用；它只接收字节与显式
版本/revision，不读取 env、文件系统或 app provider。

`@daoyuan/catalog/agent-knowledge` 是 Wiki producer 与 Wiki/Workshop 浏览器 consumer
共享的 current-only 知识协议：它只定义已发布人物/设定的严格 v1 搜索、错误与 Markdown
读取 envelope，固定 Agent 搜索 API 路径，以及人物/设定 canonical path allowlist。Wiki
继续拥有搜索资源、公开字段投影、API 和 Markdown 内容协商；共享入口不读取 Catalog
Data、环境变量或任一 app source，也不成为通用 URL fetcher。

公开入口：

```text
@daoyuan/catalog/versioning
@daoyuan/catalog/versioning/registry
@daoyuan/catalog/versioning/policy
@daoyuan/catalog/versioning/normalization
@daoyuan/catalog/versioning/core-version
@daoyuan/catalog/versioning/cards
@daoyuan/catalog/character/domain
@daoyuan/catalog/character/routes
@daoyuan/catalog/lore/domain
@daoyuan/catalog/lore/routes
@daoyuan/catalog/fortune/domain
@daoyuan/catalog/images
@daoyuan/catalog/images/limits
@daoyuan/catalog/embed/protocol/messages
@daoyuan/catalog/embed/ui/modal-bridge
@daoyuan/catalog/embed/protocol/workshop-entry-index
@daoyuan/catalog/embed/protocol/workshop-tavern
@daoyuan/catalog/embed/protocol/workshop-dymod/contracts
@daoyuan/catalog/embed/protocol/workshop-dymod/identity-contracts
@daoyuan/catalog/embed/protocol/workshop-dymod/resource-inspector
@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector
@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier
@daoyuan/catalog/embed/protocol/workshop-dymod/markdown-link-policy
@daoyuan/catalog/search
@daoyuan/catalog/search/contracts
@daoyuan/catalog/search/substring
@daoyuan/catalog/agent-knowledge
@daoyuan/catalog/modal/asset
@daoyuan/catalog/modal/entry
@daoyuan/catalog/modal/layout
@daoyuan/catalog/modal/frame
@daoyuan/catalog/modal/media
@daoyuan/catalog/modal/portrait-controls
@daoyuan/catalog/modal/vertical-cover
@daoyuan/catalog/modal/styles.css
@daoyuan/catalog/terms/domain
@daoyuan/catalog/terms/index
@daoyuan/catalog/terms/popover
@daoyuan/catalog/terms/popover/markdown
@daoyuan/catalog/terms/popover/markdown.css
@daoyuan/catalog/applause/domain
@daoyuan/catalog/applause/domain/contracts
@daoyuan/catalog/applause/domain/periods
@daoyuan/catalog/applause/domain/ranking
@daoyuan/catalog/applause/domain/registry
@daoyuan/catalog/applause/protocol
```

`modal/layout` 只拥有 Wiki/Workshop 共用的图片比例与人物尺寸输入计算；`modal/styles.css`
唯一拥有人物和 Lore 两类 modal 几何。Wiki 人物的业务 composition 和 loading 直接消费共享
人物布局语义，`ModalEntryLayout` 的 side/top 分别选择人物/Lore；app 样式保留业务内容与皮肤。


ModalAsset v4、Frame、Media、共享样式与 EmbedModalBridge 由 Wiki 和 Workshop 两个交付单元
共同消费。Frame 只拥有 dialog/backdrop/关闭、focus/Escape 与 overlay scope；Media 只拥有图片
选择、预热/fallback、preview 和键盘/触摸交互；bridge 只拥有 iframe lifecycle。它们不导入 Next
router、任一 app source、Registry 或 term index，surface-specific renderer、图片 provider 与关闭
adapter 继续由各 app 组合。其它业务 UI 仍只有在出现两个真实 app 消费者时才进入对应
`<capability>/ui`。

`embed/protocol/workshop-entry-index` 是 browser/workerd-safe 的 current-only v1 owner：它从 `unknown` 解码
`revision + workshopOrigin + entries` Envelope，并拥有 canonical Workshop exact release / exact entry
embed path builder。Scripts 只从当前角色已闭合 ownership / Binding / Ledger / marker / inventory 且
实际 enabled 的受控 Character / Worldbook 生成该快照；只额外带入当前受控物理 entry 的主 keys，
不把 secondary keys、正文、Regex、图片字节、Registry locator、mutation 或 session 信息带入共享
contract。Workshop 只消费 route primitive，不读取 Scripts state。

该 leaf 的浏览器依赖只落到两个更窄的纯 contract：
`embed/protocol/workshop-dymod/identity-contracts` 用轻量 stable numeric-triple 校验拥有 package / version /
entry / display-name identity，`images/limits` 只拥有图片文本长度常量。term runtime 不导入包含 range、
relations 与完整 Dymod schema 的 `workshop-dymod/contracts`，因此不会把 `semver` 带进 matcher bundle；
Scripts-internal entry-state invalidation 也从精确 event leaf 消费，不获得 Host/content/controller。相同构建与
minifier 下，term runtime 必须通过可复现的 baseline / metafile 体积门禁；最终静态闭包不得包含宽 Dymod
contract、SemVer、Workshop Host、content runtime 或 artifact verifier。每次具体交付的测量值属于对应
Compose delivery report，不作为长期架构常量维护。

公开入口必须显式注册；不提供 `@daoyuan/catalog` 或 protocol 根入口。
消息、Tavern contract、dymod contract、投影、资源检查与 transport verifier 必须从各自子路径导入；
transport verifier 只进入实际消费 `.dymod` artifact 的 Scripts apply runtime。Domain/contracts/protocol
不读取 env，不导入 React、Next、Node 或 server-only 文件。

### 6.6 `@daoyuan/catalog-data`

拥有：

```text
data/
generated/
src/server/
src/build/
src/applause/
src/images/
src/opening/
src/public/
src/source/
src/terms/
src/versions/
src/workshop/card-manifests/
```

依赖 `@daoyuan/catalog` 的 domain、versioning 与 Catalog Search codec。
Catalog 搜索投影、`pinyin-pro` 构建和 Orama snapshot producer 位于这里；生成物继续
提交 Git。Wiki consumer-owned sync 在 Cloudflare dev/build 前把这些事实物化为 ignored 的
私有 ASSETS 投影，并在 Vercel dev/build 前清理该投影；Vercel server loader 仍直接读取
Catalog Data 生成物。普通 build 不访问网络，不读取部署 secret。

公开入口：

```text
@daoyuan/catalog-data/server
@daoyuan/catalog-data/image-normalizer
@daoyuan/catalog-data/artifacts
@daoyuan/catalog-data/search-metadata
@daoyuan/catalog-data/paths
@daoyuan/catalog-data/term-summaries
@daoyuan/catalog-data/workshop-card-manifests
@daoyuan/catalog-data/workshop-card-manifests/definition
@daoyuan/catalog-data/opening
@daoyuan/catalog-data/opening/contracts
@daoyuan/catalog-data/opening/build
@daoyuan/catalog-data/workshop-character-pools
```

`workshop-card-manifests` 公开严格 CardManifest codec、JCS 内容哈希和精确发布 loader；不完整映射只能作为测试 fixture，不能进入 published registry。它不再生成或导出无人消费的 CardManifest Presentation 投影。`apps/workshop` 的正式发布流程把这些 Git 事实与 Neon 已发布 PackageRelease 规范化为不可变 RegistrySnapshot；公开 SSR 与浏览器消费者会话读取同一套物化 Index schema 和发布事实，前者可按请求读取当时的当前 generation，后者在目录、详情、预览和配置间统一固定一代。任何路径都不能在请求时从 Git/Neon 动态拼装第二套公开投影。Neon、用户快照或 resolver 请求都不下沉到 `packages/catalog-data`，`generated/` 永不直接公开。

游戏版本的唯一手写定义是 `packages/catalog/src/versioning/definitions.ts`：Wiki 系列
选择及发布策略、精确卡身份和显式能力在同一配置中维护，现有 versioning 与 CardManifest
公开接口从它派生。它只含纯数据，不依赖 Node、codec 或 Catalog Data。角色卡原始输入按
精确版本存于 `data/cards/<coreVersion>/source.json`，固定路径由同一约定派生；图片、摘要
与 Catalog 生成物仍按系列保存。Wiki 推进当前系列选择不会修改旧 Manifest 的精确身份。

`pnpm generate:versions` 统一生成 Manifest、字面量 lazy import 表、角色池和已声明支持的
开局数据/身份；`pnpm validate:versions` 检查配置、生成漂移及 Wiki 版本输入。真实源数据、
图片与审核过的条目 binding 仍由原所有者维护。CardManifest 的纯 definition 与 published
loader 分开；Opening 的 contracts/build/runtime 分开，两个生成器均不依赖自己的生成物，
可从原始输入重建。开局完整快照按精确版本生成，不再维护版本 if 分支或手写差异补丁。

Wiki 与 Workshop 继续消费同一份固定输入并保持独立发布选择；`source.catalogVersion`
仍为系列注记，不能反推精确卡版本。当前支持集合、历史 Manifest 字节/哈希及所有 shipped
v1 开局 durable lineage 不因登记集中而变化；新增能力必须显式审核，不由版本大小推断。

### 6.7 `@daoyuan/monitoring`

公开入口：

```text
@daoyuan/monitoring/server
```

这是 Wiki 与 Workshop 共同消费的最小 `server-only` HTTP 监控边界，只拥有
`healthz`/Production `readyz` 的空响应、禁止缓存、组件标识和 Bearer
鉴权语义。两个 Project 读取同一个
`DAOYUAN_PRODUCTION_READINESS_SECRET`；该值是 canonical Base64URL 编码的
32 字节随机值，在 Vercel 中使用普通 Environment Variable，不能启用
Sensitive。共享 package 不拥有 Redis、Neon、Blob、Registry 或其它业务探针；
具体只读探针仍由各 app 自己的 monitoring module 组合。

`healthz` 只证明对应 zone 的进程可达且 enable flag 有效，不访问远端依赖。
`readyz` 只在 Production 和配置完整时存在，未授权返回 `401`，硬依赖失败返回
`503`，成功返回空 `204`。Flags、Workflow、Cron 与 Runtime Cache 不进入
`readyz`；Workflow/Cron 应由独立 heartbeat、队列积压和非终态任务年龄监控，
Flags 应由带测试账号的合成检查覆盖。当前监控矩阵与 Better Stack 手工配置见
[`status-monitoring.md`](../operations/status-monitoring.md)。

### 6.8 `@daoyuan/webmcp`

公开入口固定为：

```text
@daoyuan/webmcp/registration
```

这是 Wiki 与 Workshop 两个交付单元共同消费的 browser-safe 渐进增强 primitive，只拥有
当前 `document.modelContext` 能力检测、从 owning Zod schema 生成输入 JSON Schema 并在
执行时从 `unknown` 解码、JSON 结果校验，以及以一个 `AbortSignal` 注册和清理一批工具。
它不依赖 React/Next，不拥有任一业务 tool、权限、确认、Draft 状态、搜索、上传或错误文案。
各 app 在自己的 Client Component 生命周期组合具体工具；不提供根 barrel、旧
`navigator.modelContext` 别名、runtime polyfill、非标准注销 API 或 output schema 扩展。

### 6.9 `@daoyuan/rule-engine`

`@daoyuan/rule-engine/engine` 提供 code-owned rule 与 scope binding、版本化有序 ruleset、
同步/异步执行及严重级别统计。Workshop 作者与编辑器、Scripts 消费的 Catalog 产物/安装校验
共同使用它。核心不依赖 app DTO、Node、React、数据库或投影业务；具体规则仍由各自领域拥有，
服务端预算/报告/lease 与 Controller 的会话/CAS/写入/读回由原 adapter 管理。
引擎无根 barrel、动态插件、表达式 DSL 或自动依赖调度。规格见
[`workshop-rule-engine.md`](../compose/spec/workshop-rule-engine.md)。

## 7. Auth

`@daoyuan/auth` 是 Wiki 与 Workshop 的共享会话边界，公开入口固定为：

```text
@daoyuan/auth/contracts
@daoyuan/auth/browser
@daoyuan/auth/session/config
@daoyuan/auth/session/server
@daoyuan/auth/server/principal
@daoyuan/auth/server/dpop-consumer
```

`contracts` 与 `session/config` 是 browser-safe 边界；前者同时提供 session response DTO/codec、跨标签页 `session-changed` codec、Tauri external attempt HTTP codec、独立 Auth bridge codec 与单方法 `ExternalAuthNavigator` 端口，不包含 React、Next、Redis、Tauri 全局读取或 Cookie writer。`browser` 子路径由 Wiki 与 Workshop 共同消费，内部高内聚地分为 pure policy、唯一 coordinator、穷尽 failure presenter、窄 ports/adapters 与 public facade；只公开 facade、不可变状态/结果和最小 port types，禁止从内部文件 deep import。presenter 只把类型化 failure 与必要 surface/transport 映射为稳定 severity、精确文案和语义恢复动作，不渲染 UI、不执行导航。`browser` 不依赖 React、Next、provider secret、Redis、Workshop identity/RBAC、`@daoyuan/ui` 或 server-only 模块，也不提供插件注册表、service locator 或任意状态机拼装入口。架构测试必须从 `./browser` 入口检查完整 import graph，拒绝到达 `server-only`、Cookie/JWE writer、任一 app source 或上述 UI/runtime 依赖。配置 codec 使用 Zod 解析调用者显式传入的 environment，不在模块内读取 `process.env`。`session/server` 与 `server/principal` 是 `server-only` 边界，拥有共享的 current-only JWE session codec、Cookie source policy 与最小已验证 principal DTO；旧 session 必须失败关闭并由 Wiki Cookie lifecycle 清退，不能引入历史 reader 或 retained secret。`server/dpop-consumer` 同样是 server-only，只拥有跨 Wiki/Workshop 的 policy schema、共享 policy 规范定义、token/proof verifier primitive、key derivation 和窄 replay/clock ports；不读取环境变量、Redis、Workshop Registry/Blob、Wiki provider 或任一 app source。未知未来 session、grant、token 或 policy schema 必须失败，不能静默按当前版本解释。

Wiki 独占 Discord provider、OAuth start/callback、PKCE、primary/embed Cookie lifecycle、embed grant、external/DPoP attempt、same-origin Auth HTTP routes 和 consumer token routes；`@daoyuan/auth/browser` 只是这些协议的共享客户端，不成为认证 authority。当前登记 Wiki applause 与 Workshop artifact-download 两个 consumer policy；Wiki 拥有 attempt、grant/token mint 与相应 Redis repository，两个资源 owner 使用共享 verifier 并保留各自的配额、replay 与业务边界。Scripts 只实现受约束的宿主导航，除了精确 Cookie external URL 外只允许 `mode=dpop&attemptId=...`，不接收 token、proof、poll secret 或策略字段。

设置和消费动作共用 `startLogin(intent, { consumerPolicyId })`，完整会话操作省略 policy。
顶层保持 Cookie popup/redirect；普通 iframe consumer 先在点击中请求 Storage Access，成功
立即提交 Cookie 表单，拒绝/不支持后才 fresh session/probe 并按明确 miss 选择已登记 DPoP。
原生宿主保留 fresh session/probe 与 external navigation。异步浏览器准备复用 `authorize`
续接及绑定 attempt 轮询，不另建 popup 状态机；详细矩阵以认证规格为准。

通过主域名 `/workshop/**` 进入的 Workshop 与 Wiki 处于同一浏览器 origin，delivery unit 边界不构成浏览器跨源边界。Workshop 登录按钮调用共享 facade、再由其调用 Wiki 认证入口，不得硬导航或重新加载当前 Workshop document；TauriTavern Host 在 Workshop 主 iframe 完成可信 controller handshake 后公布同一 external-auth bridge，并在 session/recovery/uninstall 失活时立即撤销；term-widget 词条与 creator 目录 iframe 则绑定各自精确 source/origin 的 ready，目录卸载、刷新或销毁时撤销。嵌套 creator 可复用可访问祖先的宿主导航能力，消息接收仍留在直接父窗口。新增 capability request 只让已注册 host 在校验精确 frame/origin 后重发既有公告；旧公告与旧 reader 保留，延迟订阅恢复需要更新 host，混合版本边界见 [`schema-evolution.md`](./schema-evolution.md)。原 iframe、页内内存状态与顶层 Cookie 分区保持不变。Cookie external result 在原分区写入 embed Cookie 后，Workshop 重新权威读取共享会话，再由自己的 identity/RBAC 生成 actor；consumer 结果不生成 actor。Cookie reader 接受 primary 或 embed，高风险能力仍为 Cookie-only，管理 document 额外要求 primary。直接 Workshop upstream origin 不参与共享 OAuth、Cookie 签发或 DPoP 登录契约，也不共享主域名 `__Host-` Cookie；它只在 Development/Preview 提供上述手工 Cookie introspection 与同源 mutation 开发例外。

Workshop artifact consumer 不改变上述签发 authority：Wiki 继续独占
OAuth、grant、token exchange 和 access-token mint，并在全局 registry
composition 中注册共享的 `workshop.artifact-download.v1` definition。
Workshop 使用同一 server export 验证该 policy 的 token/proof，随后独立执行
current Registry、resource replay、subject limiter、下载计数、下载能力
Envelope 和 private Blob 签发。Workshop Project 的 edge Firewall 仍是
Workshop-owned deployment/cost boundary，不进入共享 consumer policy。
DPoP 只授权 canonical Workshop 服务端签发 endpoint，不直接授权 Blob provider，
不创建 `WorkshopActor`，也不能到达其它 Workshop route。当前源码已在 Wiki
registry、Workshop verifier 与 browser policy 同时登记；远端环境的部署与发布
事实仍须独立核验。

只有弹窗呈现进入 `@daoyuan/ui/account-settings-dialog`；认证生命周期与 failure presenter 进入 `@daoyuan/auth/browser`，两个 package 不互相依赖。Wiki 与 Workshop 各自 wrapper 只提供展示 DTO、surface、受约束 `returnTo`、可选已登记 policy 与动作，不导入 Wiki app source，不复制认证状态机，也不把 OAuth URL、scope、Cookie 或 Workshop 权限传入共享 client。设置从真实 Cookie session 或对应有效 consumer 呈现一个已连接/退出状态；无 profile 的 consumer 使用通用身份，不虚构 Cookie session 或 RBAC。wrapper 只能选择 presenter 结果显示在 toast、Dialog 或页内，不能覆盖精确文案、合并分类或把语义 action 改成任意导航。详细 surface、fallback 与已接受限制只见 [`discord-auth-spec.md`](./discord-auth-spec.md) 和对应 [ADR](../decisions/2026-07-23-capability-driven-auth-flow.md)。

`@daoyuan/auth` 不读取 Workshop PostgreSQL，也不拥有 `discordSubjectKey`、`publisherId`、profile、处罚或 RBAC。上述身份映射和每次 mutation 的当前角色检查都属于 `apps/workshop/src/modules/identity`；共享会话有效不等于拥有 Workshop 写权限。

Workshop session source policy 保持无状态固定优先级：有效 primary 胜过有效 embed，即使两者 Discord subject 不同；primary 缺失或无效才回退合法 embed。普通读取不比较两个 profile、不产生冲突 DTO，也不写 Cookie；显式 primary-session adoption 只在 primary 验证成功后把同一 token 同步到当前 embed 分区，不把 embed 提升为 primary，也不能枚举或修改其它顶层分区。

Workshop 身份密钥按分阶段部署轮换：先在全体实例仍使用旧 active lookup key 时把新 key 作为 staged retained candidate 加入，确认配置收敛后再把新 key 切为 active 并保留旧 key，直到休眠 profile 完成惰性迁移。轮换期间的任何回滚也必须同时保留两代 lookup key。lookup active key 与 publisher HMAC key 禁止在同一次滚动部署中同时换代，否则新旧实例可能为首次写入的同一 Discord subject 生成两套互不冲突的身份。

session secret、lookup active/retained keys、publisher HMAC key 与 `.dymod` Ed25519 active/retained signing seeds 是四类独立 32-byte 密钥材料，所有实际值必须跨类别全量不复用。M11 的 Workshop server composition helper 对显式解码后的四类字节执行 constant-time fail-closed 检查；M12 发布 runtime 在创建 signer/Workflow adapter 时必须调用该组合入口，不能只依赖各自 config 内部的同类去重。Ed25519 private keyring 固定为一个 active seed 与最多 7 个 retry-only retained seeds；超过上限前必须先让最旧 key ID 的全部 frozen publication 成功或明确终止，才能移除其私钥，公钥仍永久保留。Ed25519 公钥不是 secret，但 public registry 的 key ID、trust domain 与由 private seed 派生的公钥仍必须完全匹配。

首个 Workshop admin 只能对已经存在的 `publisherId` 显式运行根级 `workshop:bootstrap-admin:*` 命令创建，不接受 Discord ID。`DAOYUAN_WORKSHOP_BOOTSTRAP_ADMIN_PUBLISHER_ID` 只保留给原有无参数 CLI，不进入 build、dev 或请求时 allowlist。首位 admin 引导完成后，角色可以由当前 admin 在请求事务中授权，也可以由拥有目标环境凭据的运维人员运行根级 `workshop:grant-moderator:*` / `workshop:grant-admin:*` 命令授予；运维命令不能撤销角色，默认只 dry run，只有显式 `--apply` 才写入。运维授予固定记录 `grantSource=operator`、空 actor/grantor 与固定原因，仍复用同一套安全 revision、角色历史和安全审计事务。

## 8. Catalog Data 与公开 registry

原始 Catalog 数据和生成物的唯一所有者是 Catalog Data。Wiki runtime 与 Scripts build 都通过公开入口消费。

Applause 永久人物身份基线属于 Catalog domain：

```text
packages/catalog/src/applause/domain/character-registry.json
```

Catalog Data 从该基线生成派生公开文件：

```text
packages/catalog-data/generated/public/applause-character-registry.json
```

Wiki 在 dev/build 前将派生文件同步到 `apps/wiki/public/`。生成文件与交付副本都不是新的身份事实源。
Workshop 角色池也复用该永久基线，将主世界书启用 UID 映射为规范角色名后过滤各版本静态名单；
读取包含 retired 的永久身份，不借用当前点赞资格，也不另外生成角色身份表。

数据一致性验证使用临时 output root 重建并比较忽略 `generatedAt` 的语义哈希。缺少图片尺寸或其它必要输入时离线构建必须失败；网络同步通过独立 operation 执行。

Catalog v53 的版本化图片输入是完整上游 ImageIndex v2 快照
`packages/catalog-data/data/catalog/versions/v53/images.json`。共享
`@daoyuan/catalog/images` contract 严格验证 character 与 sect；当前 Catalog 生成管线只投影
character 图片，sect 仍保留在源快照与共享类型中。普通构建不读取 GitHub 或其它可变远端。

Catalog 图片对象的上传与回收都是独立显式 operation，不进入普通 build 或 Vercel
deploy。图片同步以精确 origin 识别自有 CDN source，默认先验证公网对象存在；
`--verify-content` 才核对完整 source、主图与 OG hash。OG 统一从规范无损 WebP
主图派生，profile 变化必须通过显式 `sync:images:r2 --all` 全量迁移，不能做部分
版本切换。`sync:image:clean` 以当前 Image Manifest 为保留集合，默认只列举
`characters/images/v1/` 的直接子对象并生成 dry-run；只有 `--apply` 才删除差集并
重新列举验真。自定义 `--directory` 只能位于 `characters/images` 命名空间，且同样
不递归，因此选择 `characters/images` 不会清理 `v1/**`。执行 `--apply` 前必须先
部署由当前 `image-assets.json` 生成的 Catalog artifacts。

## 9. CSS 与 shadcn

`packages/ui/components.json` 是共享基础组件的 registry 目标。Wiki 与 Workshop 各自保留 app-level `components.json`，将 `ui` 与 `utils` alias 指向 `@daoyuan/ui`。

所有配置保持相同的 style、Radix、Lucide 与 Tailwind v4 设定，并使用 `rsc: true`。

每个 Next app 保留自己的 `globals.css`。Wiki 的聚合入口包含：

```css
@import "tailwindcss";
@import "tw-animate-css";
@import "../shared/styles/tailwind.css";
@import "@daoyuan/ui/tokens.css";
@import "@daoyuan/catalog/terms/popover/markdown.css";
/* …模块样式… */
@import "@daoyuan/ui/dialog.css";
@import "../modules/auth/ui/auth.css";
```

Wiki 显式 `@source` 扫描 `apps/wiki/src`、`packages/ui/src` 与 `packages/catalog/src`。Workshop 当前保持最小 zone CSS；开始消费共享组件时必须同时加入对应 workspace source。各 app 独立维护页面级 tokens、`html`/`body` 与布局样式。

## 10. Tasks 与命令

根命令：

```text
pnpm dev                      # Wiki + Workshop + Scripts + Check IP（Cloudflare 运行时，默认平台）
pnpm dev:cloudflare           # 同上，显式 Cloudflare 运行时
pnpm dev:vercel               # Wiki + Workshop + Scripts + Check IP（Vercel 运行时）
pnpm dev:wiki                 # Wiki 3000（Cloudflare）
pnpm dev:workshop:cloudflare  # Workshop Cloudflare runtime，3001
pnpm dev:workshop:vercel      # Workshop Vercel runtime，3001
pnpm preview:workshop:vinext-auth # Wiki vinext 3000 + Workshop vinext artifact 3001
pnpm dev:scripts              # Scripts 3002（next dev）
pnpm dev:check-ip             # Check IP 3003（Cloudflare）
pnpm build           # 完整仓库
pnpm test            # Turbo：各 workspace unit/integration + Workshop Workflow
pnpm test:workflow   # 只执行 Workshop Local World integration suite
pnpm test:e2e        # Playwright browser E2E
pnpm check           # typecheck + lint + test + 模块边界
pnpm check:affected  # Husky：根级检查 + affected workspace + 全图模块边界
pnpm workshop:bootstrap-admin:preview --target <publisherId> [--apply]
pnpm workshop:bootstrap-admin:production --target <publisherId> [--apply]
pnpm workshop:grant-moderator:preview --target <publisherId> [--apply]
pnpm workshop:grant-moderator:production --target <publisherId> [--apply]
pnpm workshop:grant-admin:preview --target <publisherId> [--apply]
pnpm workshop:grant-admin:production --target <publisherId> [--apply]
pnpm workshop:db:rebaseline:preview|production     # Registry rebaseline，破坏性，需显式授权
pnpm workshop:smoke:revalidation:preview|production
pnpm workshop:sync:public-cors:preview|production
pnpm workshop:sync:private-cors:preview|production
pnpm deploy:wiki:check:preview|production          # Wiki Cloudflare 部署 dry-run
pnpm deploy:wiki:preview|production                # Wiki Cloudflare 部署，需显式授权
pnpm test:e2e:<suite>     # 聚焦浏览器套件（auth、workshop-runtime、workshop-navigation 等）
pnpm kill                 # 停止指定本地端口上的本项目 listener
pnpm dev:clean            # 清理各 app dev 产物后重启全部 zone
pnpm preview              # 本地服务 Wiki 的 Preview 构建产物
```

现有业务命令名称保持兼容。Workspace 的 `build` 脚本只做真实构建，不递归调用 Turbo；根命令与 Vercel Build Command 才调用 Turbo。

Registry metadata 没有手工 maintenance HTTP 命令。业务事务提交 current request 后向目标环境
唯一的 Registry metadata Queue 发送 wake-up；Cloudflare active deployment 则在成功后发送
CardManifest drift wake-up。双小时 Cron 仅补偿未成功交接的持久 ledger 请求并触发 descriptor
续期检查，不跨环境 relay，也不直接执行 Registry publication。Queue 消息不是第二份任务状态；
FIFO、writer lease、失败 lineage 与 generation/CAS 继续由 Registry ledger 拥有。

Cloudflare Preview 与 Production 的空 Registry 初始化只属于对应环境的 database rebaseline。
rebaseline 在持久只读 fence 内清理并重建当前数据库 lineage，确认目标 Worker 与 Registry metadata
Queue 配置兼容后发送 `card_manifest_reconciliation`，等待并精确验签首个空 RegistrySnapshot，完成
runtime probes 后才释放 fence。旧的 standalone `registry:rebuild-empty:*` reset-only 命令已经删除，
避免出现成功清空派生表却没有生成 signed Registry 的第二条破坏性入口。

Cloudflare environment 文件使用 `dotenv` 解析并与进程环境按显式优先级合并；禁止通过
shell `source`/`eval` 读取 JSON keyring、public-key registry 或 HMAC 值，避免引号、空格
和换行被 shell 重新解释或截断。

Workshop 角色运维命令通过已 link 的 Workshop Vercel Project 显式读取对应
Preview 或 Production 环境变量；根命令隐藏 workspace filter 和环境注入细节。
环境注入必须经过 Workshop-owned isolated runner：它只把未提交的
`.vercel/project.json` 复制到一次性临时目录，以该目录调用
`vercel env run --cwd`，远端变量进入子进程后才通过 `pnpm --dir` 回到
Workshop root 执行目标脚本，并在所有退出路径删除临时目录。禁止从
`apps/workshop` 直接调用 `vercel env run`，因为 app-local `.env.local` 可能
覆盖另一环境的同名变量。runner 传给 Vercel CLI 的父进程环境只保留
PATH、HOME、locale、proxy、certificate 与 package-manager 等运行必需白名单；
本机已导出的应用/Provider 变量、`VERCEL_TOKEN` 或其它 token/key 不会进入
目标命令。runner 不解密、输出、复制或 hash 变量值，也不创建第二份持久配置
事实源。

无 `--apply` 时角色命令只读取并校验目标、首位 admin 引导状态与预期结果，
不分配 mutation ID、不写角色或审计；有 `--apply` 时才在所选环境的一个数据库
事务中写入。命令只接受稳定持久化的 `publisherId`，身份 HMAC secret 的后续
轮换不会改写它。数据库 preflight、catalog verifier 与 Registry history
adoption 等受信任手动运维命令复用同一个 isolated runner；build、启动、
普通请求、CI 与 `verify:local` 不调用它。

`e2e`、`tooling/cli`、`tooling/dev` 与 `tooling/verification` 是非部署 verification workspace，分别拥有浏览器验收、CLI 参数解析、根开发脚本与共享 ESLint composition/架构验证的依赖、TypeScript 和 ESLint 契约。根 `eslint.config.mjs` 只是对该 composition 的稳定入口，根 `package.json` 只调度公开命令，不声明任何内部 workspace dependency。该边界避免 E2E 或 verification 源码被 Turbo 计入 root internal dependency global hash，从而让无关产品任务整体失效。`check:root`（`typecheck:root` + `lint:root`）保留为 `e2e`、`tooling/dev` 与 `tooling/verification` 的显式检查入口；`tooling/cli` 作为普通 workspace 由完整 `typecheck`、`lint`、`check` 与 `check:affected` 的同一 Turbo graph 按任务 inputs 覆盖，不重复执行一套根外任务。

Husky `pre-commit` 先清除 Git 注入的 worktree `GIT_DIR`，再调用 `check:affected`，同时保留 `GIT_INDEX_FILE` 以支持 partial commit 的真实暂存快照。这样 Turbo 从当前目录解析同一仓库根，不会仅因运行于 Git hook 就产生一套与普通 `pnpm check:affected` 不同的本地缓存键。`check:affected` 先把 `dev-cf` 解析为与当前 HEAD 的不可变 merge-base，再使用 Turbo 稳定的 package-level affected 集合，并以 `new-only` 输出区分 cache miss 与 hit。缺少该 ref 或共同祖先时直接失败，不回退到其它基线。完整和 affected 门禁显式请求同一组 typecheck、lint、unit、Resolver、Local World Workflow、Cloudflare Workers 与模块边界任务；affected 只改变选择范围，每个被选择任务仍使用正常的内容驱动哈希，因此相同输入只产生一套缓存身份。模块边界始终扫描完整生产图，因此 `client-runtime-poisoning`、`file-cycle` 等 runtime 级规则不会被增量过滤漏掉；E2E 与开发工具的 typecheck/lint 则作为普通 Turbo task 由自己的 workspace inputs 选择和缓存。ESLint `daoyuan-boundaries/path-imports` 只提供逐文件路径反馈，不能替代完整图验证。生产 TypeScript、E2E 与工程脚本使用 type-aware strict 规则；对生产 tsconfig 排除测试的 workspace 必须通过 `tsconfig.test.json` 将测试源码纳入同一 `typecheck` 任务，不得只依赖 Vitest 执行期转译。

`allowedEntryEdges` 仅表示单条精确例外；反复的 UI/schema 关系由两条
显式 `sourceIds × targetIds` entry family 表示。family 成员不从所有已登记入口自动扩张，
新 area 默认拒绝，直到明确纳入；validator 拒绝未知 source/target、重复成员、
family 重叠以及 family 与单条 edge 的重复表示。这一表示层不改变 exact public-entry、
runtime kind 或完整生产 import graph 的其他判定。

正常可缓存：build、build:data、build:script、typecheck、lint、test、无外部副作用的 Local World Workflow test、纯 validation。

禁止缓存：dev、release、publish、外部同步、migration、真实 Redis provider test。

普通 build 产物必须可复现；wall clock 只允许进入不可缓存的显式 release。

## 11. Vercel

四个 Projects 的 Root Directory：

```text
apps/wiki
apps/workshop
apps/scripts
apps/check-ip
```

Build Command 通过根 Turbo filter 构建目标 app 及 workspace 依赖。使用单一根 lockfile，不设置自定义 Next output directory。

质量整改期间，四个 app 的 `vercel.json` 都使用 fail-closed
`deploymentEnabled` policy：`"**": false` 拒绝所有未允许分支，
Wiki、Workshop 与 Scripts 另以
`"codex/workshop-release-hardening": false` 显式拒绝当前含 `/` 的 PR branch，
`"dev": true` 是唯一允许的 Git 自动 Preview，`"main": false` 禁止自动
Production。[Vercel 分支规则](https://vercel.com/docs/project-configuration/git-configuration)
使用 minimatch，未匹配分支默认允许，因此架构
owning test 必须使用真实 minimatch 覆盖一级、多级和含 `/` 分支，并证明只有
`dev` 至少匹配一个 `true`。不得用实际部署试验门禁。该临时门禁只阻止后续
Git push 创建 deployment，不停止或回滚现有 deployment，也不暂停其 Cron 或
其它运行时写入。恢复任一项目前，必须完成质量门禁；
Workshop 还必须完成获准的数据库 rebaseline、环境、主域路由与浏览器验收，
并由用户显式批准恢复。历史 Vercel Registry Cron 已删除；Asset expiry、Asset GC 与
Publication cleanup 的当前正常执行面是 Cloudflare 三条 Queue，Registry metadata 使用第四条且唯一的
Queue。两小时 Cloudflare maintenance Cron 仅补发 committed pending cleanup Outbox、观测 overdue，
并发送一次 Registry scheduled reconciliation；另有十分钟 Workflow recovery Cron 仅处理租约过期且
原执行实例已停止的 Publication/Validation 工作，受持久 fence、冷却时间和次数上限约束。
CardManifest 漂移由 active Cloudflare deployment 成功后的 Queue
hook 触发；不能仅凭本地配置推断远端 Queue、hook 或 Registry 已经在线。

四个 app 分别本地 `vercel link`；`.vercel/project.json` 不提交。启动前按 `AGENTS.md` 复用已运行的对应端口服务；`X-Daoyuan-Zone` 用于确认端口所有者和排查 rewrite。

## 12. Tests 与边界

普通 unit/integration tests 使用 Vitest，按 workspace 所有权 colocate，由各 workspace 的 `vitest.config.ts` 组合 environment、alias、include 与 pool。`@daoyuan/config` 提供共享 `vitest-setup` 与至少两个 delivery unit 复用的测试 fixture（act 沉降 flush、同步动画帧、never-firing IntersectionObserver、fail-on-unexpected-console 全文件 console 门禁）；app-specific 测试配置与 setup 不得下沉到共享 package，app 的 `vitest.config.ts` 显式 opt-in 需要的 fixture。测试显式从 `vitest` 导入 API，不使用全局注入；DOM matcher 使用 `@testing-library/jest-dom/vitest` 并显式 cleanup。生产 tsconfig 排除测试时，必须由 `tsconfig.test.json` 纳入同一 workspace 的 `typecheck`。

Workshop publication Workflow 使用独立的 `vitest.workflow.config.ts` 和 `*.workflow.integration.test.ts`。该套件通过 `@workflow/vitest` 实际编译 `use workflow` 与六个 `use step` functions，并在隔离 Local World 中执行；只允许 mock `WorkshopPublicationWorkflowStepService` 业务端口，不得 mock Workflow runtime、workflow function 或 step module。成功、terminal claim、自动 retry、retry exhausted/safe failure 与非法 durable input 是最低场景矩阵。现有 PGlite、Blob、publication service、dispatcher 与 step execution tests 继续作为普通 Vitest tests，不能移入 Workflow runtime。

Workshop 的公开 `test` 顺序聚合 Resolver、`test:unit`、`test:workflow` 与 `test:workflow:cloudflare`，保留直接 workspace 调试的既有语义。普通 Vitest workspace 将真实缓存任务统一命名为 `test:unit`；根 `pnpm test`、`pnpm check` 与 `pnpm check:affected` 直接请求 `test:unit` 及三项 Workshop 专属运行时任务，不经过 aggregate、`test:full` transit 或另一套 affected runner。四项 Workshop suite 使用安全的实际 package 输入独立缓存，按资源预算调度：根 check 先并行完成 typecheck、lint 与模块边界检查，成功后以 Turbo concurrency 1 执行原测试任务组；根 test 使用同一任务预算。Scripts 的大载荷容量用例使用 `maxWorkers: '33%'` 限制竞争的文件池；其余 suite 文件池和所有时限保留。affected 两阶段使用同一 merge-base，均保留 `--affected`。根 `test:workflow` 仅用于单独转发和调试。Local World 不访问真实 Vercel、Redis 或 Blob；真实 provider tests 继续显式执行且禁止缓存。

GitHub Actions 自动 Quality 当前停用，仓库不保留 `check:ci`、`build:ci` 或只为共享
runner 设置的 heap、单 worker 和 300 秒测试预算。push 前统一执行根
`pnpm verify:local`：它依次覆盖 `pnpm check`、Workshop database
contract/rebaseline/current-lineage、Resolver WASM drift、
Navigation Playwright、全仓 Cloudflare 与 Vercel Production build、
Next 构建结构不变量（路由专属重依赖与 Sharp/Workflow owner 断言，以
`--assume-fresh` 读取钩子刚完成的 Vercel 产物）、真实 HTTP
语义和 Production browser flows，并在最前面通过 `pnpm audit:prod` 拒绝未被
显式评审的 Production high/critical 依赖公告。Husky `pre-push` 强制调用该脚本。
2026-10-04 安全依赖更新后，`brace-expansion` 的各旧 major 已有兼容补丁，
`image-size@2.0.4` 已修复 ICNS/JXL/HEIF 无限循环；对应三个历史审计例外已删除。
Next、Undici、Workflow 的序列化与构建工具传递依赖也使用当前兼容的修复版本，
由根 catalog/overrides 和单一 lockfile 管理，不改写应用 API 或持久化 schema。
唯一保留的 high 公告例外是
[`GHSA-vfj7-8cjw-p6xm`](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)：
截至 2026-10-04，`braces@3.0.3` 仍无上游修复发布。完整依赖路径是
`vinext → vite-plugin-commonjs → vite-plugin-dynamic-import → fast-glob → micromatch → braces`
以及 `eslint-config-next → @next/eslint-plugin-next → fast-glob → micromatch → braces`。
前者由 Vite transform 从仓库源码的动态 import 表达式生成文件匹配 glob，
后者由 ESLint 从仓库配置与源码目录生成 glob；均不接收产品请求、用户上传内容或
跨用户 HTTP 缓存输入，不属于部署后的业务请求执行路径。
此例外只接受受信任源码的构建/检查风险；若增加不受信任 glob 的调用方，必须先
删除例外并修复该边界。上游发布兼容修复后，更新 lockfile 并删除例外；
所有其它未显式评审的 high/critical 公告继续阻塞 pre-push。
该本地门禁不安装依赖、不读取远端 Provider 配置，也不执行 migration、
deployment、release 或其它外部写入。Cloudflare Workers Builds 的 Git deployment
独立遵守
[`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)，不代表恢复
GitHub Actions Quality。GitHub Quality 若恢复，必须重新建立独立决策
和资源预算；历史决定见
[`2026-07-27-secretless-ci-quality-gate.md`](../decisions/2026-07-27-secretless-ci-quality-gate.md)。

Async Server Component 若能先 `await` 并断言已解析 JSX，继续使用 Vitest。依赖 `headers()`、`notFound()`、`redirect()`、parallel/intercepting routes 或真实 navigation history 的行为，优先把纯 resolver/composition 从 route adapter 提取；只有无法忠实脱离 Next runtime 验证时才增加 Playwright。测试迁移不得改变 URL、route ownership、modal/history、Auth、cache、DOM/CSS 或其他生产行为。

Playwright：

```text
e2e/*.spec.ts          # 根级 Wiki/Workshop 浏览器验收（含多个 focused playwright config）
e2e/android/           # Android WebView 模态验收
e2e/cross-zone/
e2e/fixtures/
apps/scripts/e2e
```

根级 Wiki E2E 覆盖默认 zone 用户流程；`e2e/cross-zone` 验证 rewrite、hard navigation、zone disable、assetPrefix、cookie forwarding 与响应头。Workshop 已拥有 content、resolver、authoring、database 与 identity 的 colocated unit/integration tests；本地预览 suite 覆盖 signed RegistrySnapshot、原子 publication、应用内置浏览器信任根、LocalSnapshot/Manifest 精确名称匹配与输入 hard caps、严格 PackageRelease 名称与条目闭包、withdraw/yank 候选边界、消费者会话级 Worker 与过期结果隔离、目录/详情快捷添加和版本锁定、跨内部导航共享状态、合并依赖图与无解叠加、显式安装意图与独立运行启停、本地两阶段求解、统一差异/还原原版、snapshot expiry、资源预算与私有正文零网络边界。Rust/WASM 另有 false UNSAT、差分/property、确定性、取消/watchdog、真实 Worker runtime 与可复现 artifact tests。V1 文件适配器可以在本地、自动化测试和 Vercel Preview 中验证。真实主域名 Cookie/OAuth 流程仍应通过 cross-zone 或 Workshop app-local browser E2E 验证，不能改用直接 upstream origin；Development/Preview direct-origin 测试只用于手工 Cookie 下的 Workshop session、mutation 与 RBAC 行为。Scripts focused/browser coverage 另证明同一 content scan 服务 entry/image/random、entry revision cache、mutation success/partial-failure refresh、Wiki-first Workshop overlay、same-revision no-op、alternative-only DOM 更新，以及 Tavern text → Workshop candidate → exact Workshop iframe 的代表性流程。

边界验证分两层：

- Turbo/workspace：apps 不互相源码依赖、packages 不依赖 apps、无循环 workspace dependency。
- 现有架构 gate：公开 entry、domain/UI、server/client、route ownership、Widget runtime 与生成物私有性。

## 13. 已完成迁移结果

1. 当前站点已原子移动到 `apps/wiki`，仓库根不再是 Next.js app。
2. Workshop 与 Scripts 已成为独立可构建、可关闭的 Next.js zone。
3. Config、UI、Catalog、Catalog Data 与 Auth 已进入独立 workspace，并使用显式 exports。
4. Widget runtime、测试资产与发布流程已归属 Scripts。
5. 本地/Vercel multi-zone、环境开关与任务图已接入。
6. 旧根路径和迁移 shim 已删除；后续不得恢复 app-to-app 或 filesystem deep import。
7. Check IP 已作为第四个独立 app 接入并保留 Vercel/Cloudflare 双线；生产域名由 Cloudflare Workers 承载，不改变既有 Multi-Zone route ownership。

## 14. 完成不变量

- 根目录不再是 Next app。
- 四个 app 可独立 filtered build。
- Wiki 的外部行为与迁移前一致。
- 关闭的 Workshop/Scripts 不能从 Wiki 或 direct origin 访问业务路径。
- Scripts deployment 永不自动发布 CDN。
- Catalog Data 是原始数据与生成物的唯一所有者；Applause 永久身份基线属于 Catalog domain；Wiki/Scripts 不读取对方目录。
- Widget runtime 不进入共享 Catalog package。
- Shared UI 不包含业务语义或 app layout。
- 所有跨 workspace import 通过显式 `@daoyuan/*` exports。
- 模块边界与浏览器验证共同约束上述不变量。
