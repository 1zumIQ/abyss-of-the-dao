# Workshop entry-content contract and kind ownership

> Status: Implemented with Option A (chosen by the user).
> Date: 2026-10-27. Milestones M0–M5 are done (§8); where the implementation
> deviates from the proposal, the sections below describe what was built. After
> the installable-kind change (§3.4), the dummy-kind measurement meets the
> change-surface targets for D2 but not for D1 (2 compile-forced and 8 full
> production files outside the owners, all copy or frozen shapes) or for EC
> files modified (§5.1).
>
> Decision: [Decouple Workshop lineages from entry kinds](../../decisions/2026-10-27-workshop-entry-content-contract.md).
>
> Measured against `9ff6facc7` (before script entries) and `f21bef889`
> (`feat(workshop): support Tavern Helper scripts`, local and undeployed). The
> script feature's status and deployment order are owned by
> [Workshop package scripts](./workshop-package-scripts.md).
>
> Constraints: [schema evolution](../../architecture/schema-evolution.md),
> [post-launch compatibility](../../decisions/2026-08-30-workshop-post-launch-compatibility.md),
> [capability boundaries](../../architecture/capability-package-boundaries.md)
> and [workspace-owned boundary registries](../../decisions/2026-10-25-workspace-owned-boundary-registries.md).

## Purpose

Adding the `script` entry kind forced a new version of 29 versioned lineages
and touched 227 production source files, although only three of those lineages
interpret entries differently per kind. This design gives Workshop entry content
one versioned, frozen owner, moves per-kind behavior to the capabilities that
implement it, and replaces two ad-hoc older-version writers with one emission
policy. The target is that a new kind, or a field change in one kind, touches the
entry-content owner, Database storage and the capabilities whose behavior
genuinely changes, and no carrier lineage gains a version.

Scope: Workshop entry content (Worldbook, Character, Regex, script) from
authoring through Validation, Review, Publication, Registry, Previewer and Tavern
installation. Opening presets, styles, assets and relations keep their owners.
Script Review stays a separate capability; nothing here depends on it or adds a
seam for it.

## 1. Measured baseline

Method: `git diff 9ff6facc7 f21bef889`, a TypeScript AST count over both trees
(scratch script, not committed), and per-file classification. "Production" means
`apps/*/src` and `packages/*/src` without tests, fixtures, `testing/`, `e2e/` or
tooling.

| Measure | Value |
| --- | --- |
| Diff | 400 files, +24,303/−3,081; 383 modified, 17 added. |
| Production source files changed | 227: 30 define versioned contracts, 65 only rename version-suffixed types (`AuthoringDraftDataV2` → `V3` and so on), 48 contain kind branches or kind restatements, 84 thread order fields, counts, messages, flags or persistence. |
| Added `SchemaV*`/`schemaVersion` lines | 1,545: 959 in production source, 586 in tests, fixtures and migrations. |
| AST sites on `'script'` in production source | 102 narrowing sites (`===`, `!==`, `case`, `Extract`, `Exclude`) and 65 restatements (`z.literal`, enums, unions and keyed maps naming two or more kinds), 167 in 67 files. Before the feature: 6, all unrelated Tavern Runtime uses. With tests: 208. The often-quoted "about 340" is the 349 added lines containing a `'script'` literal, tests included. |
| Per-kind field names | `scriptOrder`: 118 references in 25 production files. `scriptEntries`: 21 in 8. |
| Versioned lineages that gained a version | 29, plus the Database enum/version-gate migration and validation ruleset `2026-10-26.v1`. |
| Lineages that interpret entries per kind | 3 (host snapshot, host messages, Installation Ledger). The other 26 carry entries, reference kinds or pin a nested version. |
| Frozen wire versions reading the live kind list | 4: Review diff v2, Review sections v3 (and detail v4 through it), Review raw entry v2 and Registry release entries v3 use `z.enum(WORKSHOP_ENTRY_KINDS)`. A fifth kind would silently widen them. |

## 2. Pre-refactor coupling map (`f21bef889`)

Roles: **content** restates the per-kind content union; **kind ref** restates the
kind enum, archive paths or a per-kind index without content; **counts** adds a
per-kind count field; **nested** bumped only because it pins a nested lineage's
new version; **host ABI** encodes per-kind Tavern host semantics.

| # | Lineage | Owner | Shipped readers | Script version (unshipped) | Role | Why it bumped |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Authoring Draft | Domain `mod-content/draft` | v1–v2 | v3 | content | Draft entry union and `scriptOrder`. |
| 2 | Draft slices | Domain `mod-content/draft-slices` | v1–v2 | v3 | content | Envelope data unchanged; the slice version only selects the entry/order value schema. |
| 3 | SubmissionContent | Domain `submission/content` | v1–v2 | v3 | content | Released entry union and `scriptOrder`. |
| 4 | ReleaseAuthoringSnapshot | Domain `submission/published-authoring-snapshot` | v1–v2 | v3 | nested | Pins Submission v3. |
| 5 | ValidationSnapshot | Domain `submission/validation-snapshot` | v1–v2 | v3 | nested | Pins Draft v3 and admits catalog v2. |
| 6 | Trusted catalog snapshot | Domain `resolution/contracts` | v1 | v2 | kind ref | Release entry definition kind enum. |
| 7 | Content compiler profile | Domain `dymod/content-compiler-profile` | v1–v2 | v3 | nested | Profile identity for Manifest v3 output. |
| 8 | Frozen build plan | Publication `domain/build-plan` | v1–v2 | v3 | nested | Pins profile v3. |
| 9 | PublicationBuild | Publication `domain/build` | v1–v3 | v4 | nested | Admits Manifest v3 and plan v3. |
| 10 | PackageRelease | Publication `domain/release` | v1–v3 | v4 | kind ref | Entry index kind/order-group enums and archive prefix map; nests Build v4. |
| 11 | `.dymod` Manifest and protected signature | Domain `dymod/contracts` (V1 also in `mod-content/manifest`) | v1–v2 | v3 | kind ref | Entry index union, archive path set, `scriptOrder`. |
| 12 | ReleaseDocument | Domain `dymod/contracts` and `registry/release-document` | v1–v2 | v3 | content | Entry union (defined in both files) and `scriptOrder`. |
| 13 | Registry Index | Domain `registry/snapshot-index` | v1–v4 | v5 | counts | `counts.scriptEntries`. |
| 14 | RegistryPublicationSource | Registry `domain/snapshot-publication` | v1–v3 | v4 | counts | Index v5 projections. |
| 15–17 | Registry exact release, package detail, release entries HTTP | Registry `domain/contracts` | v1–v2 | v3 | counts, kind ref | `contentCounts.script`; release entry kind (live list). |
| 18–19 | Authoring entry list and entry read HTTP | Editor `authoring/domain/editor-read-model` | v1 | v2 | content | Summary union (`localId: null`) and Draft v3 entry. |
| 20 | Authoring entry commands | Editor `domain/entry-mutations` | v1 | v2 | content | Create/update/import bodies and `scriptOrder`. |
| 21 | Authoring Draft diff HTTP | Editor `authoring/domain/draft-diff` | v1 | v2 | nested | Pins Review's bounded diff v2. |
| 22 | Review diff | Review `domain/bounded-diff` | v1 | v2 | kind ref | Entry kind enum (live list). |
| 23 | Review sections | Review `domain/transport` | v1–v2 | v3 | kind ref | Entry summary kind (live list). |
| 24 | Review detail | Review `domain/transport` | v1–v3 (v3 is present at Production revision `5e2b890ed`) | v4 | nested | Bundled sections v3. |
| 25 | Review raw entry | Review `domain/transport` | v1 | v2 | kind ref | Kind enum only; content is already `z.json()`. |
| 26 | Apply plan and frame command | Domain `tavern/contracts` | plan/frame v1 | v2 | kind ref | Plan entry kind enum. |
| 27 | Host snapshot | Domain `tavern/contracts` | v1–v5 | v6 | host ABI | Captured Tavern Helper scripts and coverage. |
| 28 | Host messages | Domain `tavern/contracts` | v1–v8 | v9 | host ABI | Script field, write target, readback slot, reasons. |
| 29 | Installation Ledger | Tavern Runtime `domain/durable-state` | v1–v2 | v3 | host ABI | `{ kind: 'script', scriptId }` ownership evidence. |
| — | Database | `@daoyuan/database` | — | migration `20261026221638` | storage | Kind and order-group enum values, order-shape and archive-path constraints, and eight version-gate CHECKs widened for the stored lineages. |

