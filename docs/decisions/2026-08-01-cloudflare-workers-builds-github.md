# ADR：Cloudflare 线路采用 Workers Builds 与 GitHub 集成

> 状态：Accepted / Frozen（Preview 已连接，Production 未配置；实施证据持续补充）
>
> 日期：2026-08-01
>
> 实施证据（2026-08-14）：Wiki/Workshop Preview Workers Builds projects 已连接 `dev-cf`；
> Production Workers Builds projects 与 `main-cf` triggers 尚未配置。当前事实以
> [`../architecture/project-structure.md`](../architecture/project-structure.md) 为准。
>
> 冻结日期：2026-08-01。后续只允许补充实施证据和无语义勘误；任何发布行为、权限边界或
> 分支模型变更必须新建 ADR。
>
> 交付规格：
> [`../architecture/cloudflare-git-deployment-spec.md`](../architecture/cloudflare-git-deployment-spec.md)
>
> 目标架构：
> [`../architecture/cloudflare-workers-builds-runtime.md`](../architecture/cloudflare-workers-builds-runtime.md)

## Context

Wiki 与 Workshop 已在 `dev-cf` 完成 Cloudflare Workers 的本地构建和手动部署编排，
但远端发布仍依赖开发者本地执行 Wrangler。2026-07-29 的 Wiki V1 决策刻意禁止
Cloudflare Workers Builds/Git integration，并要求候选 version 上传、人工 smoke test 和
精确 UUID promotion；该边界适合迁移早期，但不能提供与 GitHub push、PR 和 commit 关联的
云端构建记录、Preview URL、PR comment 与自动环境部署。

仓库现在需要把 Cloudflare 线路连接到现有 GitHub 仓库
`1zumIQ/abyss-of-the-dao`，由 Cloudflare 承担可复现构建和部署。开发者仍应能自由创建
分支、push 和 PR；普通分支代码不得因此取得 Production runtime secrets 或 bindings。

## Decision drivers

- 构建发生在 Cloudflare Workers Builds，而不是依赖某台开发机的未跟踪环境文件。
- `dev-cf` 持续代表 Cloudflare Preview，`main-cf` 持续代表 Cloudflare Production。
- 任意其它分支和 PR 都能得到可审阅的 Preview version，不更新活动 Production。
- Wiki 与 Workshop 保持独立部署、独立失败、独立回滚和独立 build status。
- Preview 与 Production 的 secrets、bindings、routes、deployment history 必须隔离。
- 保留手动按 branch/commit 触发云端构建或部署的能力。
- Workers Builds deployment 不恢复已经停用的 GitHub Actions Quality workflow。

## Considered options

### 1. 继续只允许本地 Wrangler 手动部署

凭据边界明确，但缺少 Git commit 对应的远端 build、PR Preview 和统一构建环境，故不再作为
主要发布控制面。仓库命令可以保留为应急或诊断入口，但不能成为 Git 自动发布的隐式依赖。

### 2. 单个 Production Worker 为所有分支生成 Preview

配置最少，但普通 PR build 会与 Production Worker 的 build variables、runtime bindings 和
部署身份共处同一项目，扩大未合并代码接触生产能力的风险，故不采用。

### 3. Preview/Production 使用独立 Worker 项目并分别连接同一 GitHub 仓库

每个 delivery unit 的 Preview/Production Worker 各自拥有 Git trigger、variables、secrets、
bindings 和 deployment history。普通分支只进入 Preview 项目，Production 项目只监听
`main-cf`，故采用。

### 4. 使用 GitHub Actions 调用 Wrangler

可以实现 CI/CD，但会重新引入 GitHub runner、Cloudflare deploy token 和 workflow 资源预算。
本次目标是采用 Cloudflare 原生 Workers Builds，因此不采用；未来 Quality CI 仍须单独 ADR。

## Decision

1. Cloudflare 发布控制面采用 Workers Builds 的 GitHub integration，连接现有仓库
   `1zumIQ/abyss-of-the-dao`。
2. Wiki 与 Workshop 保持两个 delivery units；每个 delivery unit 使用独立 Preview 与
   Production Worker 项目，共四个 Git-connected Worker 项目。
3. `dev-cf` 的成功构建自动更新 Wiki Preview 与 Workshop Preview 的活动 deployment。
4. `main-cf` 的成功构建自动更新 Wiki Production 与 Workshop Production 的活动
   deployment。构建失败不得改变活动 deployment。
5. 除 `dev-cf` 与 `main-cf` 外的分支和 PR 只在 Preview Worker 项目中执行 non-production
   build，使用 `wrangler versions upload` 语义生成独立 Preview URL，不更新活动 Preview
   或 Production。
