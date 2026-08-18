# ADR：退役历史 streaming perf comparator 与 baseline 生成逃生口

> 状态：Implemented
>
> 日期：2026-08-18
>
> 实施事实：历史 comparator 和 baseline bypass 已删除；保留的 browser smoke 仅从 `public/scripts/prod/latest/manifest.json` 解析当前资产闭包。
>
> 依据：[项目结构](../architecture/project-structure.md)、[非生产过度设计收敛](../compose/spec/non-production-overdesign-trim.md)

## Context

实施前，Scripts 保留一套永久化的历史性能比较器 [run-streaming-perf-compare.ts](../../apps/scripts/tooling/run-streaming-perf-compare.ts)。它不是当前构建的轻量 smoke，而是 1,113 行 orchestration：

- 固定比较 `origin/main`、本地 committed HEAD 与 working tree；
- 创建临时 worktree，并处理跨 ref 的依赖、esbuild 和 `node_modules`；
- 兼容 `monorepo`、`modular` 与 `legacy` 三种历史目录布局；
- 为多个 bundle 起静态服务、运行 Playwright、聚合指标并生成报告。

配套测试另有 271 行，其中绝大多数只固定 comparator，但目录逃逸负例仍保护 harness 的 loopback 静态服务器。根和 `apps/scripts` 各暴露一个 `perf:streaming-compare` 命令。

这个工具的 baseline ownership 已经过时。2026-08-18 的本地 remote-tracking snapshot 中，当前 HEAD 为 `bdf371031`，`origin/main` 为 `18c3f89cb`，落后 571 个 commit；Cloudflare 当前分支线使用 `dev-cf` / `main-cf`，而 comparator 仍固定选择历史 Vercel `origin/main`。这些 SHA 只证明本次 checkout 的本地引用状态，不宣称远端实时状态；决定性问题是工具将“main”写死为一个已经不代表当前交付线的 baseline。

另一方面，真正的浏览器 streaming harness [streaming-perf-harness.spec.ts](../../apps/scripts/e2e/streaming-perf-harness.spec.ts) 仍有当前价值：它可以针对当前 `public/scripts/prod/latest` 观察 token、DOM mutation、long task 和 frame pacing。该 harness 只从 comparator 借用一个很小的 `isPathInsideRoot` helper，不需要历史 worktree framework 才能运行。

实施前的 harness 会优先寻找 comparator 留在 `scratch/streaming-perf/builds/{local-main,origin-main}` 的 Widget，而 term-index 搜索顺序却优先当前 `public/scripts/prod/latest`。因此仅删除 import 不够：旧 scratch bundle 可能继续被测到，甚至与当前 term-index 混用。简化后的 harness 必须从同一个已解析的当前 channel root 派生 Widget、runtime 和 term-index。

实施前 Scripts build 还保留 `--allow-baseline-term-summaries`。该选项允许临时接受 `generatedBy: "no-llm-baseline"` 的术语摘要，帮助文字明确称其为 temporary、not release-safe；正式 release 命令不传该 flag。本次审计的 v49-v53 已提交 term summaries 中，该 baseline generator 数量均为零。继续保留生成逃生口，意味着每次 build parser、help、README 和 perf rerun 都必须携带一个已经没有现存数据消费者的旁路。

## Decision drivers

- 保留当前浏览器可观察性，但不永久维护任意旧 ref 的构建系统；
- baseline 必须由调用者明确提供且代表真实交付比较目标，不能由工具写死历史分支；
- release-safe validator 可以识别并拒绝 baseline 数据，不代表普通 build 需要继续生成或放行它；
- 非生产工具的维护表面积应与它能捕获的独特回归相称；
- 不删除 streaming harness 或把性能验证退化成 source-text/unit test。

## Decision

若接受本 ADR：

