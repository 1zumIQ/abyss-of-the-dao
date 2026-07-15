# 项目结构与模块边界规范

> 状态：已接受，待实施
>
> 决策日期：2026-07-15
>
> 适用范围：站点、API、Catalog 数据管线、Redis、Auth、embedded scripts 与测试
>
> 约束：本次工作是行为保持型架构重构，不包含产品、视觉、协议或存储语义变更。

## 1. 背景

当前项目已经具备清晰的局部实现，但顶层目录仍主要按技术类型组织：

- `src/components` 同时容纳业务组件、Provider、Hook、modal 基础能力和共享 UI。
- `src/domain`、`src/navigation`、`src/server` 横跨多个业务能力。
- applause 分散在 `src/applause`、`src/components`、`src/server/applause` 和 `src/widget`。
- term 能力分散在 domain、components、navigation 和 widget。
- `src/widget` 同时容纳 term widget、applause widget 及两者的共享实现。
- `src/styles.css` 集中承载全部模块样式。
- `scripts` 同时承担数据、图片、Redis、WAF、widget 发布和本地工具。
- Catalog version 的定义、数据源、能力判断和默认值存在多处重复。

这使代码的业务所有权不明确，也让新增版本、修改 widget 或追踪跨端行为需要在多个顶层目录之间跳转。

## 2. 目标

1. 以业务内聚为首要组织原则，形成单 package 的模块化单体。
2. 让 `src/app` 只承担 Next.js App Router 适配职责。
3. 将人物、设定、运势、Gallery、applause、术语、分享和版本统一归入 Catalog bounded context。
4. 保持 Auth 为独立模块，并消除 Auth 对 applause 的反向依赖。
5. 将通用 Redis 能力集中到 `platform/redis`，业务存储语义由各自 Repository 表达。
6. 建立 Catalog Version Registry，统一新版本接入与完整性校验。
7. 保留 widget 的独立构建与运行时边界，同时让源码跟随所属业务能力。
8. 让测试、CSS、scripts、原始数据和生成物拥有明确的结构与所有权。
9. 通过自动化边界检查防止目录再次退化。

## 3. 非目标

- 不修改页面 URL、API 路径、App Router modal 语义或历史导航行为。
- 不修改 UI、交互、响应式布局、BEM class 或 CSS selector。
- 不修改 Redis key、TTL、Lua、配额、排名或持久化格式。
- 不修改 widget 标签、属性、parts、事件、消息协议、CDN 路径或 manifest。
- 不迁移 Jest 到 Vitest。
- 不拆分 pnpm workspace 或新增独立 package。
- 不以减少行数为目标机械拆分组件、Hook 或算法文件。
- 不顺便删除无法证明无运行时入口的兼容代码。

## 4. 行为保持契约

### 4.1 必须保持不变

- 页面 URL、route params、metadata、SSG、缓存和 intercepted modal 行为。
- API response body、status、headers、认证和限流语义。
- Redis keyspace、TTL、Lua 结果、数据格式和兼容读取。
- Catalog 生成数据的业务字段与查询结果。
- widget 文件名、公开 URL、全局 API、自定义元素和消息协议。
- DOM 语义、CSS selector、视觉结果、焦点管理、手势和响应式行为。
- 环境变量名称、公开 package script 名称和发布流程。
- `/applause-character-registry.json` 等公开资源路径。

### 4.2 允许变化

- 内部 import path。
- Next.js chunk 名、内部 module ID 和构建 hash。
- minified bundle 的内部变量名、模块顺序和字节内容。
- 测试文件的拆分和位置。
- 生成 TypeScript manifest 中引用的内部类型路径。

## 5. 目标目录

```text
src/
├── app/                         # Next.js 路由和交付适配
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
│       ├── gallery/
│       ├── modal/
│       ├── preferences/
│       │   └── migration/
│       ├── sharing/
│       ├── changelog/
│       └── publishing/          # Markdown、OG、sitemap、llms
├── platform/
│   ├── redis/
│   └── http/
├── shared/
│   ├── ui/
│   ├── styles/
│   ├── lib/
│   └── testing/
└── generated/
    └── catalog/
```

