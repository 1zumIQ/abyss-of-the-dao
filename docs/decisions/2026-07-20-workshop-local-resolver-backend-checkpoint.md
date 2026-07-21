# ADR：Workshop 本地版本求解器后端检查点

> 状态：Accepted（Route A 已实施）
>
> 日期：2026-07-20
>
> 接受与实施：2026-07-21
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

截至 2026-07-20，对 npm Registry、发布 tarball、上游仓库和真实 browser Worker 的审计没有找到符合全部条件的现成 JavaScript/browser artifact。2026-07-21 接受 Route A：使用活跃的 Rust `pubgrub` 内核，在 Workshop delivery unit 内维护最小 WASM bridge。该选择只解除候选版本搜索的实现检查点，不替代前置 ADR 的产品、隐私、RegistrySnapshot 或 Worker 边界。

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

## Decision

接受 Route A，并保留完整 V1 求解语义：

- `apps/workshop/solver` 是 Workshop 独占的最小 Rust workspace，固定 Rust `1.92.0`、`pubgrub = 0.4.0` 与 `wasm-bindgen = 0.2.126`；`Cargo.lock` 固定全部传递版本与 registry checksum。
- TypeScript adapter 继续使用严格 Zod 与 `semver` 验证当前固定 Index，把 exact releases 预编译为有界离散 version IDs、dependencies、conflicts 和稳定偏好。WASM 不解析 SemVer、Registry wire 或用户正文。
- Rust bridge 只负责调用上游 PubGrub、执行有界 watchdog/cancellation，并把结果映射到 versioned JSON wire。双向 conflict 使用 adapter 内部的离散 incompatibility 编码；synthetic node、panic 与内部 derivation 不得越过领域边界。
- WASM 只在 `WorkshopPreviewWorker` 首次真正求解时惰性初始化。浏览器主线程只负责受限公共资源 I/O 与 React 投影；没有服务端 resolver、Neon fallback 或本地正文网络路径。
- `apps/workshop/generated/resolver` 是提交到 Git 的 browser artifact。普通 Next/Vercel build 不安装 Rust；`build:resolver-wasm` 显式再生，`verify:resolver-wasm` 执行 rustfmt、Clippy、Rust tests、locked release rebuild 与生成物 diff。
- 上游 `pubgrub 0.4.0` 源码不被 vendoring 或修改，MPL-2.0 来源与分发边界记录在 `apps/workshop/solver/README.md`。升级必须重新执行依赖/许可证审计、差分与 property tests、可复现构建、真实 Worker 和 production build 验证。

Route B 不采用：项目不承担 JS/TS 通用 PubGrub fork 的长期算法所有权，也不给 `@cordisjs/solvent@0.1.0` 打本地补丁。Route C 不采用：V1 保留添加、升级、latest preference、repair 与跨候选版本搜索。

## Acceptance evidence

1. 固定 false UNSAT 回归会正确回溯到 `a@1 + b@1 + c@1`；500 组随机小图与有界穷举 oracle 做 differential test，另有 200 组输入排列确定性测试。
2. Rust 与 TypeScript suites 覆盖 dependency、版本化双向 conflict、pin、exclusion、withdrawn/yanked 候选裁剪、core 根约束、无解原因、非法/未来 schema 与 synthetic node 隐藏。
3. 输入与输出使用 strict versioned Zod wire；非法 SemVer/Registry 数据在 adapter 边界失败关闭，不转换为“无可用版本”。
4. cancellation、deadline、迭代 watchdog、Worker 失效和 malformed kernel output 都归一为无 verdict；metrics 保留稳定的有界计数、耗时与 WebAssembly memory byte length。
5. 真实 WASM Worker runtime test 覆盖 `Index solve -> exact ReleaseDocument hydration -> atomic commit -> whole-action undo`；真实 Chromium module Worker 与 Next production build 验证 browser artifact。
6. Worker/session 协议使用可迁移 V4 schema，reader 显式迁移受支持的 V1-V3，writer 只写当前版本，未知未来版本失败关闭。

## Consequences

- Workshop 增加一个独占 Rust/WASM build source boundary，但没有建立第二套服务、数据库或用户配置协议；生成物仍由现有 Next delivery unit 分发。
- `semver`、`@dagrejs/graphlib`、Registry codecs、签名 keyring、Manifest/ReleaseDocument 校验与 React layout 继续复用，Rust 内核不吸收这些领域职责。
- 旧服务端 resolver、运行时求解 API、服务端用户配置存储和本地正文上传保持退役；本 ADR 不授权恢复或删除旧数据。
- 后端更换、`pubgrub`/Rust/wasm-bindgen 升级或 synthetic incompatibility 语义改变都需要重新审计本 ADR 的共同验收证据，不能作为普通依赖更新静默合入。
