# Workshop card core and entry replacement

> This page describes the current implementation of the
> [single-core decision](../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).
> The [specification](../compose/spec/workshop-single-core-and-entry-replacement.md)
> defines its rules. The [text patch extension](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#text-patches)
> and pool planning are implemented. 5.7.0 adds preinstalled DLCs. [Card components](./workshop-card-components.md)
> describes the model this replaced; its bytes remain readable as history.

## One core

The distribution supplies every physical binding. The
[Manifest](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#preinstalled-dlcs)
assigns some entries to optional DLCs. Core owns the remainder. Both
keep their Manifest entry IDs and original primary records. A selected
DLC participates in dependency resolution at the card version. Its
content and integrity evidence come from the card. Import preserves
observed switches and ignores historical component selections. Ledger
v5 records explicit membership even when none remain. See the
[migration rules](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#migration-from-56x-to-570).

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

`summarizeCardEntryGroup` counts enabled, total and unavailable members.
`planCardEntryGroupSwitches` expands [group actions](../compose/spec/workshop-single-core-and-entry-replacement.md#entry-groups)
into ordinary entry edits. Overlapping groups share the native switch
and the effective default computed from installed patches.

## Package entries

[Entry Content](../compose/spec/workshop-entry-content-contract.md) v4
introduces `add` and `replace`. Earlier entries normalize to additions.
EC 4 binds Worldbook and Character line edits to an exact authoring body.
Registry counts include both operations. The
[archive format](./workshop-dymod-format.md) owns signed fields and
[schema evolution](./schema-evolution.md) covers version selection.

## Patches

`@daoyuan/domain/entry-patch` wraps
[fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch) for RFC 6902:

- `evaluateWorkshopEntryPatch` applies one patch, with validation, to an
  independent copy of the exact published original, in document order, and
  checks the result against the target kind's content schema. It rejects a
  change to an identity pointer, including through a parent path, root
  replacement or move. Identity pointers come from the kind facts: the
  display name and worldbook ID and comment of Worldbook and Character
  entries, the Regex ID and script name, and the Script name. A patch may hold
  4,096 operations; what its `copy` and `move` operations duplicate is bounded
  apart from that, because only they cost more than their own bytes
  (`WORKSHOP_ENTRY_PATCH_LIMITS`).
- `mergeWorkshopEntryPatches` implements the structured
  [merge rules](../compose/spec/workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry).
  It returns `merged`, `invalid-patch`, `conflict` (with the JSON Pointer
  and contributors) or `invalid-result`.
- `generateWorkshopEntryEdits` keeps structured changes in RFC 6902, including
  array appends at `/-`. When the author chooses line edits, it emits a
  headerless Unified Diff for `/worldbook/content` instead of a JSON assignment.

Submission and Review check the exact authoring version and body hash.
Preview and Tavern apply identical bodies directly across versions. On
a changed body, they read the [historical original](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#cross-version-three-way-merge)
and verify the signed SHA-256. The hunk reader always matches exact signed
coordinates. A single block of inserted or deleted lines maps directly.
For other changes, only the owner side uses `diffLines`. A distance above
4,096 line additions and deletions stops that search to bound quadratic work.
Preview distinguishes this limit from a conflicting edit. The evaluator projects surviving spans
to the selected body before provider merging. A whole-body JSON edit still
requires agreement on the whole result. Preview identifies rebased targets
and loads their combined body on demand as inert text.

The editor checks intermediate values against Draft schemas so unfinished
numbers and image selections survive autosave. Submission checks complete
authored content. Preview and Tavern check the published effective body at
the patch vocabulary, regardless of the original release's wire version.

## Resolution

`@daoyuan/domain/resolution` applies the [historical mappings](../compose/spec/workshop-single-core-and-entry-replacement.md#historical-releases)
through `normalizeReleaseRelations` without changing signed bytes.
A conflict on `daoyuan.core` itself remains an ordinary conflict.
The TypeScript solver and Previewer's WebAssembly kernel share
`solverSemanticVectors`. After resolution, `analyzeReplacementTargets`
checks direct dependencies, target existence, kind and ownership.
The trusted catalog projects the card through `trustedCardManifestOfCore`.

## Official character-pool DLC

The [specification](../compose/spec/workshop-single-core-and-entry-replacement.md#official-character-pool-dlc)
defines the built-in candidate at the selected core version. Card Data supplies its declarations without external publication or download. `workshopCharacterPoolSlotPatch` generates each Regex patch
and `characterPoolSlotIssues` checks the merged slots in Preview and Tavern.
[Planning](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#character-management)
compares each slot's distinct candidates after switches and replacements.
For 5.7.0 the same package also patches the controllers’ directory reads.
Runtime filters the original rows using effective membership and switches
and suppresses direct activation of directory entries in the scan copy.
Preview tries the exact release once when a roster or directory changes. Declining it
or failing the optional solve keeps the first plan with a warning. Explicit
dependencies remain binding. Tavern verifies the selected replacements and
uses the same candidate function at draw time. Built-in participation flags
come from the Ledger and switches come from the current primary book.

The [character Regex contract](../../packages/domain/src/tavern/character-regex-contract.ts)
defines slot order and pool membership. The card builder and runtime use
[one matching algorithm](../../packages/domain/src/tavern/character-pool.ts).
The builder requires a complete assignment. Tavern orders each slot by the
seed and keeps a placeholder for any slot it cannot fill. Candidate selection
and World Info scanning use the same eligibility rule. A selected name can
have several sources, but only eligible sources supply extra scan keys.
The public entry and image indexes exclude participation flags and host
locators. Changing flags alone updates draws without advancing the entry
index revision.

## Validation

Validation and Review select the highest version satisfying the direct
dependency in the frozen catalog. The runner preloads the originals
listed by `workshopReplacementOriginalRequests` for synchronous rules.
An unavailable original blocks submission. A read failure retries the run.
`entry.replacement` reuses individual evaluations for merging. Script
Review checks the resulting code under the [pinning rules](../compose/spec/workshop-single-core-and-entry-replacement.md#json-patch-and-resources).
Preview and preflight use the actual resolved owner, which can be older.

## Installation

[Preview](./workshop-local-configuration-preview.md) and
[Tavern preflight](./workshop-tavern-integration-v2.md#source-target-apply)
independently compute `workshopReplacementContentSha256` from verified
originals and contributors. The ledger records declarations for later
reconciliation. `replacementWrites` compares controlled content to decide
whether to preserve a local edit or write the recomputed result.

The Scripts controller carries each published CardManifest's SHA-256. It
selects the plan's card and any required authoring versions from the
authenticated Registry Index. Each published envelope must match its
registered hash. The independently captured card name still identifies the
current card. Missing, mismatched or ambiguous evidence cannot authorize a
built-in write. No historical card catalog is bundled into the controller.

The Workshop build derives built-in originals from the registered
`source.json` with `@daoyuan/card-data/source-originals`. Preview, Scripts
and the server use the manifest's source bindings as the directory of
immutable parts at `/workshop/cards/original-parts/v1/<manifest hash>/<part>.json`.
The pool slots share one file. Other Regex and Script bodies have
individual files. Characters share a file and Worldbook entries use the
first hex digit of the source hash. Each reader retains at most 2 MiB of
parts by uncompressed byte length. The server uses the `ASSETS` binding
and shares pending I/O only inside one operation.

Workshop continues serving the immutable v1 complete files for earlier
Scripts releases. On a missing part (HTTP 404), a browser may read the v1
document without retaining it. A malformed response cannot trigger this
fallback. All readers verify requested Worldbook, Character and Regex
originals against the binding's `tavernObservableHash`. A Script reproduces the complete Helper record with
its registered ID and default switch for comparison with `contentHash`.
CRLF code keeps its original line endings. A verified original takes priority
over a capture. A capture can supply the original only while it matches the
binding. Script updates reuse the existing Helper writer and its activation
checks. A simultaneous switch edit and body rewrite use one update.

Tavern verifies the append order independently from the signed Registry
dependencies and the binary declaration IDs before accepting the plan.
