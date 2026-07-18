# Monorepo、Multi-Zone 与模块边界规范

> 状态：当前稳定架构
>
> 决策日期：2026-07-16
>
> 适用范围：Wiki、Workshop、Scripts、Catalog、Catalog Data、Auth、Redis、Widget、测试、tooling 与部署
>
> 决策依据：[`2026-07-16-monorepo-turborepo-multi-zone.md`](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
>
> 被取代的单包决策：[`2026-07-15-modular-monolith.md`](../decisions/2026-07-15-modular-monolith.md)

本文是仓库当前稳定架构的事实源。后续演进不得重新讨论已确认边界；实现与文档不一致时，先修正文档，再扩大边界。

## 1. 架构原则

1. 仓库是单 lockfile 的 pnpm monorepo，workspace 来自 `apps/*`、`packages/*` 与 `tooling/*`。
2. `apps` 是独立部署或交付单元；`packages` 是至少有两个真实消费者的共享代码或数据；`tooling` 是不参与部署的验证与开发工作区。
3. Wiki、Workshop 与 Scripts 独立构建、独立部署、独立回滚，通过同一用户域名组成 Multi-Zones。
4. Catalog domain、contracts、routes 与 protocol 不依赖 React、Next、数据实现或 app。
5. 业务 UI 跟随领域；通用 UI 进入 `packages/ui`，Catalog UI 进入 `packages/catalog/src/<capability>/ui`。
6. Catalog Data 依赖 Catalog domain，不允许 Catalog 反向依赖生成物或数据 adapter。
7. Widget runtime 属于 Scripts 交付单元；共享的 Term/Applause contract 留在 Catalog。
8. Auth 签发流程由 Wiki 独占；共享 server principal verifier 只在 Workshop 真正接入时提取。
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
└── scripts/

packages/
├── catalog/
├── catalog-data/
├── config/
├── schema/
└── ui/

tooling/
├── architecture/
├── dev/
└── verification/

e2e/
└── cross-zone/

docs/
third-party/
AGENTS.md
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
turbo.json
```

未来 `packages/auth` 只在 Workshop 有真实服务端鉴权消费者时创建。不得预建无消费者 package。

## 4. Apps

### 4.1 Wiki

`apps/wiki` 是当前站点与默认 zone，拥有：

- `/*` 中未被更具体 zone 接管的路径。
- `/api/auth/**`、`/api/v1/**` 与其它全局公开 API。
- Catalog Gallery、Character Detail、Modal、Changelog、Publishing 与 Wiki 专属 UI。
- Discord OAuth、session cookie 签发/清除、Embed Auth。
- Applause、Sharing 等服务端 composition 与 Redis Repository。
- `/embed/**`、`/share/**`、Markdown、sitemap、robots 和 llms 表达。
- Multi-Zone rewrites 与主域名 canonical。
- 根级 parallel modal slot；Gallery 使用 `/modal/{targetVersion}/**` 单层隐藏路由并显示 canonical 详情 URL，背景版本只属于当前导航上下文。详细契约见 [`2026-07-17-single-layer-gallery-modal-routes.md`](../decisions/2026-07-17-single-layer-gallery-modal-routes.md)。

`apps/wiki/src/app` 仍只承担 App Router delivery adapter，不实现 Redis、session、业务规则或可复用页面组件。

### 4.2 Workshop

`apps/workshop` 是 Next.js zone，拥有：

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

Workshop 不拥有 Discord OAuth routes，不争用 Wiki 的 `/api/**`。未来服务端鉴权通过共享 principal verifier 本地验证主域名 session cookie。

直接 Workshop origin 不共享 Wiki 的 `__Host-` cookie。带鉴权验证必须通过 Wiki 用户入口 `/workshop/**`。

### 4.3 Scripts

`apps/scripts` 是最小 Next.js zone，当前拥有静态测试资产，并为未来动态页面和 Vercel Functions 预留 runtime：

```text
/scripts/**
/scripts/api/**
/scripts-static/**
```

它拥有：

- Term Widget 与 Applause Widget runtime、custom elements 与 SillyTavern adapters。
- Widget entrypoints、esbuild、term-index、manifest 与 contract validation。
- Fixture、性能测试页面与浏览器 E2E。
- R2/CDN release、promotion、purge CLI。

配置：

```text
assetPrefix = /scripts-static
DAOYUAN_SCRIPTS_ZONE_ENABLED = true | false
```

关闭时，页面、测试静态资源与 Functions 全部返回 404。启用时允许匿名只读访问，但所有测试响应必须 `no-store`、`noindex`。任何 Vercel build/deploy 都不得自动发布 CDN。

## 5. Zone 路由与域名

Wiki 只有在 enable flag 为 `true` 且 origin 有效时才注册 rewrite。

本地：

```text
Wiki       http://127.0.0.1:3000
Workshop   http://127.0.0.1:3001
Scripts    http://127.0.0.1:3002
```

Preview：

```text
Wiki       https://preview.daoyuan.mayuworld.com
Workshop   https://preview.workshop.daoyuan.mayuworld.com
Scripts    https://preview.scripts.daoyuan.mayuworld.com
```

Production：

```text
Wiki       https://daoyuan.mayuworld.com
Workshop   https://workshop.daoyuan.mayuworld.com
Scripts    https://scripts.daoyuan.mayuworld.com
```

用户可见 canonical 始终使用 Wiki 域名。Zone origin 不进入 metadata、分享链接或 sitemap。

跨 zone 链接必须是普通 anchor；共享组件通过 render slot、`asChild` 或 app adapter 接收链接实现，不导入 Next router。

每个 zone 返回：

```text
X-Daoyuan-Zone: wiki | workshop | scripts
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
@daoyuan/config/testing/environment
@daoyuan/config/testing/jest-setup
@daoyuan/config/tsconfig/base.json
@daoyuan/config/tsconfig/next.json
```

不提供 Next runtime、zone rewrite、Vercel 或 app env schema。

### 6.3 `@daoyuan/ui`

拥有：

- shadcn/Radix 基础组件。
- `cn()`。
- semantic tokens。

公开入口为逐组件子路径（例如 `@daoyuan/ui/button`、`@daoyuan/ui/dialog`、`@daoyuan/ui/field`），以及 `@daoyuan/ui/cn`、`@daoyuan/ui/tokens.css`、`@daoyuan/ui/dialog.css`。不提供根 barrel，也不预建尚无实现的 hooks 入口。

不拥有：

- Catalog、Auth、Applause 等业务概念。
- `html`、`body`、页面背景、站点 Header 或应用布局。
- Next router、App Router、环境变量或数据加载。

共享 UI 使用源码直出的 JIT package，不生成 `dist`。交互组件逐文件声明 `"use client"`。组件自带的基础样式（如 `dialog.css` 的 `c-dialog__*`）保持业务中性，随包发布；app 侧只在模块 CSS 中叠加业务变体（如 wiki 的 `c-auth-dialog__content--prompt`）。

### 6.4 `@daoyuan/catalog`

公开入口：

```text
@daoyuan/catalog/versioning
@daoyuan/catalog/character/domain
@daoyuan/catalog/character/routes
@daoyuan/catalog/lore/domain
@daoyuan/catalog/lore/routes
@daoyuan/catalog/fortune/domain
@daoyuan/catalog/embed/protocol
@daoyuan/catalog/search
@daoyuan/catalog/terms/domain
@daoyuan/catalog/terms/index
@daoyuan/catalog/terms/popover
@daoyuan/catalog/terms/popover/markdown
@daoyuan/catalog/terms/popover/markdown.css
@daoyuan/catalog/applause/domain
@daoyuan/catalog/applause/protocol
```

只有出现两个真实 app 消费者的业务 UI 才进入对应 `<capability>/ui`。

公开入口必须显式注册；不提供 `@daoyuan/catalog` 根入口。Domain/contracts/protocol 不读取 env，不导入 React、Next、Node 或 server-only 文件。

### 6.5 `@daoyuan/catalog-data`

拥有：

```text
data/
generated/
src/server/
src/build/
src/applause/
src/images/
src/public/
src/terms/
src/versions/
src/workshop/card-manifests/
```

依赖 `@daoyuan/catalog` 的 domain 与 versioning。生成物继续提交 Git。普通 build 不访问网络，不读取部署 secret。

公开入口：

```text
@daoyuan/catalog-data/server
@daoyuan/catalog-data/artifacts
@daoyuan/catalog-data/build
@daoyuan/catalog-data/applause-registry
@daoyuan/catalog-data/paths
@daoyuan/catalog-data/term-summaries
@daoyuan/catalog-data/term-summary-prompt
@daoyuan/catalog-data/workshop-card-manifests
```

`workshop-card-manifests` 公开严格 CardManifest codec、JCS 内容哈希和精确发布 loader；不完整映射只能作为测试 fixture，不能进入 published registry。`generated/` 永不直接公开。

## 7. Auth

当前 Auth 继续留在 Wiki。未来共享 package 只包含：

```text
contracts/
server/principal/
```

Wiki 独占 OAuth、callback、cookie lifecycle 和 embed grant。Workshop 当前没有服务端鉴权实现；未来接入时才提取 principal verifier，并与 Wiki 配置同一 session secret，在本地验证 cookie，不通过 Auth HTTP 回调取得 principal。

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

数据一致性验证使用临时 output root 重建并比较忽略 `generatedAt` 的语义哈希。缺少图片尺寸或其它必要输入时离线构建必须失败；网络同步通过独立 operation 执行。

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

Wiki 显式 `@source` 扫描 `apps/wiki/src`、`packages/ui/src` 与 `packages/catalog/src`，并排除生成的架构 baseline。Workshop 当前保持最小 zone CSS；开始消费共享组件时必须同时加入对应 workspace source。各 app 独立维护页面级 tokens、`html`/`body` 与布局样式。

## 10. Tasks 与命令

根命令：

```text
pnpm dev             # Wiki + Workshop + Scripts
pnpm dev:wiki        # Wiki 3000
pnpm dev:workshop    # Workshop 3001
pnpm dev:scripts     # Scripts 3002
pnpm build           # 完整仓库
pnpm check           # typecheck + lint + test + 模块边界
pnpm check:affected  # Husky：根级检查 + affected workspace + 全图模块边界
```

现有业务命令名称保持兼容。Workspace 的 `build` 脚本只做真实构建，不递归调用 Turbo；根命令与 Vercel Build Command 才调用 Turbo。

`e2e/`、`playwright.config.ts`、根 `eslint.config.mjs` 与 `tooling/dev` 组成根级 verification unit，不伪装成可部署 workspace；`check:root` 负责其 TypeScript 与 ESLint，根 `typecheck`、`lint`、`check` 和 `check:affected` 都必须包含它。

Husky `pre-commit` 只调用 `check:affected`。该命令对 workspace 的 typecheck/lint/test 使用 Turbo affected 集合，但模块边界始终扫描完整生产图，因此 `client-runtime-poisoning`、`file-cycle` 等 runtime 级规则不会被增量过滤漏掉。ESLint `daoyuan-boundaries/path-imports` 只提供逐文件路径反馈，不能替代完整图验证。生产 TypeScript、根 E2E 与工程脚本使用 type-aware strict 规则；对生产 tsconfig 排除测试的 workspace 必须通过 `tsconfig.test.json` 将测试源码纳入同一 `typecheck` 任务，不得只依赖 Jest 转译。

正常可缓存：build、build:data、build:script、typecheck、lint、test、纯 validation。

禁止缓存：dev、release、publish、外部同步、migration、真实 Redis provider test。

普通 build 产物必须可复现；wall clock 只允许进入不可缓存的显式 release。

## 11. Vercel

三个 Projects 的 Root Directory：

```text
apps/wiki
apps/workshop
apps/scripts
```

Build Command 通过根 Turbo filter 构建目标 app 及 workspace 依赖。使用单一根 lockfile，不设置自定义 Next output directory。

三个 app 分别本地 `vercel link`；`.vercel/project.json` 不提交。启动前按 `AGENTS.md` 复用已运行的 3000 端口服务；`X-Daoyuan-Zone` 用于确认端口所有者和排查 rewrite。

## 12. Tests 与边界

Unit/integration tests 按 workspace 所有权 colocate。Jest 保持不变。

Playwright：

```text
e2e/*.spec.ts
e2e/cross-zone
apps/scripts/e2e
```

根级 Wiki E2E 覆盖默认 zone 用户流程；`e2e/cross-zone` 验证 rewrite、hard navigation、zone disable、assetPrefix、cookie forwarding 与响应头。Workshop 当前为空项目，因此尚无 app-local E2E。

边界验证分两层：

- Turbo/workspace：apps 不互相源码依赖、packages 不依赖 apps、无循环 workspace dependency。
- 现有架构 gate：公开 entry、domain/UI、server/client、route ownership、Widget runtime 与生成物私有性。

## 13. 已完成迁移结果

1. 当前站点已原子移动到 `apps/wiki`，仓库根不再是 Next.js app。
2. Workshop 与 Scripts 已成为独立可构建、可关闭的 Next.js zone。
3. Config、UI、Catalog 与 Catalog Data 已进入独立 workspace，并使用显式 exports。
4. Widget runtime、测试资产与发布流程已归属 Scripts。
5. 本地/Vercel multi-zone、环境开关、任务图、测试和架构 baseline 已接入。
6. 旧根路径和迁移 shim 已删除；后续不得恢复 app-to-app 或 filesystem deep import。

## 14. 完成不变量

- 根目录不再是 Next app。
- 三个 app 可独立 filtered build。
- Wiki 的外部行为与迁移前一致。
- 关闭的 Workshop/Scripts 不能从 Wiki 或 direct origin 访问业务路径。
- Scripts deployment 永不自动发布 CDN。
- Catalog Data 是原始数据与生成物的唯一所有者；Applause 永久身份基线属于 Catalog domain；Wiki/Scripts 不读取对方目录。
- Widget runtime 不进入共享 Catalog package。
- Shared UI 不包含业务语义或 app layout。
- 所有跨 workspace import 通过显式 `@daoyuan/*` exports。
- 架构 baseline、模块边界与浏览器验证共同约束上述不变量。