Other restated facts and near-duplicate projections:

| Fact or projection | Restated in |
| --- | --- |
| Entry label (Worldbook `displayName`, Regex `scriptName`, script `name`) | Editor `EntryEditor.entryLabelOf`, Review server `transport.ts` entries section, Registry `release-document-presentation.releaseEntryLabel`, Previewer `package-release-content` (now `workshopEntryLabel` too: the user chose `displayName` over the Tavern `comment` on 2026-10-27, so the Previewer kind table has no title function). |
| Archive path prefix per kind | Domain `dymod/contracts` (`entryPathByType`), Domain `mod-content/manifest` (path regexes), Publication `release.ts` (prefix map), Database archive-path constraint. |
| Kind → order group, group rank | Domain `dymod/entry-kinds`, Publication `packageReleaseEntryGroupRank`, Registry `PUBLIC_RELEASE_ENTRY_GROUPS` and two `nextOrdinal` maps, Database order-shape constraint. |
| Legacy normalizer "no scripts" (`scriptOrder: []`, zero script count) | At least nine sites: Draft, Submission, Manifest/RD (`dymod/contracts` and `registry/release-document`), Index, publication source, PackageRelease, Registry HTTP, Editor read projection. |
| `.dymod` Manifest v1 schema | Defined twice: `dymod/contracts` and `mod-content/manifest`. |
| Entry summary (label, position, enabled, recursion flags) | Review server transport and Editor read model, separately. |
| Bounded diff projection | Review `domain/bounded-diff`, which Editor's Draft diff transport nests, so Editor depends on a Review wire schema. |
| Released-content validation per kind | Rules `entry/index.ts` switches on kind to choose the released schema. |

The pre-refactor snapshot had two content-dependent writers to keep earlier
Scripts runtimes working (replaced by the codec policy in §3.6):

- `encodeWorkshopTavernFrameMessage` emits frame v2 only when
  `workshopTavernApplyPlanNamesScriptsV2(plan)` is true, otherwise frame v1.
- `encodeRegistryIndexWire` emits Index v5 only while an available release counts
  scripts, otherwise v4; the composer separately strips zero script counts
  (`withoutZeroScriptCounts`) and tries v3/v2/current candidates to reproduce
  frozen plan identities.

Neither covered Manifest/ReleaseDocument (every new build was v3, so the script
deployment held all approvals) or the Ledger (every apply wrote v3, preventing
Scripts rollback after installations).

## 3. Target model

### 3.1 Entry-content contract (EC)

One owner: `packages/domain/src/entry-content/`. EC is a lineage whose versions
are frozen. A version is the complete set of what a collection of entries may
contain:

- the kind vocabulary (a frozen tuple);
- per kind, the released content schema and the Draft (incomplete) schema;
- per kind, contract facts: order group, archive path prefix, label field,
  local ID field, default-switch field, resource class (whether the body owns
  Markdown and images), display limits and the EC version that introduced it;
- the set of order groups.

EC v1 is the shipped baseline vocabulary (Worldbook, Character, Regex). EC v2
adds script. EC v3 adds optional Character injection switches for beauty rankings and automatic encounters. A new kind or a field change in one kind's content is a new EC
version; no other lineage changes. Shipped-kind facts are immutable in the
current in-band-tag model: changing one would alter how older tags are read and
requires an explicit per-version fact design, not merely another EC tag. Kind
identifiers match `^[a-z][a-z0-9]{0,31}$` and are never renamed or reused.

Files, as implemented: one directory per package entry. `kinds/index.ts` holds
the live vocabulary and each kind's frozen facts (`introducedIn`, ordering key,
order group, archive directory, `installable`, `entity`, `resource`, `wikiKind`); `kind-content/index.ts` the released schemas
(moved from `dymod/content-schemas.ts` and `mod-content/entries.ts`);
`draft-content/index.ts` the Draft forms; `facts/index.ts` the fact functions;
and `index.ts` the version map (`released`, `draft`, `published` forms and
ordering keys per version) and the reader range. The proposed one file per kind
and version was not built, so a new kind modifies all five files (measured in
§5.1) instead of adding files and one reader-range line. The version number
remains the intended serialization point: concurrent kind changes agree on the
next version before merge.

Package entries, narrowest first:

| Entry | Exports | Who may import |
| --- | --- | --- |
| `@daoyuan/domain/entry-content` | Versions and reader range (`WORKSHOP_ENTRY_CONTENT_VERSIONS`, `CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION`), per-version builders (`workshopEntryUnion`, `workshopTaggedEntryUnion`, `workshopEntryReferenceUnion`, `workshopEntryKindSchemaAt`, `workshopEntryOrderingShapeAt`, `workshopEntryOrderGroupSchemaAt`, `workshopEntryKindShapeAt`, `workshopEntryContentSchemaAt`, `installableWorkshopEntryKindsAt`, `installableWorkshopEntryKindSchemaAt`, `workshopEntityEntryKindsAt`, `workshopEntityEntryKindSchemaAt`), `byWorkshopEntryContentVersion`, `lowestWorkshopEntryContentVersion`, ordering normalization/lowering and permutation checks, current entry unions and types. | Any lineage codec or consumer. |
| `@daoyuan/domain/entry-content/facts` | `workshopEntryLabel`, `workshopEntryOrderGroup`, `workshopEntryOrderingKey`, `workshopEntryArchiveDirectory`/`ArchivePath`, `workshopEntryDefaultEnabled`, `workshopEntryLocalId`, `isWorkshopEntityEntry`, `isWorkshopEntityEntryKind`, `workshopEntryWikiKind`, `WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS`, `workshopScriptEntryIds`, `isWorkshopInstallableEntry`, `workshopInstallableEntries`, `WORKSHOP_ENTRY_ORDER_GROUPS`, `WORKSHOP_ENTRY_ORDERING_KEYS`, `workshopReleaseInventoryEntryIds`. Take an entry; no kind narrowing at the call site. | Projection and presentation code. |
| `@daoyuan/domain/entry-content/kinds` | `WORKSHOP_ENTRY_KINDS`, `WorkshopEntryKind`, `WORKSHOP_ENTRY_KIND_FACTS`. | `entry-kind-behavior` members only (§5.2). |
| `@daoyuan/domain/entry-content/kind-content`, `/draft-content` | Released (and published) and Draft content schemas per kind. | `entry-kind-behavior` members; `kind-content` also the `entry-kind-host-abi` member Domain `tavern`. |

