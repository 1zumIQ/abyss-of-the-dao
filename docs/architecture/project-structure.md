# 项目结构与模块边界规范

> 状态：目标架构已接受，迁移中
>
> 决策日期：2026-07-15
>
> 适用范围：站点、API、Catalog 数据管线、Redis、Auth、embedded runtime、测试与 scripts
>
> 决策依据：[`2026-07-15-modular-monolith.md`](../decisions/2026-07-15-modular-monolith.md)
>
> 实施跟踪：[`migrations/modular-monolith.md`](./migrations/modular-monolith.md)

本文只描述迁移完成后的稳定架构事实。阶段顺序、临时约束和验收记录属于迁移计划，不在本文维护。

## 1. 架构原则

1. 项目保持单 package 的模块化单体，不拆 pnpm workspace。
2. 顶层目录表达稳定所有权；模块内部目录按实际复杂度组织，不套空模板。
3. `src/app` 只承担 Next.js App Router 与业务模块之间的交付适配。
4. Catalog 内容、互动能力和组合表面属于同一 bounded context，但基础能力不得反向依赖组合表面。
5. Auth 是独立模块，只通过公开的 client contract 和 server-only principal contract 被消费。
6. 通用 Redis、HTTP 和 embedded runtime 属于 platform；Redis key、Lua 和持久化语义属于业务 Repository。
7. widget 是交付形式，不是业务域；源码跟随所属能力，共享的无业务 embedded 原语进入 platform。
8. 所有跨模块依赖通过显式公开入口；禁止循环依赖和跨模块 deep import。
9. 原始数据、生成物、测试和 scripts 都必须有明确所有者。
10. 边界规则必须可由 ESLint、TypeScript project 和架构测试执行，而不是只依赖评审习惯。

## 2. 行为保持契约

架构迁移不得修改：

- 页面 URL、route params、metadata、SSG、缓存、parallel route 或 intercepted modal 行为。
- API response body、status、headers、认证、浏览器 attestation 和限流语义。
- Redis keyspace、TTL、原子操作、Lua 内容与结果、数据格式和兼容读取。
- Catalog 生成数据的业务字段、顺序和查询结果。
- widget 文件名、公开 URL、global API、自定义元素、attributes、events、parts 和消息协议。
- DOM 语义、BEM class、CSS selector、视觉结果、焦点、手势和响应式行为。
- 环境变量名称、现有公开 pnpm command 名称和发布产物/顺序；允许在现有命令前新增已批准的 fail-fast validation 与 release gate。
- `/applause-character-registry.json` 等公开资源路径。

允许变化：

- 内部 import path、内部 module ID、chunk 名和构建 hash。
- minified bundle 的内部变量名与模块顺序。
- 测试文件位置和拆分方式。
- 生成 TypeScript manifest 引用的内部类型路径。

完整 production build 只支持通过运行时环境校验的配置。缺少 Auth、Applause 或 Redis 必需配置时，构建必须失败，不生成可部署产物；这替代模块之间在请求时互相读取配置的隐式耦合。

## 3. 目标目录

```text
src/
├── app/                                  # Next.js route adapters
├── modules/
│   ├── auth/
│   │   ├── contracts/
│   │   ├── session/
│   │   ├── discord-oauth/
│   │   ├── embed-session/
│   │   ├── client/
│   │   ├── server/
│   │   └── ui/
│   └── catalog/
│       ├── versioning/
│       ├── data/
│       ├── character/
│       ├── lore/
│       ├── fortune/
│       ├── search/
│       ├── terms/
│       │   ├── domain/
│       │   ├── index/
│       │   ├── popover/
│       │   └── widget/
│       ├── applause/
│       │   ├── domain/
│       │   ├── application/
│       │   ├── protocol/
│       │   ├── client/
│       │   ├── server/
│       │   ├── ui/
│       │   ├── embed/
│       │   └── widget/
│       ├── sharing/
│       │   └── modal-opening/
│       ├── preferences/
│       │   └── migration/
│       ├── gallery/
│       │   └── modal-opening/
│       ├── character-detail/
│       ├── modal/
│       │   ├── character/
│       │   ├── lore/
│       │   ├── routing/
│       │   ├── interaction/
│       │   ├── loading/
│       │   └── embed/
│       ├── changelog/
│       │   └── modal-opening/
│       └── publishing/
├── platform/
│   ├── redis/
│   ├── http/
│   └── embedded/
├── shared/
│   ├── ui/
│   ├── styles/
│   ├── lib/
│   └── testing/
└── generated/
    └── catalog/
```

