---
feature: workshop-tavern-withdrawn-package-removal
status: delivered
updated: 2026-08-30
branch: codex/tavern-withdrawn-removal
commits: faaf27ba6fe02c8e9209cde4ff1f20bd70445ed2..working-tree
---

# Workshop Tavern 已撤回扩展卸载

## Report

### What was built

Projection 现在只把拟议 target 的已验证 ReleaseDocument 当作 target readiness：source-only 的
withdrawn gap 不再让整个 closure 失效。proposal planner 同样逐个验证 target 的 Registry
availability、artifact identity、ReleaseDocument 与 entry inventory，普通 exact-card 删除继续复用
唯一的 `source-target` capability 和 apply plan。

source 省略已撤回 ReleaseDocument 前，recognition domain 使用同一覆盖原语完成两级证明：withdrawn
package 必须与 Ledger 的 package/version/artifact、双向 entry 集合、唯一 source、kind 及 Regex UUID
完全一致；所有已识别的物理 release 与 entry 也必须被当前 Ledger 单向覆盖。后者会拦截 Controller
分阶段写入留下的跨 package 未纳管 marker，同时继续允许缺失物理 marker 的 retained Ledger package
通过签名 evidence 恢复。Actual state 将失败提升为顶层 blocking `TAVERN_INSTALLATION_DRIFT`，planner
在形成 source CAS 前复算同一事实；没有新增 closure、plan variant、协议版本、持久化 schema、兼容层
或 Controller 分支。

### Verification