目录是所有权边界，不是强制模板。只有 applause 这类确实跨 domain、client、server、UI 和 widget 的复杂能力才需要完整分层；其它子模块按自身稳定概念组织，不创建空目录。

## 6. 模块职责

### 6.1 `app`

`src/app` 保留 Next.js 规定的：

- `page.tsx`、`layout.tsx`、`route.ts`。
- `loading.tsx`、`error.tsx`、`not-found.tsx`、`default.tsx`。
- parallel routes、intercepted routes、route groups 和 dynamic segments。
- `generateMetadata`、`generateStaticParams`、revalidate 等 Next.js 配置。
- 路由参数读取和模块入口组合。

`app` 不承担：

- Redis、session 或业务规则实现。
- 可复用页面组件。
- 一个 route 文件导入另一个 route 文件。
- 可放入模块 application/server 入口的 API handler 逻辑。

现有 `@modal`、`(.)`、`(..)`、`default.tsx` 与 catch-all 结构必须保持。它们是 App Router 行为契约，不因源码重组而简化。

### 6.2 `modules/auth`

Auth 独立拥有：

- Discord OAuth。
- session token、cookie、profile 和过期策略。
- popup/redirect 登录生命周期。
- embed session 与 one-shot grant。
- 通用 Auth client/provider 和 UI。

Auth 不得导入 Catalog applause。applause 登录提示、Settings 配额组合和 account HMAC 映射由 `catalog/applause` 拥有。

### 6.3 `modules/catalog`

Catalog 是内容数据及其交互能力的 bounded context。

基础能力：

- `versioning`：Catalog version identity、registry、normalization 和默认版本政策。
- `data`：生成数据读取、manifest、character/lore/fortune 查询。
- `character`、`lore`、`fortune`：实体、路径、展示规则和 UI。
- `search`：跨 Catalog 内容使用的搜索原语。

派生能力：

- `terms`：术语解析、索引、popover 和 term widget。
- `applause`：人物点赞、配额、排名、Redis、embed 和 widget。
- `sharing`：人物/片段分享、短链接、落地页和兼容政策。
- `preferences`：收藏、默认版本和旧域名偏好迁移。

组合表面：

- `gallery`：组合 character、search、applause 和 preferences。
- `modal`：组合 character/lore、sharing、applause 和 route modal 生命周期。
- `changelog`：版本化 Catalog 更新记录。
- `publishing`：面向 Markdown、OG、sitemap、robots 和 llms 的 Catalog 表达。

### 6.4 `platform`

`platform` 只包含无业务语义的技术适配：

- Redis provider、operation deadline 和 script execution。
- 通用 HTTP request parsing、URL/origin 等基础能力。

单一模块使用的 Vercel 适配无需预先提升到 platform。只有出现真实的跨模块复用后再提取。

### 6.5 `shared`

`shared` 采用严格准入：

- 不包含 Character、Lore、Applause 等业务词汇。
- 不依赖任何业务模块。
- 至少有两个独立模块的真实消费者。
- 不为潜在复用提前抽象。

`shared/ui` 仅放 Button、Dialog、Sheet 等设计系统原语；业务组件保留在所属模块。

## 7. 依赖方向

```text
app
 ├── auth
 └── catalog surfaces
       ├── catalog foundations
       ├── catalog/applause → auth + platform/redis
       └── catalog/sharing  → platform/redis

platform → shared
shared   → no business modules
```

规则：

1. Catalog foundations 不依赖 Gallery、Modal、Applause 或 Sharing。
2. `gallery` 和 `modal` 作为更高层场景，可以直接组合 character 与 applause，无需通用插件系统。
3. Auth 不依赖 Catalog；Catalog applause 可以依赖 Auth 的公开 contract。
4. Platform 不依赖业务模块。
5. 跨子模块只能通过显式公开入口导入。
6. 禁止循环依赖和跨模块 deep import。

## 8. 公共入口与运行时边界

模块不提供同时混合 client 与 server 的总 barrel。公共入口按运行时或稳定能力拆分：

```text
catalog/applause/domain
catalog/applause/client
catalog/applause/server
catalog/applause/ui
catalog/applause/protocol
```

