# Workshop entry-content contract and kind ownership

> [Entry operations](../../architecture/workshop-card-core.md#package-entries)
> and [text patches](./workshop-preinstalled-dlcs-and-text-patches.md#text-patches) extend this design in EC v4. See [schema evolution](../../architecture/schema-evolution.md)
> for current readers and writers.
>
> Status: Implemented with Option A (chosen by the user).
> Date: 2026-10-27. Milestones M0–M5 are done; where the implementation
> deviates from the proposal, the sections below describe what was built. After
> the installable-kind change (§3.4), the dummy-kind measurement meets the
> change-surface targets for D2 but not for D1 (2 compile-forced and 8 full
> production files outside the owners, all copy or frozen shapes) or for EC
> files modified.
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
ordering keys per version) and the reader range. `resource/index.ts` derives the
Regex and script resource references and entry byte limits from the kind facts.
The proposed one file per kind and version was not built, so a new kind modifies
all five files instead of adding files and one reader-range line. The version number
remains the intended serialization point: concurrent kind changes agree on the
next version before merge.

Package entries, narrowest first:

| Entry | Exports | Who may import |
| --- | --- | --- |
| `@daoyuan/domain/entry-content` | Versions and reader range (`WORKSHOP_ENTRY_CONTENT_VERSIONS`, `CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION`), per-version builders (`workshopEntryUnion`, `workshopTaggedEntryUnion`, `workshopEntryReferenceUnion`, `workshopEntryKindSchemaAt`, `workshopEntryOrderingShapeAt`, `workshopEntryOrderGroupSchemaAt`, `workshopEntryKindShapeAt`, `workshopEntryContentSchemaAt`, `installableWorkshopEntryKindsAt`, `installableWorkshopEntryKindSchemaAt`, `workshopEntityEntryKindsAt`, `workshopEntityEntryKindSchemaAt`), `byWorkshopEntryContentVersion`, `lowestWorkshopEntryContentVersion`, ordering normalization/lowering and permutation checks, current entry unions and types. | Any lineage codec or consumer. |
| `@daoyuan/domain/entry-content/facts` | `workshopEntryLabel`, `workshopEntryOrderGroup`, `workshopEntryOrderingKey`, `workshopEntryArchiveDirectory`/`ArchivePath`, `workshopEntryDefaultEnabled`, `workshopEntryLocalId`, `isWorkshopEntityEntry`, `isWorkshopEntityEntryKind`, `workshopEntryWikiKind`, `WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS`, `workshopScriptEntryIds`, `isWorkshopInstallableEntry`, `WORKSHOP_ENTRY_ORDER_GROUPS`, `WORKSHOP_ENTRY_ORDERING_KEYS`, `workshopReleaseInventoryEntryIds`. Take an entry; no kind narrowing at the call site. | Projection and presentation code. |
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
| Rules | `rules/src/entry/kinds` (`rules.entry.kinds`), `rulesEntryKind`; `tavern-projection/kinds` (`rules.tavern-projection.kinds`), `rulesTavernProjection`; `tavern-apply/kinds` (`rules.tavern-apply.kinds`), `rulesTavernApplyKind` | Released-content parse, Tavern projections, signed-document checks, name/recursion findings (script code findings stay outside the table, in `script-code-findings.ts`, so the browser loads it without the JavaScript parser), character-injection requirement; installability preparation and findings; marker sources |
| Editor | `editor/src/domain/kinds` (`editor.domain.kinds`), `editorEntryKind`; `authoring/ui/editor/entries/kinds` (`editor.authoring.ui.editor.entries.kinds`), `editorEntryForm`; its `presentation.ts`, `entryTypeLabel` | Script-editing availability, label limit, new-entry template, Tavern JSON import adapters, summaries, derived fields, WebMCP script fragment and reorder note, Quick Character guard; client type label, placeholder, header action, form, dependency notice, field IDs |
| Review | `review/src/ui/kinds` (`review.ui.kinds`), `reviewEntryKind` | Patched entry detail, entry modal (null falls back to raw JSON) |
| Release presentation | `release-presentation/src/ui/client/entry-preview` (`release-presentation.ui.client.entry-preview`); `release-presentation/src/domain/entry-kinds.ts`, `entryKindLabel` | The preview of each kind, its body, icon and label, and the group order, shared by Registry and Review |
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
| EC helpers | `installableWorkshopEntryKindsAt(version)`, `installableWorkshopEntryKindSchemaAt(version)`, `WorkshopInstallableEntryKind(At)`; facts `isWorkshopInstallableEntry`, `WorkshopInstallableEntry<Entry>` |
| Apply plan v2 | Source and target package entry kinds are the installable kinds of the package's EC tag. Plan v1 keeps its frozen EC 1 kinds. |
| Tavern Runtime | The table is keyed by the plan kind (`TavernRuntimeKind`), and `PlanEntryIdentity.kind` is the plan kind, so both follow the fact. Plan materialization compares plans with the verified release material, which holds only installable entries (Rules `createVerifiedReleaseEntries`). |
| Previewer | The table and its kind types are keyed by `WorkshopInstallableEntryKind`. Actual state, package content, exact-release proposals (view model and Worker) and the Worker plan builder read ReleaseDocument entries through `isWorkshopInstallableEntry` or an installable inventory. The proposal and content-inventory kind enums and `installedEntrySourceKindV1` take installable kinds. |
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

## 5. Change-surface metric and validator

### 5.1 Metric

Simulate a dummy kind in a local scratch branch (never pushed) on the
pre-refactor and the post-refactor trees and run
`pnpm report:change-surface --range <base>..<dummy>`:

- **D1, new kind:** a non-installable text kind with its own order group, carried
  through authoring, Validation, Review, Publication and Registry.
- **D2, field change:** an optional field added to the script body.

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
   `review.ui.kinds`, `review.ui.kinds.labels`; Release presentation
   `release-presentation.ui.client.entry-preview`; Registry `registry.ui.client.release.kinds`; Previewer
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
allows; see the [script spec](./workshop-package-scripts.md#contract-compatibility)).

Behavior fix found by the rule: Registry `modal-entry` used to reject only Regex
entries and threw an uncaught `WorkshopModalEntryPresentationError` for a script
entry; it now uses `isWorkshopEntityEntry`, so a script (or any non-entity)
entry modal returns not-found, like Regex.

## 6. Lineage-by-lineage migration (Option A)

Registered lineages and their versions are owned by
`docs/architecture/schema-evolution.md` §3.

| # | Lineage | Option A target | Down-level | Milestone |
| --- | --- | --- | --- | --- |
| — | Ruleset | No new ruleset unless a judgment changes; moving rules into tables is byte-neutral. The `archive.submission-closure` fix changes judgment for script-bearing input (scriptless output stays identical), so it is rule v3 in ruleset `2026-10-27.v1`, as the opening-preset size fix became `submission.schema` v3 in `2026-09-07.v1` over the undeployed `2026-09-06.v1`. [Only shipped semantics are frozen](../../decisions/2026-08-30-workshop-post-launch-compatibility.md#1-shipped-shapes-become-the-compatibility-baseline), but [ruleset versions follow semantic changes](./workshop-rule-engine.md#adapters-and-safety) and completed runs are reused per snapshot and ruleset version, so the undeployed `2026-10-26.v1` is not reused. | — | M4, closure fix |

## 7. Deployment and version skew

The script deployment order and rollback are owned by the
[script deployment order](./workshop-package-scripts.md#deployment-order-and-rollback).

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

## 9. Risks

| Risk | Mitigation |
| --- | --- |
| Option A delays a verified feature and invalidates part of its real-host evidence. | M3e re-runs the existing real-host and cross-version suites; byte-neutral milestones can land first. |
| The open EC tag reads as loosening frozen schemas. | The tag is explicit and in-band, EC is frozen per version, unknown tags fail closed with a finite reason, and schema evolution records the rule and the range. |
| Down-level output differs from the shipped writer's bytes. | Golden bytes from `9ff6facc7` and the shipped baseline; round-trip representability instead of predicates. |
| Canonical tag computation on hot paths (autosave, 4,096 entries). | Introducing-version fast path, round-trip check only for kinds whose fields changed between versions; measured with the existing authoring autosave profile. |
| In-memory model change touches many consumers. | Staged per owner in M3; current models carry `contentVersion` and keep flattened orderings; typecheck found every consumer; no compatibility getters or forwarding layers. The cost reappears as test churn for each new EC version. |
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