目录是所有权边界，不是强制模板。只有 applause 这类横跨 domain、client、server、UI 和 widget 的复杂能力才使用完整分层。

## 4. 模块职责

### 4.1 `app`

`src/app` 保留 Next.js 规定的 route 文件、route groups、dynamic segments、parallel/intercepted routes、metadata、static params、revalidate 和模块入口组合。

Route 文件可以：

- 读取和规范化 route params。
- 调用模块公开的 server/query 入口。
- 将结果交给模块公开的 UI 或 handler。
- 声明 Next.js delivery 配置。

Route 文件不得：

- 实现 Redis、session、业务规则或可复用页面组件。
- 导入另一个 `page.tsx`、`layout.tsx`、`route.ts` 或 `loading.tsx`。
- 通过 re-export 复用另一个 route 文件。

多个 intercepted route 需要相同行为时，共享实现放入对应模块的 server/UI 公开入口，各 route adapter 分别导入。现有 `@modal`、`(.)`、`(..)`、`default.tsx` 和 catch-all 目录结构仍是外部行为契约。

### 4.2 `modules/auth`

Auth 拥有 Discord OAuth、session token/cookie/profile/expiry、popup/redirect 生命周期、embed session、one-shot grant，以及通用 Auth provider/UI。

Auth 提供两个互不混合的 contract：

- browser-safe client contract：登录状态、公开 profile、session lifecycle 和 UI 事件；不包含 Discord user ID。
- server-only principal contract：向服务端消费者提供稳定的 provider/subject identity。

Auth 不读取 applause 配置、不生成 applause account identifier，也不导入 Catalog。`catalog/applause/server` 消费 server-only principal，并使用自己拥有的 HMAC 配置派生 account identifier。

Embed grant 的业务 Repository port 属于 Auth；其 Redis adapter 依赖 `platform/redis`。

### 4.3 Catalog foundations

以下模块是 Catalog foundations：

- `versioning`：Catalog version identity、Registry、Policy、normalization 和 capability。
- `data`：生成 manifest、生成物装载和数据集边界；不集中拥有 Character/Lore/Fortune 的业务查询。
- `character`、`lore`、`fortune`：各自拥有实体、业务查询、路径 contract 和不依赖组合能力的纯展示原语。
- `search`：跨 Catalog 基础实体使用的搜索原语。

Foundations 不得依赖 terms、applause、sharing、preferences、Gallery、Character Detail、Modal、Changelog 或 Publishing。

### 4.4 Catalog capabilities

- `terms`：术语解析、索引、browser-safe popover 和 term widget。
- `applause`：人物点赞、配额、排名、Redis Repository、iframe protocol 和 widget。
- `sharing`：人物/片段分享、短链接、落地解析和兼容政策。
- `preferences`：收藏、用户选择的默认版本、默认画像和旧域名偏好迁移。

系统级默认 Catalog version 属于 `versioning` Policy；用户存储的偏好版本属于 `preferences`。二者不得使用同一个含糊的“默认版本”概念代替。

### 4.5 Catalog surfaces

Surface 负责组合 foundations 与 capabilities，不把组合依赖下沉到 foundations。

- `gallery`：人物列表、搜索筛选、排序、偏好、applause 展示，以及 Gallery 发起 modal 所需的 sequence/background context。
- `character-detail`：canonical standalone 人物详情页面；组合 character、terms、sharing、preferences 和 applause。
- `modal`：统一拥有 Character/Lore modal 的渲染、route session、历史、焦点、手势、loading 和关闭行为。
- `changelog`：版本更新记录，以及 Changelog 发起 modal 所需的返回上下文。
- `publishing`：Markdown、OG、sitemap、robots 和 llms 等 Catalog 表达。