要求：

- server 文件使用 `server-only`。
- client entrypoint 明确声明 `"use client"`。
- widget 只消费 browser-safe contracts。
- scripts 不导入模块 UI。
- 外部消费者不导入模块 internal 文件。
- ESLint 与架构测试共同检查边界。

最终不保留旧目录 re-export shim。内部 import path 不属于长期兼容 API。

## 9. Catalog Version Registry

Catalog version 是内容数据集版本，不是应用版本或通用平台版本，因此由 `catalog/versioning` 拥有，并使用明确的 `CatalogVersion` 命名。

```ts
export const CATALOG_VERSION_REGISTRY = [
  {
    key: 'v52',
    label: '5.2',
    sourceFile: 'source.json',
    capabilities: {
      portraitVariants: true,
    },
  },
] as const;
```

Registry 派生：

- `CatalogVersionKey`。
- 可用版本集合和 selector 顺序。
- label 映射。
- 数据源位置。
- 版本能力判断。
- 按版本构建、同步和发布循环。

政策分开归属：

- 默认 Catalog version 属于 `catalog/versioning` policy。
- 旧分享缺失版本时的 fallback 属于 `catalog/sharing` policy。
- term-index 的 `latest` 是发布别名，不是一个 Catalog version。

Registry 采用显式声明，不自动扫描文件夹。文件存在不代表版本已可发布。

### 9.1 数据输入

```text
data/
├── catalog/
│   ├── versions/
│   │   ├── v49/
│   │   │   ├── source.json
│   │   │   └── term-summaries.json
│   │   └── ...
│   ├── character-overrides.json
│   ├── extraction-settings.json
│   └── image-assets.json
└── applause/
    └── character-registry.json
```

### 9.2 生成物

```text
src/generated/catalog/
├── manifest.ts
├── index-manifest.ts
├── v49/
└── ...
```

生成物与手写模块分离，避免上千个机器文件淹没 Catalog 源码。

### 9.3 完整性校验

新增 `pnpm validate:catalog-versions`，至少检查：

- key、label、目录和源文件唯一。
- 默认版本已注册。
- 每个版本的 source 与 term summaries 存在。
- capability 显式声明。
- scripts 不再维护完整的手写版本映射。
- 生成 manifest 覆盖 Registry 中的全部版本。

## 10. Redis 与 Repository

所有运行时 Upstash 使用统一经过 `platform/redis`：

```text
platform/redis/
├── redis-store.ts
├── upstash-redis-store.ts
├── redis-script.ts
├── operation-deadline.ts
└── config.ts
```

技术接口按能力隔离：

- key/value operations。
- hash operations。
- script operations。

业务模块定义自己的 Repository port 与 Redis adapter：

```text
catalog/applause/server/redis/RedisApplauseRepository
catalog/sharing/server/redis/RedisShareRepository
auth/embed-session/server/redis/RedisEmbedGrantRepository
```

Application 层只依赖业务 Repository，不感知 Upstash、Redis command 或 deadline。

## 11. Embedded Widget

Widget 是交付形式，不是顶层业务域。源码跟随所属业务能力，但保留独立 entrypoint、tsconfig、bundle 和发布验证。

### 11.1 Applause widget

```text
catalog/applause/
├── protocol/
├── widget/
│   ├── entrypoint/
│   ├── element/
│   └── runtime/
└── embed/
```

`protocol` 是 host Web Component 与 iframe React 页面唯一共享边界。以下契约保持不变：

- `<daoyuan-applause>`。
- `/embed/applause`。
- message protocol version `2`。
- message source、payload、channel、owner 和 revision。
- 公开 events、attributes、parts 和 CDN 文件名。

### 11.2 Terms widget

```text
catalog/terms/
├── domain/
├── index/
├── popover/
└── widget/
    ├── entrypoint/
    ├── installation/
    ├── highlighting/
    ├── embed/
    └── adapters/silly-tavern/
```

Web 与 widget 共同使用 browser-safe 的 term popover 能力。widget 不再反向依赖站点 `components`。

## 12. CSS

