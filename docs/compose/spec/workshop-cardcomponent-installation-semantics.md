---
feature: workshop-cardcomponent-installation-semantics
status: delivered
updated: 2026-08-22
branch: dev-cf
commits:
  - c8737b1799949bcc67ac9c3f19b967c8063ddf6b
  - 565894af320ffab1753091df9710d1bd423c0084
  - 24fa87c74328c5bcd304f4da4cb97176d574868f
---

# Workshop CardComponent Installation Semantics

## Report

已完成安装语义、CardComponent 边界、resolver、Local Preview、Tavern apply 与 Preview
交付的 current-only 原子重基线。最终唯一安装事实是 `actual/proposal` 的 component/package
collection membership；entry `enabled` 只表达运行时开关，owner 仅暴露派生的
`enabled | mixed | disabled | unknown` runtime status。CardManifest 只提供可用候选。因此 Tavern
识别到 Legacy 角色池时，Workshop 角色池只在 `availableComponents` 的未安装区出现，不会作为
“已安装但未启用”的占位节点；全部 entry 关闭也不会卸载 owner 或让依赖/冲突失效。

v49-v53 CardManifest 已按独立安装/替换生命周期重分组，保留全部 stable entry ID 和唯一 owner：
新增 `logic_review`、玄天/仙人两个 realm、对应两个 encounter 与 `character_creator`；MVU 收敛为
五项 Worldbook 与三项变量 Regex；两个 realm 不互相冲突，encounter 直接依赖对应 realm 与 MVU，
角色创建器直接依赖 MVU，内容包、MVU、逻辑审查、realm 与两个角色池实现都声明直接且真实的
core 安装依赖。五个版本的 component 数量分别为 9/10/10/15/15，27 个 reviewed entry 仅改变
component ownership/relations，源 entry 与正文 bytes 未改。

服务端 resolver 已 current-only 重基线为 V2，浏览器 Local Preview adapter 为 V3：请求只携带
retained installed roots、窄 implementation preference、package roots/pins/exclusions，输出只包含
selected component/package closure 与 load order。Legacy/Workshop preference 可被显式安装或
package dependency 合法替换，但未安装普通 built-in dependency 会失败关闭，不会把 Manifest
全目录默认安装。Proposal 独占运行时开关迁移；直接 entry/owner 开关不调用 solver，显式
`install-component` 才改变安装 membership。Graph、projection、interaction/detail 协议与 UI 已
同步 rebaseline：主图始终显示完整 proposed 安装图，未安装区由 Manifest candidate 与
actual/proposal 差集计算，pending install/removal 由 membership 差集计算，旧 owner `enabled`、
`alternative`、`inactiveComponents`、`applicationEffect` 和 disabled-dependency 语义均已删除。

Legacy 与 Workshop 仍是两个互斥逻辑 CardComponent，但共享同一组八条物理 Regex locator。
替换只生成八项 `builtinRegexChanges`，保留 UUID、script name、顺序、未知宿主字段与 proposal
目标开关；Scripts Controller 将八项内容/开关目标合并为一次完整 `regex_scripts` 数组 CAS rewrite，
再经过宿主持久化回读、Controller readback 和 ledger/final capture。不会向 Tavern 安装两组重复
Regex。已安装 implementation 的普通开关也会生成 enabled-only change；implementation replacement
可以在同一项 change 中组合目标正文与目标 enabled。为保持这条 producer/consumer 链 current-only，
Workshop/Scripts session Envelope 已原子升级为 V2，旧 v1 与未知未来版本都 fail closed；Tavern
durable ledger、Registry 与 Scripts release metadata 的独立历史读取边界没有被放宽。

独立审查首次发现一个 Major：当 proposal 保留当前 Legacy/Workshop implementation 时，apply-plan
会提前跳过该组件，导致角色池运行时开关被静默丢弃；替换路径也错误复用了 actual enabled。
提交 `24fa87c74` 从 owner 边界修复了同实现 enabled-only change 与替换+目标开关的统一生成路径，
并补齐共享协议和真实 Controller apply/readback 回归。相同审查者随后对
`565894af3..24fa87c74` 复核，67/67 个窄测试通过，最终 verdict 为 `PASS / No findings`。

