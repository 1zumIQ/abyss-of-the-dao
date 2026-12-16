# Workshop card core and entry replacement

> This page describes the current implementation of the
> [single-core decision](../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).
> The [specification](../compose/spec/workshop-single-core-and-entry-replacement.md)
> remains the normative behavior. [Card components](./workshop-card-components.md)
> describes the model this replaced; its bytes remain readable as history.

## One core

An exact registered card is one fixed root, `daoyuan.core`, at that card's
version. The core owns every source-backed built-in entry with its stable
entry ID, source binding, default switch and exact source data. Installed Mods
and DLCs own the entries they add. Only the core and packages are resolution
nodes: there is no component node, activation, peer preference, exclusion or
saved component selection.

Installation and native activation stay independent. A switch edit never
changes graph membership, satisfies a conflict or releases a replacement
target. Import preserves observed switches, including groups that are all off,
and an old component selection sidecar is never read as switch intent or
written again.

`@daoyuan/domain/card-manifest` holds the model:

- `normalizeCardManifest` reads a published envelope of any version as
  `CardManifestData`: one core whose `entries` are the source-backed built-in
  entries, plus `entryGroups`. A CardManifest v1 component becomes an Entry
  Group with the same ID, name and description. The core and groups without
  source-backed members are dropped, and the build-generated Workshop
  character-pool Regex disappear: the official DLC now patches the original
  slots in place.
- CardManifest v2 (`cardManifestDataSchemaV2`) is that shape as published for
  future card versions. Shipped v1 manifests keep their bytes and pinned
  hashes. A hash is always computed over the envelope as published, never over
  its normalized form.
- Card Data's `loadPublishedCardCoreSnapshot` returns the published envelope,
  its hash and the normalized card. Index v7 and publication source v6
  carry either published shape. Only historical v1 cards require the old
  component graph proof. New cards have no component view.

## Entry Groups

An Entry Group is card data that lets a player browse and switch a named set of
built-in entries together. An entry may belong to several groups, and every
group shows the same native switch. `summarizeCardEntryGroup` counts enabled,
total and unavailable members; `planCardEntryGroupSwitches` turns all on, turns
all off or restores each member's current effective default, including an
installed patch to that default. The batch goes through the same preview,
confirmation and writes as individual switch edits. A group is never
persisted, never a solver node and never a relation or replacement target.

## Package entries

A package's `entries` collection is keyed by the declaring package's entry ID.
Each entry states an `operation` beside its kind (`type`):

| Operation | Fields | Effect |
| --- | --- | --- |
| `add` | `type`, `operation`, `content` | Creates a physical entry owned by the package. |
| `replace` | `type`, `operation`, `target: { packageId, entryId }`, `patch` | Patches the existing built-in or package entry named by `target` in place. |

Entry-content version 4 introduced operations
([entry-content contract](../compose/spec/workshop-entry-content-contract.md)).
Entries of versions 1–3 state none and are read as additions. A replacement has
no physical UID, default switch, ordering slot or dependency node of its own;
it follows its package's version and lifecycle. Both operations count for
runtime eligibility, so a release of patches only is installable, while
opening presets alone stay data-only.

Writers choose the lowest entry-content version that represents a release
exactly, so a release without replacements keeps its previous bytes and tags.
In a `.dymod` archive a replacement's index entry is
`{ type, operation: 'replace', path }` and its signed document is
`{ target, patch }` ([format](./workshop-dymod-format.md)). Registry counts keep
their `<kind>Entries` keys and count both operations.

## Patches

`@daoyuan/domain/entry-patch` wraps
[fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch) for RFC 6902:

- `evaluateWorkshopEntryPatch` applies one patch, with validation, to an
  independent copy of the exact published original, in document order, and
  checks the result against the target kind's content schema. It rejects a
  change to an identity pointer, including through a parent path, root
  replacement or move. Identity pointers come from the kind facts: the
  display name and worldbook ID and comment of Worldbook and Character
  entries, the Regex ID and script name, and the Script name.
- `mergeWorkshopEntryPatches` merges every declaration's independent result
  against the same original. Objects merge by member, scalars and other arrays
  are indivisible, and `/images`, `/worldbook/keys` and
  `/worldbook/secondary_keys` combine appends that keep the original as a
  prefix, in resolver load order and then binary entry ID. It returns
  `merged`, `invalid-patch`, `conflict` (with the JSON Pointer and
  contributors) or `invalid-result`.
- `generateWorkshopEntryPatch` produces a patch from an edited copy for the
  editor, expressing appends to those arrays as `add …/-`.

The editor checks intermediate values against Draft schemas so unfinished
numbers and image selections survive autosave. Submission checks complete
authored content. Preview and Tavern check the published effective body at
the patch vocabulary, regardless of the original release's wire version.

