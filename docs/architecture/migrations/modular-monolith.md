# 模块化单体迁移计划

> 状态：待实施
>
> 稳定架构：[`../project-structure.md`](../project-structure.md)
>
> 决策记录：[`../../decisions/2026-07-15-modular-monolith.md`](../../decisions/2026-07-15-modular-monolith.md)
>
> 约束：行为保持型重构，不包含产品、视觉、协议或存储语义变更。

本文是一次性实施与验收计划。完成后归档，不作为长期模块规范。

## 1. 通用迁移规则

- 每阶段结束时必须处于可合并状态，不把失效 import、重复实现或失败验证带入下一阶段。
- 旧路径 re-export shim 只允许在当前阶段内部短暂存在；该阶段退出前必须删除。
- URL、API、Redis、widget 和旧域名协议兼容层不是内部 import shim，继续按契约保留。
- 尚未进入迁移阶段的模块保留原实现，不提前制造 shim。
- 所有公开 package script 名保持；可以新增验证聚合命令。
- 每阶段记录实际命令、结果、允许差异和环境限制。

## 2. Phase 0：基线、护栏与配置 Gate

### 工作

1. 建立长期规范、ADR 和本迁移计划三份事实源。
2. 新增机器可读稳定契约基线：

   ```text
   tests/architecture/baselines/
   ├── routes.json
   ├── public-assets.json
   ├── widget-contract.json
   ├── generated-catalog.json
   ├── redis-scripts.sha256.json
   └── css-contract.json
   ```

3. 新增 `validate:architecture-baselines` 和模块边界检查骨架。
4. 新增 `validate:runtime-env`，完整 production build 按以下顺序执行：

   ```text
   validate:runtime-env
   → validate:agent-friendly
   → validate:redis-scripts
   → build:data
   → build:script
   → next build
   ```

5. `validate:runtime-env` 使用与 Next production build 一致的环境加载语义，并复用各所有者模块的纯配置 schema，统一校验 Auth、Applause 和 Redis 必需配置。不得通过 Auth 读取 applause secret，也不得输出 secret 值。
6. 完整本地 `pnpm build` 与部署 build 同样严格；test、typecheck、lint、独立数据/widget 命令不要求生产 secret。
7. 同步更新 README 的 production build 前置条件和本地构建说明；Phase 0 结束时不得保留旧的“无部署 secret 也能完整 build”说明。
8. 新增 `pnpm build:deploy`：先在目标部署环境执行 `pnpm test:redis:provider`，成功后再执行无 Redis 写入的普通 `pnpm build`。Vercel Preview 与 Production 的 build command 都必须调用 `pnpm build:deploy`，不能绕过 provider gate。

### 基线内容

- Route/API/public resource path、静态参数和稳定 headers。
- Widget tag、attributes、events、parts、protocol、manifest 和公开文件名。
- 规范化后的 Catalog 业务数据，不记录生成时间等允许变化字段。
- 渲染后的 Redis Lua 精确 SHA-256；Lua 迁移要求字节一致。
- CSS 有序 import 清单，以及规范化后的 selector、declaration、media query、layer 和 keyframe 结构。

普通验证只能比较基线。更新模式必须显式执行，并在同一变更中解释契约变化；本次行为保持重构不得更新外部契约基线。

### 退出条件

- 基线可重复生成且不制造工作树漂移。
- 完整配置下当前 test、typecheck、lint 和 production build 结果已记录。
- 护栏不改变运行结果，尚未移动业务实现。

## 3. Phase 1：Catalog Version 与数据边界

### 工作

- 建立 `catalog/versioning` Registry 与独立 Policy。
- Registry 固定旧到新；Policy 显式声明 `published`、`default`、`termIndexLatest`。
- 当前 `default` 与 `termIndexLatest` 都保持 `v52`；旧分享 fallback 继续保持 `v51` 并由 Sharing policy 拥有。
- 将 raw inputs 调整为 `data/catalog/versions/<version>`。
- 将 `src/gen/datasets` 迁移为 `src/generated/catalog`。
- 重组 Catalog 数据 scripts，新增 `validate:catalog-versions`。
- 扫描并阻止 `src`/`scripts` 中完整版本映射、逐版本空对象和具体版本号 capability 判断。
- 同步更新 README 的当前数据路径、新版本接入流程和 Registry/Policy 发布步骤。

### 退出条件

- 规范化生成数据完全一致。
- published 顺序、selector、默认跳转、legacy share fallback、term-index latest、sitemap 和静态路由不变。
- 新增 staged Registry 条目不会进入公开表面。

## 4. Phase 2：Platform Redis 与独立 Auth

### 工作

