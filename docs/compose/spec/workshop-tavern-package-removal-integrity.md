---
feature: workshop-tavern-package-removal-integrity
status: superseded
updated: 2026-08-24
branch: preview-cf
commits: c5c03963db043f4ae67bc20556486f920123fd42..c5c03963db043f4ae67bc20556486f920123fd42
superseded-by: workshop-conflict-recovery-apply
---

# Workshop Tavern Package Removal Integrity

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 历史交付记录：其中的 `resolved-target | package-removal` apply wire 与 Controller removal
> materializer 已由 [`workshop-conflict-recovery-apply.md`](./workshop-conflict-recovery-apply.md)
> 的完整 source → target plan 取代；本文后续内容仅保留当时问题、决策和验证证据，不再是当前架构事实源。

## Report

### What was built

Local Preview 现在把 Tavern Apply 能力作为 Projection 的单一 authority：普通可应用方案使用
`resolved-target`，`unsupported-card` 只有在真实 Tavern ledger-backed remove、无混合调整且无
blocking ownership/inventory diagnostic 时才暴露 `package-removal`。Picker 与 Worker 计划创建都消费
该 capability；package switch、component 与 Worker-owned package-content workspace 的任何真实 delta 都会
关闭 removal-only，unsupported remove 也不再依赖当前 Registry 是否仍列出被卸载 package。

Workshop Tavern apply plan 已原子重基线为 strict discriminated union。Removal plan 只允许同一
snapshot、Registry identity 与非空有序 remove IDs；Worker 响应在 schema 层固定 zero
ReleaseDocument，client 与 shared transport verifier 继续拒绝额外 document/artifact，并仍完整验证
signed RegistrySnapshot。Scripts Controller 从 fresh captured ledger 与 physical inventory 单调过滤目标，
保留 retained package 的正文、开关、顺序、component selection 与历史 Registry provenance，复用既有
CAS、empty-target reconciliation、写后回读和 final snapshot baseline。

撤销卸载继续使用既有 proposal/undo owner，但 `add-package` 已收敛为 actual-aware inclusion：actual 中
存在的 package 恢复 exact release、inventory 和实际开关；同 release/artifact/entry identity 的未水合
observed switch 也会携带原值而不被提升为 editable。首次安装与无法证明的 entry 仍使用 Release 默认值，
因此 `remove -> clear` 在无其它调整时回到零 diff。

角色 Avatar locator 的 rename/delete/reuse ownership 语义按本次产品决定完整保留；没有修改 binding、
character identity、rename/delete lifecycle、tombstone、清理或自动恢复路径。

### Verification

- 修复前回归：Proposal/Worker 聚焦套件按预期得到 2 failed / 59 passed，分别暴露 unsupported remove
  无 Apply capability 与 actual `false` 被 Release 默认 `true` 覆盖。
- 聚焦回归：Workshop 8 files / 129 tests、Scripts Controller 1 file / 57 tests；新增 workspace
  predicate 后又直接重跑 Projection/Worker 2 files / 40 tests；全部通过。
- 完整 workspace 单测：Workshop 510 files / 3964 tests、Scripts 48 files / 500 tests、Catalog
  30 files / 194 tests；全部通过。
- 三个相关 workspace 的 typecheck 与 lint 全部通过；module boundaries 通过 3461 production sources；
  `git diff --check` 通过。
- `pnpm check:affected`：38/38 Turbo tasks 通过；Workshop affected 346 files / 2956 tests，Workflow
  8/8、Cloudflare Worker 6 files / 18 tests 通过。
- `pnpm build:script` 与 `pnpm build:cloudflare` 通过；Cloudflare build 5/5 tasks。未部署、未发布、
  未写 Registry/R2/数据库或 Git 远端。
- Fresh independent review：PASS；reviewed range 为
  `c5c03963db043f4ae67bc20556486f920123fd42..working tree`。首次审查发现并阻断 package body workspace
  缺口，修复后两次复审均无剩余 Critical/High；最终复审额外覆盖正文/开关 predicate 分工和真实 Worker
  `apply-direct-switch` 路径。

### Journey log

1. 先用当前真实 Worker/Proposal 生命周期建立两个失败回归，确认问题分别属于 Apply capability/plan
   断链和 actual package 恢复语义，而不是按钮文案或 diff 展示。
2. 将 capability 放入 Projection，并让 UI 与 Worker 共用该决策；计划层没有把 unsupported-card
   整体提升为 valid，也没有让原始 proposal 假装包含 direct removal overlay。
3. 将跨 delivery-unit apply plan 重基线为两个 strict variants，并把 removal response 进一步收紧为
   schema-level zero ReleaseDocument；signed Registry proof 仍是所有计划的必经边界。
