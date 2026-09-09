# ADR：迁移到 pnpm Monorepo、Turborepo 与 Next.js Multi-Zones

> 发布状态修订（2026-08-30）：下文“未来独立部署的 Workshop”是 2026-07-16 的历史背景；Workshop 现已发布。发布后的契约兼容遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented
>
> 日期：2026-07-16
>
> 稳定规范：[`../architecture/project-structure.md`](../architecture/project-structure.md)
>
> 取代：[`2026-07-15-modular-monolith.md`](./2026-07-15-modular-monolith.md) 中的“保持单 package”决策
>
> 测试框架决策被取代：[`2026-07-19-vitest-and-workflow-testing.md`](./2026-07-19-vitest-and-workflow-testing.md) 仅取代第 13 节中“测试框架保持 Jest”的决策
>
> 平台修订（2026-08-14）：本文描述的 `dev`→Vercel Preview / `main`→Vercel
> Production 分支规则、WDK 普适应用与共享 session secret 配置属于历史 Vercel
> 线；当前部署线为 Cloudflare Workers + vinext（`dev-cf`→Preview、
> `main-cf`→Production）。截至 2026-08-14，Preview Workers Builds projects 已连接，
> Production Workers Builds projects 与 `main-cf` triggers 尚未配置；Vercel Production 不再承接
> 正式域名流量。修订依据：
> [`2026-07-29-wiki-vinext-cloudflare.md`](./2026-07-29-wiki-vinext-cloudflare.md)、
> [`2026-07-30-workshop-vinext-cloudflare.md`](./2026-07-30-workshop-vinext-cloudflare.md)、
> [`2026-08-01-cloudflare-workers-builds-github.md`](./2026-08-01-cloudflare-workers-builds-github.md)、
> [`2026-08-04-check-ip-vinext-cloudflare.md`](./2026-08-04-check-ip-vinext-cloudflare.md)
> 与稳定规范 [`../architecture/project-structure.md`](../architecture/project-structure.md)（2026-08-10 版）。

## Context

仓库已完成按 Catalog、Auth、Platform 与 delivery adapter 组织的模块化单体重构，但实际存在多个不同生命周期的交付物：

- 当前 DaoYuan Wiki Next.js 站点。
- Term Widget、Applause Widget、term-index、manifest 与 R2/CDN 发布流程。
- 未来独立部署的 Workshop Next.js 应用。

单 package 通过多份 TypeScript project 模拟运行时边界，却无法表达独立部署、独立环境变量、独立 Vercel Project、共享组件演进和构建缓存关系。未来 Workshop 将与 Wiki 组成同域名下的 Next.js Multi-Zones；Scripts 也需要成为可关闭的测试 zone，并为后续动态页面和 Vercel Functions 预留 Next.js runtime。

迁移必须保持现有 Wiki URL、API、Auth/session、Redis、Catalog 数据、Modal、Widget、CSS、CDN 发布和公开 pnpm command 契约。迁移本身不新增产品功能，不改变数据库或 Redis schema，也不自动发布 CDN。

## Decision

### 1. 采用 pnpm workspace 与 Turborepo

仓库改为单 lockfile 的 pnpm monorepo：

```text
apps/*
packages/*
tooling/*
```

Turborepo 负责任务图、本地与 Vercel Remote Cache、affected 检查和 Vercel filtered build。所有外部依赖版本统一进入 pnpm Catalog；各 workspace 只声明实际使用的依赖，内部依赖使用 `workspace:*`。

### 2. 三个独立部署单元

```text
apps/wiki       # 当前站点，默认 zone
apps/workshop   # /workshop/**
apps/scripts    # /scripts/** 测试 zone 与 CDN 发布工具
```

三个 app 分别对应三个 Vercel Projects，并统一使用：

- `dev` → Vercel Preview
- `main` → Vercel Production