Gallery、Changelog 和 Sharing 只拥有各自的 modal-opening adapter，通过 `catalog/modal/client` 打开同一个 modal；它们不拥有 modal shell。Modal 不反向依赖 Gallery、Changelog 或 Sharing 的 UI。

`catalog/modal/embed` 是 modal 的 iframe 交付表面，拥有 embed route contract、共享 page implementation、ready/route-change/close 协议和 surface policy。真正的 Next.js embed route adapter 仍留在 `src/app/embed`。Embed 复用 Modal，不经过 `character-detail`。

### 4.6 `platform`

Platform 只包含无业务语义的技术能力：

- Redis provider、原子 command capability、script execution、NOSCRIPT fallback 和 operation deadline。
- 通用 HTTP request、URL、origin 和 origin-list parsing。
- 跨 iframe/window 的通用 parent discovery 与 module injection。

SillyTavern 的 term-specific bridge 仍归 `catalog/terms/widget/adapters/silly-tavern`；只有无 Catalog/Term/Applause 语义的 window 原语进入 `platform/embedded`。

### 4.7 `shared`

`shared` 不包含 Character、Lore、Applause 等业务词汇，不依赖任何业务模块，也不保存 provider adapter。

“至少两个独立模块的真实消费者”是提取时门槛，不是要求代码在消费者减少后自动搬迁的持续规则。这里的独立模块指 `auth` 或一个直接的 Catalog 子模块。持续边界只检查 `shared` 不依赖业务模块。

## 5. 可执行依赖矩阵

依赖边界按公开 entry 节点检查，而不是把整个 ownership 目录压缩成一个节点。除表中列出的直接依赖外，其余跨模块依赖一律禁止。

| 消费方 | 允许直接依赖 |
| --- | --- |
| `shared/*` | 第三方基础库；不得依赖 `modules`、`platform` 或 `app` |
| `platform/*` | `shared/*` |
| `auth/contracts` | `shared/*` |
| `auth/client`、`auth/ui` | `auth/contracts`、`shared/*` |
| `auth/session/server`、`auth/discord-oauth/server` | `auth/contracts`、`platform/http`、`shared/*` |
| `auth/embed-session/server` | Auth session server contract、`platform/redis/server`、`platform/http`、`shared/*` |
| `auth/server` facade | Auth 的 server 子模块公开入口；不得直接实现业务或 provider adapter |
| `catalog/versioning` | `shared/*` |
| `catalog/character|lore|fortune domain|routes|ui` | `catalog/versioning`、`shared/*` |
| `catalog/character|lore|fortune server|query` | 自己的 domain/routes、`catalog/data/server`、Versioning、`shared/*` |
| `catalog/data/server` | Versioning、Character/Lore/Fortune domain、`generated/catalog` |
| `catalog/search` | `shared/*`；调用方把业务记录适配为搜索输入 |
| `catalog/terms/domain|index|popover` | Versioning、Character/Lore browser-safe entries、`shared/*` |
| `catalog/terms/widget` | Terms browser-safe entries、Modal embed protocol/routes、`platform/embedded`、`shared/*` |
| `catalog/applause/domain|application|protocol` | Character domain、`shared/*` |
| `catalog/applause/client|ui|embed` | Applause browser-safe entries、所需 Auth contracts/client、`shared/*` |
| `catalog/applause/widget` | Applause domain/protocol、`platform/embedded`、`shared/*` |
| `catalog/applause/server` | Applause domain/application/protocol、Auth server principal、`platform/redis/server`、`platform/http`、`shared/*` |
| `catalog/sharing/domain|client|ui|server` | Versioning、Character/Lore、server entry 可依赖 `platform/redis/server` 与 `platform/http`、`shared/*` |
| `catalog/sharing/modal-opening` | Sharing browser-safe entries、`catalog/modal/contracts|client` |
| `catalog/preferences` | Versioning、Character domain、`platform/http`、`shared/*` |
| `catalog/gallery/server` | Versioning、Data server、Character/Lore server/domain、`shared/*` |
| `catalog/gallery/client|ui|modal-opening` | Versioning、Character browser-safe entries、Search、Terms popover、Applause client/UI、Preferences client/UI、Modal contracts/client、`shared/*` |
| `catalog/character-detail/server` | Versioning、Data server、Character/Lore server/domain、Sharing server contract、`shared/*` |
| `catalog/character-detail/client|ui` | Versioning、Character browser-safe entries、Terms popover、Applause/Sharing/Preferences client/UI、`shared/*` |
| `catalog/modal/contracts|routes|embed/protocol` | Versioning、Character/Lore route contracts、`shared/*` |
| `catalog/modal/server` | Versioning、Data server、Character/Lore server/domain、Sharing server contract、`shared/*` |
| `catalog/modal/client|ui` | Versioning、Character/Lore browser-safe entries、Terms popover、Applause/Sharing/Preferences client/UI、`shared/*` |
| `catalog/modal/embed/client` | Modal contracts/client/embed protocol/embed routes、`platform/embedded` |
| `catalog/changelog/server` | Versioning、Data server、Character/Lore server/domain、`shared/*` |
| `catalog/changelog/client|ui|modal-opening` | Versioning、Character/Lore browser-safe entries、Modal contracts/client、`shared/*` |
| `catalog/publishing/server` | Versioning、Data server、Character/Lore、Terms browser-safe domain、Sharing server contract、`platform/http`、`shared/*` |
| `app` | 与 route runtime 相容的 Auth/Catalog public entries 和 `shared/*` |

