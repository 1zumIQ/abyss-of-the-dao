---
feature: workshop-cardcomponent-installation-semantics
status: delivered
updated: 2026-08-22
branch: dev-cf
commits: cc460d18a..5c80d2d92
---

# Workshop CardComponent Installation Semantics

## Report

**What was built** — Workshop Local Preview 现在以 actual/proposal 集合 membership 作为唯一
安装事实，以 entry `enabled` 作为唯一运行时启停事实。普通 source-backed CardComponent 是不可被
resolver 静默卸载的 retained install root；Package 和 CardComponent 即使所有条目关闭也仍留在
安装闭包、满足依赖并参与冲突。CardManifest 只提供 available candidates，未解析进安装集合的
候选保持“未安装”，不会再伪装成 installed-but-disabled。主图只投影 proposed 安装集合，未安装
候选进入独立 inventory，entry/owner runtime actions 不调用 resolver，也不会改变安装 membership。

角色池 override 仍是唯一的受评审物理替换例外：八条可定位但局部修改或 mixed 的 Regex 归于一个
source-backed Legacy carrier，不产生 synthetic custom component，也不会与 Workshop peer 同时出现在
主图。无关求解保留 carrier、正文和全部开关；Workshop Character Package 的安装依赖或显式安装
Workshop 时，resolver 在一个 proposal transaction 中替换 carrier。apply plan 对 custom/mixed 或
reviewed peer replacement 生成完整八成员 CAS，同时允许已经等于目标正文的成员留在组内；Scripts
Controller 仍只执行一次物理 `regex_scripts` rewrite、持久化确认和完整 readback。自定义 carrier 的
enabled-only 修改只改 `disabled`，不覆盖正文或未知宿主字段。

**Delivery and verification** — `5c80d2d92` 是真实双父 merge，父提交为当前语义基线
`9f1b16f67` 与 `preview-cf@678e0b836`。focused Catalog/Workshop 回归为 `13/13` 与 `182/182`；
merge pre-commit affected gate 为 `42/42`，根级 `pnpm check` 为 `43/43`，CardManifest 可重现
校验、3434 个生产源 module boundaries、Cloudflare `5/5` build 和 Vercel `5/5` build 均通过。
全新独立 reviewer 对 spec compliance、correctness/data integrity/atomic Tavern mutation 和
current-only codebase consistency 均给出 PASS；唯一 Low 是交付状态尚未回填，本次文档收尾将其
闭合。没有 push、deploy、Registry/R2/DB/workflow 写入、Scripts release 或真实 Tavern mutation；
真实受信 SillyTavern 会话仍是上线前 host acceptance 边界。

**Journey log**

1. 先把“安装、依赖、冲突”与“条目启用、停用”拆成正交契约，再拆分 CardComponent ownership，
   避免继续把 owner-level enabled 当成安装镜像。
2. 合并前先对齐 local-content-safety；冲突根因不是自定义正文，而是旧分支把同一组物理 Regex 投影
   成两个逻辑安装节点。
3. 合并采用一个 custom Legacy carrier 加一个 available Workshop candidate，并保留 targeted CAS、
   未知字段 round-trip 与单次宿主整表写入。
4. test-first 回归先复现协议拒绝 mixed replacement 和真实 Worker 只识别一个成员，随后以完整链路
   修复并通过两套平台构建。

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

The `preview-cf` local-content-safety amendment correctly preserves locally edited Regex bodies,
but it predates this installation model and projects both logical implementation peers as graph
participants. A custom source observation can therefore appear beside a dependency-selected
Workshop implementation even though the two nodes address the same eight physical Regex rows.
The merge must retain the targeted mutation and CAS safety while restoring one physical
installation carrier and one proposed implementation selection.

## [S2] Installation and activation contract

### [S2.1] One installation fact

- CardManifest is the catalog of available CardComponent definitions for one exact core. It is
  not an installed-state projection.
- `actual.components` contains only components whose complete physical implementation is
  recognized in the current Tavern snapshot. `proposal.components` contains only the component
  set that should be installed after a successful apply. Collection membership is the sole
  installation fact; no owner-level boolean mirrors it.
- A uniquely located source-backed CardComponent remains installed when some or all of its entry
  bodies are locally modified. Modified content is an observation and warning, not an uninstall
  signal. CardComponents outside the reviewed replaceable implementation group are retained
  installation roots because Workshop does not own their physical lifecycle; dependency solving
  cannot silently remove them.
- `actual.packages` contains recognized installed PackageReleases and `proposal.packages`
  contains the desired installed PackageRelease set. A package with every entry disabled remains
  installed.
- Entry `enabled` values are runtime activation only. Owner runtime status is a derived
  `enabled | mixed | disabled | unknown` summary and is never written back as installation state.
- An available Manifest component absent from both actual and proposal is uninstalled. A
  proposal-only owner is pending installation; an actual-only package owner is pending removal.
  Ordinary actual CardComponents remain retained. Missing, duplicate or unreadable physical
  locators are unavailable installation evidence and fail closed; readable local body changes do
  not.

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
- Character-injection binding separates member content match from installation membership. The
  group observation is `reviewed(componentId)` when all eight bodies match one reviewed peer,
  `custom` when all eight physical locators are uniquely readable but at least one body differs,
  and `unavailable` only when the physical group cannot be targeted safely.
