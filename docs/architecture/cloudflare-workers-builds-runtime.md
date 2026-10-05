# Cloudflare Workers Builds / GitHub 目标架构

> 状态：Frozen / Accepted（Preview projects 已连接，见 §11；Production projects 与 `main-cf` 触发尚未配置）
>
> 创建日期：2026-08-01
>
> 最近更新：2026-08-27
>
> 冻结日期：2026-08-01。后续只允许补充实施事实和无语义勘误；拓扑、trigger、权限或发布
> 语义变更必须先有新 ADR。
>
> ADR：
> [`../decisions/2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)
> 与
> [`../decisions/2026-08-27-workshop-registry-metadata-queue.md`](../decisions/2026-08-27-workshop-registry-metadata-queue.md)
>
> 交付规格：
> [`cloudflare-git-deployment-spec.md`](./cloudflare-git-deployment-spec.md)

本文是 Cloudflare Workers Builds、GitHub triggers、环境级 Worker projects、build identity
与 deploy 权限的单一架构事实源。Wiki/Workshop runtime bindings 仍分别由
[`wiki-cloudflare-runtime.md`](./wiki-cloudflare-runtime.md) 与
[`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md) 维护。

## 1. 控制面拓扑

```text
GitHub: 1zumIQ/abyss-of-the-dao
├── dev-cf
│   ├── daoyuan-wiki-preview       → active Wiki Preview
│   └── daoyuan-workshop-preview   → active Workshop Preview
├── main-cf
│   ├── daoyuan-wiki               → active Wiki Production
│   ├── daoyuan-workshop           → active Workshop Production
│   └── daoyuan-check-ip           → active Check IP Production
└── other branches / pull requests
    ├── daoyuan-wiki-preview       → isolated preview version + URL
    └── daoyuan-workshop-preview   → isolated preview version + URL
```

五个 Worker projects 分别连接同一 GitHub repository（Check IP 由
[`2026-08-04-check-ip-vinext-cloudflare.md`](../decisions/2026-08-04-check-ip-vinext-cloudflare.md)
加入，只有 Production project，不设 Preview Worker）。这里的“Preview/Production”是
resource、secret、route 与 deployment-history 边界；不能只靠一个 build variable 在同一
Worker project 内切换。

## 2. Git trigger matrix

| Worker project | Delivery unit | Production branch | Production deploy | Non-production builds |
| :--- | :--- | :--- | :--- | :--- |
| `daoyuan-wiki-preview` | Wiki | `dev-cf` | 更新活动 Preview | 启用；只上传 Preview version |
| `daoyuan-workshop-preview` | Workshop | `dev-cf` | 更新活动 Preview | 启用；只上传 Preview version |
| `daoyuan-wiki` | Wiki | `main-cf` | 更新活动 Production | 禁用 |
| `daoyuan-workshop` | Workshop | `main-cf` | 更新活动 Production | 禁用 |
| `daoyuan-check-ip` | Check IP | `main-cf` | 更新活动 Production | 禁用 |

Preview projects 的 non-production trigger 必须排除 `dev-cf` 与 `main-cf`：`dev-cf` 由
Preview project 的 Production trigger 拥有，`main-cf` 只触发 Production projects，避免
同一 Production revision 冗余产生两个 Preview builds。

Cloudflare 为 Git-connected Worker 自动提供 GitHub check runs；PR comment 与 Preview URL
只在实际执行 `wrangler versions upload` 的 build 上成立。watch paths 跳过某个 Worker 时，
该 Worker 不产生虚假的成功 check。

## 3. Delivery-unit build boundary

每个 Worker 的 Workers Builds root、build command 和 deploy command 必须满足：

- 从 monorepo 单一根 lockfile 安装 pinned pnpm 依赖；
- 只选择目标 delivery unit（Wiki、Workshop 或 Check IP）及其完整 Turbo dependency closure；
- 部署前依次通过目标 closure 的 typecheck、lint、Cloudflare build 与 artifact validation；
  任一步失败都不调用 deploy command；
- 明确设置 `DAOYUAN_*_PLATFORM_PROVIDER=cloudflare`（Check IP 无 platform provider，
  不适用本项）和目标 environment；