`modal/ui → sharing/ui` 与 `sharing/modal-opening → modal/client` 不是循环依赖：Sharing UI 不得导入自己的 modal-opening adapter，Modal client 也不得导入 Modal UI。架构检查必须检查公开 entry 的真实 import graph。

`generated/catalog` 是 `catalog/data/server` 的私有实现细节。其它运行时代码不得绕过 Data 直接导入生成物。Application 层只依赖业务 Repository port；只有各模块的 Redis adapter 和 composition root 可以依赖 `platform/redis/server`。

架构检查以此表为唯一允许边来源。新增依赖边必须先更新 ADR/本规范，再修改检查配置。

## 6. 公共入口与运行时边界

跨模块 import 只能使用已注册的稳定入口。标准入口形态是：

```text
@/modules/auth/contracts
@/modules/auth/client
@/modules/auth/server
@/modules/catalog/<module>/domain
@/modules/catalog/<module>/contracts
@/modules/catalog/<module>/routes
@/modules/catalog/<module>/query
@/modules/catalog/<module>/client
@/modules/catalog/<module>/server
@/modules/catalog/<module>/ui
@/modules/catalog/<module>/protocol
@/modules/catalog/<module>/widget
@/modules/catalog/<module>/build
@/platform/<capability>/server
@/platform/<capability>
@/shared/<capability>
```

确有独立所有权或运行时边界的嵌套子模块可以注册自己的入口，例如：

```text
@/modules/auth/embed-session/server
@/modules/auth/server/principal
@/modules/catalog/terms/popover
@/modules/catalog/sharing/modal-opening
@/modules/catalog/modal/embed/client
@/modules/catalog/modal/embed/protocol
@/modules/catalog/modal/embed/routes
@/modules/catalog/applause/embed
```

所有允许入口必须显式列入架构检查配置；不存在“目录存在即可公开”的通配规则。依赖矩阵中的 `a|b` 是 `a` 与 `b` 两个独立入口的简写，不是实际 import path。

规则：