现有全局 BEM class 和 selector 全部保留。此次不迁移 CSS Modules。

```text
shared/styles/
├── tailwind.css
├── tokens.css
├── base.css
└── layout.css

modules/catalog/**/ui/*.css
modules/auth/ui/*.css
```

`src/app/globals.css` 是唯一聚合入口，并按原始 `styles.css` 顺序 import。拆分时不得改变：

- selector specificity。
- declaration 内容。
- media query、layer 和 keyframe。
- BEM class 名和状态 class。
- 移动端响应式单位标准。

生产 build 和真实浏览器验证必须确认 CSS ordering。

## 13. 测试与 TypeScript 边界

测试跟随被测源码：

- 纯函数和组件测试 colocate。
- 超大测试按行为拆分。
- 模块跨层测试放入模块 `testing/integration`。
- route adapter 测试保留在 `app` 路由旁。
- Redis provider 测试紧邻 Redis adapter。
- 浏览器 E2E 保留在根目录 `e2e`。

不建立镜像全仓测试树，也不迁移 Vitest。

运行时 TypeScript 配置：

```text
tsconfig.json
tsconfig.next.json
tsconfig.widget.json
tsconfig.scripts.json
tsconfig.test.json
```

- widget 不允许 React、Next 或 Node built-ins。
- scripts 可以使用 Node，但不能导入 UI。
- server/client 通过 directive 和边界检查隔离。
- 不为每个子目录创建 tsconfig。

## 14. Scripts 与文档

```text
scripts/
├── catalog/
│   ├── data/
│   ├── images/
│   └── term-summaries/
├── applause/
├── embedded-assets/
├── verification/
└── dev/
```

公开 `pnpm` command 名保持不变。可复用业务规则留在模块；文件系统、CLI、上传和发布编排留在 scripts。

文档目标：

```text
docs/
├── architecture/
├── guides/
├── operations/
├── decisions/
└── archive/
```

README 只链接当前事实来源。`tmp-*` 逐个判断：仍有效则正式命名，已失效则归档。历史 dated plans/specs 保留，但不再作为当前维护入口。

## 15. 命名规则

- 目录：`kebab-case`。
- React 组件：`PascalCase.tsx`。
- 纯逻辑：业务名 `kebab-case.ts`。
- Hook 只有确实封装 React 生命周期时才使用 `useXxx`。
- 测试：`源文件.行为.test.ts(x)`。
- `index.ts` 仅用于公开边界。
- 禁止新增含糊文件名：`utils`、`helpers`、`common`、`misc`、`manager`。
- 类型默认跟随所属能力，不创建巨型 `types.ts`。
- 高内聚组合文件允许保持适当体积。

## 16. 死代码与兼容代码

只有同时满足以下条件才删除：

- 不在 Next route、widget entrypoint、scripts 或测试入口依赖闭包中。
- 不通过 dynamic import、custom element、global、字符串协议或生成器访问。
- 不属于 URL、share payload、Redis、widget 或旧域名兼容契约。
- 搜索、测试、typecheck、build 和浏览器验证均证明无消费者。

无法证明的代码先归位并标记所有权，不在本次删除。

## 17. 分阶段实施计划

每个阶段必须独立完成导入更新、旧路径删除和验证，不把失败状态带入下一阶段。

### Phase 0：建立基线与护栏

- 记录当前完整测试、typecheck、lint 和 production build 结果。
- 记录 route、API、public asset、widget manifest 和归一化生成数据基线。
- 增加模块边界检查骨架。
- 新增有限的运行时 tsconfig。
- 不移动业务实现。

退出条件：现有行为基线可重复，新增护栏不改变产物。

### Phase 1：Catalog Version 与数据边界

- 建立 `catalog/versioning` Registry 与 policy。
- 将所有行为性版本定义改为 Registry 派生。
- 将 raw inputs 调整为 per-version 目录。
- 将 `src/gen/datasets` 迁移为 `src/generated/catalog`。
- 重组 Catalog 数据 scripts 并增加 `validate:catalog-versions`。
- 更新 README 的新增版本流程。

退出条件：生成数据归一化前后一致；默认版本、旧分享 fallback 和 `latest` alias 行为不变。