- build 阶段不上传 version、不读取 deploy token、不修改 Provider；
- deploy 阶段只发布当前 build 生成且通过 target manifest 校验的 artifact；
- Wiki/Workshop 不能复用彼此的 dist、generated Wrangler config 或 deployment manifest；
- 普通 build 不运行 migrations、registry/data publication、WAF/DNS sync 或 CDN release；Workshop
  active deploy 成功后的 Registry metadata Queue wake-up 是 deployment completion hook，不在 build
  阶段运行，也不直接发布 Registry。

Wiki projects 的 root directory 是 `apps/wiki`，Workshop projects 的 root directory 是
`apps/workshop`，Check IP projects 的 root directory 是 `apps/check-ip`。Workers Builds
当前不读取 Wrangler `Custom Builds` 配置，因此最终命令
进入 Worker Build settings/API trigger，并调用各 workspace 稳定、可本地验证的目标级入口。
精确 script 名称属于实施细节，不得改变本节 build/deploy 边界。

test 和完整 `pnpm verify:local` 不在 Workers Builds 中执行。数据库、浏览器、Resolver/WASM、
Production browser、Rust/Cargo 与全仓检查继续归本地 Husky pre-push；Workers Builds check
只证明精确 delivery unit 的目标级 source gate、artifact 与 deploy 结果。

## 4. Environment 与 runtime configuration plane

### 4.1 Build authentication

- Cloudflare GitHub App：只读取目标 Git repository revision 和回写 check/comment。
- Build token：Workers Builds 用于上传/部署该精确 Worker，并在 Workshop active deploy 前后调用
  Queue List/Push 完成精确 Queue preflight 与 drift wake-up；token 不进入 Worker runtime。Cloudflare
  默认 Workers Builds token 的 Workers Scripts 权限覆盖这两个 Queue API，不增加项目 secret 或
  Queue ID build variable。
- Builds API user token：仅供手动触发与读取 build 状态，和 Build token 分离。

### 4.2 Build variables

Build variables 只用于选择 provider/target、构建公开配置和定位 artifact。Preview 与
Production triggers 分别配置，不从另一个环境继承或回退。Cloudflare 是这些云端值的唯一
authority；GitHub Secrets 和本地 dotenv 不参与 Workers Builds。

### 4.3 Runtime variables 与 bindings

Runtime configuration 必须作为目标 Worker version 的 Dashboard 可见 Text/JSON `vars`
进入部署，不使用 Worker Secret，也不能与 build variables 混为一谈。Wiki/Workshop
现有 Zod allowlist、target manifest、Worker name 和 environment identity 校验继续失败
关闭；本地 `.env.cloudflare.*` 不能成为云端隐式事实源。

仓库只保存 key name、类型、环境归属和静态配置 schema，不保存 value。GitHub App
只提供 source revision 与 check/comment 回写，不持有 Cloudflare token 或业务 runtime value。

Production Worker projects 不创建 preview trigger，从结构上阻止普通分支 build 进入
Production runtime/binding plane。Preview projects 的 PR versions 可以使用 Preview runtime
bindings，但不得拥有跨环境 credential 或 route。

## 5. 手动云端构建

正式手动入口基于 Workers Builds API。调用者显式选择 `wiki`、`workshop` 或 `check-ip` 与
Preview/Production trigger；Preview 可以提交 branch/commit，Production 不接收 branch 参数，默认解析
`main-cf` HEAD，可选提交精确 commit SHA。Production SHA 必须经远端 ref 验证可从
`main-cf` 到达。每次调用只触发一个 Worker，不提供 `--all`；返回的 build UUID 是后续
状态、日志和审计主键。

```text
operator intent
      │
      ├── exact target: wiki, workshop or check-ip + environment
      ├── Preview: branch + optional exact commit SHA
      ├── Production: main-cf HEAD or optional exact commit SHA
      ▼
Workers Builds API trigger
      │
      ├── build command
      └── trigger-owned deploy command
              │
              ├── Preview trigger    → version upload only
              └── Production trigger → active deployment
```

Dashboard retry 只能重跑既有 build。V1 不创建 Deploy Hook；手动能力不增加固定分支的
bearer URL、轮换或调用入口。

手动 API token 只从显式 process environment 的
`DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN` 读取，不由仓库命令持久化或自动加载 dotenv。

手动 Production 在发出 API 请求前必须读取当前活动 deployment，并显示：

- 精确目标 `wiki`、`workshop` 或 `check-ip`；
- Production environment；
- 将构建的完整 commit SHA；
- SHA 来自 `main-cf` HEAD 还是显式 `--commit`；
- 当前活动 version ID。