本地验证全部通过：Catalog Data manifest 校验与 304 项测试（303 passed、1 skipped）；Local
Preview actual/binding/proposal/resolver/graph/session/apply focused suites；共享 Tavern codec 13/13；
Workshop apply/bridge/provider 64/64；Scripts Controller/host 53/53；catalog、catalog-data、Workshop、
Scripts typecheck/lint；Resolver WASM；3434 个 production source 的 module boundaries；完整
`pnpm check`（43/43 tasks，Workshop 498 files/3823 tests、Scripts 442、Catalog 189）；
`pnpm build:cloudflare` 与 `pnpm build:vercel`。修复提交的 pre-commit affected suite 另行通过
42/42 tasks；Cloudflare Preview deploy dry-run 也在任何远端写入前通过。

Preview 已按 fail-closed 原子窗口完成交付：Scripts immutable release
`20260822132625-24fa87c` 指向完整 Git SHA
`24fa87c74328c5bcd304f4da4cb97176d574868f`，latest purge/verify 成功；Workshop Cloudflare
deployment `ab7efc8f-d236-493c-8b09-fefbfd95aa61` 的 100% version 为
`726e7fa2-5ff1-4697-abbd-e5c1e0a064d6`；Registry 从 generation 2 原子切换到 generation 3，
Index SHA-256 为 `ed50cd6d06d22ebba3aefcff33a9ab044010c5db10ed895e7b4077efd95d0e7c`。
公开 Index 实际下载 721930 bytes 且 hash 与 signed pointer 完全一致，包含 v49-v53 的
9/10/10/15/15 components；Workshop health 返回 204、`X-Daoyuan-Zone: workshop`，不可变
Controller asset 返回 200 与 immutable cache header。

本次没有可用的受信 SillyTavern session，因此未声称完成真实宿主点击/apply 验收；本地测试已覆盖
真实 owner-bridge/Controller mutation 与 readback 边界。未执行 Preview DB/R2 destructive
rebaseline、Workflow reset/replay 或 Registry rebuild；必要的 Scripts CDN 与 signed Registry
对象写入仅发生在 Preview。Production 未访问、未修改、未部署。

## [S1] Problem

Workshop Local Preview currently uses an owner-level `enabled` aggregate for two unrelated
facts: whether a CardComponent or PackageRelease is installed in Tavern, and whether any of
its entries are active at runtime. CardManifest binding projects every catalog component into
`actual`, including the unmaterialized Workshop character-injection candidate; the proposal,
resolver, dependency graph and UI then preserve that false installation fact as an inactive
alternative. Consequently a Legacy installation can make Workshop look installed-but-disabled,
and disabling all entries can remove an actually installed owner from dependency and conflict
analysis.

The same conflation is repeated in the TypeScript resolver, browser WASM adapter, proposal
entry-policy transport, graph root selection, `applicationEffect`, and post-apply baseline
acceptance. Dependencies and conflicts therefore describe activation rather than physical
installation, while component selection and runtime switches can silently change one another.
This also prevents the reviewed v5.3 CardComponent ownership from being split along coherent
functional lifecycles without inheriting the same ambiguity.

Workshop has not launched. All Workshop-owned producers, consumers, generated Registry bytes,
and the session-scoped Workshop/Scripts Tavern envelope can be atomically rebaselined. The final
implementation must retain no historical reader, alias, compatibility field, dual state or
staged migration for the contracts changed by this feature.

## [S2] Installation and activation contract

### [S2.1] One installation fact

- CardManifest is the catalog of available CardComponent definitions for one exact core. It is
  not an installed-state projection.
- `actual.components` contains only components whose complete physical implementation is
  recognized in the current Tavern snapshot. `proposal.components` contains only the component
  set that should be installed after a successful apply. Collection membership is the sole
  installation fact; no owner-level boolean mirrors it.
- `actual.packages` contains recognized installed PackageReleases and `proposal.packages`
  contains the desired installed PackageRelease set. A package with every entry disabled remains
  installed.
- Entry `enabled` values are runtime activation only. Owner runtime status is a derived
  `enabled | mixed | disabled | unknown` summary and is never written back as installation state.
