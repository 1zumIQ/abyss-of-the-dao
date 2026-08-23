---
feature: workshop-cardcomponent-installation-semantics
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: 4ae6aabfb5f9603807d4b90e95a75f79d6067e14..afb85c7dc60ac586e344ed43fac57a9c5680df01
---

# Workshop CardComponent Installation Semantics

## Report

Delivered ordinary CardComponent logical uninstall across the complete Local Preview lifecycle.
Package removal still deletes Workshop-owned content through the package Installation Ledger;
omitting a safely addressable ordinary CardComponent now keeps its built-in rows and targets every
reviewed member off. The reviewed character-injection peer remains the only exclusive physical
implementation replacement and still rewrites its existing eight Regex carriers atomically.

The disabled `DaoYuan Workshop · Installation Ledger` entry now also carries one independent,
current-only component-selection v1 sidecar. Exact-current empty selection is authoritative,
missing selection bootstraps from the current card, and a core/CardManifest mismatch discards every
old optional component ID before the normal current resolver runs. No component-state migration,
legacy component reader, dual write, alias, or separate upgrade engine was added. Existing package
ledger v1-v3 readers and package ownership semantics remain unchanged.

Resolution now keeps packages, required components, explicit intent, pins, and exclusions hard
while attempting ordinary installed components as bounded soft retention preferences. Therefore a
package conflict can close an ordinary component, while a current dependency can select an
addressable all-off component and restore its reviewed defaults. The hard solve, implementation
completion, and all soft attempts share one request-level duration/iteration budget and recheck
cancellation between kernel calls. After import hydration, the client reuses the normal repair
action once only for a final repairable verdict, explicit package intent, or a reset component
selection; incomplete/network states remain explicit retries.

Delivery commits:

- `a03ff0a1763990bb48c9df785cb38b362a0d2173` — introduced the current selection contract,
  resolver/application semantics, projection/UI alignment, documentation, and regressions.
- `afb85c7dc60ac586e344ed43fac57a9c5680df01` — closed upgrade/all-off and shared-budget edges,
  then simplified mismatched-core behavior to current-only reset and reconcile.

Verification evidence:

- Focused Workshop lifecycle regression: 4 files, 97 tests passed.
- Independent-review focused checks: Scripts durable state/Controller 41 tests and Catalog Tavern
  protocol 14 tests passed in addition to the 97 Workshop tests.
- Workshop typecheck and full Workshop lint passed; `git diff --check` passed.
- Final `pnpm check` passed all 47 tasks, including 508 Workshop files / 3918 tests, 8 workflow
  tests, 18 Cloudflare Worker tests, 3458 production-source module-boundary checks, and 7 resolver
  Rust tests.
- `pnpm build:cloudflare` and `pnpm build:vercel` each passed all 5 tasks.
- The final commit hook independently passed all 50 affected tasks and again passed 508 Workshop
  files / 3918 tests.

Journey evidence:

1. Static lifecycle tracing showed the original asymmetry: physically recognized ordinary
   components were hard solver roots, while only the character-injection group had an explicit
   replaceable implementation and materialization path.
2. The implementation separated logical selection from physical addressability, reused the normal
   resolver for close/enable/dependency decisions, and kept lifecycle-specific materialization in
   apply planning rather than teaching the solver how Tavern rows are deleted or switched.
3. First independent review found two material edges: a reset/exact-empty selection could leave a
   physically re-enabled ordinary component on, and every soft attempt received a fresh solver
   budget. Apply planning was broadened to close every safe proposal-absent ordinary current
   component, and the adapter was changed to one request-shared monotonic budget with per-attempt
   cancellation checks.
4. The upgrade path was then deliberately simplified: mismatched core/CardManifest selection no
   longer migrates stable optional IDs. It resets them and performs one ordinary current repair
   after release hydration, reducing compatibility surface while preserving compatible package
   resolution.
5. A second independent read-only review of
   `4ae6aabfb5f9603807d4b90e95a75f79d6067e14..afb85c7dc60ac586e344ed43fac57a9c5680df01`
   reported no findings and confirmed both earlier findings, package ownership, reviewed role-pool
   replacement, current-only reset, exact-empty authority, and non-recursive repair guards.

Verification and review were local only. No Registry publication, deployment, Scripts release,
database/R2 mutation, or real Tavern host write/readback was performed. Real-host behavior remains
covered by the existing Controller, codec, apply-plan, CAS, and readback tests rather than a live
mutation in this delivery.

