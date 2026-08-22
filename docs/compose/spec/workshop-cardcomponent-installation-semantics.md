---
feature: workshop-cardcomponent-installation-semantics
status: in-progress
updated: 2026-08-22
branch: dev-cf
commits:
---

# Workshop CardComponent Installation Semantics

## Report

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
- [ ] T8: Complete independent review and Preview delivery — acceptance: reviewer separately passes
  spec compliance, correctness and codebase consistency with no unresolved critical finding; fresh
  preflight determines and executes only necessary Preview Registry/deployment/release/rebaseline
  operations, and public/real-host evidence is recorded without Production mutation (covers: S6;
  depends: T7)
