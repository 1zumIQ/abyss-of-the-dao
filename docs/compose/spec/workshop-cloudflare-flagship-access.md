---
feature: workshop-cloudflare-flagship-access
status: delivered
updated: 2026-09-11
branch: compose/workshop-cloudflare-flagship
commits: 0d1b9aec5..9d12fd07d
---

# Workshop Cloudflare Flagship Access

> 2026-09-11 状态补充：生产 Worker binding 与 Flagship flag 的只读核验确认，当前
> `workshop-production-access` 已启用、默认 `on=true`、无 targeting rule，生产已全量
> 放行有效 Discord 会话。下文 S4 与 T4 的默认 false/allowlist 是迁移交付时的历史
> 配置，不代表当前线上限制；代码的 `false` fallback 仍保留。完整证据与排查规则见
> [当前准入规格](../../architecture/workshop-production-access-gate.md#0-当前线上状态与核验依据)。

## Report

**What was built** — Workshop 的 Cloudflare access 从 Workers KV allowlist
迁移到原生 Flagship binding：`WORKSHOP_ACCESS_FLAGS` Flagship binding 在
local/preview/production 三处 Wrangler 配置（共用 app
`8e5d3f69-8436-4373-8fe5-d87c714ee576`），policy 经
`WorkshopAccessFlagProvider` 窄端口按 `userId` 直接评估兼容 key
`workshop-production-access`；KV access schema/binding 与读取路径已从
Cloudflare provider 移除，Vercel adapter 继续使用 `user.id`。Preview 与
Production 共用同一 Flagship app，本地 Development/未设置环境无 I/O 放行，
失败关闭语义与 [`workshop-production-access-gate.md`](../../architecture/workshop-production-access-gate.md)
（2026-08-10 双 Provider 版）一致。

**Verification** — 实现提交 `0d1b9aec5..9d12fd07d`（含
`feat(workshop): use Cloudflare Flagship access`、`fix(workshop): hide
Flagship error details`），2026-08-10 经 `3b1bc7d06` 合并入 `dev-cf`，现已在
`main-cf`；`access-flag.ts`/`access-flag.test.ts` 覆盖 allow/deny/unavailable
与本地放行分支。后续 delivered specs（`workshop-dev-preview-environment`、
`workshop-direct-origin-auth-testing`、`workshop-registry-public-discovery-access`）
均以 Flagship 门禁为已上线前提。

## [S1] Problem

Workshop 的 Cloudflare access adapter 仍以 Workers KV 保存
`sha256(Discord subject) -> versioned boolean` allowlist，而历史 Vercel adapter 已通过
Vercel Flags 直接用已验证 Discord ID 做 targeting。两端因此具有不同的控制面、身份键和
故障语义；同时现有 policy 无条件放行 Preview，无法用 Preview 验证或限制测试账号准入。

本次迁移不需要搬运 KV 数据：当前 Preview/Production access KV 均为空。目标是让
Cloudflare 使用原生 Flagship binding，并让 Cloudflare Flagship 与 Vercel Flags 在各自的
Preview/Production deployment 上实现相同的准入行为。

## [S2] Access policy

Workshop access policy 在任何 provider I/O 前解析当前平台的部署环境：

- 本地未设置环境与 `development` 继续立即放行，不读取 session 或 flag；
- `preview` 与 `production` 都先读取既有 verified auth session；无 session 返回
  `unauthenticated`，非 Discord principal 或 session 读取失败返回 `unavailable`；
- Discord principal 的 `subject` 作为已验证的原始 Discord ID，仅传入 server-only
  provider adapter；flag `true` 放行，`false` 拒绝；
- 环境缺失配置、未知非空环境、flag 缺失/类型错误、provider 已知 evaluation error、SDK
  初始化错误或异常均返回 `unavailable` 并失败关闭；
- policy 不缓存用户结果。每个新的受保护服务端请求重新评估一次 flag。

页面与 API 保持现有可观察状态：未登录页面显示 preparing，未获准页面显示 denied；用户
API 分别返回 `401`、`403` 或 `503`，并保留 no-store/noindex headers。Machine、monitoring、
maintenance、public registry list 与现有静态资源例外不变。允许请求在 Preview 与
Production 都附加现有 access-gate no-store/noindex headers。

## [S3] Provider port and adapters

共享 access module 暴露单一、窄的 `WorkshopAccessFlagProvider` port：输入仅为已验证
Discord ID 与 server environment，输出 `Promise<boolean>`。业务 policy 不依赖 KV、
Flagship、Vercel Flags SDK 或任一 provider context shape。删除只服务于 KV value 的
versioned record schema、SHA-256 key derivation 与 `WORKSHOP_ACCESS` binding。

两个 build-time adapter 继续通过 `#workshop/provider/production-access` 条件导入装配，并
共用兼容 key `workshop-production-access`：

- Cloudflare adapter 只从生成类型的 `WORKSHOP_ACCESS_FLAGS: Flagship` binding 调用
  `getBooleanDetails(key, false, { userId: verifiedDiscordId })`。`false` 是安全 fallback；
  details 含任意 `errorCode` 时 adapter 抛出固定错误，让 policy 区分 provider unavailable
  与合法的 denied，不记录 details、ID、rule 或 variant；
- Vercel adapter 保持显式非空 `FLAGS` SDK key、无 `defaultValue` flag declaration、
  sanitized request 与 `reportValue=false`，并继续以
  `{ user: { id: verifiedDiscordId } }` evaluation entity 直接 targeting；
- Cloudflare artifact 不包含 `@flags-sdk/vercel`/`flags` runtime，Vercel artifact 不包含
  `cloudflare:workers` 或 Flagship binding adapter。不存在 runtime provider fallback。

原始 Discord ID 只允许进入两家 flags 控制面和单次 server-side evaluation context；不得
进入 Git、环境文件、HTML/RSC/client DTO、URL、日志、Analytics、PostgreSQL、Redis/KV 或
公开 artifact。

## [S4] Flagship and deployment configuration

Cloudflare Preview 与 Production 按用户选择共用一个 Flagship app 和一份 allowlist。
Wrangler top-level、`env.preview` 与 `env.production` 因 binding 不继承而分别声明同一真实
app ID，binding 名统一为 `WORKSHOP_ACCESS_FLAGS`；top-level development binding 标记为
remote，但 Development policy 不调用它。运行 `wrangler types` 后，所有 Cloudflare env
类型都必须把该 binding 标为必需 `Flagship`，且不再包含 `WORKSHOP_ACCESS: KVNamespace`。

在已获授权的 Cloudflare 控制面创建一个 Workshop access app 和 boolean flag：

- key 为兼容值 `workshop-production-access`；
- flag 启用，默认 variation 为 `false`；
- allow 规则只按 `userId equals <raw Discord ID>` 直接 targeting；
- 本次不添加任何 Discord ID，也不部署 Worker；创建后只读回查 app、flag、默认值与 binding
  app ID，输出不得包含未来 target ID。

Vercel Preview 与 Production 继续使用各自 deployment 注入的 `FLAGS`。两环境均须存在同
key、默认拒绝的 boolean flag；仓库不创建 Vercel 控制面资源。已有 Cloudflare KV namespace
不再绑定，但本次不删除远端 namespace。

## [S5] Documentation and verification

当前 Workshop access、Cloudflare runtime、迁移规范与项目结构文档同步为 Flagship +
Preview/Production gate，历史 ADR 保留原决策并明确已被本 feature 修订。环境示例删除 access
KV 说明，补充 Flagship binding 由 Wrangler 配置而非 secret/env var 提供。

回归验证覆盖：

- Development/local bypass 与 Preview/Production 的 session/allow/deny/unavailable 状态；
- Cloudflare adapter 使用固定 key、`userId` raw Discord ID、false fallback，并把 details
  error 映射为 unavailable；
- Vercel adapter 继续使用 `user.id`、sanitized request 与原 key；
- Proxy 页面/API status、headers、route classification 与 provider isolation；
- Wrangler config/type generation、Workshop unit tests、typecheck、lint、Cloudflare build、
  Vercel build、module boundaries 与 artifact provider markers。

## [S6] Out of Scope

- 不迁移、双写、读取或删除现有 KV 数据/namespace；
- 不添加、打印或提交任何真实 Discord ID；
- 不改变 Discord OAuth、session cookie、profile/RBAC、Registry、Blob/R2、数据库或 API
  contract；
- 不部署 Preview/Production Worker，不切流量，不修改 Vercel 控制面 flag；
- 不抽象跨 app 的通用 entitlement framework，也不引入 OpenFeature SDK；Worker 内直接使用
  原生 Flagship binding。

## Tasks

- [x] T1: 将 access policy 扩展到 Preview 并收敛 provider-neutral port — acceptance: Preview/Production 均执行 session + flag，Development/local 无 I/O 放行，所有错误失败关闭 (covers: S2, S3)
- [x] T2: 用 Cloudflare Flagship adapter/binding 替换 KV allowlist — acceptance: Cloudflare 以 `userId` 直接评估兼容 key，generated env 为必需 `Flagship` 且无 access KV binding/schema/hash (covers: S3, S4; depends: T1)
- [x] T3: 保持并验证 Vercel Flags adapter 的直接 Discord ID targeting — acceptance: Vercel Preview/Production 使用同一兼容 key 与 `user.id`，缺失 `FLAGS` 失败关闭 (covers: S2, S3; depends: T1)
- [x] T4: 创建共享 Cloudflare Flagship app/flag 并只读回查 — acceptance: 单一 app 中 flag 已启用、默认 false、无本次新增 target，真实 app ID 进入三处 Wrangler binding 且未部署 Worker (covers: S4; depends: T2)
- [x] T5: 更新架构文档与最窄回归覆盖 — acceptance: 当前事实源不再描述 KV/Preview bypass，policy、adapter、proxy、config 与 provider isolation 有对应证据 (covers: S5; depends: T1, T2, T3)
- [x] T6: 完成相关验证与独立审查 — acceptance: S5 的本地 gates 有新鲜结果，review 对 spec compliance、correctness、codebase consistency 分别给出结论且无 critical finding (covers: S5; depends: T4, T5)
