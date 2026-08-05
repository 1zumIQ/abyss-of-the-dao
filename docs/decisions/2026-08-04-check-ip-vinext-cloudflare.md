# ADR：Check IP 迁移 vinext 并接入 Cloudflare Workers Builds

> 状态：Implemented
>
> 日期：2026-08-04
>
> 稳定规范：[`../architecture/project-structure.md`](../architecture/project-structure.md)、
> [`../architecture/cloudflare-workers-builds-runtime.md`](../architecture/cloudflare-workers-builds-runtime.md)
>
> 前置决策：[`2026-07-31-independent-check-ip-app.md`](./2026-07-31-independent-check-ip-app.md)、
> [`2026-08-01-cloudflare-workers-builds-github.md`](./2026-08-01-cloudflare-workers-builds-github.md)

## Context

`apps/check-ip` 自 2026-07-31 起是纯 Next.js + Vercel 交付单元，Production domain
`check-ip.mayuworld.com` 由 Vercel 托管。Wiki 与 Workshop 已完成 vinext +
Cloudflare Workers 迁移，并通过 Workers Builds GitHub integration 建立
`dev-cf`→Preview、`main-cf`→Production 的远程构建部署链路。Check IP 需要接入同一
链路，使四个交付单元的生产发布控制面一致，并把生产域名从 Vercel 切换到
Cloudflare Workers。

## Decision

1. `apps/check-ip` 新增 Cloudflare 线，与 Wiki/Workshop 同构：vinext +
   `@cloudflare/vite-plugin` 构建，Worker 入口 `src/app/cloudflare-worker.ts`，
   `wrangler.jsonc` 声明 `daoyuan-check-ip`（Production custom domain
   `check-ip.mayuworld.com`），远程构建入口为
   `cloudflare-builds:{prepare,deploy}`。
2. 保留 Vercel 双线：`vercel.json`、`next build`、`dev:vercel` 与 Vercel Project
   `check-ip` 继续存在；生产域名切换到 Cloudflare 后，Vercel 项目移除该域名并闲置，
   不再持有任何生产流量。
3. Workers Builds GitHub 集成从四个 Git-connected Worker projects 扩展为五个：
   新增 `daoyuan-check-ip`（production branch `main-cf`）。Check IP 是轻量诊断服务，
   不设 Cloudflare Preview Worker、不启用 non-production branch builds；分支模型、
   trigger 边界、build/deploy command 边界沿用 2026-08-01 ADR 与其交付规格。
4. DNS 切换由 Wrangler custom domain 完成：部署 `daoyuan-check-ip` 时 Cloudflare
   自动接管 `check-ip.mayuworld.com` 的 DNS 记录，替换原 Vercel CNAME；切换验证
   完成后从 Vercel 项目移除该域名。首次部署与 DNS 变更是独立、可审计的外部写入。
5. 业务代码不变：Cloudflare 链路继续使用 `CF-Connecting-IP` / `CF-Connecting-IPv6` /
   `CF-IPCountry` 诊断 headers，Vercel 链路继续使用 `@vercel/functions`；IP 展示仍
   只是自助诊断，不构成安全边界。Check IP 无 runtime secrets、无 bindings，
   build variables 只需要共同的 `NODE_VERSION`、`PNPM_VERSION` 与
   `DAOYUAN_ENVIRONMENT`。

## Consequences

- 四个交付单元的 Cloudflare 生产发布统一走 Workers Builds GitHub 集成；Check IP
  获得与 Wiki/Workshop 相同的 commit→build→deployment 追踪链路。
- `check-ip.mayuworld.com` 的请求全程不离开 Cloudflare，badge 直接读取 CF visitor
  headers，不再存在 Vercel 回源路径。
- Vercel Project `check-ip` 闲置但保留；若未来彻底下线 Vercel 线，须另立决策删除
  `vercel.json`、`dev:vercel` 与 `@vercel/functions` fallback。
- Workers Builds 增至五个 Git-connected projects；同一 `main-cf` commit 最多触发三次
  独立 build（Wiki、Workshop、Check IP），watch paths 仍按 delivery unit 隔离。
  Check IP 的候选验证继续由本地 `deploy:check-ip:check`（dry-run）承担。