- 公开入口是已注册路径对应的单文件或目录 `index.ts`；`index.ts` 不作内部聚合用途。
- 模块内部可以使用相对路径；跨模块不得导入公开入口之后的更深路径。
- `internal/`、`generated/`、adapter 实现和测试 fixture 永不成为跨模块公开入口。
- 不提供混合 client/server 的总 barrel。
- server 入口和实现声明 `server-only`；client/UI/modal-opening entrypoint 明确声明 `"use client"`。
- domain/contracts/protocol/routes 入口必须 browser-safe，不读取环境变量，也不导入 React、Next server API、Node built-in 或 server-only 文件。
- widget 只消费 browser-safe domain/protocol、platform embedded 和所属能力的实现。
- build entry 和 scripts 可以使用 Node，但不得导入 client/UI entry。

ESLint 检查路径规则，TypeScript project 检查运行时依赖，架构测试检查允许边、server/client 污染和 route-to-route import。

## 7. Catalog Version Registry 与 Policy

Catalog version 是内容数据集版本，不是应用版本或 Redis schema version。Registry 与 Policy 都由 `catalog/versioning` 拥有，但职责不同。

```ts
export const CATALOG_VERSION_REGISTRY = [
  {
    key: 'v49',
    label: '4.9',
    sourceFile: 'source.json',
    capabilities: { portraitVariants: false },
  },
  {
    key: 'v50',
    label: '5.0',
    sourceFile: 'source.json',
    capabilities: { portraitVariants: false },
  },
  {
    key: 'v51',
    label: '5.1',
    sourceFile: 'source.json',
    capabilities: { portraitVariants: false },
  },
  {
    key: 'v52',
    label: '5.2',
    sourceFile: 'source.json',
    capabilities: { portraitVariants: true },
  },
] as const;

export const CATALOG_VERSION_POLICY = {
  published: ['v49', 'v50', 'v51', 'v52'],
  default: 'v52',
  termIndexLatest: 'v52',
} as const satisfies CatalogVersionPolicy;
```

约束：

- Registry 固定按旧到新排列，表示可构建版本及其前后继关系。
- `published` 也按旧到新排列；selector 顺序由它反向派生。
- 注册版本不自动公开，因此可以先接入 staged version。
- `default` 与 `termIndexLatest` 是独立政策，均必须显式声明且属于 `published`。
- 分享缺失版本时的 legacy fallback 属于 Sharing policy，不塞入通用 Registry。
- term-index 的 `latest` 是发布别名，不是一个 Catalog version。
- 数据源路径按 `data/catalog/versions/<key>/<sourceFile>` 解析；唯一性检查针对解析后的完整路径，不针对重复的文件名 `source.json`。

`validate:catalog-versions` 至少检查：

- key、label、解析后的数据源路径唯一。
- Registry 顺序、Policy 顺序和 published 子集合法。
- default 与 term-index latest 已注册且已发布。
- 每个版本的 source、term summaries 和 capability 声明完整。
- 生成 manifest 覆盖 Registry 中全部可构建版本。
- `src` 与 `scripts` 不再维护逐版本完整映射、硬编码空对象或基于具体版本号的 capability 判断。

## 8. 数据与生成物

```text
data/
└── catalog/
    ├── versions/
    │   ├── v49/
    │   │   ├── source.json
    │   │   └── term-summaries.json
    │   └── ...
    ├── character-overrides.json
    ├── extraction-settings.json
    ├── image-assets.json
    └── applause/
        └── character-registry.json

src/generated/catalog/
├── manifest.ts
├── index-manifest.ts
├── changelog.json
├── v49/
└── ...
```

生成物与手写模块分离。`catalog/data` 只提供生成物加载与 manifest 边界；Character、Lore、Fortune 的业务查询分别由所属模块拥有，避免重新形成中央 data God module。

## 9. Redis 与业务 Repository

通用 Redis 能力统一位于：

```text
src/platform/redis/
├── contracts/
│   ├── redis-string-store.ts
│   ├── redis-hash-store.ts
│   └── redis-script-runner.ts
├── upstash/
│   ├── upstash-redis-store.ts
│   └── upstash-script-executor.ts
├── redis-store.ts
├── config.ts
├── operation-deadline.ts
└── lua-template.ts
```