## [S1] Problem

Workshop Local Preview currently makes every physically recognized ordinary CardComponent a hard
resolver root. A PackageRelease that explicitly conflicts with the built-in MVU status bar is
therefore unsatisfiable even though the component is safely switchable and the desired Tavern
effect is simply to turn that built-in feature off before installing the package. The resolver can
replace the reviewed character-injection peer only because that one group has a dedicated
implementation preference and physical rewrite path.

The product contract is different for the three node lifecycles. Removing a PackageRelease from
the selected closure uninstalls Workshop-owned entities. Removing an ordinary source-backed
CardComponent logically uninstalls it by turning every reviewed member off while leaving the
built-in rows physically present. Changing the character-injection implementation still rewrites
one reviewed eight-member physical carrier. The solver should select one compatible closure; the
apply owner should materialize each omitted node according to its lifecycle.

Logical CardComponent selection must survive a reload without treating entry activation as the
only membership fact. Several published cores contain ordinary components whose reviewed defaults
are entirely off, so an enabled selection cannot be recovered from switches alone. The existing
package Installation Ledger must keep its durable ownership schema and historical readers
unchanged. A new current-only component-selection sidecar in the same disabled control entry may
record logical selection without becoming package ownership or introducing a new historical
reader lineage.

Character upgrades must prefer a painless reconcile without migrating old component intent. A
component-selection sidecar produced for another core or CardManifest resets optional membership
to empty; the existing resolver then evaluates the current CardManifest and compatible
PackageReleases from that clean component baseline. An empty package ledger or missing sidecar also
must not block. Blocking belongs to an unsatisfiable current dependency graph, an unsafe physical
binding, or an invalid current sidecar—not merely to an older core or Registry identity.

## [S2] Installation and activation contract

### [S2.1] One installation fact

- CardManifest is the catalog of available CardComponent definitions for one exact core. It is
  not an installed-state projection.
- Physical addressability and logical installation are separate. A source-backed component is
  addressable only when every reviewed member has one safe binding. `actual.components` and
  `proposal.components` contain the logically selected components; an addressable but unselected
  ordinary component remains an available installation candidate with observed member facts.
- The current-only component-selection sidecar is the durable membership fact for ordinary
  components. Its selected IDs do not claim physical ownership. A selected component may have a
  runtime summary of `enabled`, `mixed`, or `disabled`; locally modified bodies remain observations
  and warnings rather than install or uninstall signals.
- `actual.packages` contains recognized installed PackageReleases and `proposal.packages`
  contains the desired installed PackageRelease set. A package with every entry disabled remains
  installed.
- An ordinary component owner-level close is a logical uninstall action: it removes the component
  from the proposed selected set and targets every reviewed member off. Owner-level enable selects
  the component and restores reviewed defaults. Individual entry edits remain runtime-only and do
  not rewrite membership even if they happen to leave every member off.
- The character-injection group remains an exclusive implementation selection. Its reviewed or
  closest custom carrier is derived from the eight physical Regex bodies and is never represented
  by the ordinary component-selection sidecar.
- Missing, duplicate or unreadable locators make an ordinary candidate unavailable and fail closed
  if the current closure needs it. Readable local body changes do not remove addressability.

### [S2.2] Installation-only relations

- `dependencies` require the target component or PackageRelease to be selected at a compatible
  version. A selected runtime-disabled owner still satisfies the relation.
- `conflicts` prohibit two matching selected nodes from coexisting. Existing ordinary components
  are retention preferences rather than hard roots, so a package root may omit a conflicting
  ordinary component. The materializer then closes that component and persists its absence from
  logical selection; it does not delete built-in rows.
- The selected dependency graph contains every proposed installed component and package,
  regardless of runtime entry state. Load order is an installation/load relation and follows the
  same selected closure.
- Required core, actual/user package roots, hard pins and the current explicit add/enable action
  remain hard intent. Session solver-added packages and existing ordinary components are soft
  retention preferences. Explicit component close becomes a hard component exclusion; explicit
  component enable becomes a hard root for that action. Preference attempts are deterministic and
  reuse the existing solver instead of introducing a second dependency engine.
- When a dependency selects an addressable but currently unselected ordinary component, proposal
  restores its reviewed defaults and apply persists it as selected. If the current package roots,
  explicit component intent and their dependency closure remain incompatible, the result is
  unsatisfiable and no partial close/install proposal is committed.