交互模式默认要求确认；非交互模式必须显式提供 `--yes`，否则失败关闭。确认内容不能显示
token、secret 或 binding value。

## 6. Version、deployment 与 rollback

- 每次成功 build 生成可关联 Git branch/commit 的 Worker version。
- Preview trigger 只上传 version，不改变活动 deployment。
- `dev-cf` / `main-cf` 的 Production trigger 在 build 与 deploy command 成功后更新对应活动
  Preview/Production deployment。
- Workshop 的 active deploy command 在调用 `wrangler deploy` 前解析目标环境唯一的 Registry
  metadata Queue ID，在 deploy 成功后向该 Queue 发送 `card_manifest_reconciliation`；Queue discovery
  或 push 失败使整个 deploy command 失败，避免把缺少 CardManifest 漂移交接的 deployment 报告为
  完整成功。重复消息由 Registry drift identity 幂等收敛。
- Workshop `cloudflare-builds:upload` 只执行 `wrangler versions upload`，不改变活动 deployment，
  因而不运行上述 hook；prepare/build 也不运行。
- Wiki 与 Workshop 不做跨 Worker transaction；一方失败不回滚另一方。
- Worker rollback 只恢复 versioned code/assets/config，不回滚 Neon、Upstash、R2 objects、
  KV content、WAF、DNS、routes/triggers 或其它非 versioned state。
- 以历史 commit SHA 触发 Workers Build 是重新构建并部署一个新 version；它可能使用当前
  trigger variables，不是历史 artifact 的 byte-identical rollback。精确恢复已发布 artifact
  使用 Cloudflare version rollback。
- V1 不增加部署后 smoke、通知或自动 rollback 编排。现有 health/readiness endpoints 继续供
  runtime monitoring 使用，但不成为 Workers Builds deploy command 的新依赖。需要恢复时
  直接使用 Cloudflare 原生 version rollback。

## 7. Repository source of truth

仓库保存并验证：

- 每个 delivery unit 的稳定 cloud build/deploy script；Workshop active deploy script 同时拥有唯一的
  Registry Queue preflight/post-deploy hook；
- Wrangler names、environments、bindings 和 artifact schema；
- branch/Worker/watch-path/command 的静态期望配置；
- 对 manifest 与实际生成 artifact 的本地验证。

Cloudflare Dashboard/API 保存 provider-owned repo connection、trigger UUID、Build token、
runtime Text/JSON variable value 和 build history。V1 不新增远端配置 drift 系统，也不把
provider-managed runtime value 拉回 Git。

### 7.1 V1 static expected configuration

| Delivery unit | Root directory | Build command | Production deploy command | Non-production deploy command |
| :--- | :--- | :--- | :--- | :--- |
| Wiki | `apps/wiki` | `pnpm cloudflare-builds:prepare` | `pnpm cloudflare-builds:deploy` | `pnpm cloudflare-builds:upload` |
| Workshop | `apps/workshop` | `pnpm cloudflare-builds:prepare` | `pnpm cloudflare-builds:deploy` | `pnpm cloudflare-builds:upload` |
| Check IP | `apps/check-ip` | `pnpm cloudflare-builds:prepare` | `pnpm cloudflare-builds:deploy` | 无（不设 Preview Worker） |

Wiki 与 Workshop 两个 Preview project 的 production branch 都是 `dev-cf`；non-production
branch builds 启用并排除 `dev-cf`、`main-cf`。三个 Production project 的 production
branch 都是 `main-cf`，non-production branch builds 禁用。Build watch paths 按
delivery unit 配置：

- Wiki：`apps/wiki/*`、`packages/*`、`package.json`、`pnpm-lock.yaml`、
  `pnpm-workspace.yaml`、`turbo.json`、`.node-version`；
- Workshop：`apps/workshop/*`、`packages/*`、`package.json`、`pnpm-lock.yaml`、
  `pnpm-workspace.yaml`、`turbo.json`、`.node-version`；
- Check IP：`apps/check-ip/*`、`packages/*`、`package.json`、`pnpm-lock.yaml`、
  `pnpm-workspace.yaml`、`turbo.json`、`.node-version`。

