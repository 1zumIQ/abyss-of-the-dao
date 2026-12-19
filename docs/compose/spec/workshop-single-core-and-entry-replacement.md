# Workshop single core and entry replacement

> Status: Implemented. See the [card core](../../architecture/workshop-card-core.md).
>
> Decision: [One Workshop core and in-place entry replacement](../../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).
>
> Extended by: [preinstalled DLCs, text patches and pool planning](./workshop-preinstalled-dlcs-and-text-patches.md),
> with EC 4 line edits and cross-version three-way merge.

## Installation model

Each card version is an immutable upstream release that runs without
Workshop. Workshop represents it as one required, non-removable `daoyuan.core`
that owns built-in entries except those assigned to preinstalled DLCs. Each entry has one owner.
Resolution includes core, optional [Manifest-backed DLCs](./workshop-preinstalled-dlcs-and-text-patches.md#preinstalled-dlcs)
and [external packages](../../architecture/workshop-dymod-format.md).
The first two use Manifest entry IDs. External releases use Workshop IDs.

Remove CardComponent from the active model, including authoring, Registry,
resolution, preview, apply and saved selections. Ignore historical
component selections and stop writing the selection sidecar.

## Entry Groups

Card data lists built-in entry IDs by group for browsing and batch edits.
Groups have no ownership, dependency role or saved switch. An entry in
multiple groups shares one switch. Show enabled and total counts and
identify unavailable members.

Use the ordinary switch preview and confirmation flow. **Turn all on**
and **Turn all off** affect every editable member. **Restore defaults**
applies each editable member's effective default. For example, a group
can restore an enabled controller and disabled resources in one action.

## Historical releases

Normalize the verified Registry Index before solving, including transitive
candidates. Keep the signed bytes intact. Classify historical targets by
their original identity even if absent from the current card.

| Historical declaration | Interpretation |
| --- | --- |
| Any conflict with an original card component | Reject that release regardless of range or target presence. This takes precedence over dependency mapping. |
| Dependency on `daoyuan.regex.workshop_character_injection` | Map directly to `dlc:daoyuan.workshop_character_pool` with the same range. The DLC supplies the core dependency. |
| Other card component dependency | Map to `daoyuan.core` with the same range. |
| Package relation | Keep the ID and range. When mappings converge, require every dependency range to hold. |
| Package entry | Interpret as `operation: "add"`. Never infer replacements or dependencies from its content. |

Report the blocked release and component ID. An incompatible pin fails.
An unpinned solve may choose another eligible version. On import, show
incompatible installed releases and allow removal or upgrade without
silently changing the installation.

## Package entries

These operations describe independently published packages.

Use one `entries` collection keyed by the declaring package's entry ID.
Worldbook, Character, Regex and Script share their existing editors,
review, resource handling and version diff across both operations.

| Operation | Fields besides `type` and `operation` | Effect |
| --- | --- | --- |
| `add` | `content` | Supply a package-owned entry. |
| `replace` | `target` and `patch`, [`textPatch`](./workshop-preinstalled-dlcs-and-text-patches.md#text-patches) or both | Modify the existing target in place. |

A replacement's ID identifies the declaration in reviews and release
diffs. Replacements share the target's physical record, ordering slot
and native switch. Both operations count for runtime eligibility. A
patch-only package still has a ledger identity with zero physical
additions. Opening presets alone remain data-only.

## Authoring and resolution

1. Select an exact source version by `target.packageId` and `target.entryId`.
   The editor locks identity fields, generates edits and shows their diff.
   Require a direct SemVer dependency on the target owner, either
   `daoyuan.core` or another package.
2. At publication, apply the normal submission and review rules, including
   executable content review. Sign the operation, target, patches and
   referenced resources with the release.
3. Resolve packages with their declared dependencies.
   Check that the exact selected owner provides a
   built-in or added entry of the declared type. A missing or incompatible
   target blocks apply. Never create a substitute or switch versions silently.
4. Group all declarations by target ID pair. Evaluate each independently
   against the same published original, then [merge their results](#merging-changes-to-one-entry).
   Content conflicts stay outside the dependency graph.

Use the verified owner original before any replacements for authoring,
validation, preview, preflight and restoration.

## JSON Patch and resources

The [EC 4 private storage amendment](./workshop-regex-script-assets.md#ec-4-replacement-resources)
is implemented in source. A single operation can contain
the entire HTML or script string. Keep Regex and Script patches in private
entry resources, then restore the exact declaration for evaluation and
signing. Worldbook and Character edits stay inline.

Use [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch)
for standard [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html)
generation and validated application. Apply the nonempty `patch` in order
to a copy of the resolved [Entry Content](./workshop-entry-content-contract.md).
A failed operation rejects the declaration.

Pin a Script replacement to the exact owner version when its resulting
code depends on the original. A final literal assignment of the entire code
may use a range because Script Review sees the same code at every version.
Decode each original at its published version. Check the effective result
against the replacement vocabulary, even for an older original.

Check identity on the resulting content. Preserve IDs and identifying
names, including worldbook lookup comments, Regex script names and Script
names. Ownership, bindings, host UIDs and ledger metadata stay outside the
patchable document. Other valid fields are editable. A patched `enabled`
or `disabled` changes the default used for initialization and explicit
switch resets. Preserve existing live switches.

Resolve assets introduced by a patch through the declaring package's
normal publication and URL verification. Merge the published values
directly. Project the final image list into installation metadata and the
runtime image index.

For example, an art Mod appends an outfit to a dependency's Character
with `add` at `/images/-`. The Mod supplies the outfit asset.

## Merging changes to one entry

Compare each independent result with the resolved original. Merge actual
value changes, including changes within a replaced object. Never replay
one provider's operations on another provider's result.

1. Ignore unchanged values. Apply identical changes or deletions once,
   retaining all contributor IDs. Distinguish missing values from JSON `null`.
2. Merge objects recursively by member, including additions to a previously
   absent object. Deletion or a type change conflicts with a different
   edit to that value or its descendants.
3. Treat scalars, including whole bodies, as indivisible. Divergent values
   conflict.
4. For `/images`, `/worldbook/keys` and `/worldbook/secondary_keys`, combine
   pure appends when every result keeps the original prefix intact. Keep
   that prefix once and concatenate distinct suffixes in
   [resolver load order](../../../packages/domain/src/resolution/graph.ts),
   breaking ties within a package by binary entry ID. Preserve order
   within each suffix.
5. Treat all other array changes as whole values. Divergent results
   conflict, including a deletion and a different index edit.

Validate each declaration's result and the final merged content for
identity, schema, cross-field constraints, resource closure and limits.
Preview and Tavern preflight independently verify the same signed inputs,
contributors and deterministic result. Installation does not repeat
submission review.

Report invalid patches and provider conflicts with the target, field,
package versions and entry IDs. Block the plan before writing. Never drop a
contributor.

## Official character-pool DLC

Publish `dlc:daoyuan.workshop_character_pool` for each supported core
version. Align release numbers with core for [historical ranges](#historical-releases).
For example, DLC 5.6.0 directly requires `"daoyuan.core": "5.6.0"`.
A Mod requiring `"dlc:daoyuan.workshop_character_pool": "^5.5.0"` can use
that release on core 5.6.0.

Generate one `regex` replacement per slot and zero additions from the
[character Regex contract](../../../packages/domain/src/tavern/character-regex-contract.ts).
Each changes only `findRegex` and `replaceString` on one original slot.
Merge other providers normally. Before writing, Preview and Tavern preflight
verify all final templates against the reviewed bodies for the card's
core version. A mismatch blocks the plan. Card data supplies the original pools and
the runtime performs the draw.

The accepted [5.7.0 extension](./workshop-preinstalled-dlcs-and-text-patches.md#runtime-directories)
keeps this package ID and displays Workshop Injection (创意工坊注入).
Its EC 4 release requires core 5.7.0 and uses a Worldbook `textPatch` per
controller alongside the Regex JSON patches. The release contains only
replacements. Verify every reviewed directory read
after merging while permitting independent edits elsewhere. Publish 5.7.0 as the
first injection release for core 5.7.0. Preserve earlier pool-only releases.
Follow the [migration rules](./workshop-preinstalled-dlcs-and-text-patches.md#migration-from-56x-to-570)
when copying a previous card's installation.

## In-place writes and restoration

Write each changed target once in its original location. A disabled
worldbook entry remains accessible to existing `getwi` callers by name.

### Restoring local edits

Entry and package restore compare observed controlled content with the
expected result of all installed contributions. Ignore native switches and
unmanaged host metadata. Preserve providers and switches. Restoring a
locally edited entry with installed patches writes the merged result.
For [scripts](./workshop-package-scripts.md), differences confined to
`data`, `info` and `button.buttons` leave the installed status unchanged.
An explicit reset writes those values from the merged result. The reset
appears in the proposed changes and can be undone before applying it.

### Changing the installation

Build the [source-target plan](../../architecture/workshop-tavern-integration-v2.md#source-target-apply)
from the final package set, independently of action order. Preview identifies
providers and warns that content changes can discard local edits. Keep no
backup of the overwritten body, edit history or merge state.

| Transition | Behavior |
| --- | --- |
| Same expected content, target version and binding | Preserve local edits. Update changed provider membership without a content write. |
| Providers change | Recompute from the final owner's original and remaining patches. Removing the last restores that original. |
| Owner version or card changes | Verify the new binding and recompute against the new original. |
| External owner removed | Delete its additions and exclude them from the installed inventory. |
| Built-in DLC removed | [Disable its native entries in place](./workshop-preinstalled-dlcs-and-text-patches.md#bindings). |

Verify unique physical bindings and required sources before any mutation,
including removal-only plans. If withdrawal prevents rebuilding a retained
target, block the change. Keep stale-plan checks and durable readback.
After partial failure, recapture and show drift from the verified
installation. Matching content alone never establishes ownership.

## Cutover

Keep historical readers and signed bytes intact. Follow
[schema evolution](../../architecture/schema-evolution.md) for changed
contracts and record each lineage with its owner. Clients must reject
unsupported edits. Never drop them during down-level encoding or replay.

Follow the [pool planning rule](../../architecture/workshop-card-core.md#official-character-pool-dlc).
Preserve observed Regexes on import.
Preview migration against verified bodies even when the old card already
contains Workshop templates.

## Acceptance

- Resolve a replacement-only DLC and allow removal of
  a blocked historical release. Verify all slot switches survive.
- Combine a description edit and two outfit appends in different selection
  orders. Preview and preflight must agree. Reimport without duplicates,
  restore a local edit, remove one provider, then remove the last after
  an owner upgrade. Verify the remaining image and final original list.
- Verify a disabled resource through its original EJS lookup.
