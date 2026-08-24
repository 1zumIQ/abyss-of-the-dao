---
feature: workshop-conflict-recovery-apply
status: in-progress
updated: 2026-08-25
branch: preview-cf
base: e411f9ffd9f8885475f35de79a94e0e3ef981dd7
prior-commits: 67964513ad1ded85ae7d2a46be824b57a1bc0577..8c2d5dcde3d4444bd594f7435b244aa3774e235c
commits:
---

# Workshop source → target 应用收敛

## Report

## [S1] Problem

Workshop 在冲突恢复后已经能够应用真实 Tavern 状态，但当前模型为“proposal target”之外又维护
actual/proposal 两条 ReleaseDocument closure，并为尚未进入 ledger 的 Regex 额外定义
`unmanagedRegexRemovals`。Controller 随后为这条特殊协议单独执行制品物化、prepare/apply 两次解析、
CAS 与 final-readback 库存推断。相同的 source、target 与所有权事实被拆成多个互相校验的表示，既放大了
状态空间，也让最终错误容易被错误归因到世界书。

本次重构要删除这条平行状态机。应用计划必须完整表达本次 Workshop 可控范围内的 source 与 target；
缺少 ledger 但具有签名证据的本地内容只是 source 中的一种所有权来源，退出 target 即自然删除，不再拥有
独立的移除协议或 Controller 分支。成功只能由权威回读的规范化状态与完整 target 相等来判定。

## [S2] Design

### [S2.1] One current-only source/target contract

- Tavern apply wire 只保留一种 `source-target` plan。`source` 完整描述当前 package 库存、组件选择以及
  本次涉及的 Card Regex/主世界书开关；`target` 完整描述应用后的对应状态。package 从 source 存在、
  target 缺失即可表达删除，包括 ledger-owned、首次纳管和 unsupported-card 的纯移除。
- package release 在 source/target 中使用稳定的逻辑身份与 entry 库存；target entry 额外声明
  `preserve-current` 或 `restore-signed` 正文意图。Worker 不传 Tavern Regex ID、世界书 UID 或本地正文，
  这些宿主身份仍只由 Controller 在可信边界内解析。
- 根级 `evidence` 是本次 plan 唯一的签名 release 证据集合。它覆盖所有需要证明签名正文或首次纳管
  所有权的 source/target release；ledger 已足以证明、且只需保留当前正文的 release 不重复携带制品。
  evidence release 必须属于 source/target 并受统一 release/entry/byte budget 约束。
- Workshop 尚未发布：Tavern Envelope 与 apply Worker Envelope 原子 rebaseline 到唯一当前版本，旧
  resolved-target/package-removal shape、旧字段、别名、迁移和历史 reader 全部删除。

### [S2.2] One runtime evidence closure

- Worker 只持有一个 Registry-bound evidence closure。导入实际状态时建立 source evidence；proposal
  水合时把新证据合入并立即裁剪为“当前 actual release ∪ 当前 proposal release”，因此同一 package
  升级可以同时保留 source/target 两个版本，但撤销或再次求解不会积累历史 release。
- actual projection、proposal defaults、正文意图与 apply plan 都从这一 closure 选择自己需要的 release；
  action checkpoint 和 undo 也只保存这一份 closure。删除 `actualClosure`、proposal `closure` 双字段及其
  同 Registry 交叉校验。
- evidence 的合并、裁剪和等价比较由 ReleaseDocument closure 领域函数统一负责，并继续执行当前
  Registry identity、release 数、规范字节与 entry 总量限制；不增加缓存层、后台同步或兼容分支。

### [S2.3] Prepare once, compare source once

- Controller 在 prepare 中独立验证 RegistrySnapshot、Index、ReleaseDocument 与 artifact，然后只执行
  一次物化，编译为一个 `PreparedMutation`：规范化 source、精确宿主 target、分阶段 mutation、目标 hash
  与回读 scope。Regex ID/世界书 UID 只在这里分配并固定。
- source 物化统一处理 ledger-owned 与“签名 marker + 完整 observable 正文”两种来源。所有可解析的
  Workshop marker 必须被 source 完整覆盖；歧义、正文漂移、重复身份或无法安全删除的宿主内容均在任何
  写入前失败。该规则不再产生 `unmanagedRegexRemovals` 或另一套 materialize/CAS/readback。
- 用户确认后重新捕获 fresh 状态，并用相同 scope 规范化；只有 fresh source 与 prepared source 完全
  相等、角色和 Registry authority 仍有效时才开始写入。apply 阶段不再次物化 target、不重新分配身份、
  不用第二个 resolved hash 反推一致性。

### [S2.4] Staged persistence and partial apply

- SillyTavern 没有跨 Regex、世界书与角色绑定的原子事务，因此保留分阶段持久化：角色 Regex → 主世界书
  开关 → managed Worldbook（正文、binding、ledger、component selection）→ 首次角色绑定。
- ledger 是最后一个 managed Worldbook commit 中的控制记录，保存 installation identity、revision、
  Registry、完整目标 hash 与 package/entry 物理库存；它不复制世界书或 Regex 正文，避免第二事实源。