- Individual entry edits and package runtime activation do not call the resolver. Ordinary
  component owner activation does, because it changes logical membership.
- Runtime profile invariants such as Xuantian-versus-Immortal activation are diagnostics or
  configuration-helper behavior. They are not CardComponent conflicts and do not remove either
  physically installed realm component.

### [S2.3] Current-only selection, reset and empty state

- The disabled `DaoYuan Workshop · Installation Ledger` control entry carries a second extra value
  with a new current-only v1 codec. It records `installationId`, ledger `revision`, `planHash`, exact
  `coreVersion`, exact `cardManifestHash`, and the stable selected ordinary component IDs. The
  package ownership envelope and its decoder remain byte-for-byte and semantically unchanged.
- A current exact sidecar is authoritative. An exact empty selected-ID array means all optional
  ordinary components are intentionally unselected; it is not a missing-state fallback.
- A missing sidecar—including a missing or empty package Installation Ledger—bootstraps once from
  the current exact CardManifest: required core is selected, addressable ordinary components with
  at least one active member are selected, all-off ordinary components remain available but
  unselected, and the implementation carrier is recognized independently. A successful apply
  writes the first exact sidecar.
- A valid sidecar naming another core or CardManifest is not migrated. All old optional component
  IDs are ignored, current required components form the clean baseline, and implementation identity
  is re-observed from the new card. After ReleaseDocument hydration, the client automatically
  invokes the ordinary repair action once for this reset. It also follows the existing canonical
  repair capability when a missing sidecar or package ledger projects a final unchecked current
  dependency failure; incomplete/network states remain explicit retries. Installed package
  releases remain preferences against the current pinned
  Registry, so compatible newer releases may be selected unless the user hard-pinned an exact
  version. This reuses the normal resolver and does not introduce an upgrade engine or historical
  component reader.
- Old Registry generation, old core identity, missing sidecar and an empty package inventory do not
  themselves block. Current dependency/range/conflict failure, an unavailable component required
  by the current closure, ambiguous package ownership, or malformed/unknown-future sidecar bytes do.
- Every successful apply writes the complete current sidecar with the same revision and `planHash`
  as the package ledger and verifies both after readback. No v0/legacy component-selection reader,
  alias, optional version field, dual write or background migration is introduced.

## [S3] CardManifest and CardComponent boundaries

### [S3.1] Recognized installation and exclusive implementation

- Source-backed components are addressable when every reviewed member has a unique usable locator;
  exact or content-modified bodies retain physical identity, while missing or ambiguous members
  fail closed for that candidate. Logical installation comes from the current sidecar/bootstrap
  selection, not locator presence alone.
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
- The current-only ordinary component-selection sidecar records logical membership only. It never
  enters package inventory, claims built-in ownership, or replaces reviewed implementation binding.
  No package-content scan, implicit Character dependency or generic JSON patch framework is added.

### [S3.2] Reviewed functional split

Keep the reviewed ownership of all supported CardManifests unchanged. The MVU status bar is an
ordinary source-backed component covered by the logical uninstall contract; the unrelated Wiki
script remains outside this feature. The reviewed ownership is:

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

- Rebaseline the current-only resolution request around exact current core identity, hard required
  components, addressable ordinary component preferences/exclusions, narrow implementation
  preferences, package roots/candidate preferences, pins and package exclusions. Do not overload
  entry activation or package ownership to carry component intent.
- The current CardManifest remains the source of all component candidates. Only physically
  addressable ordinary candidates and reviewed implementation peers are installable; an old
  sidecar ID cannot synthesize a node absent from the current Manifest.
- Required components plus actual/user packages remain hard roots. Existing ordinary selections
  are attempted as deterministic soft roots after the package closure, so package/component
  conflicts can close the component without weakening package intent. Explicit component enable
  is a hard root and explicit close is an exclusion. Session solver-added packages remain removable
  when no root needs them.
- The character-injection carrier remains a replaceable preference: a custom observation prefers
  its inferred Legacy/Workshop carrier without claiming reviewed content, while a dependency may
  choose the other reviewed peer. Every addressable implementation group resolves to exactly one
  carrier, and mutual conflicts ensure no result can install both peers.
- Solver output contains only the selected installed component/package closure and load order. It
  never emits disabled owners or entry switches. TypeScript pre-publication resolution and the
  browser WASM adapter consume the same installation semantics.