- An available Manifest component absent from both actual and proposal is uninstalled. A
  proposal-only owner is pending installation; an actual-only owner is pending removal. Partial,
  ambiguous or mixed physical evidence is a blocking/unverified installation diagnostic and
  must not be represented as either implementation being installed.

### [S2.2] Installation-only relations

- `dependencies` require the target component or exact PackageRelease to be installed with a
  compatible version. Runtime-disabled entries still satisfy an installation dependency.
- `conflicts` prohibit two matching installed nodes from coexisting. Disabling entries never
  resolves a conflict; the user or an authorized implementation replacement must remove one
  installed owner.
- The selected dependency graph contains every proposed installed component and package,
  regardless of runtime entry state. Load order is an installation/load relation and follows the
  same selected closure.
- Entry activation edits do not invoke the dependency solver, do not alter the selected closure,
  and do not create installation undo semantics. They remain ordinary proposal mutations and
  are applied only after the existing prepare/CAS/readback gates succeed.
- Runtime profile invariants such as Xuantian-versus-Immortal activation are diagnostics or
  configuration-helper behavior. They are not CardComponent conflicts and do not remove either
  physically installed realm component.

## [S3] CardManifest and CardComponent boundaries

### [S3.1] Recognized installation and exclusive implementation

- Source-backed components are installed when every reviewed member has a unique usable locator;
  exact or content-modified bodies retain installation identity, while missing or ambiguous
  members fail closed for that component.
- The character-injection implementation group has exactly one recognized installed owner when
  all eight reviewed physical Regex locators match either the Legacy or generated Workshop
  implementation. Binding keeps one group-level physical mapping and projects entries only for
  the installed owner; `alternative` is removed as an actual-entry status.
- With Legacy recognized, Workshop remains an available uninstalled candidate. A package's
  explicit dependency may select Workshop and replace the replaceable Legacy preference. Without
  such a dependency or explicit component-install action, the proposal retains Legacy.
- Resolver selection may logically remove Legacy and install Workshop, but Tavern apply emits one
  atomic eight-member `builtinRegexChanges` rewrite over the existing locators, preserving the
  freshest `disabled` values and never materializing duplicate Regex rows.
- No package-content scan, implicit Character dependency, generic JSON patch framework, or new
  built-in ownership ledger is introduced.

### [S3.2] Reviewed functional split

Rebaseline all supported CardManifests consistently where the stable entries exist. Keep the MVU
status-bar component and unrelated Wiki script out of this feature. The reviewed ownership is:

- `daoyuan.core`: required card/core identity root.
- `daoyuan.worldbook.core`: remaining source-backed Worldbook fallback.
- `daoyuan.worldbook.core.mvu`: existing five MVU Worldbook entries plus the three variable-update
  Regex entries; install-depends directly on core.
- `daoyuan.logic_review`: `合理性审查` plus `不输出思考`; install-depends on core.
- `daoyuan.realm.xuantian`: the Xuantian aggregate and its reviewed `getwi` targets;
  install-depends on core.
- `daoyuan.realm.immortal`: the Immortal aggregate and its reviewed `getwi` targets;
  install-depends on core. The two realm components do not conflict.
- `daoyuan.encounter.xuantian` and `daoyuan.encounter.immortal`: the corresponding dynamic
  encounter entry; each install-depends on its realm component and MVU.
- `daoyuan.character_creator`: `开局创造人物2`; install-depends on MVU and has no realm hard
  dependency.
- `daoyuan.regex.core`: only the remaining unspecialized Regex entries.
- `daoyuan.聚宝乾坤` and `daoyuan.桃花灼灼`: source-backed content packs with a direct core
  dependency.
- Legacy and Workshop character injection: direct core dependencies and mutual physical-install
  conflicts as the one reviewed replaceable implementation group.

Every managed entry retains its stable `entryId` and has exactly one component owner. Component
boundaries are justified by one coherent physical install/replace lifecycle, one independent
runtime activation unit, or one meaningful dependency target; source storage type, naming prefix
and version batch are not boundaries.

## [S4] Resolver and proposal rebaseline