`RedisStore` 是 string、hash 与 script capability 的完整通用组合；同一个 Upstash adapter 实现这些能力。业务 adapter 只声明和接收所需子集，不注入无关 Redis 权限。

通用 contract 必须显式表达现有原子语义：

- `setIfAbsentWithExpiry` 对应单条原子 `SET ... NX EX/PX`。
- `getAndDelete` 对应原子 `GETDEL`，不得拆成 `GET` + `DEL`。
- hash multi-field read 保持单次 `HMGET` 快照语义。
- script executor 保持 `EVALSHA`、仅对明确 `NOSCRIPT` 回退 `EVAL` 的行为。

Retry、deadline、telemetry、auto-pipelining、Redis command 编码和 provider reply decoding 属于 platform adapter；业务 payload 的序列化格式、schema 和兼容解析属于业务 Repository。Composition root 按模块注入现有 transport 策略；统一 adapter 不等于统一超时或重试政策。

### Redis provider 部署门禁

- 普通 `pnpm build` 必须严格校验 Redis 配置，但不得写 Redis。
- `pnpm test:redis:provider` 使用当前目标环境的 Redis 凭据，对 Platform 原子能力及 Applause、Sharing、Embed Grant Repository contract 做真实 provider 验证。
- 每次测试只能写不可预测的 `{module}:provider-test:{uuid}` namespace，并在 `finally`/`afterAll` 精确删除及验证本次 keys；禁止通配删除、`SCAN` 清理和 `FLUSHDB`。
- `pnpm build:deploy` 必须先通过 provider test，再执行普通 build；Vercel Preview 与 Production build command 都调用该命令，因此分别验证各自目标环境，且不能以缺少 Redis 环境为由豁免。
- 本地 test 命令使用与 runtime env gate 一致且容忍约定 env 文件不存在的加载器，`process.env` 优先；不得无条件读取单一 `.env.local`。

业务模块定义 Repository port、keyspace、解析和 Redis adapter：

```text
src/modules/catalog/applause/server/redis/
├── redis-applause-repository.ts
├── storage-keys.ts
└── scripts/
    ├── lua/
    ├── generated/
    ├── contracts.ts
    └── __fixtures__/

src/modules/catalog/sharing/server/redis/redis-share-repository.ts
src/modules/auth/embed-session/server/redis/redis-embed-grant-repository.ts
```

通用 Lua renderer/executor 属于 platform；业务 `.lua`、模板参数 contract、生成 TypeScript、fixture 和返回值解析属于 Applause。Application 层只依赖业务 Repository，不感知 Redis command、Upstash 或 deadline。

## 10. Modal 与 Embedded Runtime

Gallery、Changelog 和 Sharing 是 modal 的打开来源，不是 modal 实现的所有者。它们通过公开的 `modal/client` contract 提供 source、background path、close target、character sequence 和 loading hint。

Modal 统一拥有：

- Character/Lore modal shell 与缺失状态。
- route session、linked navigation、version switch 和 history reconciliation。
- focus trap、Escape、scroll lock、gesture、loading 和 cancellation。
- default route surface 与 embed surface policy。

Next.js parallel/intercepted route 目录仍留在 `app`；共享 page implementation、query 和 UI 移入 `catalog/modal`，从而消除 route-to-route import。

`platform/embedded` 只提供通用 parent window discovery 与 module injection。Term widget 的 SillyTavern bridge 归 Terms；Applause widget 不得导入带 Terms 所有权的 helper。

## 11. Widget

Widget 源码跟随业务能力，但保留独立 entrypoint、tsconfig、bundle 和发布验证。

Applause widget：

```text
src/modules/catalog/applause/
├── protocol/
├── widget/
│   ├── entrypoint/
│   ├── element/
│   └── runtime/
└── embed/
```

Terms widget：

