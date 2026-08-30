# ADR：停用 GitHub 自动 Quality，改用本地 push 门禁

> 发布状态修订（2026-08-30）：Workshop 已发布。本文引用的 pre-launch 数据库决策仅为历史门禁背景，不再授权重基线；后续演进以 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md) 为准。

> 状态：Superseded（2026-07-28 按用户决定停用自动 GitHub CI）
>
> 原始日期：2026-07-27
>
> 替代日期：2026-07-28

## 背景

仓库曾为 PR、`dev` 和 `main` 建立零业务密钥的 GitHub Quality workflow。
连续远端执行暴露了 Catalog timeout、Workshop lint/typecheck heap OOM，以及
共享 runner 在限流后仍需长时间停留于 source check。精确 run、失败形状和
取消记录统一保留在 living spec 的 `E-CI-001`，本 ADR 不建立第二份证据账本。

用户决定暂时关闭 GitHub CI，后续如需恢复再单独设计。该决定不改变三 zone 的
Vercel Git 部署门禁，也不授权 Vercel 部署、数据库迁移、Provider 写入或 release。
2026-07-28 用户随后通过独立、明确的授权允许 Workshop rollout 与两个精确
数据库 rebuild；该授权和已经完成的 Preview → Production 结果由
[`workshop-prelaunch-database-rebaseline.md`](./2026-07-27-workshop-prelaunch-database-rebaseline.md)
与 living spec 登记，不来自本 ADR，也不恢复 GitHub CI。

## 决定

1. 删除 `.github/workflows/quality.yml`，PR、`dev`、`main` 和其它 push 均不再
   自动创建 GitHub Quality run。
2. 删除仅为共享 runner 存在的 `check:ci`、`build:ci`、Workshop heap wrapper、
   Catalog 单 worker/file 串行设置和四个 300 秒 timeout。
3. 保留正常本地 `pnpm check`、`pnpm build` 以及数据库、WASM、Playwright、
   Next 构建结构不变量、HTTP semantics 和 production browser owning commands。
4. 根 `pnpm verify:local` 顺序组合完整发布前本地门禁，Husky `pre-push`
   强制执行该脚本；只有本地门禁通过后才允许 push。
5. `verify:local` 不安装依赖，不读取远端 Provider 环境，不执行 migration、
   deploy、release 或其它外部写入。
6. Wiki、Workshop、Scripts 的 `deploymentEnabled` 继续保持 `"**": false`、
   当前整改分支 `false`、`dev: true`、`main: false`。当前工作只 push 整改分支，
   因此不会触发 Vercel Git deployment。
7. 原先“GitHub Quality 全绿后才可重建远端数据库”的门禁不由本 ADR自动改写；
   用户后来明确以本地全门禁替代该外部前置并授权执行，Preview/Production
   rebuild 已按独立 rebaseline ADR 完成；本 ADR 仍只拥有 CI 停用决策。

## 本地门禁

`pnpm verify:local` 覆盖：

- `pnpm check`；
- Workshop `db:check`、rebaseline 与 current lineage；
- Resolver WASM reproducibility/drift；
- Navigation Playwright；
- 全仓 `pnpm build`（cloudflare）与 `pnpm build:vercel`；
- Workshop Next 构建结构不变量（路由专属重依赖与 Sharp/Workflow owner
  断言，以 `--assume-fresh` 读取钩子刚完成的 Vercel 产物）、真实 HTTP semantics；
- desktop、320px、360px、no-JS、forced-colors/reduced-motion production flows。

## 后果

- push 不再依赖昂贵且缓慢的共享 runner，失败会在本机、外部写入前被拦截。
- GitHub 暂无 required Quality check；本地 hook 和可复现命令是当前验证事实源。
- 恢复 CI 时必须重新评估 runner 规格、并发、缓存、timeout、成本和 required
  check，不得直接恢复已回退的临时预算。