Frozen wire schemas never import `kinds` (the live list); they reach entries only
through the per-version builders of the first entry, which dispatch to frozen
versions. Non-member modules that need a kind type use
`WorkshopEntryKindAt<WorkshopEntryContentVersion>`.

### 3.2 The tag in the bytes

Every lineage that carries entry content or kind references embeds the EC version
it uses, beside a canonical collection fragment that EC owns:

```json
{
  "contentVersion": 2,
  "entries": { "entry_…": { "type": "script", "content": {} } },
  "ordering": { "worldbookOrder": [], "regexOrder": [], "scriptOrder": ["entry_…"], "styleOrder": [] }
}
```

- Orderings stay flattened in the carrier's `ordering` as `<group>Order` keys
  (`worldbookOrder`, `regexOrder`, `scriptOrder`) beside the carrier's own
  orderings (`styleOrder`, `openingPresetOrder`); the proposed `entryOrder` map
  was not adopted. The keys a document may contain are fixed by its tag (EC 1:
  `worldbookOrder`, `regexOrder`; EC 2: + `scriptOrder`). Single-entry carriers
  (Draft slices, HTTP entry bodies) tag each value (`workshopTaggedEntryUnion`).
- A kind-reference carrier uses the same fragment with its own per-entry fields
  instead of `content` (for example the Manifest's `path` and `defaultEnabled`),
  with `type` and kind-dependent fields validated against the tagged version's
  facts.
- Tag values, as implemented (the proposal made every tag the lowest
  representable version):

  | Carrier | Tag written | Why |
  | --- | --- | --- |
  | Same-deployment carriers: Draft, slices, Submission, snapshots, builds, PackageRelease, Registry/Review/Authoring HTTP | the writer's current EC version | One deployment writes and reads them; in-memory current models carry `contentVersion` as the current literal, so wire equals model and the existing codec factory works. |
  | Independent readers: frame/plan, Index, Manifest, ReleaseDocument, Ledger | the lowest representable version, reached through down-level emission (§3.6) | Earlier Scripts runtimes keep reading scriptless bytes. |
  | Trusted catalog v2 | `lowestWorkshopEntryContentVersion` of each release's entries | Catalog hashes must not move with the reader version. |
  | Verified ReleaseDocument model | its signed tag, with orderings normalized | Consumers that re-check v3 lower orderings to the tag. |

  `lowestWorkshopEntryContentVersion` decides by each kind's introducing version;
  a field revision adds its own check there.
- Reading verifies the carrier's hash or signature first, then validates with
  the tagged version's frozen schemas (`byWorkshopEntryContentVersion`; every tag
  in the reader range reads as current) and normalizes orderings with
  `normalizeWorkshopEntryOrdering`. A codec whose current carrier version holds
  the tag reads it in that version's branch
  (`byWorkshopEntryContentVersionAsCurrent`), so current content is validated
  once and older content by its frozen schema, then as current. Shipped carrier
  versions that predate the tag imply EC 1; that one function replaces the
  legacy "no scripts" normalizers listed in §2.
- An unknown tag fails closed before any interpretation or mutation. The owning
  carrier reports it through its validation or error boundary without
  interpreting the unsupported tag.

Frozen-schema rule, made explicit: a frozen carrier version may refer to a nested
lineage openly only through an in-band version tag of a lineage that is frozen per
version. The admitted range is that lineage's reader range, recorded in schema
evolution. Historical bytes keep their meaning because every tagged sub-document
is read by its own frozen schema; what grows is the set of tags a newer reader
accepts. Nested envelopes without such a tag (ValidationSnapshot → Draft,
PublicationBuild → Manifest) keep pinning versions as today; those pins now move
only when the nested lineage changes its own fields.

### 3.3 Lineage roles after the change

| Role | Lineages | Rule |
| --- | --- | --- |
| Content carrier | Draft, slices, SubmissionContent, ReleaseDocument, authoring read/commands | Embed the EC fragment; restate no kind. |
| Kind reference | Trusted catalog, `.dymod` Manifest, PackageRelease, Registry release entries, Review diff/sections/raw entry, apply plan | Tagged fragment or per-release `contentVersion`; kind-dependent fields come from EC facts. |
| Kind-keyed counts | Registry Index, publication source, Registry exact release and package detail | Counts are keyed by kind (`<kind>Entries` in the Index, `contentCounts.<kind>` over HTTP) with a per-release `contentVersion`; readers validate keys structurally for tags they do not know and mark only that release unsupported. |
| Nested | ReleaseAuthoringSnapshot, ValidationSnapshot, profile, plan, build, authoring Draft diff, Review detail | Pin nested versions; no kind knowledge. |
| Host ABI | Host snapshot, host messages, Installation Ledger | Per-kind Tavern host semantics. A new installable kind changes them; the down-level policy (§3.6) keeps older peers working when the kind is absent. |

Per-release isolation is the forward-compatibility gain for aggregates: once
Scripts runtimes read the reshaped Index, a release using a future EC version is
shown as needing a newer runtime instead of failing the whole Index, which is
what happens today to every runtime released before scripts once the first
script-bearing release is published.

### 3.4 Kind facts and kind behavior

Every per-kind branch site falls into one of two kinds of change:

- **Facts** are properties of the content contract and live in EC: label, order
  group, archive path, default switch, local ID, resource class, installability,
  released schema selection. Many of today's branch sites restate these facts
  (the label alone four times); M0 classifies every site.
- **Behavior** is what a capability does differently per kind. It lives in that
  capability, in one table per capability keyed by the kinds it supports, with
  each kind's implementation in its own module:

