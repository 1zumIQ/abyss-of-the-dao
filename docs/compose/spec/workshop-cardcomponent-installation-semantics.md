---
feature: workshop-cardcomponent-installation-semantics
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: 91df51e45..e5764bbaf
---

# Workshop CardComponent Installation Semantics

## Report

**What was built** — Workshop Local Preview 现在以 actual/proposal 集合 membership 作为唯一
安装事实，以 entry `enabled` 作为唯一运行时启停事实。普通 source-backed CardComponent 是不可被
resolver 静默卸载的 retained install root；Package 和 CardComponent 即使所有条目关闭也仍留在
安装闭包、满足依赖并参与冲突。CardManifest 只提供 available candidates，未解析进安装集合的
候选保持“未安装”，不会再伪装成 installed-but-disabled。主图只投影 proposed 安装集合，未安装
候选进入独立 inventory，entry/owner runtime actions 不调用 resolver，也不会改变安装 membership。

角色池 override 仍是唯一的受评审物理替换例外：八条可定位但局部修改或 mixed 的 Regex 归于
Legacy/Workshop 两个 reviewed peer 中证据更充分的 carrier，不产生 synthetic custom component，
也不会与另一个 peer 同时出现在主图。`custom` 是 carrier 上的内容状态，不是组件身份；无关求解
保留 carrier、正文和全部开关。Package 依赖或显式安装另一个 peer 时，resolver 在一个 proposal
transaction 中替换 carrier。apply plan 对 custom 或 reviewed peer replacement 生成完整八成员 CAS，
同时允许已经等于目标正文的成员留在组内；Scripts Controller 仍只执行一次物理
`regex_scripts` rewrite、持久化确认和完整 readback。自定义 carrier 的 enabled-only 修改只改
`disabled`，不覆盖正文或未知宿主字段。

**Delivery and verification** — `91df51e45..e5764bbaf` 是本次 amendment 的 reviewed
实现范围：`42096b1d1` 正交化 custom carrier/content/runtime，`e5764bbaf` 将 Workshop Tavern
session 原子 rebaseline 为 current-only Envelope v3，并删除 nullable source 与旧 v1/v2 reader。
test-first 先得到 carrier 旧语义 `6` 个失败和 wire 旧语义 `3` 个失败；修复后 carrier focused
回归 `113/113`，Catalog protocol `13/13`、Workshop apply-plan/Tavern bridge `40/40`、Scripts
Controller `34/34` 均通过。根级 `pnpm check` 为 `43/43`，实现提交的 affected gate 为
`42/42`，3434 个生产源 module boundaries 与 Cloudflare `5/5` build 均通过；Workshop 与 Wiki
targeted Vercel build、Scripts build 分别通过。两次根 Vercel 聚合仅被 Wiki 的 Google Noto font
瞬时获取失败中断，没有 source/compiler failure，因此不把聚合执行声明为 `5/5`。

真实 SillyTavern v3 只读验收中，`《道渊》v5.3` 只投影一个已安装的
`Workshop 角色池注入`：七个成员与 reviewed Workshop 一致、一个成员显示本地内容已修改，
Legacy 只在未安装 inventory，synthetic custom 标题为 `0`，待安装/移除均为 `0`。验收只点击
“读取当前角色”，没有执行 apply。全新独立 reviewer 对 spec compliance、correctness/data
integrity 和 codebase consistency 均给出 PASS，并确认旧 v2/null plan 已在 v3 decode 边界失败
关闭。没有 push、deploy、Registry/R2/DB/workflow 写入、Scripts release 或真实 Tavern mutation。

**Journey log**

1. 先把“安装、依赖、冲突”与“条目启用、停用”拆成正交契约，再拆分 CardComponent ownership，
   避免继续把 owner-level enabled 当成安装镜像。
2. 合并前先对齐 local-content-safety；冲突根因不是自定义正文，而是旧分支把同一组物理 Regex 投影
   成两个逻辑安装节点。
3. 合并后的 single-carrier 结构保留 targeted CAS、未知字段 round-trip 与单次宿主整表写入；本次
   amendment 进一步纠正 custom carrier 不能永远降级为 Legacy 的身份缺失。
4. 第一轮独立 review 发现 shared wire 仍把 `sourceComponentId: null` 当作合法当前输入；最终直接
   bump Envelope v3、收紧 opposite peer，并让旧 v1/v2/null/future 输入全部失败关闭。