4. Controller 没有增加第二套 mutation pipeline，而是把 fresh ledger subtraction materialize 成既有
   `ResolvedApplyTarget`，继续复用 CAS、写入、empty target、回读和 final baseline owner。
5. 撤销卸载从 immutable actual 恢复 package，并只在 exact package/release/artifact/entry proof 下携带
   observed switch；interleaved edit 与连续 undo 回归证明动作边界没有被合并。
6. Fresh independent review 发现 removal-only 最初没有把 Worker-owned package body delta 纳入“无混合
   调整”证明；该路径会执行卸载却吞掉 retained package 的可见正文恢复意图，因此审查按 Critical 阻断。
7. 修复将 package-content inventory 改为 Projection capability 的必需输入：正文 diff 继续复用
   `contentChangedFromActual` predicate，removal-only 则以 workspace predicate 同时覆盖
   `contentChangedFromActual` 与 `switchChangedFromActual`。真实两包 Worker 回归证明混合正文或开关调整时
   create-plan 返回 `not-valid`，逐项撤销后 removal capability 与 zero-document plan 才恢复。
8. Controller partial-removal 回归进一步覆盖同次安装中的 Worldbook 与 managed Regex：目标 Regex 被删除，
   retained package 本地修改后的 Worldbook/Regex 正文、开关、物理 ID 与 ledger inventory 原样保留。
9. 全构建产生的 Catalog `generatedAt` 噪声已单独撤回，交付 diff 只保留本规格源代码、测试与架构登记。
10. 最终边界检查把 package-content workspace 的开关 delta 纳入 removal-only proof；Projection 纯回归与
    Worker 真实 `apply-direct-switch` 生命周期分别证明 predicate 与生产协议，随后全量门禁和 fresh review
    再次通过。

## [S1] Problem

Local Preview 已经允许用户在 `unsupported-card` 上移除实际安装的 package，并把 direct intent
正确投影为「将卸载」；但 Apply 能力与真实写入链路仍只接受完整 CardManifest proposal：

- Projection 始终把 `unsupported-card` 判为 no-verdict，Picker 因而不显示「应用到 SillyTavern」。
- Worker 即使收到直接创建计划的请求，也会先要求 applicable verdict，再把未包含 direct remove
  overlay 的原始 proposal 交给普通 planner。
- 普通 planner 还要求 exact CardManifest binding、完整 ReleaseDocument closure 和目标 component
  selection；这些事实在 `unsupported-card` 上按设计不存在。

因此用户能够成功发出、看到并撤销卸载意图，却永远不能删除 Tavern 中对应的 Worldbook、Regex
和 ledger inventory。

另一条独立的数据完整性错误发生在受支持角色卡上：actual package 被 remove 后，`clear` 被翻译为
通用 `add-package`。该动作当前无条件创建首次安装使用的空 package 占位；resolver 随后从空 entry
inventory 水合相同 ReleaseDocument，于是把本地开关恢复为 Release 默认值。用户看到的是「撤销卸载」，
实际却得到一个带额外 entry diff 的重建结果，之后任何正常 Apply 都可能写入未请求的开关变化。

## [S2] Design

### [S2.1] One apply capability with a strict removal-only mode

Local Preview Projection 继续作为 verdict、effective proposal、direct intent 与用户动作能力之间的唯一
消费边界。其 `capabilities` 增加严格的 Tavern apply capability：

- `resolved-target` 继续对应现有 exact CardManifest、applicable verdict 与完整 proposal apply。
- `package-removal` 只在可写的真实 Tavern snapshot 上成立，并同时要求：当前 card context 为
  `unsupported-card`；至少一个 committed direct intent 且全部为 `remove`；每个 ID 都来自同次
  snapshot 的实际 installation inventory；effective proposal 精确等于 actual packages 减去这些 ID；
  没有 entry/component/package-content workspace/built-in Regex/primary Worldbook 等其它变化；已经 hydration
  但正文与开关 proposal 分别和 actual 相同的 package 不算变化；ownership、inventory、host 与 resource diagnostics 均无
  blocking effect。
- 其它状态不提供 Apply。普通 no-verdict 不因本能力被整体提升为 valid；UI 与 Worker 都消费同一
  capability，不再各自从 verdict、按钮状态或裸 proposal 推断。