| Capability | Kind directory (area) and accessor, as implemented | Table holds |
| --- | --- | --- |
| Rules | `rules/src/entry/kinds` (`rules.entry.kinds`), `rulesEntryKind`; `tavern-projection/kinds` (`rules.tavern-projection.kinds`), `rulesTavernProjection`; `tavern-apply/kinds` (`rules.tavern-apply.kinds`), `rulesTavernApplyKind` | Released-content parse, Tavern projections, signed-document checks, name/code/recursion findings, character-injection requirement; installability preparation and findings; marker sources |
| Editor | `editor/src/domain/kinds` (`editor.domain.kinds`), `editorEntryKind`; `authoring/ui/editor/entries/kinds` (`editor.authoring.ui.editor.entries.kinds`), `editorEntryForm` | Script-editing availability, label limit, new-entry template, Tavern JSON import adapters, summaries, derived fields, WebMCP script fragment and reorder note, Quick Character guard; client type label, placeholder, header action, form, dependency notice, field IDs |
| Review | `review/src/ui/kinds` (`review.ui.kinds`), `reviewEntryKind`; `labels.ts` (`review.ui.kinds.labels`, browser-safe), `reviewEntryKindLabel` | Label (shared with the server locators), entry detail, entry modal (null falls back to raw JSON) |
| Registry | `registry/src/ui/client/release/kinds` (`registry.ui.client.release.kinds`), `registryEntryKind` | Source modal, modal asset layout |
| Previewer | `previewer/src/domain/kinds` (`previewer.domain.kinds`), `previewerEntryKind` | Body, controlled fields, Tavern observable, normalization, switch field, detail fields, signed marker, Ledger metadata reuse, installed source; titles come from EC `workshopEntryLabel` |
| Tavern Runtime | `tavern-runtime/src/controller/kinds` (`tavern-runtime.controller.kinds`), `tavernRuntimeEntryKind`, keyed by the host-ABI plan kind | Failure scope, Ledger and marker source materialization, target materialization |
| Domain submission | `domain/src/submission/kinds` (`domain.submission.kinds`), `submissionReleasedEntry` | Draft → submitted form |
| Domain `tavern` (host ABI) | `tavern/worldbook.ts`, `tavern/regex.ts`, `tavern/helper-script.ts`, `tavern/host-primitives.ts` | Per-kind host schemas composed by the host lineages |

Tables are plain typed objects checked with `satisfies Record<SupportedKind, …>`;
the supported-kind type comes from its owner, so the compiler lists the
capabilities a new kind must handle. Installation tables are keyed by the
installable kinds only, so a kind the Tavern host does not install never needs
an installation module.

Installability is one EC fact, `installable` in `WORKSHOP_ENTRY_KIND_FACTS`
(true for all four current kinds). Everything that decides what is installed
derives from it, and entries of other kinds are skipped by construction (a
typed filter or a schema built from the fact), never by naming a kind:

| Fact use | Derived from `installable` |
| --- | --- |
| EC helpers | `installableWorkshopEntryKindsAt(version)`, `installableWorkshopEntryKindSchemaAt(version)`, `WorkshopInstallableEntryKind(At)`; facts `isWorkshopInstallableEntry`, `workshopInstallableEntries`, `WorkshopInstallableEntry<Entry>` |
| Apply plan v2 | Source and target package entry kinds are the installable kinds of the package's EC tag. Plan v1 keeps its frozen EC 1 kinds. |
| Tavern Runtime | The table is keyed by the plan kind (`TavernRuntimeKind`), and `PlanEntryIdentity.kind` is the plan kind, so both follow the fact. Plan materialization compares plans with the verified release material, which holds only installable entries (Rules `createVerifiedReleaseEntries`). |
| Previewer | The table and its kind types are keyed by `WorkshopInstallableEntryKind`. Actual state, package content, exact-release proposals (view model and Worker) and the Worker plan builder read ReleaseDocument entries through `workshopInstallableEntries` or an installable inventory. The proposal and content-inventory kind enums and `installedEntrySourceKindV1` take installable kinds. |
| Rules | `installation.plan.inventory` compares plan packages with the release's installable entries in signed order (ruleset unchanged; all current kinds are installable). The unrecorded-Ledger-Regex evidence types other signed kinds as `Exclude<WorkshopEntryKind, 'regex'>` in `rules.tavern-apply.kinds`. |
| Registry | `registryReleaseRuntimeEntryCount` (resolver and installation candidates, preset-only selection, card-manifest drift) sums the installable kinds' `<kind>Entries`; Index validation still counts every `<kind>Entries` key, because a reader cannot know whether a later kind is installable. |

There is no cross-capability
registry object, runtime registration, plugin loading or table of tables, and no
capability imports another capability's table. Content diff stays generic JSON
pointer diff in Domain; a kind gets a diff hook only when it actually needs one.

### 3.5 Projection consolidation

