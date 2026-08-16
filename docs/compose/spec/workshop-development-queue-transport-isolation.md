---
feature: workshop-development-queue-transport-isolation
status: delivered
updated: 2026-08-17
branch: dev-cf
commits: 8720cc5b5f5bb427e3e136c6428c57736f70d0b0..f98e7bc5add616dff800f198540639adbcbdfe2c
---

# Workshop Development Queue Transport Isolation

## Report

**What was built** — Workshop Cloudflare Development 不再声明本地 Queue binding，而是在构建期把既有
cleanup Queue provider 入口解析到独立 HTTP transport；Preview/Production 继续只使用原生
`Queue.send()`。部署构建同时具备 Development 模块图门禁、凭据排除和源 Wrangler Queue topology
readback，Development 凭据仅通过既有短生命周期 `0600` `.dev.vars` 投影。没有新增依赖、运行时
fallback 或平行业务入口。

**Verification** — Development provider 定向测试 4/4、原生 Worker provider 3/3、Workshop 单测
3589/3589、Workflow 8/8、Workers 15/15、typecheck、lint、`pnpm check`、3392 个生产源模块边界、
`pnpm build:cloudflare` 根构建以及 Workshop Development/Preview/Production Cloudflare artifact 构建
均通过。Production 输出未包含 Development provider 路径、Queue REST URL 或 Development 凭据变量；
本地运行时的 Registry pointer、`/workshop` 和 configurations 均返回 200，且没有 R2 503。验证未部署、
未 rebaseline、未写入真实 Queue；独立审查在修复响应错误净化缺口后得到 A/B/C 全部 PASS、无可操作
发现。

**Journey log**

1. Wrangler 接受 Queue producer 的 `remote: true`，但 Miniflare 当前会忽略 remote connection 并接入
   本地 broker；它与远程 R2 同时存在时复现了 Registry R2 503，因此 Development HTTP transport 是
   针对该平台缺口的构建期例外，不是部署 fallback。
2. 仅在原生 provider 内增加运行时环境分支无法证明部署 bundle 干净；最终使用 exact build-time alias
   加 Rollup 模块元数据门禁，把 Development 代码从模块解析边界隔离。
3. Vinext 会把省略的 Development `queues` 规范化为空 `producers`/`consumers` 数组；artifact 校验因此
   判断实际 binding 是否非空，而不是要求生成 JSON 完全没有空容器。
4. 共享 Queue topology 是 `server-only` runtime 模块，Node deployment tooling 不跨边界导入它；部署
   校验改为结构化比较生成 artifact 与源 `wrangler.jsonc` named environment，保留单一部署事实源。
5. 初次独立审查发现 2xx 非法 JSON 的原生解析错误可能携带正文摘录；统一 HTTP helper 现在净化
   Headers、fetch、状态和 JSON 解码异常，并用含敏感标记的 200 非法正文建立回归测试。

## [S1] Problem

Workshop 的 Cloudflare Development 同时连接 Preview R2 与 Preview Queue。当前 Wrangler
接受 Queue producer 的 `remote: true`，但本地 Miniflare 实际仍把它接到本地 Queue broker；该
binding 与远程 R2 同时存在时还会使有效的 R2 `get()` 返回 503，最终导致
`/workshop-static/registry/v1/current.json` 与 `/workshop` 不可用。

Development 需要把清理消息真实发送到 Preview Queue，但不能启用本地 Queue proxy 或 consumer。
同时，Development 的 HTTP API 凭据、Queue discovery、REST 调用和校验代码不得进入 Preview 或
Production Worker；两个部署环境必须继续使用原生 Queue binding。

## [S2] Build-time provider boundary

`#workshop/provider/cleanup-queues` 保持唯一的业务导入入口，并增加一个只由 Cloudflare Development
构建选择的 provider condition：

- `cloudflare-development` 指向 `cloudflare/development/**` 下的 HTTP provider；
- `cloudflare` 指向只调用 `env.WORKSHOP_*_QUEUE.send()` 的原生 provider；
- `default` 继续指向 Vercel provider。

Vite 的既有 exact provider alias 在 `DAOYUAN_ENVIRONMENT` **精确等于** `development` 时才选择
`cloudflare-development`；缺失、Preview 与 Production 均选择 `cloudflare`。选择发生在模块解析期，
原生 provider 内不得保留运行时环境分支，也不得导入 Development provider。

非 Development 构建同时注册一个模块图门禁：任何输出 chunk 只要包含
`src/platform/providers/cloudflare/development/**`，构建就失败。该门禁验证 Rollup/Vite 提供的模块
元数据，不扫描或匹配生成代码文本。这样即使未来误加动态或直接 import，Preview/Production 也不能
静默打包 Development 实现。

## [S3] Development HTTP Queue provider

Development 根级 Wrangler 配置完全省略 `queues`，从而不创建本地 producer、broker 或 consumer，
也不再触发 Queue remote proxy 与 R2 remote binding 的冲突。Preview 与 Production named
environment 的三组 producer、consumer 和 DLQ 配置保持不变。