5. current-only host bundle 与真实 Tavern 读取证明 custom Workshop 不再降级为 Legacy；全新 reviewer
   随后独立通过三项门禁，文档只在该结论之后标记 delivered。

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
- Character-injection binding separates carrier identity, member content match and installation
  membership. The group observation is `reviewed(componentId)` when all eight bodies match one
  reviewed peer, `custom(componentId)` when all eight physical locators are uniquely readable but
  at least one body differs, and `unavailable` only when the physical group cannot be targeted
  safely. `componentId` is always one of the reviewed Legacy/Workshop peers for an addressable
  observation; `custom` never erases it.
- The character-injection implementation group has exactly one installed carrier: the matching
  reviewed peer, or the closest reviewed peer for a custom observation. Exact source/generated
  member matches are counted independently; the greater count selects Legacy/Workshop, and a tie
  conservatively selects Legacy because Tavern stores no separate carrier marker. Only that
  carrier contributes actual/proposed entries, runtime status and graph membership. Each member is
  exact or modified relative to the selected carrier, so unaffected members keep exact facts and
  only divergent members receive warnings. Custom content does not create a synthetic component,
  a second logical peer node or a group-level blocking diagnostic.
- With Legacy recognized, Workshop remains an available uninstalled candidate. A package's
  explicit dependency may select Workshop and replace the replaceable Legacy preference. Without
  such a dependency or explicit component-install action, the proposal retains Legacy.
- Resolver selection may logically remove Legacy and install Workshop, but Tavern apply emits one
  atomic eight-member `builtinRegexChanges` rewrite over the existing locators, preserving the
  freshest `disabled` values and never materializing duplicate Regex rows.
- Keeping a custom carrier preserves every current Regex body. An enabled-only edit emits a
  field-only change under the existing member CAS. Selecting the other reviewed peer emits a
  complete eight-member replacement whose source carrier remains explicit even though its current
  bodies are custom; the target remains a reviewed Legacy or Workshop implementation.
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
  carrier is instead a replaceable preference: a custom observation prefers its inferred
  Legacy/Workshop carrier without claiming reviewed content, while a dependency may choose the
  other reviewed peer. Every addressable implementation group resolves to exactly one carrier,
  and mutual conflicts ensure no result can install both peers.
- Solver output contains only the selected installed component/package closure and load order. It
  never emits disabled owners or entry switches. TypeScript pre-publication resolution and the
  browser WASM adapter consume the same installation semantics.
- Remove disabled-dependency reasons and presentation. Presence, range, conflict, cycle, pin and
  exclusion diagnostics remain bounded and fail closed.

### [S4.2] Proposal ownership

- Proposal owns runtime entry migration. Existing entry switches carry by stable `entryId`, new
  package/component entries use authenticated defaults, and removed owners disappear from the
  proposed install set.
- A custom character-injection proposal starts with its inferred carrier and observed entry bodies.
  Resolver output or an explicit install action replaces that carrier in one transaction; it never
  appends a peer beside it. Unrelated resolution retains the custom carrier.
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
- A custom character-injection carrier keeps the reviewed component title (`原版角色池注入` or
  `Workshop 角色池注入`) and displays local modification only as status/diagnostics. The graph must
  never replace component identity with `角色池 Regex（本地自定义）`. If the proposal selects the
  other peer, the main graph displays that peer as the sole proposed carrier and the diff records
  the replacement; the actual custom carrier is not rendered as a second active node.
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
  with Workshop; seven exact Workshop members plus one local edit retain a custom Workshop carrier
  while a source-majority group retains Legacy; missing/duplicate locators are unavailable;
  runtime switch edits do not call or alter solver selection; custom enabled-only changes preserve
  bodies; and replacement generates exactly one eight-member physical rewrite with an explicit
  source carrier.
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

- [x] T9: Preserve carrier identity on custom observations — acceptance: every addressable custom
  observation carries exactly one reviewed component ID; Workshop-majority and Legacy-majority
  member evidence select the corresponding carrier, with a deterministic Legacy tie fallback
  (covers: S3.1)
- [x] T10: Propagate the custom carrier through installation and mutation — acceptance: actual,
  proposal and resolver preference retain the inferred carrier; enabled-only changes preserve
  content, while peer replacement records the explicit source carrier and remains one atomic
  eight-member rewrite (covers: S2.1, S4.1, S4.2, S5; depends: T9)
- [x] T11: Preserve CardComponent identity in every projection — acceptance: custom Workshop and
  custom Legacy nodes use their CardManifest display names, expose local modification as status,
  keep only the opposite peer in uninstalled inventory, and never display a synthetic custom title
  (covers: S3.1, S5; depends: T9, T10)
- [x] T12: Verify and independently review the amendment — acceptance: focused regressions,
  affected typecheck/lint/build and the real local Tavern flow pass; reviewer separately passes
  spec compliance, correctness and codebase consistency; no remote publication or Tavern mutation
  occurs (covers: S6; depends: T9-T11)