### [S4.1] Solver contracts

- Replace `enabledComponentIds`, `disabledComponentIds`, `disabledPackages`, owner `enabled`, and
  resolver `entryPolicies`/`entryStates` with a current-only install request: exact core identity,
  retained installed components, narrow replaceable implementation preferences, proposed package
  roots/candidate preferences, pins and explicit package exclusions.
- The catalog remains the source of all available component/package candidates. A request no
  longer enumerates every Manifest component and the adapter no longer requires request IDs to
  equal the Manifest inventory.
- Retained components plus actual/user package selections are hard installation roots. Session
  solver-added packages remain removable when no root needs them. A replaceable implementation
  preference is retained when unconstrained, but is not a hard root; a dependency may choose one
  reviewed peer. Every active implementation group resolves to exactly one reviewed peer, while
  mutual conflicts ensure no result can install both.
- Solver output contains only the selected installed component/package closure and load order. It
  never emits disabled owners or entry switches. TypeScript pre-publication resolution and the
  browser WASM adapter consume the same installation semantics.
- Remove disabled-dependency reasons and presentation. Presence, range, conflict, cycle, pin and
  exclusion diagnostics remain bounded and fail closed.

### [S4.2] Proposal ownership

- Proposal owns runtime entry migration. Existing entry switches carry by stable `entryId`, new
  package/component entries use authenticated defaults, and removed owners disappear from the
  proposed install set.
- Runtime actions operate on installed/proposed owners only: owner activation sets all entries to
  off or restores reviewed defaults; individual entry actions edit one entry. Neither action
  changes component/package membership or calls the resolver.
- Explicit component installation addresses an available candidate. For the reviewed injection
  group it replaces the current peer in one proposal transaction; unsupported ordinary built-in
  installation remains unavailable rather than inventing a generic writer.
- Resolver commit validates retained roots, hard pins/exclusions, replaceable-group membership,
  versions and hydrated release identities before atomically replacing proposal installation
  selections. Failed, incomplete or stale results commit no partial closure.
- Successful Tavern apply accepts the already-applied install set and entry switches as the new
  baseline and clears history; it never derives installation membership from entry activation.

## [S5] Projection, UI and apply behavior

- The main graph is the proposed installed dependency graph. Runtime-disabled nodes remain visible
  and participate in relations; their badge reports runtime status only.
- Replace the inactive-alternative inventory with an uninstalled-components inventory derived
  from `Manifest candidates - actual/proposal installation`. It shows Workshop as uninstalled
  while Legacy is installed, and vice versa after successful replacement.
- Pending install/removal comes from actual/proposal set difference. Remove `applicationEffect`
  and all copy that says disabling every entry will remove a component.
- Node and entry inspectors distinguish absent installed content from exact/modified/unverified
  content. An uninstalled candidate has no installed entry status; a pending replacement can show
  its reviewed next content without claiming an alternative is already present.
- Apply planning compares actual and proposal membership plus entry switches. Package install,
  update and removal semantics remain ledger-owned; the built-in injection group remains the
  narrow reviewed physical rewrite exception. Existing fresh snapshot, mutation latch, CAS,
  full-table Regex replacement, Worldbook persistence confirmation and readback gates are not
  weakened.

## [S6] Rebaseline, documentation and verification

- Bump every changed cross-worker/cross-realm schema version and update all producers/consumers in
  one checkout. Delete old readers, defaults, aliases, optional compatibility fields and legacy
  fixtures for these Workshop-only contracts. Unknown/stale versions fail closed.
- Regenerate CardManifests and Registry projection fixtures. Regenerate resolver WASM artifacts
  only if its wire/kernel bytes changed; otherwise verify the existing current wire and integrity
  output remain reproducible.
  Update `workshop-card-components.md`, `workshop-local-configuration-preview.md`,
  `workshop-content-platform.md`, and schema-evolution facts so current architecture no longer
  describes activation as graph participation.
- Focused regression proves: Legacy installed/Workshop uninstalled; all-off installed owner still
  satisfies dependencies and still conflicts; a Character package dependency replaces Legacy
  with Workshop; mixed injection content installs neither; runtime switch edits do not call or
  alter solver selection; apply generates exactly one eight-member physical replacement.