- 首个成功 mutation 后的任何失败继续报告 `partial-apply`、清空旧 capture，并要求重新读取；首个 mutation
  前的 CAS 冲突仍报告 stale。prepare、取消后重试、terminal outcome 去重与 Registry freshness 均保留。

### [S2.5] One normalized final target

- prepare 生成的完整宿主 target 同时定义唯一 readback scope：角色绑定、完整 managed Worldbook、所有
  Workshop package-marker Regex、本次 Card Regex，以及本次主世界书条目。每个 slot 都有明确目标值；
  source-only 内容在 target 中自然不存在。
- 写入后只进行一次权威 capture，把同一 scope 规范化后与 prepared target 做 canonical equality。
  不再分别检查“移除 Regex 是否消失”“ledger 库存是否有效”“component selection 是否相等”等条件来
  推断成功；任何不等统一是 final snapshot mismatch。
- 相等时返回该 final snapshot 的 canonical bytes，并由 Workshop 导入为下一次 source/CAS baseline；
  本地导入失败不得否定已经确认的 Tavern 持久化结果。

### [S2.6] Verification boundary

- 最窄回归覆盖：单一 plan schema 与 budget、evidence closure 合并/裁剪、source-target 删除/首次纳管、
  prepare 后漂移在首写前被 CAS 拒绝、阶段写入 partial、完整 target 回读不等失败、成功后第二次 no-op
  应用以及取消后重试。
- 完整工程验证覆盖 Catalog protocol、Workshop Local Preview、Scripts Tavern、typecheck、lint、模块边界
  与 fresh Preview script build。真实 Chrome + SillyTavern 旅程使用现有角色完成冲突恢复、应用、回读、
  第二次应用，并核对 ledger、世界书、Regex 和组件激活状态。

### [S2.7] Ownership convergence merge amendment

- 合并 [simplification-ownership-convergence.md](./simplification-ownership-convergence.md) 的全部已交付 owner
  收敛；非 Tavern 交叉面继续由该规格与七份 Implemented ADR 拥有，本规格只裁决两轮重构重叠的
  Workshop Preview/Tavern 数据流，不复制第二份实现或兼容层。
- package command transient state 归每个 `WorkshopPreviewReactStore` session；Preview Worker browser view
  只投影生产消费者所需的 analysis/projection、package intent direction 与 card status/core version。
  Worker 内部 single evidence closure、求解、checkpoint/undo、apply plan 与完整 diagnostics 不因 browser
  projection 收缩而删除。
- 两支都曾把不同 strict shape 命名为 Tavern Envelope v10；组合后的唯一 current shape 原子重基线为
  Envelope v11。writer 只写 v11，reader 只接受 v11，v1-v10 与未知未来版本失败关闭，不增加 reader、
  alias、默认字段、migration 或双写。Preview Worker 保持 v12，Tavern apply Worker 保持 v3。
- v11 `apply-state` 只携带 phase，关闭权限由共享 phase predicate 唯一推导；
  `modal-state.dismissible` 继续独立拥有 recovery、terminal settlement 与 host mutation 权限。
  该 wire 简化不得改变完整 source-target、单一 evidence、prepare once、fresh source CAS、分阶段写入、
  partial apply、final normalized target equality 或 terminal replay/ACK。

## [S3] Out of Scope

- 不改变 resolver 冲突选择策略、CardManifest、package 内容语义、SillyTavern adapter 公共能力或用户界面
  交互；本次只收敛 plan、证据所有权、Controller prepare/apply/readback 数据流。
- 不把整个角色卡、无关 Regex 或无关世界书复制进 plan/ledger；source/target 的“完整”指本次 Workshop
  可控且会参与 CAS/写入/回读的完整 scope，未涉及内容继续原样保留。
- 不为无法由 ledger 或当前签名材料证明的本地内容建立猜测、名称相似度、回滚事务或自动接管。
- 不修改 Registry、发布数据、数据库、R2、远端对象，不 push、不部署、不发布 Scripts。

## Tasks

- [x] T1: 原子 rebaseline source/target 与 evidence 协议 — acceptance: wire 只接受一种 source-target plan，
  完整 source/target、唯一 evidence、统一 budget 均由当前 schema 验证；旧 plan kind 与
  `unmanagedRegexRemovals` 在生产源码和 fixtures 中无命中 (covers: S2.1)
- [x] T2: 收敛 Worker evidence 所有权与 plan 生成 — acceptance: runtime/checkpoint/undo 只持有一个
  evidence closure；proposal 改变后证据精确等于 actual ∪ target；普通应用与 unsupported-card 移除均
  生成同一种 plan，取消后可重复生成完整 transferable bytes (covers: S2.2; depends: T1)
- [x] T3: 重构 Controller 为一次 prepare 与一次 source CAS — acceptance: prepare 一次生成固定宿主 target
  和 mutation；fresh source 漂移在首写前拒绝；apply 不再重新 materialize，且没有未纳管 Regex 或
  package-removal 独立分支 (covers: S2.3, S2.4; depends: T1)