| Projection | Owner after | Consumers |
| --- | --- | --- |
| Entry label, order group, archive path, default switch, inventory order | EC facts | Editor, Review, Registry, Previewer, Publication |
| Entry summary (label, position, enabled) | EC facts; Worldbook recursion flags from Rules | Editor read model, Review sections |
| Bounded diff projection and diff computation | Domain `content-diff` and server `content-diff/computation` (moved from Review), per [capability boundaries](../../architecture/capability-package-boundaries.md#package-boundaries) | Editor Draft diff and Review diff transports, each owning only its envelope |
| `.dymod` Manifest v1, ReleaseDocument entries | One definition each, built from EC | `dymod/contracts`, `registry/release-document`, `mod-content/manifest` |
| Archive prefixes and kind → group in Database constraints | Database keeps its own SQL; a schema test asserts its constraint sets equal EC facts | Database |

Decoded current models get unversioned names owned by their codec
(`AuthoringDraft`, `SubmissionContent`, …) so consumers stop importing
`…V3` types. Because carriers no longer bump for kinds, the 65 rename-only files
of this feature have no counterpart in a future kind change.

### 3.6 Down-level emission: the one older-version policy

The repository rule "writers emit only the current version" stays the default.
It gains one registered exception, which replaces the frame and Index one-offs:

1. **Scope.** A lineage may register a shipped version `k` below current only
   when a supported reader that cannot read the current version can still receive
   the bytes: an independently released Scripts runtime, browser or Tavern
   durable state read by an older runtime, or a rollback target the owning
   document keeps supported. Same-deployment storage (Draft, Submission, builds,
   releases, HTTP served to its own pages) does not register.
2. **Rule.** The writer emits the lowest registered version whose frozen schema
   represents the value exactly: project with the version's pure `lower`, decode
   with the lineage's own historical reader, and require deep equality with the
   original current value. Otherwise it tries the next version; current always
   represents. No content predicate ("names a script") chooses a version, so a
   value that an older version can only approximate (for example snapshot v6's
   known-empty script coverage, which v5 reads as unknown) correctly stays current.
3. **Identity.** Emission is a pure function of the value and the registered
   floor. Hashed or signed bytes carry their version; sealed replay never
   re-chooses and reproduces the recorded identity with the same `lower`
   projections, as the [sealed replay](./workshop-sealed-artifact-replay.md)
   rules already require. Raising a floor follows reader retirement and never
   changes frozen plan bytes.
4. **Owner.** One mechanism in `@daoyuan/schema/versioned-envelope`:
   `createVersionedEnvelopeCodec({ …, downlevel: [{ schemaVersion,
   envelopeSchema, lower }] })`. `encode`/`encodeJson` emit the lowest
   registered version whose `lower(data)` validates and decodes back through the
   codec deep-equal; `encodeAt(version, data)` encodes exactly and throws when the
   version is unregistered or cannot represent the value; `lowerDownlevelExactly`
   and `lowestRepresentableDownlevel` serve wires that are not Envelopes (Index,
   Manifest/RD encoders such as `encodeRegistryIndexWireAt`,
   `encodeReleaseDocumentWireAt`). The lineage codec owns its registrations;
   [schema evolution](../../architecture/schema-evolution.md#24-entry-content-tag-and-down-level-emission)
   records each floor and the reader that justifies it.
5. **Evidence.** Golden bytes from the shipped writer (`9ff6facc7` and the
   shipped baseline) prove representable values encode identically; fixtures prove
   non-representable values move up.

Registrations:

| Lineage | Emits | Reader that justifies it | Effect |
| --- | --- | --- | --- |
| Frame command / plan | v1 when every package is EC 1 (frame v1 `lower` drops the package tags) | Scripts runtimes before script support | Replaced `encodeWorkshopTavernFrameMessage`/`workshopTavernApplyPlanNamesScriptsV2`. Golden v1 bytes equal the `9ff6facc7` writer's. |
| Registry Index | v4 when every available release is EC 1; frozen-plan replay tries v3, v2, v4, v5 exactly | Same | Replaced the `countsScripts` writer and `withoutZeroScriptCounts`. |
| `.dymod` Manifest and ReleaseDocument | v2 when the release is EC 1 | Same, through the Index and installation | Scriptless releases stay installable on earlier runtimes. Profile v3 emits Manifest v2 (`dymodManifestPayloadSourceDownlevelV2`) or v3; `releaseDocumentDownlevelV2`. |
| Installation Ledger | v2 when the inventory has no script | An earlier Scripts runtime after rollback | The earlier runtime still reads the Ledger of scriptless installations; [capacity rollback limits](./workshop-content-capacities.md#script-capacity-rollout) apply separately. |
| Host messages and snapshot | not registered | — | Snapshot v6 and host messages v9 are always written. A down-level would not help: a host that reads character scripts (every current Tavern Helper) needs snapshot v6 even when none are installed, because v5 reads that coverage as unknown, and a page that reads only host messages v8 reads only snapshot v5. Pages loaded before step 2 reload instead (§7); `tavern/contracts.test.ts` pins both. |

Same-deployment carriers write the current tag (§3.2); independent readers get
the lowest tag through these registrations.

## 4. Options for the unshipped script versions

None of the script feature's versions have shipped. They can be reshaped once or
superseded later.

**Option A — reshape before the script deployment (recommended).** Keep every
version number the script feature chose (Draft v3 … Index v5, plan v2, Ledger v3)
and redefine the unshipped shapes in the tagged form of §3, add down-level
emission, then deploy scripts. Carriers bump for kinds for the last time.

- Saves 26 extra versions (every lineage in §2 except the three host-ABI ones)
  and another Database version-gate migration, and avoids permanent readers for interim shapes: signed
  Manifest/ReleaseDocument v3 artifacts and Index history are immutable, so any
  shape that ships is read for as long as those artifacts are reachable.
- Improves entry-content compatibility for scriptless releases within earlier
  capacity limits. The original option held only script-bearing approvals for
  the Scripts release; the combined release needs the broader hold in §7.
- Costs: delays script deployment by milestones M1–M3; revisits the 30
  contract-definition modules the feature changed; real-host and cross-version evidence for
  the changed bytes (frame/plan, Manifest, ReleaseDocument, Index, Ledger) must be
  re-run.

**Option B — layer on top after the script feature ships.** Deploy scripts as
designed, then add EC-tagged versions above them (Draft v4, slices v4,
Submission v4, both snapshots, catalog v3, profile v4, plan v4, build v5,
release v5, Manifest/signature v4, ReleaseDocument v4, Index v6, source v5,
Registry HTTP v4, authoring HTTP v3, Review HTTP +1, plan/frame v3), with
another Database version-gate migration and a second skewed deployment. The
byte-neutral milestones (M0, M1, M2 for frame and Index, M4, M5) land the same
way; the carrier milestone can wait until the next kind or field change needs it.

- Ships scripts now with the evidence already gathered.
- Costs: one more version per carrier lineage, readers for both the script shapes
  and the tagged shapes, the approval hold and Ledger rollback hazard stay for
  this deployment, and a second contract migration.

Recommendation: **Option A.** The script versions are local and undeployed; the
feature already touched every file the reshape needs; and every signed or
published shape that ships is effectively permanent. Option B is preferable only
if script deployment cannot wait for M1–M3.

## 5. Change-surface metric and validator

### 5.1 Metric

Simulate a dummy kind in a local scratch branch (never pushed) on the
pre-refactor and the post-refactor trees and run
`pnpm report:change-surface --range <base>..<dummy>`:

- **D1, new kind:** a non-installable text kind with its own order group, carried
  through authoring, Validation, Review, Publication and Registry.
- **D2, field change:** an optional field added to the script body.

| Measure | Target after refactor | Pre-refactor (M0, f21bef889) | Measured after refactor (M5) | After the installable-kind change | After the follow-ups |
| --- | --- | --- | --- | --- | --- |
| Production files outside the EC owner, Database and registered kind-behavior areas | **0** | D1: 20 compile-forced (+ 33 required but not forced); D2: 0; script feature: 229 production files in total | D1: **16** compile-forced, **31** full; D2: **1** — missed | D1: **2** compile-forced, **8** full; D2: **0** — met for D2, missed for D1 | D1: **2** compile-forced, **6** full, all copy or the frozen consumer counts; D2: **0** — accepted |
| Existing EC files modified | ≤ 1 (the reader range); the rest are new files | — (3 EC-equivalent files for D1, 1 for D2) | D1: **5**; D2: **3** — missed | D1: **5**; D2: **3** — missed (layout unchanged) | D1: **5**; D2: **3** — accepted trade-off |
| Carrier lineage versions added | 0 | D1: 25 required (3 widened in place by the compile-forced edit); scripts: 26 (rows 1–26 of §2) | D1: **0**; D2: **0** — met (D1 full adds an optional `note` to the shipped Registry consumer count v1, as `script` did) | D1: **0**; D2: **0** — met (same in-place consumer count) | D1: **0**; D2: **0** — met |
| Database migrations | D1: one (enum values); D2: none | D1: one plus version gates | D1: **one** (enum values, order-shape and archive-path CHECKs); D2: **none** — met | D1: **one**; D2: **none** — met | D1: **one**; D2: **none** — met |
| Test and fixture files changed | as few as the behavior needs | D1: 2 tests, 1 tooling (closed literal types hid the rest) | D1: **57 + 8** compile-forced, **62 + 9** full; D2: **27 + 7** | same | D1: **57 + 8** compile-forced, **62 + 9** full; D2: **9 + 1** |

First measured on local, unpushed branches from a snapshot of the then-uncommitted
refactor (`scratch/entry-content-post` 7157ccd56): D1 non-installable `note`
kind with its own order group and `notes/` directory (`scratch/dummy-kind-post`,
compile-forced f542ec14a with 43 production files: 5 EC, 5 Database, 17 in
behavior areas of which 8 new `note` modules, 16 other; full adc746df2 with 58:
5, 5, 17, 31) and D2 optional script `author` as an EC v3 script revision
(`scratch/dummy-kind-post-d2` 277a5e60b, 4 production files: 3 EC, 1 other).
Measured again after the installable-kind change (§3.4) on a new snapshot
(`scratch/entry-content-post-2` 69ee1c118), with `note` marked
`installable: false`: D1 `scratch/dummy-kind-post-2` compile-forced 728a8e3a9
with 24 production files (5 EC, 5 Database, 12 in behavior areas of which 6 new
`note` modules, 2 other) and full b326d6831 with 30 (5, 5, 12, 8); D2
`scratch/dummy-kind-post-2-d2` f9f0df73a with 3 (3 EC, 0 other). Measured a
third time after the follow-ups (derived WebMCP orderings and Review labels, the
test version helper) on `scratch/entry-content-post-3` f5b10bfb3: D1
`scratch/dummy-kind-post-3` compile-forced 2d47578eb with 25 production files
(5 EC, 5 Database, 13 in behavior areas including Review `labels.ts`, 2 other:
Registry `domain/translations.ts` and Review display messages, both copy) and
full 4f0053969 with 29 (5, 5, 13, 6); D2 `scratch/dummy-kind-post-3-d2`
764938244 with 3 (3 EC, 0 other). Every commit passed the repository pre-commit
hook.

Why the targets were first missed, and what the installable-kind change fixed:

- **EC layout (accepted trade-off).** EC is one directory per package entry, not
  one file per kind and version (§3.1), so a kind modifies `kinds`,
  `kind-content`, `draft-content`, `facts` (label, local ID and default switch
  branch per kind) and the version map. All five are in the owner, and splitting
  them per kind would add modules without removing an edit, so they stay.
- **No owner for installable kinds (fixed).** Plan v2 entry kinds followed the
  EC tag, and Previewer treated every ReleaseDocument entry as installable, so a
  non-installable kind reached seven Previewer, Tavern Runtime and Rules
  tavern-apply files and needed Previewer and Tavern Runtime `note` modules. The
  `installable` fact (§3.4) removed all of them.
- **Closed restatements the validator cannot see (mostly fixed).** Ordering-key
  lists, archive-path regexes, the Editor SQL `CASE`, the version-keyed Editor
  import candidates, the Registry materialized counts and entry groups, the
  `.dymod` entry document map and the closed Review and Tavern Runtime kind
  unions are now derived (§5.2), and so are the Editor WebMCP reorder orderings
  (the current kinds' ordering keys, described from their kinds, with
  `requiresScriptEditing` and `reorderNote` from the Editor kind table) and the
  Review server locator labels (`review/src/ui/kinds/labels.ts`, a browser-safe
  member of the Review kind table that the client kinds share); both keep their
  bytes. Left as accepted trade-offs: per-kind interface text (Registry
  presentation labels and messages, Review display messages, Editor workspace
  messages), which a new kind must write anyway; and the shipped Registry
  consumer page counts v1 with their presentation (`ReleaseView`), whose shape
  is frozen and widened only additively.
- **Pinned versions (fixed).** The bounded and full content diffs were pinned to
  EC 2 where current was meant.
- **Test churn (version literals fixed; kind keys open).** Current models carry
  the current tag, and current orderings and counts require every current key.
  Fixtures that only need the current version now use `dymodTestContentVersion`
  (`@daoyuan/domain/mod-content/testing/fixtures`); tests of version behavior
  keep their literal versions, so they still fail when the version changes. A
  version-only change (D2) now touches 9 test files, all version tests, and 1
  fixture (Review `server/test-fixtures.ts`, outside test paths, which cannot
  import test support), down from 27 and 7. A new kind (D1) still touches 57
  test and 8 fixture files (62 and 9 full): 56 of them spell the new kind's
  ordering or count keys, which a version helper cannot remove.

Not reached: D1 Validation end to end, because the `archive.submission-closure`
defect then counted every non-Regex entry as Worldbook. It was fixed afterwards
([script readiness](./workshop-package-scripts.md#readiness)): the rule closes
each ordering from EC facts, so a kind with its own order group needs no change
there. Method, file lists and slot runs are recorded in the M5 notes.

### 5.2 Validator

Graph and type analysis on the existing tooling, no source-text matching and no
counts as gates. All five rules are blocking since M5a.

1. **Entry relations (module graph).** Domain registers the EC areas
   `domain.entry-content`, `.facts`, `.kinds`, `.kind-content` and
   `.draft-content` and owns two families: `entry-kind-behavior` (targets
   `.kinds`, `.kind-content`, `.draft-content`) and `entry-kind-host-abi` (target
   `.kind-content`, member `domain.tavern`). Both are declared exclusive in the
   new `WorkspaceBoundaries.exclusiveEntryFamilies`: `validateConfig` rejects an
   explicit edge, or a non-exclusive family, that grants an exclusive target.
   Each workspace registers its own kind directories as members in its own
   `module-boundaries.ts`: Domain `domain.submission.kinds` (plus the EC areas
   reaching their own targets); Rules `rules.entry.kinds`,
   `rules.tavern-projection.kinds`, `rules.tavern-apply.kinds`; Editor
   `editor.domain.kinds`, `editor.authoring.ui.editor.entries.kinds`; Review
   `review.ui.kinds`, `review.ui.kinds.labels`; Registry `registry.ui.client.release.kinds`; Previewer
   `previewer.domain.kinds`; Tavern Runtime `tavern-runtime.controller.kinds`.
   `validate:module-boundaries` reports any other importer
   (`disallowed-entry-edge`), which covers every frozen contract module.
2. **Kind narrowing (type-aware lint).** `daoyuan-boundaries/entry-kind-narrowing`
   in the module-boundary ESLint plugin runs with full type information in each
   workspace's cached `lint` task for `apps/*/src` and `packages/*/src`
   production files whose lint scope sees `domain.entry-content.kinds`. It reports
   `===`/`!==`, `case`, `Extract`/`Exclude` and kind-keyed mapped or instantiated
   types outside EC and `entry-kind-behavior` members. Calibration (deviation
   from "a union of at least two EC kind literals"): a discriminant or key type
   matches only when its string-literal members are exactly the live
   `WorkshopEntryKind` (nullability ignored) and EC declares it, by origin and
   never by spelling. The origin is the type's alias, the property it is read
   from (for every member of an object union), or the declaration of the name
   holding it, following imports, aliases, type-parameter constraints,
   destructuring and unannotated `const` initializers. Spelled object or type
   literals are not kind-keyed types. Each comparison is also checked against
   the reference's declared type, so every link of an if/else chain is reported,
   not only the first. This removes structural false positives (card-manifest
   kinds, Tavern resource classes, frozen-version subsets, i18n catalogs and count
   shapes) and host-ABI unions that list the same kinds (Ledger and plan kinds,
   declared in Domain `tavern`, and Tavern Runtime's `TavernRuntimeKind`), at a
   cost: a union restated outside EC, or a carrier field declared outside EC even
   when its schema comes from EC, is invisible to the rule; and closed
   restatements of ordering keys, counts, archive paths, JSX option lists and SQL
   are not types over the kind vocabulary at all. The Tavern Runtime and
   Previewer kind tables keep their Ledger and plan narrowing; the rule no longer
   requires it there. The report command and the report mode used in M0 were
   removed; lint is the gate.
3. **Exhaustiveness (typecheck).** All ten behavior tables use `satisfies` over a
   type keyed by the kinds they support; a new kind fails typecheck in each table.
4. **Storage agreement (schema check).** The PGlite test
   `apps/workshop/tooling/database/entry-content-storage.integration.test.ts`
   evaluates the migrated CHECKs and enum labels against EC facts (kind enum,
   order-group enum, the kind × group matrix, every kind's archive directory) and
   the codec reader ranges. Database declares the kind and order-group enums as
   frozen literals, because PostgreSQL persists enum values; the test requires
   the declarations and the migrated labels to equal `WORKSHOP_ENTRY_KINDS` and
   `WORKSHOP_ENTRY_ORDER_GROUPS`, in order.
5. **Isolation.** The new `WorkspaceBoundaries.forbiddenImports` (per workspace
   or per owned family) is checked before resolution by both the graph
   (`forbidden-import`) and `path-imports` lint: Domain forbids
   `@daoyuan/script-review` for every `entry-kind-behavior` member, Review and
   Publication workspace-wide.

Regression proofs (M5a): restoring a `type === 'regex'` filter fails lint; a
live-vocabulary import from `domain.dymod` and a Script Review import from Review
fail `validate:module-boundaries`; an explicit edge to `.kinds` fails the
boundary configuration check.

Gaps the validator cannot see, found during M5: closed restatements outside the
type system. After the installable-kind change, these are derived from EC facts
or kind tables instead of restated: the Editor SQL read projection generates its
summary `CASE` from the Editor table's `summary.localIdPath`/`labelPath`;
archive entry paths come from `workshopDymodEntryDocumentPathSchemaAt` (Domain
`isDymodArchiveEntryDocumentPath`, also used by Rules `manifest-semantics`);
ordering keys come from `WORKSHOP_ENTRY_ORDERING_KEYS` in the Editor workspace,
reorder client and WebMCP collection and reorder, Publication
`PackageReleaseOrdering` and Registry entry projections; the Editor workspace
type options and order groups come from the Editor tables; Registry entry
groups from its kind table; the in-process materialized Registry counts from
`workshopEntryKindShapeAt`; `.dymod` entry document schemas from
`workshopEntryContentSchemaAt`; the Editor Tavern JSON import candidates per
EC version from the kinds of that version. What remains is copy (i18n catalogs,
Review locator labels, WebMCP descriptions) and frozen shipped shapes (Registry
consumer page counts v1, widened additively in place, which the post-launch ADR
allows; see the [script spec](./workshop-package-scripts.md#contract-compatibility)). The dummy-kind measurement (§5.1) lists each file it
had to touch.

Behavior fix found by the rule: Registry `modal-entry` used to reject only Regex
entries and threw an uncaught `WorkshopModalEntryPresentationError` for a script
entry; it now uses `isWorkshopEntityEntry`, so a script (or any non-entity)
entry modal returns not-found, like Regex.

## 6. Lineage-by-lineage migration (Option A)

Version numbers are the script feature's; "reshape" changes only unshipped
shapes. Shipped readers and their fixtures are untouched.

| # | Lineage | Option A target | Down-level | Milestone |
| --- | --- | --- | --- | --- |
| — | EC | New lineage: v1 (shipped vocabulary), v2 (+script). | Canonical tag | M1 |
| 1–2 | Draft v3, slices v3 | EC fragment with Draft forms; entry and ordering slices carry their own tag, so slice envelope versions stop selecting value schemas. | — | M3a |
| 3 | SubmissionContent v3 | EC fragment with released forms. | — | M3a |
| 4–5 | ReleaseAuthoringSnapshot v3, ValidationSnapshot v3 | Unchanged rule: pin Submission v3 / Draft v3. | — | M3a |
| 6 | Trusted catalog v2 | Per-release `contentVersion`; entry definition kinds from it. | — | M3a |
| 7–9 | Profile v3, plan v3, build v4 | Profile v3 compiles through EC facts and emits Manifest v2 or v3 by §3.6; compilation of an existing EC version is frozen. Plan and build keep their pins. | Manifest via profile | M3b |
| 10 | PackageRelease v4 | Release-level `contentVersion`; kind, order group and archive path from EC facts; Publication's prefix map removed. | — | M3b |
| 11 | Manifest v3, signature v3 | Payload gains `contentVersion` (orderings stay flattened); entries are EC references; the Manifest entry index and entry-document paths have one definition in `dymod/contracts` (the looser `mod-content` Manifest v1 payload was not merged). | v2 | M3b |
| 12 | ReleaseDocument v3 | EC fragment with released forms and restated `defaultEnabled`; one definition for both Domain owners. | v2 | M3b |
| 13 | Index v5 | Compact v4 plus per-release `contentVersion` (omitted when 1) and EC-derived `<kind>Entries` count keys. | v4 | M3b |
| 14 | Publication source v4 | Same count and tag generalization. | — | M3b |
| 15–17 | Registry HTTP v3 | `contentCounts` keyed by kind; release entries tagged; live-list reference removed. | — | M3b |
| 18–20 | Authoring list/read v2, commands v2 | Tagged entries; summaries through the Editor kind table; reorder carries the tag and the flattened orderings of that version (absent keys stay). | — | M3c |
| 21–25 | Authoring diff v2, Review diff v2, sections v3, detail v4, raw entry v2 | Tagged; bounded diff from Domain; live-list references removed. | — | M3c |
| 26 | Plan v2, frame v2 | Package-level `contentVersion`, checked against the signed ReleaseDocument tag; kinds from it. The same Production increment includes reviewed in-place character-pool upgrades; the Preview-only v3 split is removed. | frame/plan v1 when it represents the complete plan | M3d |
| 27–28 | Snapshot v6, host messages v9 | Shapes unchanged; per-kind host schemas moved to `tavern/worldbook.ts`, `tavern/regex.ts`, `tavern/host-primitives.ts` (`helper-script.ts` is the script module). | none (host messages not registered) | M2, M4 |
| 29 | Ledger v3 | Shape unchanged. | v2 | M2 |
| — | Database | Migration `20261026221638` unchanged: version numbers and enum values stay. Adds the storage agreement test. | — | M3a |
| — | Ruleset | No new ruleset unless a judgment changes; moving rules into tables is byte-neutral. The `archive.submission-closure` fix changes judgment for script-bearing input (scriptless output stays identical), so it is rule v3 in ruleset `2026-10-27.v1`, as the opening-preset size fix became `submission.schema` v3 in `2026-09-07.v1` over the undeployed `2026-09-06.v1`. [Only shipped semantics are frozen](../../decisions/2026-08-30-workshop-post-launch-compatibility.md#1-shipped-shapes-become-the-compatibility-baseline), but [ruleset versions follow semantic changes](./workshop-rule-engine.md#adapters-and-safety) and completed runs are reused per snapshot and ruleset version, so the undeployed `2026-10-26.v1` is not reused. | — | M4, closure fix |

Under Option B the same table applies to the next version of each carrier, and
Database gains a migration widening the eight version gates.

## 7. Deployment and version skew

Independent units: Database, the Workshop Worker and its pages (including cached
pages), the Scripts CDN runtime and Tavern pages that keep an older runtime
loaded.

Script deployment under Option A, including the planned combined capacity
release, runs within the selected environment (see the
[script deployment order](./workshop-package-scripts.md#deployment-order-and-rollback)):

| Step | Change | Earlier Scripts runtime | Cached Workshop pages |
| --- | --- | --- | --- |
| 1 | Apply migration `20261026221638`. | Unaffected. | Unaffected. |
| 2 | Before deploying Workshop, hold all new release approvals. Workshop reads EC v1–v2 and every shipped version, writes tagged carriers, and emits Manifest/RD v2 and Index v4 while content is EC 1. The combined release also enables the larger capacity writer. | Earlier capacity limits still apply; an upgrade plan using frame v2 is rejected. | Reject new HTTP versions until reloaded (unchanged). |
| 3 | Release Scripts for the selected environment: reads Index v1–v5 with per-release isolation, Manifest/RD v1–v3, frame v1/v2 and Ledger v1–v3; writes Ledger v2 unless the inventory has a script, snapshot v6 and host messages v9. Verify the manifest and a reloaded Tavern connection and scriptless install, then resume scriptless approvals. | Rollback to it is safe for scriptless installations within the earlier capacity limits. | Fail the Tavern connection until reloaded: host messages v9 and snapshot v6 have no down-level (§3.6). |
| 4 | Resume script-bearing approvals and enable `workshop-editor-scripts`; the `archive.submission-closure` defect that blocked them is fixed by rule v3 in ruleset `2026-10-27.v1`, which step 2 deploys (see [readiness](./workshop-package-scripts.md#readiness)). The first script release makes the Index v5. | Fails on the whole Index until reloaded: inherent, because its v4 reader cannot isolate a release. | — |

Rollback: Workshop below step 2 still cannot read tagged carriers written since
step 2 (roll forward, unchanged). Scripts rollback leaves script installations
frozen (Ledger v3) and may reject content beyond earlier capacity limits; see
the [capacity rollback limits](./workshop-content-capacities.md#script-capacity-rollout).

A future kind (EC v3) after the refactor:

1. Database migration only if the kind adds release-entry enum values.
2. Deploy Workshop with EC v3 readers. No carrier version changes. Only
   collections containing the new kind carry tag 3; everything else stays
   byte-identical. Approvals need no hold: Scripts runtimes from the script
   release onward show tag-3 releases as needing a newer runtime and keep
   installing the rest.
3. If the kind is installable, release Scripts with its installer and any new
   host-ABI versions; down-level registrations keep earlier pages and runtimes
   working when the kind is absent.
4. A Workshop rollback leaves only tag-3 content unreadable, instead of every row
   written since the deployment.

## 8. Phase 2 milestones

Each milestone lands on its own with focused tests and slot-run repository checks.

| Milestone | Content | Bytes | Option | Status (2026-10-27) |
| --- | --- | --- | --- | --- |
| M0 | Kind-narrowing rule in report mode; register EC areas; record the D1/D2 pre-refactor measurement on a scratch branch. | neutral | A, B | Done; baseline 303 narrowing sites in 68 files. |
| M1 | EC owner with v1/v2 and facts (moves `content-schemas.ts`, `entry-kinds.ts`); one Manifest v1 and ReleaseDocument definition; pin frozen versions to frozen kind tuples instead of `WORKSHOP_ENTRY_KINDS` (the same sets today). | neutral | A, B | Done; 400 exported schemas structurally identical. The looser `mod-content` Manifest v1 payload was not merged. |
| M2 | `downlevel` codec support; move frame/plan and Index to it with golden bytes from `9ff6facc7`; register Ledger v2 (and decide host messages). | frame/Index neutral; Ledger changes output | A, B | Done; host messages not registered; golden bytes equal `9ff6facc7`. |
| M3a–d | Reshape unshipped carriers (§6); current models get unversioned names; register Manifest/RD v2; re-run M4 real-host and cross-version evidence (M3e); update the script deployment order. | changes unshipped bytes | A (B: later new versions) | Done (M3a–M3e); real host 5/5 at Helper `cee1fb45` and `0af42106`. |
| M4 | Per-capability kind tables and fact use: Rules, Editor, Review, Registry, Previewer, Tavern Runtime and Domain `tavern`, one capability per change, so sessions can work in parallel; bounded diff moves to Domain. | neutral | A, B | Done (M4, M4b, M5a): ten tables; the Editor SQL summary `CASE` is generated from the Editor table since the installable-kind change. |
| M5 | Make the validator blocking; update schema evolution, the `CONTRIBUTING.md` writer rule, capability boundaries and the script specification; record the D1/D2 post-refactor measurement. | — | A, B | Done (M5a validator, M5b measurement and documents); then the installable-kind change and a second measurement; targets met for D2, missed for D1 and EC files (§5.1). |

Planned order: M0 → M1 → M2 → M3 → deploy scripts → M4 → M5. As run, every
milestone landed before the script deployment. M4 can start after M1
in parallel with M2/M3 for capabilities whose files M3 does not touch (Editor UI,
Previewer, Tavern Runtime controller).

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Option A delays a verified feature and invalidates part of its real-host evidence. | M3e re-runs the existing real-host and cross-version suites; byte-neutral milestones can land first. |
| The open EC tag reads as loosening frozen schemas. | The tag is explicit and in-band, EC is frozen per version, unknown tags fail closed with a finite reason, and schema evolution records the rule and the range. |
| Down-level output differs from the shipped writer's bytes. | Golden bytes from `9ff6facc7` and the shipped baseline; round-trip representability instead of predicates. |
| Canonical tag computation on hot paths (autosave, 4,096 entries). | Introducing-version fast path, round-trip check only for kinds whose fields changed between versions; measured with the existing authoring autosave profile. |
| In-memory model change touches many consumers. | Staged per owner in M3; current models carry `contentVersion` and keep flattened orderings; typecheck found every consumer; no compatibility getters or forwarding layers. The cost reappears as test churn for each new EC version (§5.1). |
| Behavior tables grow into a framework or a new central file. | One table per capability with concrete functions, no cross-capability registry, no runtime registration; the module graph forbids importing another capability's table. |
| Type-aware lint cost or false positives. | Matches discriminant types equal to the live kind set, not strings; production `src` only; calibrated in report mode during M0–M5a. Its blind spots are listed in §5.2. |
| Earlier Scripts runtimes still fail the whole Index after the first script release. | Inherent to shipped v4 readers; documented in step 4; per-release isolation removes it for later kinds. |
| Database constraints still restate kinds. | Storage owner by design; the agreement test fails on drift. |
| Concurrent kind changes collide on the EC version number. | Intended serialization point; renumber before merge; frozen once shipped. |
| The shipped-baseline completion record is still missing. | This design removes no reader and rewrites no shipped byte, migration or frozen job. |

## 10. Non-goals

No reader removal, no change to shipped versions, SQL or migration history, no
rewrite of immutable releases or frozen publication jobs, no generic
plugin or kind-registry framework, no Script Review work, and no change to
opening presets, styles, assets or relations beyond keeping their orderings in
the carrier's `ordering`.