A change to the default switch pointer changes the entry's effective default,
which initialization and explicit resets use. Live switches survive patch
changes and restores.

## Resolution

`@daoyuan/domain/resolution` solves the core and packages only. Each exact
release's relations are interpreted at read time by
`normalizeReleaseRelations`; signed bytes are never rewritten:

| Historical declaration | Interpretation |
| --- | --- |
| Dependency on `daoyuan.regex.workshop_character_injection` | Dependency on `dlc:daoyuan.workshop_character_pool` with the same range. |
| Dependency on any other card component | Dependency on `daoyuan.core` with the same range. |
| Conflict on any card component | The release is ineligible (`RELEASE_INELIGIBLE`), whatever the range. |

A conflict on `daoyuan.core` itself stays an ordinary conflict. A
replacement's target owner must be a direct dependency of the declaring
release. After the package graph resolves, `analyzeReplacementTargets` groups
replacements by target and reports a missing target owner dependency, a
missing target, a kind mismatch or a target that is itself a replacement. The
TypeScript solver and the Previewer's WebAssembly kernel share
`solverSemanticVectors`. The resolver request and response are in-process
values without an Envelope (`ResolverVersion` 2). The trusted catalog keeps its
v2 shape: a card is one required `daoyuan.core` that owns every built-in entry
(`trustedCardManifestOfCore`), and entry-content 4 release entries state their
operation and target.

## Official character-pool DLC

`dlc:daoyuan.workshop_character_pool` has one release per supported exact core
version, with release version equal to the core version and a dependency on
exactly that core. Each release has eight `regex` replacements and no
additions. Each patch, from `workshopCharacterPoolSlotPatch`, targets one
original pool slot of the
[character Regex contract](../../packages/domain/src/tavern/character-regex-contract.ts)
and changes only `findRegex` and `replaceString`. Card Data still supplies the
pools, and the runtime performs the draw. A new Mod that adds a participating
Character must depend directly on the DLC; author validation rule
`character.pool-dlc-dependency` enforces it.

## Validation

Author validation (ruleset `2026-12-15.v1`) evaluates every replacement in rule
`entry.replacement`. Validation and Review select the highest available version satisfying the direct
dependency in the frozen catalog for both core and package targets. An
unavailable baseline blocks submission. Each declaration is evaluated once
and the merge reuses those results. The editor offers to pin the selected
version. A script whose code depends on its original requires an exact pin.
A literal assignment of the complete code fixes the reviewed result across a
version range. Script Review analyzes the resulting code for both built-in
and package targets. Preview and preflight evaluate the actual resolved
version, including a lower version selected by another constraint.
Rules read originals through a
synchronous port. The validation runner first reads every original that
`workshopReplacementOriginalRequests` lists, through the application's
`ValidationReplacementOriginalReader`. A missing original blocks the gate; a
failed read retries the run.

## Installation

Preview and Tavern preflight derive the same merged content from the same
verified releases: registered card source for built-ins, verified release
content for package entries. Apply plan V3 lists only additions in package inventories. The source keeps
the recorded owner version. The target takes it from the selected owner
release or the single `target.coreVersion` for built-ins. Each target carries
its declarations,
merged `contentSha256` (`workshopReplacementContentSha256`) and whether to
`reconcile` or `restore`. The Tavern host writes each changed target once in
place, keeping its owner, book, UID, identity and live switch. The Installation
Ledger records each target's declarations so later imports recompute from the
complete provider set. Removing the last patch restores the original from the
owner's final exact version; no backup of an overwritten body is kept. The
[Tavern integration](./workshop-tavern-integration-v2.md) and
[local preview](./workshop-local-configuration-preview.md) pages own the exact
plan, preflight and restore behavior, and
[schema evolution](./schema-evolution.md) owns the version lineages.

Built-in originals come from one immutable card originals document per
published CardManifest (`@daoyuan/domain/card-manifest/originals`). The
Workshop build derives it from the exact registered `source.json` with
`@daoyuan/card-data/source-originals` and serves it as a static asset at
`/workshop/cards/originals/v1/<manifest hash>.json`; the server reads it
through the `ASSETS` binding. Preview and the Tavern host download it on demand for built-in targets with
`@daoyuan/card-data/card-originals` and verify the requested Worldbook, Character and Regex originals against the binding's
`tavernObservableHash`. A Script reproduces the complete Helper record with
its registered ID and default switch for comparison with `contentHash`.
CRLF code keeps its original line endings. A verified original takes priority
over a capture. A capture can supply the original only while it matches the
binding. Script updates reuse the existing Helper writer and its activation
checks. A simultaneous switch edit and body rewrite use one update.

Tavern verifies the append order independently from the signed Registry
dependencies and the binary declaration IDs before accepting the plan.