- The character-injection implementation group has exactly one installed carrier: the matching
  reviewed peer, or the source-backed Legacy carrier for a custom observation. Only that carrier
  contributes actual/proposed entries, runtime status and graph membership. Custom members use
  ordinary exact/modified entry facts and member-level warnings; they do not create a synthetic
  component, a second logical peer node or a group-level blocking diagnostic.
- With Legacy recognized, Workshop remains an available uninstalled candidate. A package's
  explicit dependency may select Workshop and replace the replaceable Legacy preference. Without
  such a dependency or explicit component-install action, the proposal retains Legacy.
- Resolver selection may logically remove Legacy and install Workshop, but Tavern apply emits one
  atomic eight-member `builtinRegexChanges` rewrite over the existing locators, preserving the
  freshest `disabled` values and never materializing duplicate Regex rows.
- Keeping the custom Legacy carrier preserves every current Regex body. An enabled-only edit emits
  a field-only change under the existing member CAS. Selecting a different reviewed peer emits a
  complete eight-member replacement whose source implementation is explicitly unknown when the
  observed bodies are custom; the target remains a reviewed Legacy or Workshop implementation.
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
- Retained CardComponents plus actual/user package selections are hard installation roots.
  Session solver-added packages remain removable when no root needs them. The character-injection
  carrier is instead a replaceable preference: a custom observation prefers its source-backed
  Legacy carrier without claiming reviewed content, while a dependency may choose one reviewed
  peer. Every addressable implementation group resolves to exactly one carrier, and mutual
  conflicts ensure no result can install both peers.
- Solver output contains only the selected installed component/package closure and load order. It
  never emits disabled owners or entry switches. TypeScript pre-publication resolution and the
  browser WASM adapter consume the same installation semantics.
- Remove disabled-dependency reasons and presentation. Presence, range, conflict, cycle, pin and
  exclusion diagnostics remain bounded and fail closed.

### [S4.2] Proposal ownership

- Proposal owns runtime entry migration. Existing entry switches carry by stable `entryId`, new
  package/component entries use authenticated defaults, and removed owners disappear from the
  proposed install set.
- A custom character-injection proposal starts with the one source-backed carrier and its observed
  entry bodies. Resolver output or an explicit install action replaces that carrier in one
  transaction; it never appends a peer beside it. Unrelated resolution retains the custom carrier.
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
- A custom character-injection carrier is displayed as one locally modified component. If the
  proposal selects Workshop, the main graph displays Workshop as the sole proposed carrier and the
  diff records the replacement; the actual custom carrier is not rendered as a second active node.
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
  with Workshop; one or several locally modified members retain one Legacy carrier and remain
  editable; missing/duplicate locators are unavailable; runtime switch edits do not call or alter
  solver selection; custom enabled-only changes preserve bodies; and replacement generates exactly
  one eight-member physical rewrite.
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
- No automatic cleanup of source-backed CardComponents that are absent from a package dependency
  closure, and no synthetic local-custom component ID or third implementation peer.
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
  contains one source-backed carrier for an addressable custom role-pool group, exposes only
  member-level modified warnings, keeps the peer in available inventory, and represents
  missing/duplicate/unreadable groups as unavailable without a synthetic component (covers: S2.1,
  S3.1; depends: T1)
- [x] T4: Refactor proposal and runtime actions — acceptance: proposal membership alone expresses
  desired installation; ordinary CardComponents remain retained roots; a custom implementation is
  one replaceable Legacy preference; entry/owner activation edits preserve membership without
  solver work; and explicit or dependency-selected replacement is atomic, validated and undoable
  (covers: S2.1, S4.1, S4.2; depends: T2, T3)
- [x] T5: Rebuild graph, diff, inspector and apply projection — acceptance: every proposed installed
  owner appears once regardless of runtime switches; custom content has one source-backed owner;
  no inactive-alternative/application-effect semantics or duplicate injection node remains;
  enabled-only custom edits preserve bodies; and custom/Legacy-to-Workshop emits one exact
  eight-member physical rewrite (covers: S3.1, S5; depends: T4)
- [x] T6: Atomically rebaseline schemas, generated artifacts and architecture facts — acceptance:
  changed wires have one current writer/reader and reject stale versions, CardManifest/Registry/WASM
  artifacts are regenerated, and owning architecture docs state installation-only relations and
  activation-only switches without contradictory current guidance (covers: S6; depends: T1-T5)
- [x] T7: Complete local and cross-delivery verification — acceptance: focused behavioral suites,
  catalog build/validation, resolver WASM integrity, Workshop/Scripts/catalog typecheck and lint,
  module boundaries, full check and required platform builds pass with command evidence (covers:
  S6; depends: T6)
- [x] T8: Complete independent review and local merge delivery — acceptance: reviewer separately
  passes spec compliance, correctness and codebase consistency with no unresolved critical finding;
  the feature document records the integrated range and no push, deploy, Registry publication or
  Tavern mutation is performed without a separate request (covers: S6; depends: T7)