- 红测：原始成功回归收到 `tavernApply: null`；两轮独立审查补充的同 package source-drift 与跨 package
  `partial-apply` 回归分别证明库存缺口。后者在修复前由 Worker 错误暴露 `source-target`，随后 planner
  因未纳管 release 缺少 ReleaseDocument evidence 确定性失败。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts`（5 个 local-preview 相关文件）：
  5/5 files、116/116 tests 通过。
- `pnpm --filter @daoyuan/workshop typecheck` 四套 TypeScript 配置、目标 ESLint、3532 个 production source
  的 `pnpm validate:module-boundaries`、工作区及已提交 feature range 的 `git diff --check` 均通过。
- 最终 working tree 的 `pnpm check:affected` 为 28/28 tasks：Workshop 524/524 files、4075/4075 tests，
  Cloudflare workflow 34/34、普通 workflow 8/8，lint、typecheck 与模块边界通过。
- 最终独立审查 PASS：首次复审发现 retained recovery 与 withdrawn source 未组合验证；补充 Worker
  正向回归后复审关闭，correctness、fixture 真实性与新增复杂度均通过。真实 SillyTavern/JS-Slash-Runner
  手工卸载、Controller readback 与最终 snapshot import 仍保留为非阻塞残余验证。

### Journey log

1. 从按钮条件追到 Projection 与 planner 共用的 aggregate closure gate，而 resolver/diff 已正确删除 package。
2. 保留唯一 `actual ∪ target` closure，把 readiness 收敛为 target-scoped evidence，没有创建 removal 特例路径。
3. 首轮独立审查发现 Ledger 多条目但 marker 仅部分可识别时会形成 partial source，并留下失去 ownership 的正文。
4. 将完整库存证明放回 installed-package-recognition owner，由 Actual 顶层诊断和 planner 两道边界复用；
   真实 Worker broken-marker 回归及直接 planner 回归先红后绿。
5. 复审确认 Controller 的合法分阶段写入还可留下“旧 Ledger A + 未纳管 marker B”；目标为空时，
   target-scoped readiness 会错误放行，但 planner 无法为 B 构造 source evidence。
6. recognition owner 提取单向 Ledger 覆盖原语：withdrawn package 继续要求双向 exact，跨 package 门禁
   只要求每个已识别 release/entry 都有 Ledger 所有权，不把 retained package 的缺失 marker 误判为不可恢复。
7. 最终独立审查重新覆盖 correctness、测试边界与新增复杂度；真实 Tavern 手工验收保留为非阻塞残余验证。

## [S1] Problem

Tavern 中精确匹配 CardManifest 的角色已经通过 Installation Ledger 持久记录某个扩展及其
条目库存。扩展从 Registry 撤回后只剩 package/version/artifact tombstone，不再提供
ReleaseDocument locator，因此重新读取只能把它识别为 `unverified-withdrawn`。

用户显式删除该扩展后，resolver 已经从目标方案中移除 package，统一差异也正确显示「将卸载」；
但 Worker 的单一 evidence closure 按 `actual release ∪ target release` 保留 source-only 的撤回
release，closure 的整体状态因缺少 ReleaseDocument 保持不完整。Projection 和 proposal apply
planner 又把这个整体状态误当成 target 证据状态，于是无法形成可应用 verdict，页面不显示
「应用到 SillyTavern」。

这混淆了两项不同证明：目标中保留或新增的 package 必须有完整签名 ReleaseDocument；已经由
Tavern Ledger 精确拥有、且只存在于 source 的 package 可以保留当前正文，并通过 target 缺失
表达删除，不需要已撤回的 ReleaseDocument。

## [S2] Design

### [S2.1] Target-scoped readiness

- 保留 Worker 当前唯一的 Registry-bound evidence closure，以及 `actual ∪ target` 的裁剪规则；
  不恢复 actual/proposal 双 closure，也不增加新的缓存或状态机。
- Projection 的 target evidence 判定只检查拟议目标：resolver 未完成时继续 no-verdict；每个
  target package 都必须是 available、具有精确 version，并在 closure 的已验证 releases 中存在。
  closure 可以同时带有 source-only 的 withdrawn gap；gap 不属于 target 时不得阻断 verdict。
- withdrawn/yanked package 仍不能留在有效 target，普通 ReleaseDocument 缺失、Registry 身份不符、
  解析未完成及现有 blocking diagnostics 继续失败关闭。仅删除 withdrawn source 不得把实际状态
  本身伪装为完整或可安装。

### [S2.2] One source-target apply path

- 普通 exact-card 删除继续产生现有 `source-target` capability 和唯一 apply plan，不扩大
  `package-removal` capability，也不增加 plan variant、协议版本、兼容 reader 或 Controller 分支。
- proposal target 构造不再要求整个 evidence closure 的聚合状态为 complete；它逐个验证所有 target
  release 的 Registry availability、artifact identity、ReleaseDocument 与条目闭包。缺少任一 target
  证据仍在 prepare 前失败。
- source 构造继续使用现有所有权边界：省略 withdrawn ReleaseDocument 的 package 必须与 Ledger 的
  marker/physical inventory 双向精确一致；同时，每个已识别 release 及其物理 entry 必须被当前 Ledger
  单向覆盖。Ledger 中缺失全部或部分 marker 的 retained package 仍可由当前 available 的签名 evidence
  恢复；未纳管 release、歧义、漂移或 withdrawn 库存不完整继续失败关闭。
- 被卸载的 withdrawn package 在 plan source 中存在、在 target 和 evidence transfer 中缺失；最终
  Controller 仍通过既有 source CAS、分阶段写入、完整 target readback 和 final snapshot import 完成删除。

### [S2.3] Regression boundary

- 使用真实 Preview Worker 动作链覆盖 exact Tavern snapshot：导入一个 Ledger-owned withdrawn package，
  完成可用 target release 水合，显式 remove 后得到 source-target capability，并能创建 source 含该
  package、target 不含该 package、且不传输其 ReleaseDocument 的 apply plan。
- 回归同时证明撤回条目不会冒充条目级 diff；缺少 retained target evidence、withdrawn package 仍留在
  target、或 source 没有精确 Ledger/marker inventory 时继续拒绝。
- 使用同一真实 Worker 动作链构造 Controller 可产生的跨 package `partial-apply`：Ledger 仍只包含
  withdrawn A，但 available B 的 Regex marker 已写入；删除 A 后必须保持 invalid 且不暴露 Apply。
- 测试断言 Worker 的公开 projection 与 apply-plan contract，不断言私有 helper、源码文本或 mock
  调用顺序；不在 React、Projection unit 和 Worker 三层重复同一成功断言。

## [S3] Out of Scope

- 不恢复已撤回 package、公开 ReleaseDocument locator、artifact 下载能力或新安装入口。
- 不改变 resolver 候选、withdraw/yank、依赖冲突、正文还原或 `unverified-withdrawn` 展示语义。
- 不改变 Tavern wire schema、Workshop/Scripts 独立发布边界、Controller mutation/readback、Ledger
  schema、数据库、Registry、R2、部署或发布流程。
- 不把普通 unsupported-card、混合 package/component/entry/body 调整提升为可应用状态。

## Tasks

- [x] T1: 建立 exact Tavern withdrawn removal 失败回归 — acceptance: 当前实现中，真实 Worker 动作链在删除后因 capability 缺失或 plan 不可创建而按预期失败，fixture 同时证明 source package 由 Ledger 精确拥有 (covers: S2.1, S2.2, S2.3)
- [x] T2: 将 readiness 与 planner 收敛到 target-scoped evidence — acceptance: 单一 closure 保持 actual 与 target release，source-only withdrawn gap 不阻断 exact target，所有 retained target release 仍逐项要求完整签名证据 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 完成安全边界与集成验证 — acceptance: Worker 回归生成唯一 source-target plan，withdrawn package 只存在于 source 且无 ReleaseDocument transfer；缺少 target evidence 或 source 精确所有权仍拒绝，相关测试、类型、lint 和模块边界检查通过 (covers: S2.2, S2.3; depends: T2)
- [x] T4: 关闭跨 package partial-apply 能力缺口 — acceptance: 任一已识别 release 未被当前 Ledger 单向覆盖时，withdrawn removal 通过现有 blocking diagnostic fail closed；retained Ledger package 的签名恢复路径不变，最终 working tree 验证与独立审查重新执行 (covers: S2.2, S2.3; depends: T3)