HTTP provider 只拥有 Queue 传输职责：

1. 从临时 `.dev.vars` 解码 account ID 与 API token；这两个值由已经要求的
   `.env.cloudflare.preview` Cloudflare 凭据投影，不增加新的环境文件或 secret；
2. 按当前 topic 取得共享拓扑中的 Preview Queue 名，通过 Cloudflare Queue list API 解码对应
   Queue ID；
3. 调用 Queue HTTP Push API，以 `content_type: "json"` 发送原始 payload，并把可选
   `delaySeconds` 映射为 `delay_seconds`；
4. 仅在 HTTP 状态和 Zod 响应 envelope 都成功时返回。配置、发现或推送失败统一抛出不包含 token、
   Cloudflare 响应正文或 payload 的错误，调用方因而不会删除待发送 Outbox。

provider 不保存模块级 request state、Promise 或 Queue ID cache；一次发送所需的发现结果只活在该次
调用中。外部 JSON 一律作为 `unknown` 解码。使用平台 `fetch`、`Headers`、`URL` 与仓库已有 Zod，
不增加 runtime 或 dev dependency。

Development 凭据只写入权限为 `0600`、随 dev action 生命周期创建和删除的 `.dev.vars`；它们不属于
部署 runtime variable allowlist。Preview/Production 构建环境继续清除所有 Development Queue 变量，
生成的 Worker 配置不得含这些变量。

## [S4] Shared topology and deployed contract

Preview/Production 物理 Queue 名与 topic 映射抽成 Cloudflare cleanup provider 内的纯拓扑模块，供
Development HTTP provider 和原生 consumer source validation 复用。该模块不含 HTTP、凭据、环境读取
或可变状态，属于两个部署环境本来就需要的 Queue identity 合同。

Preview/Production 生成 artifact 必须同时满足：

- 三个 producer binding 仍指向选定环境的三条物理 Queue；
- 三个 consumer 与独立 DLQ、batch、retry、concurrency 配置仍由 named environment 物化；
- 原生 provider 仍通过 Wrangler 生成的 `CloudflareEnv` Queue 类型访问 binding；
- Development-only 模块没有进入任何 Worker/client chunk；
- package manifest 与 lockfile 没有新增依赖。

## [S5] Verification boundary

最窄回归测试分别验证 Development HTTP provider 的 Queue discovery、JSON push 与 fail-closed 行为，
以及部署 provider 的原生 `Queue.send()` 行为。配置测试验证 Development 根配置拒绝 Queue binding，
部署 artifact 验证器核对原生 producer/consumer 配置。

交付前分别生成 Preview 与 Production Cloudflare artifact，让模块图门禁在两个真实构建中执行；随后
启动 Development，验证 Registry pointer 与 `/workshop` 恢复 200。测试只 mock HTTP Push，不向真实
Queue 写消息；真实远程 Queue smoke 仍是独立外部写入授权。

## [S6] Out of Scope

- 不为 Preview 或 Production 增加 REST fallback、API token Worker binding 或运行时 provider switch。
- 不启用本地 Queue proxy、broker、consumer、Cron reconciliation 或 cleanup 执行面。
- 不修改 Queue/DLQ topology、retention、consumer policy、消息 schema 或 Outbox 生命周期。
- 不升级 Wrangler、不新增 Cloudflare SDK，也不部署、push、rebaseline 或发送真实 Queue message。

## Tasks

- [x] T1: 建立构建期 provider 选择与 Development-only 模块图门禁 — acceptance: Development exact alias 解析到 HTTP provider；Preview/Production 解析到无运行时分支的原生 provider，且任一 deployment chunk 引入 Development provider 都会使构建失败 (covers: S2, S4)
- [x] T2: 实现无本地 Queue binding 的 Development HTTP transport — acceptance: 根级 Wrangler 配置无 `queues`；HTTP provider 以严格解码的临时凭据和 Preview topology 完成 Queue ID discovery 与 JSON push，保留 delay 和失败时的 Outbox 语义，且没有模块级可变 I/O 状态或新依赖 (covers: S1, S3, S4; depends: T1)
- [x] T3: 对齐配置 readback、生成类型与既有 cleanup 规格 — acceptance: Development contract 明确为 HTTP API，Preview/Production artifact 仍具有精确原生 Queue bindings/consumers，失效的 `remote: true` 设计说明被修正 (covers: S3, S4; depends: T1, T2)
- [x] T4: 证明两个部署构建与本地故障路径 — acceptance: 定向 unit/config tests、Workshop typecheck/lint/module-boundary checks、Preview 和 Production Cloudflare builds 通过；Development 下 Registry pointer 与 `/workshop` 返回 200，且验证过程未写入真实 Queue (covers: S1, S2, S4, S5, S6; depends: T1, T2, T3)