- [x] T4: 收敛 final readback 为完整 target equality — acceptance: 一次 final capture 的规范化结果必须等于
  prepared target；删除旧库存特例核对，source-only package 自然消失，成功 snapshot 可直接成为下一次
  baseline (covers: S2.5; depends: T3)
- [x] T5: 完成分层与真实宿主验收 — acceptance: 聚焦回归、相关工作区全测、类型/ lint /模块边界、fresh
  Preview build 通过；真实 Tavern 完成 conflict → apply → readback → no-op second apply，fresh reviewer
  对规格符合性、正确性和代码库一致性无未解决 critical finding (covers: S2.6; depends: T2, T4)
- [x] T6: 合并 ownership convergence 的已交付 owner 变更 — acceptance: dev-cf 的 session owner、
  consumer-shaped Worker view、module-boundaries family、shared virtualizer、Catalog image 与 Registry
  canonical owner 等非重叠收敛完整进入当前分支，未引入旧 wrapper、重复 state 或未授权外部写入
  (covers: S2.7)
- [x] T7: 原子统一交叉协议与运行时 — acceptance: shared Tavern 只接受 v11 source-target + phase-only
  apply-state，Preview Worker 为 v12，apply Worker 为 v3；Controller、host、bridge、Provider 与 Worker
  同时保留 source-target 全部不变量，生产源码无 V2 apply plan、双 closure、unmanaged removal 或
  apply-state dismissible mirror (covers: S2.1, S2.2, S2.3, S2.4, S2.5, S2.7; depends: T6)
- [ ] T8: 完成合并后全量验证与独立审查 — acceptance: 聚焦交叉回归、相关 workspace 全测、根 check、
  Cloudflare/Vercel build、fresh Preview script build 与必要真实 Tavern 旅程通过；fresh reviewer 对完整
  merge range 的 spec compliance、correctness 与 codebase consistency 无未解决 critical finding
  (covers: S2.6, S2.7; depends: T7)

## Journey Evidence

- 在 `http://127.0.0.1:8000` 的真实 SillyTavern 中读取《道渊》v5.3 当前状态；初始角色池为
  “Workshop 角色池注入”，“原版角色池注入”为替代方案。
- 选择“原版角色池注入”后，Workshop 生成 1 个角色池切换、8 个目标 entry 的完整 source/target plan；
  用户确认后应用成功，重新读取显示原版为当前方案、Workshop 仍在其他角色池方案中，待处理调整为 0。
- 对已收敛状态再次应用，确认框显示无待处理调整；应用和重新读取均成功，current、alternative 与
  pending 状态没有漂移。
- 反向选择 Workshop 方案并再次应用、重新读取；最终恢复初始 Workshop current，原版仍作为可操作的
  alternative 保留，待处理调整为 0，页面无失败提示。
- 旅程结束时 Chrome error/warning 日志为空。测试没有 push、部署、发布或修改远端 Registry/数据库/R2。

## Verification Evidence

- 聚焦回归：Scripts Tavern host 25/25 通过；Workshop apply Worker protocol 1/1 通过。其中新增回归真实覆盖
  terminal-ready 已发出、replay handshake 前发生 iframe load、随后仍可得到完全相同 terminal 并 ACK。
- Catalog：32 个测试文件通过、1 个跳过；303 个测试通过、1 个跳过。
- Scripts：48 个测试文件、510 个测试全部通过。
- Workshop：Rust resolver 7 个测试通过；510 个测试文件、3979 个单元测试通过；workflow 8/8；
  Cloudflare Workers 6 个测试文件、18 个测试通过。
- 根 `pnpm check`：47/47 tasks 成功，覆盖受影响 workspace 的 typecheck、lint、测试和模块边界。
- `pnpm build:cloudflare` 与 `pnpm build:vercel` 均为 5/5 tasks 成功；
  `pnpm build:script --channel preview --app-origin http://127.0.0.1:3001` 退出码为 0。
- 实现修正提交的 pre-commit gate 为 38/38 tasks 成功；受影响 Workshop suite 为 346 个测试文件、
  2971 个测试通过。`git diff --check` 通过。

## Review Evidence

- 独立 reviewer 首轮审查 `05d02c235bc590928c3c86ecfac467a9c5d59db4..e91a86ee8d6a64b604d8783e3b554b5c150ccd54`
  时阻断了 terminal replay 前 iframe load 会进入普通重连、两处现行架构文档仍声称 apply 重新物化 target/hash、
  缺少真实冲突 E2E，以及 apply Worker 私有 codec 的 V2 残留命名。
- `8c2d5dcde3d4444bd594f7435b244aa3774e235c` 修复全部四项：以 mutation latch 区分初始双 load 与 terminal
  replay、增加能区分修复前后行为的回归、修正文档、统一 V3 命名，并补齐真实双向冲突旅程。
- 同一 reviewer 随后复审精确区间
  `05d02c235bc590928c3c86ecfac467a9c5d59db4..8c2d5dcde3d4444bd594f7435b244aa3774e235c`，
  对规格符合性、正确性、安全性、数据完整性、回归风险、可维护性和过度设计逐项确认，最终结论为
  **PASS**；Critical、High、Medium、Low 均无 finding，必须修复项为 none。