Unsupported remove/clear 的 authority 改为 Tavern snapshot 的 actual installation inventory，而不是
当前 Registry 是否仍列出该 package。Registry availability 继续约束新增、固定和切版，但不能撤销对
已经由 ledger 精确拥有内容的删除权限。`PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 的普通识别、刷新和 verdict
语义保持不变。

### [S2.2] Current-only discriminated apply-plan contract

共享 Workshop-to-Scripts apply plan 原子重基线为两个 strict variants：

- `resolved-target` 保留现有 `componentSelection`、`packages`、`builtinRegexChanges` 与
  `primarySwitches` 合同。
- `package-removal` 只携带 `snapshotId`、当次 `registry` identity 和非空、唯一、binary-sorted、
  有界的 `removePackageIds`。该 variant 不能携带 package target、component selection、开关变化、
  ReleaseDocument 或 artifact。

Removal-only 仍旁路传送并独立验证当次 signed RegistrySnapshot，包括签名、有效期、Index hash 与
byte length；它只是 zero ReleaseDocument / zero artifact apply，不是 zero Registry proof。Transport
verifier 必须拒绝 removal plan 携带任何 artifact，apply client 也必须拒绝 Worker 返回任何
ReleaseDocument transfer。

Apply plan、Workshop Tavern Envelope 与 Preview/apply Worker 协议属于同一未发布 Workshop 构建闭包；
producer、decoder、UI capability、client、bridge、shared verifier 与 Scripts consumer 一次更新到当前
版本，旧 plan shape 和旧/未来 Envelope 失败关闭，不保留 alias、兼容 reader、双写或可选字段分叉。

### [S2.3] Ledger-subtraction materialization in the Controller

Scripts Controller 为 `package-removal` 增加独立 materializer，但继续输出现有内部
`ResolvedApplyTarget`，从而复用唯一的 mutation 与 readback owner：

- 独立复验 remove IDs 非空、唯一，且全部存在于 fresh capture 的同一 installation ledger；Worker
  不能提供或覆盖 UID、Regex ID、正文、顺序或 retained package metadata。
- target packages 按 captured ledger 顺序做单调过滤；未移除的 managed Worldbook entries、Regex、
  开关、身份和顺序从 fresh physical capture 原样投影，移除项不进入 target。
- 既有 managed Regex removal、managed Worldbook replace、empty-target reconciliation 和 final snapshot
  import 路径保持唯一；删除最后一个 package 后只留下同一 binding 与空 ledger 控制容器，不新增
  删除 Worldbook、解绑角色或第二套卸载路径。
- valid component-selection sidecar 保留既有语义，只更新 installation revision 与 plan hash；capture
  中为 null 时继续省略，invalid 或 CAS 不一致时沿既有 ownership gate 失败关闭。
- retained release lock 来自经过 fresh inventory 校验的 captured ledger，因此新 ledger 保留原 registry
  provenance，仅过滤 packages、递增 revision 并写入新的 plan hash；当次 RegistrySnapshot 验证不能被
  错写成 retained historical content 的 provenance。

Prepare、apply-preflight、snapshot/installation revision CAS、Worldbook raw fingerprint、managed Regex
比较、character session pin、Registry freshness、分段写入确认、final ledger/component/inventory/readback
校验均不得放松。任何 drift 都必须在不继续写入的边界失败关闭。

### [S2.4] Actual-aware package restoration

`clear` following `remove` 继续走现有 proposal action、resolver、ReleaseDocument hydration、atomic commit
以及 Worker/domain 双 undo 栈；不增加 runtime 私有 package snapshot、全量 proposal rebase 或 undo
捷径。

Proposal domain 把 `add-package` 收敛为一条 actual-aware inclusion 语义：

- 目标仍存在于 immutable `state.actual.packages` 时，从现有 actual projector 恢复 exact version、
  artifact、availability、entry inventory、当前开关与 `provenance: actual`，并清除 hard exclusion。
- actual 中不存在时，才创建首次安装使用的 unresolved/user 空占位。
- exact Release hydration 在 current package 的 version 与 artifact 均和目标一致、entryId 与 kind
  相同且存在 boolean local value 时，也可携带 `source: actual` 的未水合已观测开关；该携带不把
  entry 提升为 editable。其它情况继续沿用既有 migration：可编辑的稳定 entryId 携带用户开关，
  新增或不可证明的 entry 使用 release default。

因此无其它调整的 `remove -> clear` 必须回到零 unified diff；若中间有其它 package/component/entry
修改，clear 只恢复目标 package，且后续逐步 undo 严格按 `clear -> 中间修改 -> remove` 的逆序恢复，
不会丢失或重排其它历史。

### [S2.5] Regression and verification boundary

回归先证明当前实现的两个真实断点，再覆盖最终跨层合同：

- Workshop domain/Worker：actual `enabled=false`、Release 默认 `true` 的 package 执行
  `remove -> clear` 后无 package entry diff，计划仍保留 `false`；未水合 exact actual switch 也在身份
  完全匹配时保留；interleaved edit 与连续 undo 只回退对应动作。
- Projection/Worker：unsupported snapshot 上只有 ledger-backed removes 时输出
  `package-removal` capability 与 plan，clear/undo 后能力消失；混入任意 switch/component 变化、未知
  remove ID、blocking diagnostic、普通文件 snapshot 或 stale revision 均失败关闭；对 retained package
  发起正文恢复或开关调整时 capability 消失且直接 create-plan 返回 `not-valid`，逐项撤销后能力恢复。
- Shared codec/verifier/client：两个 strict plan variants round-trip；空、重复、未排序 remove IDs、
  removal plan 的 full-plan 字段、ReleaseDocument 或 artifact 均被拒绝；valid signed RegistrySnapshot 加
  zero artifacts 成功，过期或签名错误仍失败。
- Scripts Controller：两个 package 中删除一个时仅删除其 Worldbook/Regex inventory并保留其余 target；
  删除最后一个时形成 canonical empty target；不存在 ID、inventory drift、invalid component selection、
  prepare 后 Worldbook/Regex/revision 漂移均在 mutation 前拒绝；final snapshot 精确反映过滤后的 ledger。
- Provider/UI：unsupported removal-only 显示并执行「应用到 SillyTavern」，无变化或混合变化不显示；
  Apply 成功后导入 Controller final snapshot，实际 inventory 与 intent 以新 baseline 收敛。

运行 focused domain/Worker/protocol/client/Provider/UI、shared Catalog verifier 与 Scripts Controller/owner
测试，再运行相关 workspace typecheck、lint、module-boundary、affected build/test 和 Cloudflare build
门禁。全部验证结束后才由 fresh reviewer 检查规格符合性、正确性与代码库一致性。

## [S3] Out of Scope

- 角色 avatar 改名后失去旧 ownership，以及删除后同名角色重新取得旧 ownership，是本次明确保留的
  产品语义；不修改 character binding schema、avatar 比较、rename/delete 生命周期，不新增 card
  marker、host incarnation、tombstone、自动解绑或恢复流程。
- 不把 `unsupported-card` 整体判为 valid，不允许新增、升级、固定版本、component/entry switch、
  built-in Regex 或 primary Worldbook 变化借 removal-only 绕过 CardManifest 合同。
- 不改变普通 `PACKAGE_RELEASE_NOT_IN_SNAPSHOT` 的 Registry 刷新/no-verdict 流程；本次只允许 ledger
  authority 删除已经安装的 package。
- 不改变已交付的 repair capability、package action selection、graph/diff continuity 或目录/Release
  按钮语义；本 feature 从这些现有投影继续闭合到 apply owner。
- 不删除 managed Worldbook、解绑角色卡或清除 installationId；空 ledger 仍是 canonical 卸载结果。
- 不部署、不发布、不写 Preview/Production、Registry、R2、数据库或 Git 远端。

## Tasks

- [x] T1: 建立两个 P1 的真实失败回归 — acceptance: Worker/Proposal 复现 `remove -> clear` 把本地 false 重置为 release true；unsupported remove 产生 visible intent 但无法得到 apply plan，且失败原因来自现有 capability/planner 断链 (covers: S1, S2.5)
- [x] T2: 收敛 actual-aware package inclusion 与 switch migration — acceptance: actual package clear 恢复 exact actual projection；同 release 的已观测开关在 hydration 后保持，首次安装、新 entry 与不可证明的 entry 仍用 release defaults，既有可编辑 entry 的迁移语义不变；interleaved undo 保持严格动作边界 (covers: S2.4, S2.5; depends: T1)
- [x] T3: 建立 removal-only capability 与 strict plan/protocol — acceptance: Projection、Picker 与 Worker 共享一种 apply capability；共享 plan discriminated union、Preview/Tavern/apply Worker current-only versions 和 producer/decoder 原子更新，非法或旧/future shapes 失败关闭 (covers: S2.1, S2.2, S2.5; depends: T1)
- [x] T4: 实现 Controller ledger-subtraction reconciliation — acceptance: removal materializer 只从 fresh captured ledger/physical inventory 过滤 target，保留 component/registry provenance 语义并复用既有 CAS、writes、empty target 与 final readback；drift 在写前失败关闭 (covers: S2.3, S2.5; depends: T3)
- [x] T5: 闭合 verifier/client/Provider/UI 与架构登记 — acceptance: removal plan 只接受 signed RegistrySnapshot 和 zero documents/artifacts；UI 能执行唯一 removal-only apply，成功导入 final baseline；schema-evolution 与本地配置文档记录 removal provenance/current-only versions (covers: S2.1-S2.3, S2.5; depends: T3, T4)
- [x] T6: 完成工程验证 — acceptance: focused regressions、相关完整套件、typecheck、lint、module boundaries、affected gates 与 Cloudflare build 在最终实现上通过，所有失败都有准确分类 (covers: S2.5; depends: T2-T5)
- [x] T7: 完成独立审查与交付记录 — acceptance: fresh reviewer 对全部 acceptance criteria、正确性和代码库一致性无未解决 critical finding；spec 记录 reviewed range、最终验证与 journey evidence (covers: S1, S2; depends: T6)