6. Preview Worker 项目的 non-production trigger 显式排除 `main-cf`，避免一次 Production
   push 冗余触发两个 Preview builds。
7. Production Worker 项目不启用普通 non-production branch builds，避免 PR code 获得
   Production build variables、secrets 或 bindings。
8. Workers Builds API 是手动触发精确云端构建的正式能力，Dashboard retry 只用于重跑
   既有 build。V1 不创建 Deploy Hook。手动 Production 入口不接收 branch 参数：默认构建
   `main-cf` 最新提交，可选 commit SHA 精确选择源码 revision；该 SHA 必须可从远端
   `main-cf` 到达。调用者必须显式选择 `wiki` 或 `workshop`，一次只触发一个 Production
   Worker；V1 不提供 `--all`。触发前显示目标 Worker、精确 SHA、HEAD/`--commit` 来源和
   当前活动 version，并要求二次确认；只有显式 `--yes` 才可跳过。手动触发的身份、命令和
   审计边界以冻结交付规格为准。
9. 日常 branch、push 与 PR 不增加仓库级强制审批。任何直接 push 到 `main-cf` 都具有
   Production 发布语义；V1 不增加额外 branch protection 或 required approval。
10. 旧 `cf-main` 是已过时的非 monorepo Cloudflare 代码线。实施时删除本地与远端
   `cf-main`，从当前 Cloudflare monorepo 基线建立 `main-cf`；删除远端分支和首次连接
   GitHub App 仍是独立、可审计的外部写入。
11. 本 ADR 取代
    [`2026-07-29-wiki-vinext-cloudflare.md`](./2026-07-29-wiki-vinext-cloudflare.md)
    第 16 节“V1 禁止 Git 自动部署”以及第 17 节中“人工 UUID promotion 是唯一发布入口”的
    决策。其余 runtime、数据、路由、Provider 和回滚边界继续有效。
12. 每次 Workers Build 只运行目标 delivery unit 及其 workspace dependency closure 的
    typecheck、lint、Cloudflare build 与 artifact validation，不在托管 build 环境运行 test
    或重复完整 `pnpm verify:local`。数据库、浏览器、Rust/Cargo、WASM 与全仓门禁继续由本地
    pre-push 承担。
13. Cloudflare 独占云端 build variables、build secrets、runtime secrets 与 Worker bindings。
    GitHub 只提供源码、checks 和 PR comment，不保存 Cloudflare token 或业务 secret。仓库只
    保存 key schema、类型和环境映射；本地 `.env.cloudflare.*` 只服务本地诊断/应急入口，
    不参与 Workers Builds。
14. V1 使用 Workers Builds 原生 build/deploy 状态与 Cloudflare 原生 version rollback，
    不新增部署后 smoke 编排、自动 rollback、通知系统、Deploy Hook、跨 Worker 原子发布层
    或远端配置 drift 系统。现有 health/readiness routes 保持运行时职责，不接入新发布流程。

## Consequences

- GitHub commit、Cloudflare build、Worker version 和活动 deployment 形成可追踪链路。
- 普通 PR 自动得到 Preview URL，同时与 Production 能力隔离。
- 同一 monorepo commit 可能触发 Wiki 与 Workshop 两次独立 build；watch paths 与共享依赖
  触发规则必须在 Architecture 中明确，不能为省构建次数破坏正确性。
- `main-cf` 不再额外生成 Preview Worker versions，一次 push 只触发两个 Production builds。
- `main-cf` 成功 push 将成为 Production 外部写入，不再需要人工 version UUID promotion。
- 手动构建 API token、Build token、runtime secrets 与 Worker bindings 是不同权限面，
  实施时不得混用或提交 Git。
- Preview/Production 的云端 secret value 只存在于对应 Cloudflare project/trigger 权限面，
  不复制到 GitHub Secrets。
- Production 的旧 commit SHA 重建会创建新 version，不等价于恢复历史 Worker artifact；
  精确 artifact 恢复继续使用 Cloudflare version rollback。
- Wiki 与 Workshop 的手动 Production 操作保持独立，不伪装成跨 Worker 原子发布。
- 发布流程保持平台原生和最小；后续只有出现真实故障证据时才单独增加恢复自动化。
- GitHub Actions Quality 继续停用；Workers Builds 的 build/deploy checks 只证明对应
  delivery unit 的目标级门禁、Cloudflare artifact 和 deployment，不自动等价于完整
  `pnpm verify:local`。