```text
src/modules/catalog/terms/
├── domain/
├── index/
├── popover/
└── widget/
    ├── entrypoint/
    ├── installation/
    ├── highlighting/
    └── adapters/silly-tavern/
```

公开 `<daoyuan-applause>`、`/embed/applause`、message protocol version `2`、Term widget global API、bundle/manifest/CDN 路径及所有协议字段保持不变。

## 12. CSS、测试与 TypeScript

`src/app/globals.css` 是唯一全局 CSS 聚合入口。模块 CSS 可以物理拆分，但聚合顺序、selector specificity、declaration、media query、layer、keyframe、BEM class 和响应式结果必须保持。

```text
shared/styles/
├── tailwind.css
├── tokens.css
├── base.css
└── layout.css

modules/catalog/**/ui/*.css
modules/auth/ui/*.css
```

测试默认与源码 colocate；跨模块 integration test 放在消费场景的 `testing/integration`；稳定架构契约基线放在 `tests/architecture/baselines`；浏览器 E2E 保留根目录 `e2e`。

```text
tsconfig.json
tsconfig.next.json
tsconfig.widget.json
tsconfig.scripts.json
tsconfig.test.json
```

- widget 不允许 React、Next 或 Node built-in。
- scripts 可以使用 Node，但不能导入 UI。
- server/client 通过 directive、project reference 和架构检查隔离。
- 不为每个子目录创建 tsconfig。
- 测试框架保持 Jest，不迁移 Vitest。

## 13. Scripts 与文档

```text
scripts/
├── catalog/
│   ├── data/
│   ├── images/
│   ├── terms/
│   └── applause/
├── operations/
│   └── applause/
├── embedded-assets/
├── verification/
└── dev/
```

Catalog 数据生成和静态 registry 校验归 `scripts/catalog`；WAF 同步、Redis migration 和其它有外部副作用的运维命令归 `scripts/operations`。公开 pnpm command 名保持不变。

```text
docs/
├── architecture/
│   └── migrations/
├── guides/
├── operations/
├── decisions/
└── archive/
```

稳定架构、ADR 和临时迁移计划分别维护。README 只链接当前事实来源；迁移完成后计划移入 `docs/archive/architecture`，并在同一变更中更新或移除所有反向链接。

## 14. 命名与清理规则

- 目录和纯逻辑文件使用 `kebab-case`。
- React 组件使用 `PascalCase.tsx`。
- Hook 只有确实封装 React 生命周期时才使用 `useXxx`。
- `index.ts` 只用于公开边界。
- 禁止新增 `utils`、`helpers`、`common`、`misc`、`manager` 等含糊名称。
- 类型跟随所属能力，不创建巨型 `types.ts`。
- 高内聚组合文件允许保持适当体积，不以减少行数机械拆分。

只有搜索、入口闭包、测试、typecheck、build 和浏览器验证都证明无消费者，且代码不属于 URL、协议、Redis、share、widget 或旧域名兼容契约时，才能删除。无法证明的代码先归位，不在架构迁移中顺便删除。

内部 import shim 不是长期 API。迁移阶段内可以临时存在，但已迁移范围在阶段退出前必须删除；任何 shim 不得跨阶段保留。

## 15. 完成后的架构不变量

- `src/app` 只保留 Next.js delivery adapter。
- Character foundation 不依赖组合能力；standalone detail 与 modal 有独立所有者。
- Gallery、Changelog 和 Sharing 只通过公开 contract 打开统一 modal。
- Embed 作为 `modal/embed` surface 复用 Modal。
- Auth 不依赖 Catalog，Applause 只消费 Auth server principal。
- Catalog version 的 identity 与发布政策只存在于 Versioning Registry/Policy。
- 所有运行时 Upstash 使用经过 `platform/redis` 的通用能力。
- 业务原子性、keyspace、Lua 和持久化语义由业务 Repository 表达。
- widget 不依赖 React、Next、旧 components 路径或其它业务 widget internal。
- 跨模块依赖全部符合依赖矩阵，并通过自动化检查。
- 当前架构文档、运维文档和 README 与真实代码一致。
