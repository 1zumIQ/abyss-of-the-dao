# Cloudflare Git 云端构建与部署规格

> 状态：Frozen / Accepted（待实施）
>
> 创建日期：2026-08-01
>
> 最近更新：2026-08-01

> Workshop active deployment 的 CardManifest drift handoff 已于 2026-08-27 由
> [`../decisions/2026-08-27-workshop-registry-metadata-queue.md`](../decisions/2026-08-27-workshop-registry-metadata-queue.md)
> 修订；本规格中“不增加部署后 smoke/通知/自动回滚”仍有效，但不再排除这个单一 Queue completion hook。
>
> 冻结日期：2026-08-01。后续只允许补充验收证据和无语义勘误；改变本规格必须先有新 ADR。
>
> 决策依据：
> [`../decisions/2026-08-01-cloudflare-workers-builds-github.md`](../decisions/2026-08-01-cloudflare-workers-builds-github.md)
>
> 目标架构：
> [`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)

本文定义 Cloudflare 线路从 GitHub source revision 到 Workers Builds、Worker version 与
活动 deployment 的用户行为和验收契约。具体 Dashboard/API 字段、命令、secret ownership
与 watch paths 只在目标架构文档维护。

## 1. 已确认目标

1. 连接现有 GitHub 仓库 `1zumIQ/abyss-of-the-dao`，不创建镜像仓库。
2. Wiki 与 Workshop 均由 Cloudflare Workers Builds 云端构建和部署，仍是两个独立
   delivery units。
3. `dev-cf` 是活动 Preview 分支；成功 push 自动更新两个 Preview deployments。
4. `main-cf` 是活动 Production 分支；成功 push 自动更新两个 Production deployments。
5. 任意其它 branch/PR push 自动生成隔离 Preview versions 和 Preview URLs，不切换活动
   Preview 或 Production。
6. Preview non-production triggers 排除 `main-cf`；Production push 不重复生成 Preview
   Worker versions。
7. 开发者可以通过 Workers Builds API 手动触发精确云端构建。手动 Production 默认构建
   `main-cf` 最新提交，不暴露 branch 参数；可选 commit SHA 用于选择精确源码 revision。
   该 SHA 必须可从远端 `main-cf` 到达。调用者必须显式选择 `wiki` 或 `workshop`，每次只
   触发一个 Production Worker，不提供 `--all`。Dashboard retry 只重跑既有 build；V1
   不创建 Deploy Hook。
8. 手动 Production 在发出 Builds API 请求前显示目标 Worker、精确 SHA、HEAD/`--commit`
   来源和当前活动 version，并要求二次确认；只有显式 `--yes` 才可跳过。
9. 普通 branch/PR build 只能使用 Preview 环境能力，不能读取或部署 Production secrets、
   bindings、routes、Cron 或数据资源。
10. 删除过时的 `cf-main`，新建 `main-cf`。首次远端变更前必须确认目标 branch 和 Worker
   projects，不能复用旧分支内容或旧 Worker identity。
11. 本次不恢复 GitHub Actions Quality，不改变 Vercel deployments，也不运行 Neon migration、
   写 R2 业务对象、同步 WAF/DNS 或发布 Scripts CDN。
12. 每个 Workers Build 在部署前运行目标 delivery unit 及其依赖闭包的 typecheck、lint、
    Cloudflare build 与 artifact validation；test 与需要 Rust/Cargo、数据库或浏览器的质量门
    归本地 pre-push，不在托管 build 环境重复执行。
13. V1 不增加部署后 smoke 编排、自动 rollback、通知系统、跨 Worker 原子层或远端配置
    drift 系统；现有 health/readiness endpoints 不改变，也不成为 Workers Builds 新依赖。
14. Workshop 的 active `cloudflare-builds:deploy` 在部署前只读解析目标 Registry metadata Queue，
    `wrangler deploy` 成功后向同一 Queue 发送 `card_manifest_reconciliation`。Queue 失败使 deploy command
    失败；`cloudflare-builds:upload`、prepare/build 与 Wiki/Check IP 不触发该 hook。

## 2. 用户工作流

| 用户操作 | Wiki 结果 | Workshop 结果 | 活动环境变化 |
| :--- | :--- | :--- | :--- |
| push `dev-cf` | Preview cloud build + deploy | Preview cloud build + deploy | 两个 Preview 独立更新 |
| push `main-cf` | Production cloud build + deploy | Production cloud build + deploy | 两个 Production 独立更新 |
| push 其它分支 | Preview version + URL | Preview version + URL | 无 |
| 创建或更新 PR | GitHub checks；可用时发布 Preview URL/comment | GitHub checks；可用时发布 Preview URL/comment | 无 |
| Dashboard retry | 重跑所选历史 build | 重跑所选历史 build | 由该 build 的 trigger 决定 |
| Builds API 手动 Preview | 构建指定 branch/commit | 构建指定 branch/commit | 不更新活动环境 |
| Builds API 手动 Production：`wiki` | 默认 `main-cf` HEAD；可选精确 commit | 不触发 | 只更新 Wiki Production |
| Builds API 手动 Production：`workshop` | 不触发 | 默认 `main-cf` HEAD；可选精确 commit | 只更新 Workshop Production |

Wiki 与 Workshop 不是原子 deployment。一个成功、另一个失败时，成功者可以独立更新；
跨 Worker 原子发布、全局 transaction 或自动回滚不是本规格目标。版本兼容仍由现有公开
HTTP/schema/runtime 契约保证。

## 3. 安全与隔离契约

- Production Worker projects 只配置 Production build variables、runtime Text/JSON variables 和
  bindings，只监听 `main-cf` 的 Production trigger。
- Preview Worker projects 只配置 Preview build variables、runtime Text/JSON variables 和 bindings；
  `dev-cf` 使用其 Production trigger 更新活动 Preview，其它分支使用其 preview trigger
  上传隔离 version。
- Preview/Production 不共享 Workshop R2 buckets、KV namespaces、Workflow names、Neon URL、
  Upstash credential、Cron identity 或 Custom Domain route。
- GitHub App 只授权目标仓库。Build token 只允许目标 Worker build/deploy；手动 Builds API
  使用独立 user-scoped token，不进入 build variables 或 Worker runtime。
- Cloudflare 是云端 build variables、build secrets、runtime Text/JSON variables 和 bindings 的唯一
  authority；GitHub 不保存这些值，也不通过 workflow 转发。
- runtime 值不写入 Git、build artifact、Turbo cache、日志、PR comment 或 Preview URL；
  它们作为 Dashboard 可见的 Wrangler plaintext Text/JSON `vars` 管理，不使用 Worker Secret。
- build command 可以编译；deploy command 可以上传/切换目标 Worker，但不得运行 database
  migration、业务数据 publication、R2 cleanup、WAF/DNS mutation 或 Scripts CDN release。

## 4. 行为保持

接入 Git deployment 不改变：

- Wiki、Workshop 的 URL、Custom Domain、route ownership 和 path priority；
- Auth/session、Redis、Neon、R2、Workflow、KV、Images 与 cache contract；
- Worker names、environment identity、bindings shape 与 Preview/Production 数据隔离；
- Wiki 和 Workshop 的独立回滚历史；
- 本地 `pnpm build:cloudflare`、`pnpm check`、`pnpm verify:local` 的无远端写入语义；
- 所有现有 Vercel deployments 和 Scripts CDN release 边界。

允许变化：

- Cloudflare deploy command、build metadata、version ID 与 Preview URL；
- 本地手动发布脚本在 Workers Builds 成为事实源后的职责和命名；
- branch/watch-path/build-cache 配置；
- 旧 `cf-main` 被 `main-cf` 取代。

## 5. 验收标准

### 5.1 Repository 与 branch

- 四个目标 Worker projects 都连接同一精确 GitHub repository。
- `dev-cf`、`main-cf` 与其它 branch 的 trigger 归属符合本规格。
- `main-cf` 只触发两个 Production projects，不触发 Preview projects。
- 旧 `cf-main` 本地和远端引用已删除，`main-cf` 基线可追溯到当前 Cloudflare monorepo。
- 任意失败 build 不改变对应活动 deployment。

### 5.2 Preview

- 一次非保留分支 push 为 Wiki 与 Workshop 分别产生成功 check 与 Preview URL。
- Preview version 读取 Preview environment identity，只连接 Preview resources。
- PR 更新产生新 revision；旧 Preview URL/version 不被误 promotion 为活动环境。
- `dev-cf` 成功 push 更新 Preview domains，失败时保留上一个可用 deployment。

### 5.3 Production

- `main-cf` 成功 push 分别创建 Wiki 与 Workshop Production build/version/deployment。
- Production build 使用 Production resource graph，不从 Preview variables 或 artifacts 回退。
- Build/deploy metadata 可以关联 Git branch、commit SHA、Worker version 与 deployment。
- 单 Worker rollback 不要求重建另一 Worker，也不回滚外部数据或非 versioned resource state。
- 回滚直接使用 Cloudflare 现有 version rollback；仓库不再包一层自动恢复状态机。

### 5.4 手动触发

- 已认证的手动 Production 调用不接收 branch；省略 commit 时构建 `main-cf` HEAD，提供
  commit 时固定该源码 revision。入口必须根据远端 GitHub ref 验证该 SHA 可从
  `main-cf` 到达，并返回可查询状态和日志的 build identity。
- 仅“SHA 存在于仓库”不足以通过 Production 校验；其它 branch/PR 的提交必须先 merge 或
  cherry-pick 到 `main-cf`。
- 手动 Production 必须显式选择 `wiki` 或 `workshop`；一次请求只对应一个 trigger/build
  UUID，不支持 `--all` 或跨 Worker 成功假象。
- 发出手动 Production 请求前必须读取并展示当前活动 version、目标 SHA 与 SHA 来源；默认
  要求确认。非交互调用缺少显式 `--yes` 时失败关闭。
- V1 不创建 Deploy Hook，不维护相关 bearer URL、轮换或调用入口。
- 旧 commit 重建产生新 artifact/version；恢复完全相同的已发布 artifact 使用 Worker
  version rollback，不能把两种操作显示为同一种“回退”。

### 5.5 回归门禁

- 目标级 build commands 在干净 checkout 中使用根 `pnpm-lock.yaml` 成功构建所需 workspace
  dependency graph。
- Wiki/Workshop 各自的 typecheck、lint、Cloudflare build 与 artifact validation
  任一步失败时，不执行该 Worker 的 deploy command。
- Workers Builds 不读取或依赖开发机 `.env.cloudflare.*`、`.env.local` 或 `.vercel` 状态；
  这些本地文件只可服务本地诊断/应急命令。
- Git-triggered deploy 不执行 Neon migration、registry publication、WAF/DNS sync 或 CDN
  release。
- 本地 `pnpm build:cloudflare` 和完整项目门禁继续通过。

## 6. 冻结后的实施参数

以下项目由实施按仓库与 Provider 约束选择最简单的兼容实现，不构成开放设计决策，也不得
改变前五节的行为：

1. Workers Builds root directory 与目标级 install/build/deploy command 的精确名称。
2. Wiki/Workshop build watch paths 与共享 workspace 触发规则。
3. Preview/Production build/runtime key inventory 与 Cloudflare 配置映射。
4. 手动 Builds API 命令名称和本地 token 输入。
5. Build image 支持的 Node/pnpm 版本与依赖缓存。
6. 旧本地 Wrangler commands 与新云端入口的最小兼容调整。
