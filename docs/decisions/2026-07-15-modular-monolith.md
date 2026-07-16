# ADR：以 Catalog、Auth 与 Platform 重组模块化单体

> 状态：Superseded（领域分层原则继续有效；package、build、Widget 与数据物理布局以 2026-07-16 ADR 为准）
>
> 日期：2026-07-15
>
> 稳定规范：[`../architecture/project-structure.md`](../architecture/project-structure.md)
>
> 实施记录：[`../archive/architecture/modular-monolith.md`](../archive/architecture/modular-monolith.md)
>
> 后续决策：[`2026-07-16-monorepo-turborepo-multi-zone.md`](./2026-07-16-monorepo-turborepo-multi-zone.md)

## Context

项目当前主要按 `components`、`domain`、`navigation`、`server` 和 `widget` 等技术类型组织。同一业务能力的实体、UI、服务端实现、数据脚本和交付入口分散，导致所有权不清、跨层 deep import，以及 Widget/Auth 与 Applause 之间的反向依赖。

人物、设定、版本、术语、点赞、分享、Gallery、Modal 和 Changelog 都围绕同一份 Catalog 内容，但并不处于同一抽象层。特别是 Character 是基础能力，而 standalone detail、Gallery 和 Modal 是组合场景；让 Character 直接拥有完整详情 UI，会迫使 foundation 依赖 Terms、Applause、Sharing 和 Preferences。

所有运行时 Redis 都使用 Upstash，但用例依赖不同且必须保持的原子语义：`SET NX EX/PX`、`GETDEL`、`HMGET` 与 Lua execution。直接使用 provider 会重复配置和错误处理；给所有业务注入一个万能 Store 又会扩大依赖面。

Catalog version 的“已接入、可构建”和“已公开、默认、latest”属于不同生命周期。把新增 Registry 条目自动解释为公开版本，会意外改变 selector、默认路由、widget 默认值和 `term-index/latest`。

本次重构必须保持 URL、API、Auth/session、Redis key/TTL/Lua、生成数据、modal 历史与焦点、widget 公共契约及发布结果。部署必需配置缺失不通过运行时跨模块耦合兼容，而应在 production build 前 fail fast。

## Decision

### 1. 保持单 package 模块化单体

不拆 pnpm workspace。Catalog 是内容及互动能力的 bounded context；Auth 独立；Platform 只提供无业务语义的技术能力；`app` 只做 Next.js route/composition adapter。

### 2. 区分 Catalog foundation、capability 与 surface

- `catalog/character` 只拥有人物实体、查询、路径和纯展示原语。
- `catalog/character-detail` 只拥有 canonical standalone 人物详情场景。
- `catalog/modal` 统一拥有 Character/Lore modal 的渲染、历史、焦点、手势、loading 和生命周期。
- `catalog/modal/embed` 是 modal 的 iframe delivery surface，复用 Modal，不经过 Character Detail。
- Gallery、Changelog 和 Sharing 只拥有各自的 modal-opening adapter/context，不拥有 modal shell。
- App Router parallel/intercepted route 目录继续留在 `app`。

Standalone 与 Modal 可以共享 Character 纯原语，但不得互相依赖以强行复用完整页面。

### 3. Auth 只暴露最小 principal contract

Auth 提供 browser-safe client contract 和 server-only principal contract。Discord subject 不进入浏览器 contract。

`catalog/applause/server` 自行读取 `APPLAUSE_IP_HMAC_SECRET`，把 Auth principal 映射为 account identifier。Auth 不导入 Catalog，也不再拥有 applause HMAC。Embed grant 仍属于 Auth，并允许依赖 `platform/redis`。

### 4. Production build 负责配置完整性

新增 `validate:runtime-env`，作为完整 `pnpm build` 的第一道门槛。本地和部署 production build 都必须校验 Auth、Applause、Redis 等必需配置；失败只报告变量名和类别，不输出值。

Test、typecheck、lint、数据生成和独立 widget build 不要求生产 secret。