- Presence, range, conflict, cycle, pin and exclusion diagnostics remain bounded and fail closed.
  Preference rejection is not itself an error when the hard current closure resolves; the omitted
  ordinary component appears as a pending logical close in the proposal diff. The hard solve,
  implementation completion and every ordinary retention attempt share one request-level iteration
  and monotonic duration budget and recheck cancellation before starting another kernel call.

### [S4.2] Proposal ownership

- Proposal owns runtime entry migration. Existing entry switches carry by stable `entryId`, new
  package/component entries use authenticated defaults, and removed owners disappear from the
  proposed install set.
- A custom character-injection proposal starts with its inferred carrier and observed entry bodies.
  Resolver output or an explicit install action replaces that carrier in one transaction; it never
  appends a peer beside it. Unrelated resolution retains the custom carrier.
- Ordinary component owner activation is resolver-backed membership intent: close removes the
  component and targets every entry off; enable selects an addressable candidate and restores
  reviewed defaults. Individual entry actions and package owner activation remain direct runtime
  edits. Required core cannot be closed.
- Explicit component installation addresses an available candidate. Ordinary source-backed
  candidates reuse their existing physical bindings; the reviewed injection group replaces its
  current peer in one proposal transaction. No generic built-in row creator is introduced.
- Resolver commit validates hard component/package intent, exclusions, current addressability,
  replaceable-group membership, current versions and hydrated release identities before atomically
  replacing proposal selections. Failed, incomplete or stale results commit no partial closure.
- Successful Tavern apply accepts the already-applied install set and entry switches as the new
  baseline and clears history. Subsequent capture reads current component selection from the
  verified sidecar rather than rebuilding it from runtime status.

## [S5] Projection, UI and apply behavior

- The main graph is the proposed selected dependency graph. Selected runtime-disabled nodes remain
  visible and participate in relations; addressable unselected ordinary components stay in the
  uninstalled inventory.
- A custom character-injection carrier keeps the reviewed component title (`原版角色池注入` or
  `Workshop 角色池注入`) and displays local modification only as status/diagnostics. The graph must
  never replace component identity with `角色池 Regex（本地自定义）`. If the proposal selects the
  other peer, the main graph displays that peer as the sole proposed carrier and the diff records
  the replacement; the actual custom carrier is not rendered as a second active node.
- Replace the inactive-alternative inventory with an uninstalled-components inventory derived
  from `Manifest candidates - actual/proposal installation`. It shows Workshop as uninstalled
  while Legacy is installed, and vice versa after successful replacement.
- Pending install/removal comes from actual/proposal set difference. Ordinary actual-only
  components are presented as pending close rather than physical deletion; PackageRelease removal
  remains an uninstall. Owner-level close copy must not be confused with individual entry switches.
- Node and entry inspectors distinguish absent installed content from exact/modified/unverified
  content. An uninstalled candidate has no installed entry status; a pending replacement can show
  its reviewed next content without claiming an alternative is already present.
- Apply planning compares the current Manifest's safely addressable ordinary components against
  proposal membership plus entry switches. Every ordinary component absent from proposal emits
  exact all-off targets even when it was already absent from actual, closing card-upgrade or host
  drift that physically re-enabled a logically uninstalled member; an addressable proposal-only
  component emits reviewed default targets. Package install/update/removal remains ownership-ledger
  managed, and the injection group remains the narrow reviewed physical rewrite exception.
- The apply plan carries the complete current component selection and CardManifest identity.
  Scripts writes its current-only sidecar into the same ledger control entry and verifies matching
  installation ID, revision, `planHash`, current card identity and selected IDs after readback.
  Existing fresh snapshot, mutation latch, CAS, full-table Regex replacement, Worldbook persistence
  confirmation and partial-failure reporting are not weakened.

## [S6] Rebaseline, documentation and verification

- Bump changed current-only Worker/session contracts and update all producers/consumers in one
  checkout. The new sidecar starts at v1 and accepts only current v1; missing sidecar is an explicit
  bootstrap state, while malformed and unknown-future bytes fail closed. Do not change the package
  ownership ledger version or add any component-selection historical reader.
- CardManifest ownership and Registry artifacts remain unchanged unless implementation evidence
  proves a generated contract must be re-emitted. Regenerate resolver WASM artifacts only if its
  wire/kernel bytes change; otherwise verify current integrity remains reproducible. Update
  `workshop-card-components.md`, `workshop-local-configuration-preview.md`,
  `workshop-content-platform.md`, `workshop-daoyuan-card-integration.md`, and schema-evolution facts.