2026-07-27 质量整改期间存在一项临时运维例外：Wiki、Workshop 与 Scripts
均由各自 `vercel.json` 保留 `dev` 自动 Preview，并禁止 `main` 自动
Production。该门禁只阻止后续 Git push 创建 Production deployment，不改变
现有 deployment、最终 Production origin 或 Multi-Zone 目标；恢复任一项目
前必须通过质量门禁并取得显式上线授权。当前执行状态由
[`workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
记录。

Wiki 是默认入口和请求路由器。Workshop 与 Scripts 通过条件 rewrites 接入，不共享同一次发布。

### 3. Multi-Zone 路由

Workshop 拥有：

```text
/workshop
/workshop/**
/workshop-static/**
```

Scripts 拥有：

```text
/scripts/**
/scripts/api/**
/scripts-static/**
```

Workshop 使用 `assetPrefix: '/workshop-static'`，Scripts 使用 `assetPrefix: '/scripts-static'`。Wiki 不设置 `assetPrefix`。各 app 的真实 route 文件包含业务前缀，不使用 `basePath` 隐式改写路由。

Workshop 构建统一应用 Workflow SDK，并在其独立 upstream 内生成
`/.well-known/workflow/**` 框架内部执行入口，以便无应用密钥的 Quality build
也能编译和审计真实 Workflow Function trace。该路径不加入 Wiki rewrite，不属于
公开 Multi-Zone API；Workshop Proxy 的常量 matcher 必须覆盖该前缀，并在任何
route 或 provider I/O 前严格检查 `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`。
关闭的 deployment 即使包含已编译入口，direct origin 也只返回 404。生成的
`src/app/.well-known/workflow/**` 仅作为 Turbo 缓存的构建输出存在，不进入版本控制。
无应用环境变量的 Quality build 只有在 zone flag 不为 `true` 且 Registry build
trust root 两项输入同时省略时才嵌入空常量；enabled build 缺失或提供不匹配当前
Vercel environment 的 trust root 必须在 Next config 阶段失败关闭。

跨 zone 导航使用普通 `<a>`，同一 zone 内才使用 Next.js `<Link>`。共享 UI 不判断 zone，也不硬编码 Next router；app adapter 负责选择链接实现。

### 4. Zone 默认关闭

Workshop 与 Scripts 均 fail closed：

```text
DAOYUAN_WORKSHOP_ZONE_ENABLED=true
DAOYUAN_SCRIPTS_ZONE_ENABLED=true
```

只有值严格等于 `true` 且配置对应 origin 时，Wiki 才注册 rewrite。关闭时，直接 zone origin 的业务路径也返回 404。

Scripts 开关是构建时开关；修改后通过重新部署生效。普通源码构建仍验证 Widget 资产，但关闭的部署不物化测试资源。Scripts 启用期间允许匿名只读访问，因为真实 SillyTavern 与第三方 `<script src>` 测试不能依赖登录态；所有测试资源必须 `noindex`、`no-store`，不得包含 secret、写接口或运维入口。

### 5. 稳定 origins 与 canonical

> 历史拓扑说明（2026-09-10）：本节保留早期 Vercel Multi-Zone upstream 域名。
> 当前 Cloudflare Workshop 对外使用主站的 `/workshop*` 路径；浏览器集成、创建器构建与登录访问请遵循
> [当前路由与域名](../architecture/project-structure.md#5-zone-路由与域名)，不要使用下表中的 Workshop 子域名。

Preview origins：

```text
Wiki       https://preview.daoyuan.mayuworld.com
Workshop   https://preview.workshop.daoyuan.mayuworld.com
Scripts    https://preview.scripts.daoyuan.mayuworld.com
```

Production origins：

```text
Wiki       https://daoyuan.mayuworld.com
Workshop   https://workshop.daoyuan.mayuworld.com
Scripts    https://scripts.daoyuan.mayuworld.com
```

用户入口、canonical、metadata 和分享链接始终使用 Wiki 域名。Workshop/Scripts 子域名只作为稳定 upstream origin。Scripts 不进入 sitemap，不生成 canonical。

### 6. 共享 packages

```text
packages/config
packages/ui
packages/search (Target; not implemented)
packages/catalog
packages/catalog-data
```

未来 `packages/auth` 只有在 Workshop 真正接入服务端鉴权时才创建，不预建空 package。

共享 package 的准入门槛是至少两个独立部署单元存在真实消费者。不得把当前模块化单体机械拆成大量 package。

`packages/config` 提供 TypeScript、ESLint 与 PostCSS 的稳定共享配置；`next.config`、runtime env、Vercel 和测试组合配置仍由 app 所有。

`packages/ui` 只拥有 shadcn/Radix 基础原语、`cn()` 与共享设计 tokens。Tailwind source detection、页面级 variants、`html`/`body`、页面背景、站点 Header 和应用布局仍由消费 app 所有。

`packages/search` 的新增边界由
[`2026-07-29-shared-catalog-search-provider.md`](./2026-07-29-shared-catalog-search-provider.md)
定义。它已满足 Wiki 与 Workshop 两个真实消费者的准入门槛，只拥有
provider-neutral contract、排名、查询规范化及搜索引擎 adapter，不拥有 Catalog 或
Registry 领域 schema。

`packages/catalog` 是跨 app 共享的 Catalog 核心，不是完整业务单体。初始范围包括 versioning、Character/Lore/Fortune domain 与 routes、Terms domain/index/popover、Applause domain/protocol，以及已有两个 app 消费的业务 UI。Gallery、Modal、Publishing、Redis Repository 和 Wiki 专属组合继续留在 Wiki。

业务 UI 跟随领域，位于 `packages/catalog/src/<capability>/ui`，不创建按技术类型切分的 `catalog-ui` package。

`packages/catalog-data` 拥有原始数据、生成器、已提交生成物与数据读取 adapter。依赖方向为：

```text
catalog-data → catalog → search
wiki         → catalog + catalog-data + search
workshop     → search
scripts      → catalog + catalog-data
```

### 7. Package 入口与运行时边界

所有 workspace 使用 `@daoyuan/*` 命名空间并设置 `private: true`。跨 workspace 只能导入 package exports，不得使用 filesystem deep import。

`packages/search` 不提供根 barrel，使用 `provider`、`ranking`、`query`、`query/pinyin`、
`orama` 与 `substring` 等显式子路径。所有入口保持 browser-safe，不导入 app source
或领域 DTO。

`packages/catalog` 不提供根 barrel，使用显式子路径，例如：

```text
@daoyuan/catalog/versioning
@daoyuan/catalog/versioning/registry
@daoyuan/catalog/versioning/policy
@daoyuan/catalog/versioning/normalization
@daoyuan/catalog/versioning/core-version
@daoyuan/catalog/character/domain
@daoyuan/catalog/character/routes
@daoyuan/catalog/lore/domain
@daoyuan/catalog/lore/routes
@daoyuan/catalog/fortune/domain
@daoyuan/catalog/embed/protocol/messages
@daoyuan/catalog/embed/protocol/workshop-tavern
@daoyuan/catalog/embed/protocol/workshop-dymod/contracts
@daoyuan/catalog/embed/protocol/workshop-dymod/resource-inspector
@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector
@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier
@daoyuan/catalog/search
@daoyuan/catalog/search/contracts
@daoyuan/catalog/search/substring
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

Domain、routes 与 protocol 不依赖 React、Next、Node 或 UI。UI 只能依赖自身 domain 与 `@daoyuan/ui`。交互组件逐文件声明 `"use client"`，不提供混合 client/server 总入口。

`catalog-data/generated` 是私有目录。消费者只能使用：

```text
@daoyuan/catalog-data/server
@daoyuan/catalog-data/image-normalizer
@daoyuan/catalog-data/artifacts
@daoyuan/catalog-data/search-metadata
@daoyuan/catalog-data/paths
@daoyuan/catalog-data/term-summaries
@daoyuan/catalog-data/workshop-card-manifests
@daoyuan/catalog-data/workshop-character-pools
```

### 8. Catalog 数据与公开资源

`packages/catalog-data/generated` 继续提交 Git，作为可审计的发布事实。CI 之外的本地验证通过临时目录重建和语义哈希比较拒绝漂移。

普通 `build:data` 必须离线、确定性。远程图片同步、上传和 manifest 更新只允许通过显式 `sync:images:r2` 执行。

`/applause-character-registry.json` 保持静态公开资源。永久身份事实源位于 `packages/catalog/src/applause/domain/character-registry.json`；Catalog Data 生成 `packages/catalog-data/generated/public/applause-character-registry.json`，Wiki 在 dev/build 前执行 consumer-owned 同步任务，将派生文件物化到自己的 `public/`。

### 9. Scripts 与 CDN

Widget runtime、custom elements、SillyTavern adapters、window 注入、构建 entrypoints、fixtures、性能测试、manifest、release 与 publish 逻辑归 `apps/scripts`。共享的 Catalog domain/protocol/popover 留在 `packages/catalog`。

Scripts zone 每次启用部署同时提供当前 Git 版本的：

```text
/scripts/prod/latest/**
/scripts/preview/latest/**
```

两套路径用于 fixture 覆盖，但只有与部署 `VERCEL_ENV` 匹配的 channel 嵌入 Workshop `.dymod`
公钥注册表：Production 对应 `prod`，Preview/Development 对应 `preview`；另一套 controller
使用空信任根并失败关闭。注册表通过同名环境变量按 Vercel 环境独立注入，任何构建都不跨环境读取
另一套值。

这里的 `prod` 和 `preview` 表示配置 channel，不是正式 CDN release 镜像。Vercel 部署不得自动写 R2、promotion 或 purge。正式 CDN 只允许通过显式 `release:script:*` 命令发布。

普通 `build:script` 可缓存且可复现，时间来自 Git commit timestamp 或 `SOURCE_DATE_EPOCH`。只有显式 release 使用真实发布时间与正式 release ID。

### 10. Auth

Discord OAuth、callback、cookie 签发和清除继续由 Wiki 独占。Workshop 未来需要服务端鉴权时，创建 `packages/auth`，提供 browser-safe contracts 与 server-only principal verifier。两个 Vercel Projects 配置相同的 `DAOYUAN_AUTH_SESSION_SECRET`，Workshop 本地验证主域名 cookie，不通过网络回调 Wiki Auth API。

生产继续使用 `__Host-daoyuan-session`。直接访问 Workshop origin 不共享主域名登录态；所有鉴权测试必须通过 Wiki 用户入口 `/workshop/**` 完成，不降级为跨子域 Domain Cookie。

### 11. CSS 与 shadcn

`packages/ui` 作为共享 shadcn registry 写入目标。Wiki 与 Workshop 各有自己的 `components.json`，把 UI alias 指向 `@daoyuan/ui`；Scripts 暂不配置 shadcn。

shadcn 配置使用 `rsc: true`。每个 Next app 保留自己的 `globals.css` 聚合入口，显式导入共享 tokens，并用 Tailwind v4 `@source` 扫描实际消费的 workspace。Wiki 当前扫描自身、`packages/ui` 与 `packages/catalog`；生成的架构 baseline 必须排除在 source detection 之外。

### 12. Tasks、缓存与命令兼容

公开 pnpm command 由根命令转发到 Turbo 或精确 workspace filter；Workshop 独立开发入口
显式包含 Provider，避免同名命令受隐含环境变量影响。Dev 入口按平台双线：无后缀入口
默认 Cloudflare 运行时（与 `build` 默认 Cloudflare 一致），Vercel 运行时显式用
`dev:vercel`。

```text
pnpm dev
pnpm dev:cloudflare
pnpm dev:vercel
pnpm dev:wiki
pnpm dev:workshop:cloudflare
pnpm dev:workshop:vercel
pnpm dev:scripts
pnpm dev:check-ip
pnpm build
pnpm build:data
pnpm build:script
pnpm typecheck
pnpm lint
pnpm test
pnpm test:e2e
pnpm release:script:prod
pnpm release:script:preview
```

本地端口：Wiki 3000、Workshop 3001、Scripts 3002、Check IP 3003。全量 `pnpm dev` 运行
各 app 的 `dev:cloudflare` 任务（Wiki/Check IP 用 vinext、Workshop 用 Cloudflare
开发运行时、Scripts 用 next dev）；`pnpm dev:vercel` 通过各自已链接项目的 `vercel dev`
启动。每个 zone 返回 `X-Daoyuan-Zone`，用于端口复用检查和 rewrite 排障。

Remote Cache 只用于确定性、无副作用任务。Dev、release、publish、外部同步、migration 与真实 Redis provider test 禁止缓存。未登录 Vercel 的开发者仍可使用本地 Turbo cache。

根 `pnpm build` 构建完整仓库。三个 Vercel Projects 使用 app Root Directory，通过根 Turbo filter 构建自身依赖子图。

### 13. 测试与边界

Unit/integration test 按 workspace 所有权执行；非部署的 `e2e` workspace 覆盖 Wiki，`e2e/cross-zone` 覆盖 zone composition，Scripts 性能 E2E 留在 `apps/scripts/e2e`。根 package 只保留命令调度，浏览器验收与开发工具依赖不得重新挂回 root internal dependency closure。

现有 `validate:module-boundaries` 保留并升级为 monorepo-aware：Turborepo 检查 workspace/task graph，架构 gate 检查公开子路径、domain/UI、server/client、widget runtime 与 route ownership。

Husky pre-commit 改为 affected checks；完整 `pnpm check` 保留为部署和发布前门禁。本次不新增 GitHub Actions。

### 14. Implementation status

迁移已完成：当前应用位于 `apps/wiki`；Workshop 与 Scripts 是独立 Next.js zone；共享 Config、UI、Catalog、Catalog Data 和 tooling 已进入 workspace graph；Widget runtime、测试资产与发布流程已归属 Scripts；multi-zone rewrites、环境开关、Vercel filtered builds、架构 baseline 和模块边界均已接入。

旧根路径和临时 import shim 已删除。后续变更以稳定规范为事实源，并继续通过 Core、Artifact、Browser 与 Final gates 保持外部行为。

## Consequences

### Positive

- Wiki、Workshop、Scripts 可独立开发、部署、回滚和缓存。
- Catalog Data、Catalog 核心与 UI 的真实共享关系进入 workspace graph。
- Widget 测试部署与正式 CDN 发布隔离。
- 多 zone 路由、环境变量和部署所有权可执行，不依赖隐式约定。
- 后续共享组件按真实消费者逐步提取，不需要再次迁移仓库根结构。

### Costs

- Vercel Projects、环境变量、local links 和 Next configs 从一套增加到三套。
- Next.js app 需要处理 monorepo tracing、Turbopack root 与 transpilePackages。
- 跨 zone 导航是 hard navigation，共享导航必须显式选择普通 anchor。
- Catalog 逻辑可能分布在共享核心与 app-specific composition，两层边界必须由工具约束。

### Guardrails

- 不得让 apps 通过源码路径互相导入。
- 不得让 packages 依赖 apps。
- 不得把 Widget runtime 放回共享 Catalog 核心。
- 不得让 Catalog domain/protocol 依赖 React、Next 或数据实现。
- 不得因 direct Workshop origin 调试而降低 Auth cookie 安全属性。
- 不得让 Vercel deployment 自动发布 CDN。
- 不得让关闭的 Workshop/Scripts zone 通过直接 origin 绕过 404。
- 不得在 monorepo 迁移中改变现有 URL、Redis、API、Widget 或视觉契约。