- 将现有通用 Redis 能力收敛为 `platform/redis`。
- 保留完整 `RedisStore`，并拆出 string、hash、script 等可组合能力。
- 显式实现并测试原子 `SET NX EX/PX`、`GETDEL`、单次 `HMGET` 和 `EVALSHA`/`NOSCRIPT` fallback。
- Upstash adapter 统一拥有 provider transport、deadline、retry、telemetry 与 auto-pipelining；按模块注入当前策略，不擅自统一行为。
- 为 Applause、Sharing、Embed Grant 建立业务 Repository，只注入所需能力。
- Auth 暴露 server-only principal；Applause 自己读取 secret 并派生 account identifier。
- Auth 不再读取 `APPLAUSE_IP_HMAC_SECRET`，也不导入 Catalog。

### Redis provider release gate

新增聚合命令 `test:redis:provider`，保留现有 `test:applause:redis` 名称。测试可以使用现有 Redis URL/token，但必须：

- 每次采用不可预测的 `{module}:provider-test:{uuid}` 根 namespace。
- 通过注入 keyspace 运行，禁止回落到正式业务 root。
- 只删除本次显式 key；禁止通配删除、`SCAN` 清理和 `FLUSHDB`。
- 在 `finally`/`afterAll` 删除并验证所有本次 key 不存在。
- 失败时报告遗留 namespace，方便人工清理。
- 覆盖 Platform 原子能力以及 Applause、Sharing、Embed Grant Repository contract。

Provider gate 不进入普通 `pnpm build`。本地 Redis 相关阶段显式执行 `pnpm test:redis:provider`；Vercel Preview 与 Production 部署通过 `pnpm build:deploy` 强制执行。Provider test 使用目标部署环境注入的 Redis URL/token，因此 Preview 验证 Preview provider、Production 验证 Production provider，但始终只写 UUID 隔离 namespace。Phase 2、Phase 5 和任何 Redis 相关 release/deploy 都不得豁免。

Provider 聚合命令使用与 runtime env gate 一致的环境加载器，`process.env` 优先，并容忍任一约定本地 env 文件不存在；禁止无条件读取 `.env.local`。

### 退出条件

- `SET NX EX/PX`、`GETDEL`、Lua、deadline、cookie、OAuth、session 和 embed grant 行为一致。
- Auth 无 Catalog 反向依赖，浏览器 contract 不包含 Discord subject。
- 真实 Redis provider gate 通过并完成 namespace 清理。

## 5. Phase 3：Catalog Foundations

### 工作

- 直接使用 Phase 1 已落定的 Versioning、Data 公开入口，不在本阶段二次迁移。
- 迁移 Character、Lore、Fortune、Search 和 path contracts。
- `catalog/data` 只拥有生成物/manifest 装载；业务查询分别归 Character、Lore、Fortune。
- Character 只保留实体、查询、路径和无派生依赖的展示原语。
- 建立 runtime-specific 公开入口并启用 foundation dependency checks。

### 退出条件

- 数据查询、canonical path、metadata、SSG、prefetch target 和静态路由结果不变。
- Foundation 不依赖 Terms、Applause、Sharing、Preferences 或任何 surface。

## 6. Phase 4：Terms Browser-safe Core

### 工作

- 迁移 term resolution、index、popover 和 browser-safe contract。
- Web、Modal、Markdown 和 Widget 只通过 Terms 公开入口消费 popover/term 能力。
- 此阶段不迁移最终 widget entrypoint 和发布目录。
- 将无业务的 parent-window/module injection 准备为 `platform/embedded`；Term-specific SillyTavern bridge 仍归 Terms。

### 退出条件

- 站点术语解析、popover、Markdown 导航和现有 term widget 消费入口保持绿色。
- 后续阶段不再依赖旧 `components/TermPopoverHost` 或 `components/term-popover-element`。

## 7. Phase 5：Applause 与 Sharing

### 工作

- 内聚 Applause 的 domain、application、protocol、client、server、UI、embed、widget contract 和 Redis adapter。
- 内聚 Sharing 与其 Redis Repository。
- 业务 Lua、contract、generated sources 和 fixtures 归 `catalog/applause/server/redis/scripts`；通用 renderer/executor 留在 Platform。
- API route 和 server action 收薄为交付适配。
- Applause character registry 进入 `data/catalog/applause`。
- Registry 构建/校验进入 `scripts/catalog/applause`；WAF 与 Redis migration 进入 `scripts/operations/applause`。

### 退出条件

- API body/status/headers、Redis key/TTL/Lua、quota、ranking、share URL、OG 和 iframe protocol 与基线一致。
- Lua 渲染结果字节一致，真实 Redis provider gate 通过。

