# ADR：Workshop 本地版本求解器后端检查点

> 状态：Proposed（未接受，不构成实施授权）
>
> 日期：2026-07-20
>
> 前置决策：[`2026-07-20-workshop-local-preview-and-registry-index.md`](./2026-07-20-workshop-local-preview-and-registry-index.md)
>
> 影响规范：[`../architecture/workshop-local-configuration-preview.md`](../architecture/workshop-local-configuration-preview.md)、[`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md)

## Context

已接受的本地预览 ADR 要求跨版本求解优先采用成熟维护、browser Worker 兼容的 PubGrub/约束求解依赖，只由 Workshop 维护薄领域 adapter；如果审计不到合适依赖，必须回到 ADR 检查点，不得静默恢复旧的朴素递归 resolver，也不得自行扩张为通用 SAT/CDCL/PubGrub 内核。

Workshop 的既定求解契约包括：

- 一个 package 只选择一个 active exact release，所有 dependency、conflict、core、pin、exclusion 与 presence 约束共同收敛。
- 使用 PubGrub 风格的传播、incompatibility learning 与 non-chronological backjumping；不能在最高版本失败后直接宣告无解。
- package 选择按剩余候选数最少优先，平局按完整 ID 升序；version 偏好按 hard pin、当前安装版本、SemVer 降序稳定排列。
- 成功只提交完整 closure；失败提供可映射到用户领域的原因；取消、资源耗尽或过期结果返回无 verdict，而不是伪装成无解。
- 算法运行在浏览器 Worker，`semver` 继续负责严格范围语义，`@dagrejs/graphlib` 只负责已选版本的最终图。

截至 2026-07-20，对 npm Registry、发布 tarball、上游仓库和真实 browser Worker 的审计没有找到符合全部条件的现成依赖。本 ADR 记录该检查点和待接受的后续路线，不替代前置 ADR 的其它产品、隐私、RegistrySnapshot 或 Worker 边界。

## Audit findings

### 1. `@cordisjs/solvent@0.1.0` 不可采用

它是 npm 中唯一找到的通用 JavaScript PubGrub 实现。发布物声明 MIT、ESM 和 TypeScript declarations，只有 `semver` 一个运行时依赖；browser ESM bundle 约 50 KiB minified、15.4 KiB gzip，能够在 module Worker 中启动。因此阻塞点不是浏览器打包。

正确性烟测使用以下显然可解的图：

```text
root@1 -> a * + b *
a@2   -> c 2.x
a@1   -> c 1.x
b@1   -> c 1.x
c      = 2, 1
```

有效解是 `a@1 + b@1 + c@1`。相同输入在独立 Chromium module Worker 中重复运行仍稳定返回 `No solution: root =1.0.0 is forbidden`；trace 显示内核已经从 `a@2` 回跳到 `a@1`，随后却把 `b` 的允许范围错误收紧为空集。这是可复现的 false UNSAT，而不是候选顺序差异。

除此之外，公开 API 还存在结构性缺口：

- package 选择是字符串排序后取首项，不是动态 MRV。
- provider 只能返回正向 dependencies，不能直接注册 Workshop 的版本化双向 conflict incompatibility。
- 没有 `AbortSignal`、cooperative cancellation、watchdog metrics 或稳定的统计 hook。
- thrown error 只携带 terminal incompatibility；完整 cause store 留在内部 state，调用方无法重建结构化 derivation tree。
- `Ranges.fromSpec()` 使用 loose/include-prerelease 解析，并把非法范围降为空集；即使内核正确也必须由 Workshop 先严格拒绝非法 Registry 数据。

这些缺口与 false UNSAT 不能由薄 adapter 修复。供应链成熟度也不足：只有一次 `0.1.0` 发布、单维护者、npm metadata 没有 repository/homepage/bugs/provenance，tarball 没有 README、LICENSE 或源码；`gitHead` 指向的 [`cordiverse/webui` commit](https://github.com/cordiverse/webui/commit/5f7c30e61eaf5a51a2d46890606af85d37a9bc18) 不含 solvent 源码。证据见 [npm Registry metadata](https://registry.npmjs.org/%40cordisjs%2Fsolvent)、[发布物清单](https://unpkg.com/@cordisjs/solvent@0.1.0/?meta) 与 [resolver artifact](https://unpkg.com/@cordisjs/solvent@0.1.0/lib/resolver/index.js)。

### 2. `elm-solve-deps-wasm@2.0.0` 不能薄适配

该包确实使用 Rust PubGrub，并能生成失败报告，但公开 API、输入 schema、package identity、constraint 和 version 语义都固定为 Elm `elm.json`。npm 发布物由 wasm-pack 的 Node target 生成，是 CommonJS wrapper，并直接 `require('util')`、`path` 与 `fs.readFileSync`；它不是 browser Worker build。把它改造成 Workshop 所需的通用求解器等同于维护新的 fork 和 WASM bridge，不是薄 adapter。其上游最后一次代码发布为 2024-07-09，许可证为 MPL-2.0。证据见 [npm package](https://www.npmjs.com/package/elm-solve-deps-wasm)、[仓库](https://github.com/mpizenberg/elm-solve-deps-wasm) 与 [Rust API](https://github.com/mpizenberg/elm-solve-deps-wasm/blob/main/src/lib.rs)。

### 3. 其它专用 JS/TS 命中不构成候选

GitHub-only 的 [`swapnilraj/pubgrub-typescript`](https://github.com/swapnilraj/pubgrub-typescript) 未发布 npm、没有许可证、没有可接受的维护历史，也未完成高级回溯兼容覆盖。其它 npm 命中或只做单组 SemVer range 交集、贪心选择或拓扑排序，或是 Node 专用的完整 npm/pnpm/Yarn 安装器内核，均不是 browser Worker 中可嵌入的通用版本求解器。

### 4. 通用 Z3、CP-SAT 或建模后端不再是薄 adapter

`z3-solver`、MiniZinc 和第三方 `or-tools-wasm` 在各自领域有成熟算法能力，但采用它们仍需由 Workshop 自行维护：

- exact-one/presence、dependency、conflict、core、pin 与 exclusion 的完整约束编码。
- 独立于后端任意 model 的 MRV、package ID 与 SemVer 稳定 first-solution policy。
- assumption labels、UNSAT core 收缩、领域原因映射，以及“为何没有选择更高版本”的额外求解。
- timeout、cancel、OOM、unknown 与 metrics 的归一化，以及 WASM/Worker 资源发布。

这已经是第一方正确性关键求解层，不符合前置 ADR 的薄 adapter 边界。分发成本也显著：[`z3-solver`](https://github.com/Z3Prover/z3/tree/master/src/api/js) 的 npm 发布物约 35.5 MiB，并要求 SharedArrayBuffer、COOP/COEP 与额外 Emscripten Worker 资源；第三方 [`or-tools-wasm`](https://github.com/Axelwickm/or-tools-wasm) 仍是年轻 wrapper，发布物约 333 MiB，也要求 cross-origin isolation。`logic-solver` 虽小且能在浏览器运行，但 npm 与源码停在 2016 年，只返回 SAT/null，没有取消和可复用的 reason graph。

## Routes requiring an accepted decision

以下路线都尚未被选择。任何一路都必须由本 ADR 的后续修订或新的 Accepted ADR 明确接受，不能由实现代码代替决策。

### Route A：为活跃的 Rust PubGrub 内核建立受控 WASM adapter

以 [`pubgrub-rs/pubgrub@0.4.0`](https://github.com/pubgrub-rs/pubgrub/releases/tag/v0.4.0) 为算法依赖，在 `apps/workshop` 内维护最小、版本固定、可复现构建的 WASM bridge；JavaScript 侧继续使用现有 `semver` 对固定 Index 中的 exact versions 预计算允许集合，WASM 只消费有界的离散候选与关系。

上游当前提供自定义 package priority、version choice、cooperative cancellation 和完整 derivation tree，算法与报告能力最接近既定契约；项目持续维护并使用 MPL-2.0。不过这不是现成 npm/browser artifact，仍需接受以下影响：

- monorepo 增加固定 Rust toolchain、WASM 构建、artifact 完整性和可复现性门禁。
- 需要证明 `wasm32-unknown-unknown`、Next/Turbopack 和真实 Chromium Worker 的兼容性与体积预算。
- Workshop 的双向 conflicts 需要经过审计的离散 incompatibility 编码和反向原因映射；不能让 synthetic solver node 泄漏到公开结果。
- 必须履行 MPL-2.0 分发义务，并明确 WASM bridge 与上游修改的源码交付边界。

这条路线保留完整 V1 产品语义，但引入新的语言、构建和许可证边界。

### Route B：正式拥有一个 JS/TS PubGrub fork 或推动上游后再采用

从可审计源码建立或推动一个有仓库、许可证、CI、provenance 和版本策略的 JS/TS 实现，修复 false UNSAT，并补齐 MRV、任意 incompatibility、取消、metrics 与结构化 derivation tree。只有新的已发布版本通过共同验证门禁后才能登记；不得直接给 `@cordisjs/solvent@0.1.0` 打本地补丁后投入运行。

这条路线保持 TypeScript/npm 工具链和较小 browser bundle，但实质上要求项目或可信上游长期拥有正确性关键算法。接受它意味着明确推翻“Workshop 只维护薄领域 adapter”的原边界，并承担算法安全修复、上游同步与长期 conformance 测试责任。

### Route C：缩减 V1，不提供跨候选版本求解

V1 只保留本地文件读取、CardManifest/marker 精确识别、已安装 exact release 的历史 dependency/conflict 诊断、Registry 浏览与内容 diff；停用添加、升级、latest preference、repair 和任何需要搜索候选组合的入口。不能用贪心、旧服务端 resolver 或“只试最高版本”填补这些能力。

这条路线不增加新的求解内核或构建边界，但会改变已经接受的 V1 产品范围；Workshop 不能被描述为本地配置预览完整完成，相关 UI、验收标准和里程碑必须同步缩减或延期。

## Common acceptance gates

如果选择 Route A 或 Route B，至少必须同时满足：

1. 把本 ADR 的 false UNSAT 图作为固定回归；再用有界穷举 oracle 对随机小图做 property/differential tests，覆盖 dependency、双向 conflict、pin、exclusion、withdrawn/yanked、core 与无解原因。
2. 对输入对象、dependency/conflict 枚举顺序做排列测试，证明 solution、变化集与结构化原因完全确定。
3. 使用严格 Zod/`semver` boundary；非法 range 是 Registry schema error，不能降级成“无可用版本”。
4. 暴露 cooperative cancellation 和 operational watchdog 所需统计；取消、超时、资源上限与 Worker 失效统一返回 `resolution-incomplete` 无 verdict。
5. 在真实 Chromium module Worker、Next production build 和最大 client profile 基准中验证体积、时间与 peak memory。
6. 失败只输出版本化、可迁移的领域 reason schema；solver 内部节点、WASM panic 或后端任意 model 不得成为公共接口。
7. 完成依赖许可证、发布 provenance、锁定版本、升级策略和已知漏洞审计。

## Decision questions

接受本 ADR 前必须明确回答：

1. 为保留完整 V1 求解语义，是否接受在 Workshop delivery unit 中加入 Rust/WASM 构建和 MPL-2.0 依赖？
2. 如果不接受 Rust/WASM，是否愿意明确承担一个 JS/TS PubGrub fork 的长期算法所有权，还是选择缩减/延期 V1 的候选求解能力？
3. MRV、稳定 first-solution、cooperative cancellation 和结构化失败原因是否仍是不可降低的 V1 契约？若改变，必须同步修订两份架构规范，不能只在实现中替换语义。
4. 对双向 conflicts，是否接受经 property tests 证明的 synthetic incompatibility 编码；若不接受，所选内核必须原生暴露任意 incompatibility API。

## Proposed checkpoint

本提案当前不选择任何路线。它只确认审计未通过，并冻结以下边界，直到后续决策被明确接受：

- 不在根 pnpm catalog 或 `apps/workshop` 登记上述候选依赖。
- 不把 `@cordisjs/solvent@0.1.0`、Elm WASM、Z3、CP-SAT、MiniZinc 或旧朴素 resolver 接入运行时。
- 不恢复旧服务端 resolver、运行时求解 API、服务端用户配置存储或把本地角色卡发送到服务端。
- 现有旧 resolver 只能保留为测试 oracle；任何 solver-dependent 消费者动作继续 fail closed。
- RegistrySnapshot、ReleaseDocument、本地有界解码、精确历史诊断以及创作/审核/发布等不依赖候选搜索的里程碑可以按既定架构继续推进。

接受任一路线后，应把本文件状态改为 Accepted 并只保留被选路线，或由一份新的 Accepted ADR 明确 supersede 本检查点；不能把代码合并或依赖登记视为隐式接受。
