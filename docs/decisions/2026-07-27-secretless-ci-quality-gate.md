# ADR：仓库使用零业务密钥的确定性 CI 门禁

> 状态：Accepted（首次 GitHub run 在高并发负载下 timeout；本地稳定化已通过，
> push/部署暂停，完整远端复验待用户决定；Provider job 未实施）
>
> 日期：2026-07-27
>
> 详细规格：
> [`../architecture/workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
>
> 部分取代：
> [`2026-07-19-vitest-and-workflow-testing.md`](./2026-07-19-vitest-and-workflow-testing.md)
> 中“不新增 GitHub Actions/远程阻塞门禁”的范围限制

## Context

当前 pre-commit 只运行 affected checks，根 `pnpm check` 又不包含 Production
build、Workshop `db:check`、navigation Playwright 或 committed resolver WASM
重建对比。仓库没有远程阻塞 workflow，因此 Rust source 与旧 WASM artifact、
Next build、route/navigation 和 migration history 可以在本地未执行完整命令时
进入共享分支。

应用的 Production/Preview 配置由 Vercel、Neon、Blob、Flags、Redis 等现有
控制面拥有，其中包含敏感值。把同一组 env 再复制到 GitHub Secrets/Variables
会形成第二个配置事实源、额外轮换责任和不必要的凭据暴露面。

现有确定性检查已能在没有应用 env 的本地环境运行。真实 provider tests 与运维
命令本来就使用独立、显式的环境注入路径，不需要进入普通 CI。

## Decision drivers

- 每次 PR 与 `main`、`dev` push 都验证可构建、数据库 history、浏览器导航和
  WASM；
- GitHub 不成为应用配置或密钥事实源；
- fork/普通 PR 在不授予 secrets 的情况下拥有相同验证语义；
- workflow 保持单一、可读，不建立复杂矩阵或自建 CI framework；
- 真实 provider、部署与 migration 外部写入继续显式执行；
- 失败能指向现有仓库命令，而不是只存在于 YAML 的隐藏逻辑。

## Considered options

### 1. 继续只依赖本地 hook 与 Vercel build

拒绝。它不能证明贡献者执行过完整检查，也不覆盖 database、WASM 和 navigation。

### 2. 把 Vercel/数据库/Blob env 复制到 GitHub

拒绝。它制造第二事实源和敏感配置轮换面，且普通确定性检查不需要这些值。

### 3. Secretless Quality job，按需增加 trusted/manual Preview Provider job

接受。主 CI 只安装工具链和依赖，调用仓库已有的无外部副作用命令。只有真实
Provider suite 已实现且变量类型已确认时，才允许另行实施一个独立、
Preview-only 的 trusted/manual job；Vercel 继续拥有全部应用 env。
该未来 job 不由 fork、pull request 或其它不可信事件触发。

## Decision

1. 新增一个 GitHub Actions workflow，在 `pull_request` 和 `main`、`dev`
   push 运行。
2. Workflow 只声明 `contents: read` 权限，不使用 GitHub Environment，不读取
   repository/organization Secrets 或 Variables。
3. Workflow 不创建 `.env`，不写占位应用配置，也不设置
   `DAOYUAN_*`、`WORKSHOP_*`、`STORAGE_*`、`BLOB_*`、`FLAGS`、Redis 或 provider
   token。构建继续通过 lazy config 与 fail-closed boundary 在无 env 下完成。
   Workshop 只有在 zone flag 不为 `true` 且 Registry 公钥注册表与 public Blob
   origin 同时省略时，才为确定性 disabled build 嵌入空的 build trust root；
   `DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"` 时，缺失、格式错误或环境 trust
   domain 不匹配都必须在读取 Next 配置时失败，不能退回空 trust root。
   这只验证确定性编译、测试和未配置时的 fail-closed/disabled 路径；不能据此
   声称 enabled Preview、真实 provider 或完整发布面已经通过。
4. Node、pnpm 与 Rust/WASM toolchain 由版本控制的工具链声明固定；这属于构建
   工具版本，不是应用 env。
5. 第一版保持一个线性 job，避免重复安装和 cache 组合。它调用：
   - frozen `pnpm install`；
   - `pnpm check:ci`；
   - Workshop `db:check`；
   - Workshop `db:verify-rebaseline`；
   - Workshop `db:verify-current-lineage`；
   - Workshop deterministic resolver WASM verify；
   - Workshop navigation Playwright；
   - `pnpm build:ci`；
   - Workshop fresh Next build 的 root/public raw+gzip、Function trace 分类
     high-water/count 与 Sharp/Workflow 精确 owner budget verifier；
   - Workshop signed loopback Registry 上的真实 `next start` HTTP 语义 verifier；
   - 同一生产构建上的 desktop、320、360、no-JavaScript、
     forced-colors/reduced-motion Chromium 流程。
   HTTP/浏览器 fixture 只在子进程内生成非凭据测试签名材料与 loopback provider，
   不创建 `.env`、不继承 Vercel token、数据库 URL或真实 Blob token，也不能被
   production runtime 选择。
6. Playwright 只安装该 suite 需要的 Chromium。第一版不增加跨浏览器/跨 OS
   矩阵、coverage、Lighthouse、真实 Provider 或远程 deployment。
7. CI 不使用 Turbo Remote Cache token；普通本地 task cache 语义保持不变。
8. 真实 Neon、Blob、Redis、Vercel Flags、Workflow/Vercel World canary 在
   对应 suite 出现前保持独立显式命令。未来 Provider job 当前为
   **未实施 / Blocked**；只有满足以下条件后才能另行实施：
   - 仅允许可信操作者通过独立的手动入口触发；禁止 fork、pull request、
     未受信分支或其它不可信事件触发；
   - 从 fresh checkout 开始，固定 `--cwd apps/workshop`；稳定 Preview 必须
     显式选择 `--git-branch dev`，不能依赖调用者当前分支；
   - 仅以非敏感的 `VERCEL_ORG_ID`、`VERCEL_PROJECT_ID` 作为 process env
     定位目标 Workshop Project，并同时显式传入 `--scope`；GitHub
     job/step 不得设置任何与 Preview 应用变量同名的 env，以免覆盖 Vercel
     注入值；
   - GitHub 最多保存一个专用、team-scoped `VERCEL_TOKEN`。该 token 只能在
     `vercel ... --token "${{ secrets.VERCEL_TOKEN }}"` 的 CLI 参数位置展开，
     绝不能放入 job/step env，否则 `vercel env run` 会把高权限 token 继续
     传给 provider test 子进程；
   - 命令形态固定为 `vercel env run -e preview --git-branch dev --cwd
     apps/workshop --scope "$VERCEL_ORG_ID" --token
     "${{ secrets.VERCEL_TOKEN }}" -- <provider-test>`；不读取 Production，
     不复用 token 运行 deploy、migration 或 env mutation；
   - 日志必须脱敏，禁止 shell tracing、环境转储、凭据回显和包含 secret 的
     失败详情；suite 必须先定义成本上限、唯一资源前缀、并发和
     `finally` cleanup。

   实施前还必须先确认 provider suite 所需的 Vercel Preview 变量类型。如果
   用户所说的 “sensitive” 指 Vercel 的 **Sensitive Environment Variable**
   类型，静态 token 的 `env run` 可能返回 `challenge_required` 并要求 fresh
   interactive authentication；此时不得声称上述 job 可执行，也不得把应用
   变量复制到 GitHub 绕过控制面。普通 encrypted environment variables 才可
   按上述 trusted/manual 设计继续；Sensitive 类型应保留人工短期认证，或另行
   决策在 Vercel runtime 内执行 canary。
9. Workflow 文件合并不自动改变 GitHub branch protection。将检查设为 required
   status check 是外部仓库写入，必须在 workflow 首次成功后单独授权。
10. CI 只验证，不运行 migration、admin bootstrap、Registry publication、
    release、deploy 或任何外部写操作。
11. `check:ci` 与 `build:ci` 把 Turbo 并发固定为 2。`catalog-data` Vitest
    使用单 worker、关闭 file parallelism；不设置全局 test timeout。仅
    build-data integration、staged-version compile 和两个 published-manifest
    生成调用点使用 300,000ms 的重测试预算，架构 owning test 锁定文件白名单
    与恰好四个调用点。

## First remote run and stabilization

GitHub Quality run `30285317330` 的 `verify` job `90041542180` 首次执行失败。
唯一失败 task 为 `@daoyuan/catalog-data#test`：build-data 与 staged compile
分别越过原 30 秒预算，两个 manifest tests 越过原 5 秒预算；没有业务断言失败
或生成物漂移。该 run 同时运行 34 个 Turbo tasks、Vitest forks 与 Rust 编译，
`pnpm check` 失败后数据库、WASM、Playwright、Production build 和预算步骤均
未执行，因此不能视为 Quality 通过。资源竞争是与该并发和超时形状一致的推定
根因，不作为已证明因果。

稳定化不靠全局放宽 timeout：Turbo 并发限制为 2，Catalog 文件与 worker
并发限制为 1，只给上述四个已识别重调用点设置 5 分钟预算。本地串行重复测量
为 staged compile 3.34–3.48s、build-data 2.06–2.13s、manifests
1.00–1.10s；在实际 Turbo 并发 2 下分别为 4.367s、2.335s、1.826s。
300 秒相对最慢本地观察仍有至少 68 倍余量，用于覆盖本机与 GitHub runner
差异及有限的共享资源抖动。no-cache `pnpm check:ci` 34/34 tasks 通过，
wall time 159.30s；Catalog 全套为 25 passed / 1 skipped files、
270 passed / 1 skipped tests，13.31s。

三 zone 部署策略与 CI 稳定化合并在本地提交 `958dd288`。在用户解除当前暂停前
不 push、不触发 Vercel、不以部署试验门禁；下一次远端 run 必须实际执行并通过
数据库、WASM、Playwright、Production build 与预算等全部后续步骤。

## Consequences

### Positive

- PR 与稳定分支在无业务密钥情况下验证确定性代码、数据库 history、真实
  Production HTTP/响应式浏览器、WASM 与 fail-closed/disabled 构建面；
- GitHub 不承担应用 env 的复制、轮换或泄露风险；
- 本地与 CI 复用同一命令，失败容易复现；
- fork PR 与内部 PR 使用相同测试范围；
- 保持单 job，不引入不必要的工作流编排。

### Costs

- WASM rebuild、Workflow tests、Production build 与 Playwright 会增加 CI 时间；
- GitHub runner 需要安装 Chromium 和 wasm32 target；
- 真实 provider 语义仍由独立 Preview job 负责，不能从主 Quality job 的绿灯
  推断。

### Guardrails

- 不向 GitHub 添加应用 Secrets/Variables；Provider job 只允许一个专用
  `VERCEL_TOKEN`；
- Provider job 在 suite、成本/cleanup 约束与 Vercel 变量类型确认前不得实施；
- Provider token 只作为 `vercel --token` 参数展开，不进入 job/step env 或
  provider test 子进程；
- Provider job 仅可信手动触发，禁止 fork/PR；日志不得输出环境值或凭据派生值；
- 不为 CI 在 YAML 中维护第二套 env defaults；
- 不以跳过测试替代缺失 env；确定性命令必须原生无 env；
- 不把 provider canary、deploy 或 migration 混入本 workflow；
- 不增加多 OS、多 Node、多浏览器矩阵，除非已有缺陷证据；
- 不让 workflow shell 重新实现 package scripts 中已有的业务逻辑。

## Decision log

| ID | 问题 | 状态 | 结果 |
| --- | --- | --- | --- |
| D-001 | 是否增加远程确定性门禁 | Accepted | PR 与 `main`、`dev` push 运行 |
| D-002 | GitHub 是否保存应用 env/secrets | Rejected | 零业务 env，零应用 secrets |
| D-003 | 第一版是否拆多 job/矩阵 | Rejected | 一个线性 job |
| D-004 | 是否运行真实 provider canary | Accepted / Blocked | suite、成本/cleanup 与变量类型前置条件完成后，另行实施 trusted/manual Preview-only job；此前不预建 |
| D-005 | 是否立即修改 branch protection | Pending | workflow 首次成功后另行授权 |
| D-006 | Provider env 的事实源 | Accepted | Vercel；普通 encrypted env 才可由 trusted/manual `env run` 临时注入，Sensitive 类型不复制到 GitHub 并另行决策 |
| D-007 | CI 资源与重测试预算 | Accepted / locally verified | Turbo 并发 2；Catalog 单 worker/单文件；仅四个重调用点 300 秒，不设置全局 timeout |