普通 `pnpm build` 只做严格配置校验和无 Redis 写入的构建，Vercel Preview 与 Production 直接调用该命令。Redis provider contract test 作为显式发布前验证，在隔离测试 Redis 上独立运行，不与部署产物构建耦合。

### 5. Platform Redis 同时提供完整 Store 与窄能力

`platform/redis` 提供完整通用 `RedisStore` 和唯一 Upstash adapter，同时将 contract 拆为 string、hash、script 等可组合能力，并显式表达 `setIfAbsentWithExpiry`、`getAndDelete` 等原子操作。

Composition root 可以创建完整 Store；业务 Redis adapter 的构造函数只接收实际需要的能力子集。

Platform 拥有 provider transport、原子 command 实现、deadline/retry/telemetry 基础设施、Lua renderer 和 script executor。业务模块拥有 Repository port、keyspace、TTL 选择、序列化/兼容解析、业务 Lua 及返回值映射。Application 层只依赖业务 Repository。

### 6. Registry 与发布 Policy 分离

`catalog/versioning` 同时拥有：

- Registry：所有已注册、可构建版本，固定按旧到新排列。
- Policy：显式的 `published`、`default` 与 `termIndexLatest`。

公开 selector 从 `published` 反向派生。新增 Registry 条目不会自动公开、改变默认版本或覆盖 `latest`。Default 与 term-index latest 独立演进，但必须指向已发布的注册版本。

### 7. Widget 跟随业务，通用 embedded 原语进入 Platform

Terms widget 位于 `catalog/terms/widget`，Applause widget 位于 `catalog/applause/widget`；二者保留独立 entrypoint、tsconfig、bundle、manifest、协议和发布验证。

通用 parent-window discovery 与 window module injection 进入 `platform/embedded`。SillyTavern 的 term bridge 留在 Terms。Applause 不再通过带 Terms 所有权的 helper 获取通用能力。

### 8. 数据与运维脚本按所有权区分

Applause character registry 等静态业务输入进入 `data/catalog/applause`。Catalog 构建/校验脚本进入 `scripts/catalog`；WAF、Redis migration 等有副作用的运维动作进入 `scripts/operations/applause`。

### 9. 依赖边按公开 entry 执行

边界检查针对 `domain`、`client`、`server`、`ui`、`protocol` 等公开 entry，而不只看顶层目录。这样可以允许 `modal/ui` 消费 Sharing UI，同时只让 Sharing 的 modal-opening adapter 消费 `modal/client`，避免把不同 entry 的合法单向依赖误判为目录级循环。

禁止总 barrel、跨模块 deep import、route-to-route import 和循环依赖。依赖矩阵以稳定架构规范为准。

## Consequences

### Positive

- 业务代码、测试、CSS、脚本和 widget 源码具有明确所有者。
- Character foundation 不再承担组合 UI，Standalone、Modal 与 Embed 边界明确。
- Auth 不再持有 Applause 配置或映射逻辑。
- Redis provider 与原子能力可以复用，业务存储语义仍保持内聚。
- 新版本可以先接入和验证，再显式公开。
- 依赖规则可以由工具执行，而不依赖人工记忆。

### Costs

- 会增加 runtime-specific public entry、composition root 和 Repository adapter。
- Registry 与 Policy 需要同步维护并通过 validator。
- 完整 production build 必须配置全部部署 secret。
- 同一个 Upstash adapter 实现多种能力，需要 contract/provider tests 防止漂移。
- Catalog 仍是较大的 bounded context，必须持续执行子模块边界检查。

### Guardrails

- 不得让 Character Detail 与 Modal 相互依赖。
- 不得把业务 key、TTL、Lua 或 account mapping 下沉到 Platform。
- 不得把完整 RedisStore 注入 Application service。
- 不得用总 barrel 混合 client、server 和 widget。
- 不得重新把 `termIndexLatest` 隐式等同于 default。
- 不得改变现有 modal-opening、widget、Redis 和公开 route 契约。
- Vercel Preview 与 Production build command 必须保持无 Redis 写入；provider contract test 只能作为使用隔离测试凭据的显式发布前门禁。