- Run catalog manifest validation/build, resolver TypeScript and WASM suites, Local Preview domain/
  Worker/view-model/UI tests, shared Tavern codec and Scripts Controller tests, affected workspace
  typecheck/lint, module boundaries, full `pnpm check`, and both platform builds where the changed
  delivery-unit boundary requires them.
- After local verification and independent review, publish a new Preview Registry generation and
  deploy/release only the Preview Workshop/Scripts units required by the changed runtime bytes.
  Rebaseline Preview database/R2/workflows only if fresh preflight proves their stored contract or
  publication closure requires mutation; do not perform unrelated destructive work. Verify public
  Registry/deployment identity and the real SillyTavern flow when an accessible trusted session is
  available. Production remains untouched.

## [S7] Out of Scope

- No Production deploy, Registry mutation, R2/database operation or Scripts production release.
- No automatic dependency inferred from Character entries and no per-character mass component
  split before the random-pool token-to-entry-to-component runtime projection exists.
- No generic install framework for arbitrary built-in Worldbook/Regex content, no duplicate
  built-in Regex rows, and no new persistent mirror of installation state.
- No redesign of MVU status-bar or Wiki script behavior.
- No relaxation of independently persisted Tavern durable-ledger readers already required by its
  launched host lifecycle; only the session-scoped Workshop Tavern envelope is current-only here.

## Tasks

- [x] T1: Rebaseline reviewed CardManifest ownership and installation relations — acceptance: all
  supported manifests validate with unique entry ownership, the functional split in S3.2, direct
  truthful install dependencies, non-conflicting realm components, and exactly one Legacy/
  Workshop physical implementation group (covers: S2.2, S3.1, S3.2)
- [x] T2: Replace resolver activation contracts with installation selection — acceptance: both
  TypeScript and WASM paths accept retained components/replaceable preference/package roots with no
  owner enabled/disabled or entry policy fields; all-off installed nodes still satisfy dependencies
  and participate in conflicts; obsolete readers/reasons are absent (covers: S2.2, S4.1; depends: T1)
- [x] T3: Rebuild binding and actual state around recognized installation — acceptance: actual
  contains only recognized installed components, Legacy recognition leaves Workshop in available
  uninstalled inventory, generated recognition reverses that state, and mixed/custom evidence
  installs neither while preserving blocking diagnostics (covers: S2.1, S3.1; depends: T1)
- [x] T4: Refactor proposal and runtime actions — acceptance: proposal membership alone expresses
  desired installation; entry/owner activation edits preserve membership without solver work;
  explicit or dependency-selected implementation replacement is atomic, validated, undoable and
  uses reviewed defaults for newly installed entries (covers: S2.1, S4.2; depends: T2, T3)
- [x] T5: Rebuild graph, diff, inspector and apply projection — acceptance: every proposed installed
  owner appears in the relation graph regardless of runtime switches; uninstalled and pending
  states derive from set differences; no inactive-alternative/application-effect semantics remain;
  Legacy-to-Workshop emits one exact eight-member physical rewrite (covers: S5; depends: T4)
- [x] T6: Atomically rebaseline schemas, generated artifacts and architecture facts — acceptance:
  changed wires have one current writer/reader and reject stale versions, CardManifest/Registry/WASM
  artifacts are regenerated, and owning architecture docs state installation-only relations and
  activation-only switches without contradictory current guidance (covers: S6; depends: T1-T5)
- [x] T7: Complete local and cross-delivery verification — acceptance: focused behavioral suites,
  catalog build/validation, resolver WASM integrity, Workshop/Scripts/catalog typecheck and lint,
  module boundaries, full check and required platform builds pass with command evidence (covers:
  S6; depends: T6)
- [x] T8: Complete independent review and Preview delivery — acceptance: reviewer separately passes
  spec compliance, correctness and codebase consistency with no unresolved critical finding; fresh
  preflight determines and executes only necessary Preview Registry/deployment/release/rebaseline
  operations, and public/real-host evidence is recorded without Production mutation (covers: S6;
  depends: T7)