共同 build variables 为 `NODE_VERSION`、`PNPM_VERSION` 和显式目标
`DAOYUAN_ENVIRONMENT`。项目 Node 版本现由根 `package.json` 的
`devEngines.runtime` 与 `pnpm-lock.yaml` 管理；`.node-version` 已移除，以上历史
watch path 可保留为空匹配，`package.json` 与 lockfile 已覆盖运行时变更。
Dashboard-owned 引导版本不因本地开发配置变更而自动更新。Check IP 只需要共同变量：
无 platform provider、无公开 origin、
无 runtime vars 或 bindings。Wiki 另有 `DAOYUAN_WIKI_PLATFORM_PROVIDER`、
`DAOYUAN_ASSET_ORIGIN`、`DAOYUAN_ENABLE_AGENT_FRIENDLY`、`NEXT_PUBLIC_SITE_URL`、
`NEXT_PUBLIC_CANONICAL_ORIGIN`、`CLOUDFLARE_WEB_ANALYTICS_TOKEN`；禁用的 legacy/applause
origin list 缺省为空，不需要在 trigger 中保存空值。Workshop 另有
`NODE_OPTIONS=--max-old-space-size=4096`，为其 type-aware ESLint 在 Workers Builds 的
8 GiB build memory 内提供确定的 Node heap 上限，以及
`DAOYUAN_WORKSHOP_PLATFORM_PROVIDER`、`DAOYUAN_WORKSHOP_ZONE_ENABLED`、
`DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY`、
`DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN`、`PUBLIC_SITE_ORIGIN`。

Runtime variable key inventory 继续由各 delivery unit 的 deployment schema 和对应 runtime
文档维护。Workers Builds 入口不从 Git 接收 runtime value；Wrangler 以 `keep_vars` 保留
Dashboard 管理的 runtime Text/JSON vars 与 bindings。运行时 credential、HMAC、keyring
同样使用 Dashboard 可见的 plaintext vars，不使用 Worker Secret。

## 8. Branch lifecycle

- `dev-cf` 保留并作为 Cloudflare Preview 长期分支。
- 新建 `main-cf`，初始内容来自当前 Cloudflare monorepo 基线。
- 旧 `cf-main` 不参与任何 Workers Builds trigger；实施时删除本地与远端引用。
- 删除旧分支、创建/推送 `main-cf`、安装 GitHub App、连接 Workers 和首次 build/deploy 都是
  独立外部写入，必须在执行前解析精确目标并记录结果。

## 9. 与 GitHub Quality 的关系

Workers Builds checks 证明精确 Worker 的 cloud build/deploy 结果，不替代完整源码 Quality。
GitHub Actions Quality 继续按既有决策停用；本地 `pnpm verify:local` 与 Husky pre-push 仍是
当前完整门禁。未来恢复 remote Quality 必须单独决定 runner 资源、密钥、超时、required
checks 与失败归属。

## 10. Provider references

- [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)
- [GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)
- [Build branches](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)
- [Advanced monorepo and Wrangler environment setups](https://developers.cloudflare.com/workers/ci-cd/builds/advanced-setups/)
- [Workers Builds API](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/)

## 11. Preview implementation evidence

2026-08-02 已将现有 `daoyuan-wiki-preview` 与 `daoyuan-workshop-preview` 连接到
`1zumIQ/abyss-of-the-dao`：

- 两个 Preview project 的 production branch 均为 `dev-cf`，non-production branch builds
  已启用；
- root、build/deploy/version command 与本文件 7.1 节一致；
- Wiki 与 Workshop 分别保存 7.1 节列出的 build variable key 和 delivery-unit watch paths；
- 现有 runtime vars、secrets、bindings 与 Preview domains 未迁移，deploy command 继续通过
  `keep_vars` 保留其 Provider ownership；
- Production Workers、`main-cf`、Vercel deployments、Neon migrations 与 R2 业务对象均未改动。

Cloudflare Dashboard 的 Branch control 仍只展示 production branch 与“所有
non-production branches”开关；2026-07-03 更新的 Workers Builds API 已正式提供
`branch_includes` / `branch_excludes`。因此 Preview projects 保留原生 non-production
builds，并通过其 preview trigger 的 `branch_excludes` 精确排除 `dev-cf` 与 `main-cf`；
Dashboard 不展示该字段，实施与回读使用 user-scoped Builds API token，不能用 Deploy Hook、
GitHub Actions 或应用内分支判断伪装实现。