- Focused regression proves: a MOD conflict closes an ordinary status-bar component and resolves;
  a dependency selects an addressable off component and restores defaults; explicit close/enable
  calls the resolver while entry switches do not; current exact empty selection remains empty;
  missing sidecar and empty ledger bootstrap; old-core sidecar resets optional selection and
  automatically reconciles compatible package releases against the new Manifest/Registry;
  logically absent components re-enabled by a new core are physically re-closed; preference
  attempts share one bounded request budget and stop between attempts on cancellation; only a
  current unsatisfiable closure or unsafe binding blocks; role-pool custom carrier/replacement and
  package removal behavior do not regress.
- Run catalog manifest validation/build, resolver TypeScript and WASM suites, Local Preview domain/
  Worker/view-model/UI tests, shared Tavern codec and Scripts Controller tests, affected workspace
  typecheck/lint, module boundaries, full `pnpm check`, and both platform builds where the changed
  delivery-unit boundary requires them.
- Verification and independent review are local only. No Registry publication, deployment, Scripts
  release or real Tavern mutation is authorized by this feature workflow.

## [S7] Out of Scope

- No Production deploy, Registry mutation, R2/database operation or Scripts production release.
- No automatic dependency inferred from Character entries and no per-character mass component
  split before the random-pool token-to-entry-to-component runtime projection exists.
- No generic creator/deleter for built-in Worldbook/Regex rows, no duplicate built-in Regex rows,
  and no package ownership claim for ordinary components.
- No synthetic local-custom component ID, third implementation peer, or generic replacement of
  reviewed component bodies. Character-injection remains the only implementation rewrite group.
- No automatic restoration of a component after a conflicting package is later uninstalled;
  conflict records incompatibility, not a persistent `replaces` relationship.
- No change to existing durable package-ledger schemas, historical package ownership readers or
  package inventory validation. The new component-selection sidecar is a separate current-only
  lineage within the same control entry.
- No redesign of MVU status-bar content or Wiki script behavior.

## Tasks

- [x] T13: Establish logical-uninstall and upgrade regressions — acceptance: failing domain tests
  prove a package conflict may omit an ordinary component, a required off component is selected,
  exact empty/missing/old-core-reset selection states differ, and role-pool behavior remains exclusive
  (covers: S2.1, S2.2, S2.3, S3.1, S4.1, S6)
- [x] T14: Add the current-only component-selection sidecar — acceptance: the same ledger control
  entry decodes/writes exact v1 component selection tied to installation ID, revision and plan hash;
  missing sidecar is bootstrap, invalid/future sidecar fails closed, and package ledger bytes and
  historical ownership readers are unchanged (covers: S2.1, S2.3, S5, S6; depends: T13)
- [x] T15: Rebase component candidates, proposal intent and resolver preferences — acceptance:
  addressable unselected ordinary components are installable, owner close/enable is resolver-backed,
  package roots can close a conflicting component, current dependencies can reselect it, and
  old-core reset/empty state reconciles against the current Manifest and Registry (covers: S2, S3.1,
  S4; depends: T13, T14)
- [x] T16: Materialize ordinary component selection safely — acceptance: apply turns every member
  of an omitted ordinary component off, restores reviewed defaults for a newly selected addressable
  component, preserves package removal and role-pool rewrite semantics, and final readback verifies
  the complete current sidecar (covers: S2.1, S2.3, S4.2, S5; depends: T14, T15)
- [x] T17: Align projection, UI and stable architecture docs — acceptance: graph/diff/inspector copy
  distinguishes component close from package uninstall and entry activation; architecture documents
  describe sidecar bootstrap, current-only reset and the unchanged role-pool exception without
  a parallel state model (covers: S2, S3, S5, S6; depends: T15, T16)
- [x] T18: Complete fresh local verification — acceptance: focused regressions, relevant Catalog/
  Workshop/Scripts suites, affected typecheck/lint, module boundaries, full check and required local
  builds pass or have explicitly classified pre-existing failures (covers: S6; depends: T17)
- [x] T19: Complete independent review and delivery record — acceptance: a fresh reviewer passes
  spec compliance, correctness and codebase consistency with no unresolved critical finding, and
  this document records the reviewed range, verification and journey evidence without remote
  publication or mutation (covers: S1-S7; depends: T18)