### Phase 2：Platform Redis 与 Auth

- 完成 `platform/redis` 能力接口与 Upstash adapter。
- 迁移 applause、sharing、embed grant 的直接 Upstash 使用。
- 重组 `modules/auth`。
- 拆开通用 Auth session lifecycle 与 applause-specific UI/integration。
- 将 applause account identifier 逻辑移交 applause server。

退出条件：Auth API、cookie、OAuth、embed grant、session 和 Redis provider 测试保持一致；Auth 不再导入 applause。

### Phase 3：Catalog 基础模块

- 迁移 character、lore、fortune、search、data 和 path contracts。
- 将 navigation 文件按 character/lore/modal/sharing 的所有权归位。
- 建立公开入口并消除跨模块 deep import。
- 更新生成 manifest 的类型引用。

退出条件：数据查询、canonical path、prefetch target 和静态路由结果不变。

### Phase 4：Catalog Applause 与 Sharing

- 将 client、domain、server、UI、embed、protocol 和 Redis adapter 聚合到 `catalog/applause`。
- 将 sharing 聚合到 `catalog/sharing`。
- 由 Gallery/Modal 场景直接组合 character 与 applause。
- 更新 API route 和 server action 为薄适配层。
- 更新 Redis Lua 生成器内部路径，不修改 Lua 内容和执行语义。

退出条件：API、Redis、rankings、quota、share URL、OG 和 iframe 协议保持一致。

### Phase 5：Catalog UI、Modal 与 Preferences

- 迁移 Gallery、Character、Lore、Fortune、Modal、Changelog 和 Preferences UI。
- 将域名迁移归入 `catalog/preferences/migration`。
- 仅按稳定能力拆分确实职责过多的组合文件。
- 收薄 page/layout，并保留全部 parallel/intercepted route 目录。
- 清理旧 `components`、`domain` 和 `navigation` 路径。

退出条件：路由、modal history、focus、gesture、prefetch、响应式 UI 和分享交互保持一致。

### Phase 6：Terms 与 Embedded Widget

- 建立 `catalog/terms`。
- 迁移 term resolution、index、popover 和 term widget。
- 迁移 applause widget entrypoint 与 runtime。
- 更新 embedded-assets build/publish/release 脚本。
- 保持公开 bundle、manifest、CDN 路径和协议。

退出条件：widget build、fixture、共存测试、SillyTavern/JS-Slash-Runner 适配与浏览器验证通过。

### Phase 7：CSS、测试与文档收尾

- 按模块机械拆分全局 CSS，通过单一入口保持原顺序。
- 按行为拆分超大测试文件。
- 重组 scripts 和 docs。
- 删除可证明死代码与所有临时内部 shim。
- 启用完整 module-boundary enforcement。

退出条件：旧顶层杂物目录不再承载业务实现；架构文档与真实代码一致。

## 18. 验证门槛

每阶段至少执行：

```text
targeted tests
typecheck
lint
module-boundary checks
git diff --check
```

最终必须执行：

- 完整 Jest suite。
- Next.js production build。
- Catalog Version Registry 校验。
- Redis Lua 生成一致性校验。
- 生成数据归一化比较。
- widget build、manifest 和公开文件名检查。
- 复用或启动端口 3000 的 `vercel dev` 浏览器验证。
- 桌面与移动端 Gallery、Character Modal、Lore、Fortune、Share、Auth、Migration。
- applause embed、term widget fixture 和 daoyuan-applause fixture。
- console error 与关键网络请求检查。
- 有环境时执行真实 Redis provider 测试；缺少环境时明确记录。

## 19. 完成定义

- 目标目录和依赖方向落地。
- `src/app` 只保留 Next.js 适配职责。
- Catalog version 只存在一个行为事实来源。
- Auth 不依赖 applause。
- 所有运行时 Upstash 使用经过 `platform/redis`。
- widget 不依赖 React、Next 或旧 `components` 路径。
- 旧内部目录和 re-export shim 已删除。
- 当前架构文档、运维文档和 README 与代码一致。
- 所有行为保持验证通过，且没有已知未解释的回归。