## 8. Phase 6：Catalog 场景层

### 工作

- `character-detail` 只拥有 canonical standalone 人物详情组合。
- `modal` 统一拥有 Character/Lore modal 的渲染、history、focus、gesture、loading 和 route session。
- `modal/embed` 复用 Modal，不经过 Character Detail。
- Gallery、Changelog 和 Sharing 只拥有 modal-opening adapter，通过 `modal/client` 提供 source/background/close/sequence context。
- 迁移 Gallery、Preferences、Changelog 和 Publishing UI。
- 把共享 route implementation 移入模块；多个 Next route adapter 分别导入，消除 route-to-route import/re-export。
- 保留全部 parallel/intercepted route 目录和 URL 行为。
- 阶段退出前删除已迁移范围的旧 `components`、`domain` 和 `navigation` 路径。

### 退出条件

- Standalone、Gallery、Changelog、Share 和 Embed 的 modal 行为、返回目标、history、focus、gesture、prefetch 和响应式结果不变。
- Character foundation、Character Detail 与 Modal 之间不存在反向依赖。
- 已迁移范围没有旧路径 shim。

## 9. Phase 7：Widget 交付

### 工作

- 迁移 Terms 与 Applause widget entrypoint/runtime。
- 通用 parent-window/module injection 使用 `platform/embedded`。
- SillyTavern bridge 留在 `catalog/terms/widget/adapters/silly-tavern`。
- Applause widget 不再依赖带 Terms 所有权的 helper。
- 保留独立 tsconfig、bundle、manifest 和发布验证。

### 退出条件

- Widget build、fixtures、共存测试、SillyTavern/JS-Slash-Runner 适配通过。
- 公开 global API、自定义元素、bundle/manifest/CDN 文件名和 protocol v2 完全一致。

## 10. Phase 8：CSS、测试与文档收尾

### 工作

- 机械拆分全局 CSS，由 `src/app/globals.css` 严格按原顺序聚合。
- 由 `pnpm validate:architecture-baselines` 生成并比较 `css-contract.json`：记录 `src/app/globals.css` 的有序 imports，以及规范化后的 selector/declaration、media query、layer 和 keyframe 结构。浏览器 E2E 验证视觉、焦点和响应式行为，不提交大规模易抖动截图。
- 整理测试、scripts 和 docs，启用完整 boundary enforcement。
- 删除所有临时 shim。
- 将本文移至 `docs/archive/architecture/modular-monolith.md`；同一变更中从 README 和稳定规范移除实施中链接，并把 ADR 的迁移记录链接更新到归档路径，禁止产生断链。

### 退出条件

- 旧顶层杂物目录不再承载业务实现。
- CSS selector、specificity、declaration、media query、layer、keyframe 和浏览器结果一致。
- 稳定架构文档、运维文档和 README 与真实代码一致。

## 11. 每阶段验证

每阶段至少执行并记录：

```text
targeted Jest tests
pnpm typecheck
pnpm lint
module-boundary checks
pnpm build
pnpm validate:architecture-baselines
git diff --check
```

基线校验在 build 之后执行，并从实际生成结果读取契约；对于未落盘或被 Git 忽略的产物，validator 必须在临时目录重建后比较。`git diff` 只用于工作树审查，不作为生成产物相等性的证据。

最终还必须执行：

- 完整 Jest suite。
- Next.js production build。
- Catalog Version Registry/Policy 校验。
- Redis Lua 字节一致性校验。
- 规范化生成数据比较。
- Widget build、manifest 和公开文件名检查。
- 端口 3000 的 `vercel dev` 浏览器验证。
- 桌面与移动端 Gallery、Standalone Character Detail、Character/Lore Modal、Changelog、Fortune、Share、Auth 和 Migration。
- Applause embed、modal embed、term widget fixture 和 daoyuan-applause fixture。
- Console error、关键网络请求、response status/header/body 检查。
- Redis 相关阶段和 release/deploy 的真实 provider gate。

不存在“缺少 Redis 环境但仍可完成 Redis 阶段”的豁免。普通非 Redis 阶段可以不执行 provider gate，但仍必须通过无副作用的 Redis contract 和 Lua 基线验证。

## 12. 完成定义

- 所有阶段退出条件和最终验证通过。
- 目标目录、依赖矩阵和 runtime entry 落地。
- 没有跨阶段内部 shim、route-to-route import 或未解释的边界例外。
- 所有行为保持基线无未授权变化。
- 本文移入 `docs/archive/architecture/modular-monolith.md`，README、稳定规范和 ADR 的链接已在同一变更中同步，稳定架构规范成为唯一长期入口。