1. 删除 `run-streaming-perf-compare.ts`；
2. 删除根和 `apps/scripts` 的 `perf:streaming-compare` scripts；
3. 将 `isPathInsideRoot` 作为 Scripts e2e-local 的小 helper 就地保留，或直接内联到 harness；将现有 test file / `describe` 重命名或迁移为该静态服务器的窄测试，保留 sibling-prefix 与 `..` directory escape 负例，不删除 test file / `describe`；
4. 删除 harness 对 `scratch/streaming-perf/builds/**` 的候选与旧命令提示；解析 `public/scripts/prod/latest/manifest.json`，以同一个 channel root 和 manifest 完成标记派生 Widget、runtime 与 term-index，并用 `data.files` 验证必需文件闭包；
5. 保留当前 build 的 streaming Playwright harness、HTML fixture、指标采集和 smoke；
6. 从 `build-script-assets.ts` 删除 `allowBaselineTermSummaries` option、CLI flag、warning、help 与相关 README/命令示例；
7. 从 `packages/catalog-data` 的 term-summary validator 删除 `allowBaselineTermSummaries` 参数和接受分支；保留对 `no-llm-baseline` 值的识别，但无条件拒绝，并保留拒绝测试；不保留任何生成或放行该数据的入口；
8. 如果删除 flag 后仍有可由通用 CLI parser 处理的手写参数解析，再统一使用既有 `@daoyuan/cli/parse`，但不为这次删除建立新 abstraction。

## Future comparison contract

未来若出现具体性能回归调查，可以编写一次性、显式输入的比较命令或扩展当前 harness。它必须由调查者提供实际 baseline bundle、artifact 或 ref，并把解析后的 identity 写入报告；不能重新引入：

- 隐式 `origin/main`；
- 多代仓库布局猜测；
- 为所有旧 ref 复用当前 worktree 依赖的假纯净构建；
- 长期提交的 scratch report 或 baseline bypass。

若重复调查证明稳定需求，再根据真实输入形态建立小工具，而不是预先恢复通用历史构建框架。

## Contract boundary

必须保持：

- `build:script`、`build:test-assets` 和显式 Scripts release 命令的当前输出；
- `public/scripts/prod/latest` 的 Widget runtime/CDN contract；
- streaming harness 中用户可观察的 DOM、token 和性能指标，以及 loopback server 的目录逃逸防护；
- Widget、runtime 与 term-index 来自同一个已解析 current channel root，并由同一份 manifest 完成标记和 `data.files` 闭包证明；这不是逐文件内容 hash 证明；
- 对 baseline term summary 的 release fail-closed 校验；
- Cloudflare/Vercel build 不发布 CDN assets 的项目边界。

允许删除：

- 自动构建历史 ref 的非生产 convenience 命令；
- 三种历史 repo layout 的探测与 adapter；
- 未被当前 Catalog 数据使用的 baseline summary 放行入口。

## Implementation and verification

1. 先让 current-build harness 不再 import comparator，并删除所有 scratch candidate；
2. 用一个 current channel manifest/root 派生 Widget、runtime 与 term-index，验证 `channel`、`releaseId`、`gitSha` 和必需 `data.files`；manifest 缺失、字段不匹配或文件闭包不完整都失败；
3. 将 comparator test file / `describe` 重命名或迁移，收缩为存活的目录逃逸安全测试；删除 comparator、其余旧测试 case 和 package scripts，并用 `rg` 确认没有剩余命令引用；
4. 删除 Scripts flag 和 Catalog Data allow 参数后，运行 Scripts build 参数的成功、未知参数失败和 baseline 数据无条件拒绝测试；
5. 运行 `apps/scripts` typecheck/test 与当前 streaming Playwright harness；
6. 运行 `build:script` / `build:test-assets` 的 freshness 或等价窄检查，确认正式产物不变；
7. 若根命令表或文档列举该脚本，同步删除对应说明。

## Consequences

正面影响：

- 保守净删超过 1,300 行比较器、历史测试 case、历史布局、worktree 和 server orchestration，同时保留小型目录逃逸安全测试；
- 性能 smoke 聚焦当前真实 bundle，不再把过时分支当默认真相；
- 普通 Scripts build 不再携带非 release-safe 的数据放行路径；
- 后续平台或目录调整不必维护三代历史 adapter。

让渡：

- 开发者不能再用一个固定命令自动比较 `origin/main`、HEAD 和 working tree；
- 需要旧版本对比时，必须明确选择并准备可信 baseline artifact。

## Rejected alternatives

### 把默认 ref 从 `origin/main` 改成 `origin/main-cf`

拒绝。它只修正今天的分支名，仍保留多版本布局、临时 worktree、依赖复用和隐式 baseline ownership。

### 删除浏览器 harness，只保留单元 benchmark

拒绝。当前 harness 能捕获真实浏览器中的 DOM mutation、long task 与 frame pacing，是与比较器不同的有价值边界。

### 同时删除 decoder 对 baseline summary 值的认识

拒绝。生成和 allow 参数应删除，但 decoder/validator 仍应识别该值并无条件 fail closed；这使遗留或手工输入得到明确的数据完整性错误。
