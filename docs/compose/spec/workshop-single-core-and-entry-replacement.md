# Workshop single core and entry replacement

**Accepted target behavior, implemented.** See the
[architecture decision](../../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md)
and the [card core](../../architecture/workshop-card-core.md) page for the implementation.

## Installation model

The exact registered card fixes the version of the required, non-removable
`daoyuan.core` root. All built-in entries belong directly to core. Retain
their stable IDs, source bindings, default switches and exact source data.
An installed Mod or DLC owns the entries it adds. Its identity and version
continue to follow the [package contract](../../architecture/workshop-dymod-format.md).

Remove CardComponent from new manifests, authoring, publication rules,
Registry projections, resolution, preview, apply and saved selection state.
There are no component nodes, activation actions, peer preferences or
component exclusions in the active model. New relations can name only core
and packages.

Installation and native activation remain independent. A disabled worldbook
entry can supply content to EJS. Editing a switch never changes graph
membership, satisfies a conflict or releases a replacement target. Import
preserves observed switches, including all-off groups. Reading an old
selection sidecar must never turn entries on or off. Stop writing it in
the new model.

## Entry Groups

An Entry Group gives players a named set of built-in entries to browse and
control together. Card data supplies the stable entry IDs for the exact card
version. Existing functional groupings such as realms and MVU can seed this
list. An entry may appear in multiple groups. They all show the same native
switch. Grouping never changes ownership or availability.

| Player action | Effect in the configuration preview |
| --- | --- |
| Turn all on | Set all editable member switches to on. |
| Turn all off | Set all editable member switches to off. |
| Restore group defaults | Apply each member's current effective default, including any installed patch to that default. |
| Edit one member | Change only that switch, even after a group operation. |

In unmodified 5.6.0 the Xuantian group has one default-on controller and
nine default-off resources. Restoring defaults enables the controller and
keeps the resources available to EJS. Turning all on enables all ten.
Show the enabled count, total count and unavailable members. A batch uses
the same preview, confirmation and writes as individual switch edits.

Never persist a group toggle. No group is a solver node, dependency,
conflict, replacement target or selectable implementation. Reorganizing
groups cannot alter installed packages, switches or replacement ownership.

## Historical releases

Verify the original signed evidence before interpreting its relations.
Apply the following rules to each exact historical release, including
transitive candidates. Use the historical relation identity even when the
current card no longer lists that component.

| Historical declaration | Interpretation |
| --- | --- |
| Dependency on `daoyuan.regex.workshop_character_injection` | Substitute `dlc:daoyuan.workshop_character_pool` with the original range. The DLC supplies the core dependency. |
| Dependency on any other card component | Require `daoyuan.core` to satisfy the same SemVer range. |
| Several dependencies resolving to the same ID | Preserve every constraint, including any explicit core or DLC dependency. The selected version must satisfy all of them. |
| Any conflict targeting an original card component | Reject this release for installation, regardless of range, selected switches, other dependencies or target presence. |
| Other package relations | Preserve ordinary package IDs, ranges and resolution rules. |
| Any historical package entry | Normalize to `operation: "add"` under its original package identity. Never infer a patch from a conflict, name, ID similarity or body. |

Map relations from the verified Registry Index before solving. For example,
`"daoyuan.regex.workshop_character_injection": "^5.5.0"` becomes
`"dlc:daoyuan.workshop_character_pool": "^5.5.0"`. Do not add a second
core constraint for that mapping or inspect Character bodies to infer
dependencies. Preserve the original signed relations for verification.

The conflict rule takes precedence. Report the release and offending
component ID. Do not translate the conflict into a version-dependent core
conflict, drop it or ask the player to disable entries. An unpinned solve
may choose a different eligible release. A pinned incompatible release
fails. Show an already installed incompatible release as such, preserve
its observed inventory and allow removal or upgrade to an eligible release.
Import never silently deletes or converts it.

For example, a dependency on `daoyuan.realm.xuantian` at `^5.5.0` and one on
`daoyuan.worldbook.core.mvu` at `>=5.6.0` admit core 5.6.0 and exclude 5.5.7.
A conflict on `daoyuan.realm.immortal` at `<5.4.0` makes the same historical
release ineligible even on 5.6.0.

## Package entries

Use one `entries` collection keyed by the declaring package's entry ID.
For Worldbook, Character, Regex and Script, keep the content `type`
independent of the `operation`. Both operations share the kind's editor,
review, resource handling and version diff. There is no separate
`replacements` collection.

| Operation | Authored fields | Installation effect |
| --- | --- | --- |
| `add` | `type`, `operation`, `content` | Create a physical entry owned by this package. |
| `replace` | `type`, `operation`, `target`, `patch` | Patch the existing entry identified by `target.packageId` and `target.entryId`. |

The patch's own ID identifies its declaration across releases and review
findings. Only the target has a physical UID, placement and native switch.
A patch follows its package's version and installation lifecycle. It has
no independent switch, physical ordering slot or package dependency node.

Count both operations for runtime eligibility in publication, Registry,
resolution, preview and installation. A release with only patches is
installable and retains a ledger identity even with zero added entries.
Allocate new physical records and validate their inventory only for
additions. Opening presets alone remain data-only.

## Authoring and resolution

1. Select an existing built-in or package entry by its stable identity. The
   editor opens the exact source version in the ordinary editor for its
   type, locks identity fields and generates a patch from the author's edits.
   Show the effective diff for review. Authors need not write patch syntax.
2. Require a direct SemVer dependency on the target owner, `daoyuan.core`
   or the target Mod or DLC. The editor can add it. Sign the operation,
   target, ordered patch and referenced resources with the release.
3. Resolve the ordinary package graph first. Check each target against
   the exact selected version. Missing targets, wrong types and attempts
   to target another patch block apply. Report the target and version.
   Never turn a failed patch into an addition or silently change versions.
4. Group all selected `replace` entries by target owner and stable entry ID.
   Allow multiple declarations within and across releases. A shared target
   or overlapping JSON Pointer alone never establishes a conflict. Compute
   [one merged result per target](#merging-changes-to-one-entry) before
   generating the installation plan. Keep content conflicts out of the
   package dependency graph.

## JSON Patch and resources

Use [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch)
for [RFC 6902](https://www.rfc-editor.org/rfc/rfc6902.html) generation
(`compare`), validation and application (`applyPatch` with validation).
Workshop owns the merge rules. The existing `jsondiffpatch` can continue
to render differences for authors and reviewers.

For each target, obtain the exact resolved original as normalized
[Entry Content](./workshop-entry-content-contract.md). Use the registered
card source for built-ins and verified release content for package entries.
Evaluate each declaration on an independent copy of that original. Keep
the original, signed operations and other results immutable. Never replay
a patch on the live Tavern record or on another provider's result.

Support `add`, `remove`, `replace`, `move`, `copy` and `test` in document order.
Each `test`, `copy` or `move` sees the original plus earlier operations
in its own declaration. A test asserts a precondition at that point only.
Any failed operation rejects that patch. Check each result against the
target kind's schema, resource limits and normal review rules, including
script and executable content review. Repeat the relevant checks against
the resolved target during preflight.

Pin a Script replacement to the exact owner version when its resulting
code depends on the original. A final literal assignment of the entire code
may use a range because Script Review sees the same code at every version.
Decode each original at its published version. Check the effective result
against the replacement vocabulary, even for an older original.

Protect owner, entry ID, kind, physical UID, source binding and identifying
names, including worldbook lookup comments, Regex script names and Script
names. Check identity even for operations on parent paths, root replacement
and moves. Installation markers, host bindings and ledger data are outside
Entry Content. All other valid content fields are editable, including
triggers, order, images, injection settings, Regex behavior and Script
content. A change to `enabled` or `disabled` changes the effective default.
Use that default for initialization and explicit switch resets. Preserve
existing live switches through patch changes and content restores.

For example, a character art package can append an image to another
package's character. The following fragment illustrates the authoring
shape before publication.

```json
{
  "entries": {
    "entry_019ac375-2a81-7c02-9019-7ed13a459251": {
      "type": "character",
      "operation": "replace",
      "target": {
        "packageId": "mod:pub_v1_0123456789abcdef0123456789abcdef.characters",
        "entryId": "entry_019ac375-2a81-7c02-9019-7ed13a459252"
      },
      "patch": [
        {
          "op": "add",
          "path": "/images/-",
          "value": {
            "assetId": "asset_019ac375-2a81-7c02-9019-7ed13a459253",
            "theme": "Winter",
            "tags": ["outdoor"]
          }
        }
      ]
    }
  }
}
```

Resolve new asset references in the declaring package. Publish them through
its normal resource verification and URL conversion. Retained target
resources keep their original provenance. Preserve that distinction for
copied or moved values. Project the final image list into installation
metadata and the runtime image index. Removing the art package leaves
images contributed by other installed packages intact.

## Merging changes to one entry

Compare every independent result with the same original. Use the actual
JSON values at each path, including resolved asset references. A patch
that replaces a whole object may have changed only one member. Inspect
the resulting members even when the authored paths overlap. Do not replay
concatenated operations or pick a winning package.

1. Ignore unchanged values. Distinguish a missing member from JSON
   `null`. If every change at a path produces the same value or deletion,
   use it once and retain all contributing declaration IDs.
2. Merge objects recursively by member, including independent additions
   to a previously absent object. A deletion or change of type conflicts
   with a different edit to that value or its descendants.
3. Treat scalar values, including complete text and script bodies, as
   indivisible. Two different proposed values at the same leaf conflict.
4. For `/images`, `/worldbook/keys` and `/worldbook/secondary_keys`, combine
   independent appends when every changed array keeps the original as an
   unchanged prefix. Keep that prefix once. Append each distinct suffix
   in [resolver load order](../../../packages/domain/src/resolution/graph.ts),
   breaking ties within a package by binary entry ID. Keep each suffix's
   internal order. Identical resulting arrays contribute once. Recompute
   from the complete provider set so repeat imports cannot duplicate items.
5. Treat other arrays and non-append edits to an array as a single value.
   One changed result or identical results are valid. Divergent results
   conflict at the array path. Never reinterpret an index after a different
   provider removes or reorders elements.

Validate the complete merged content, including identity, cross-field
constraints, resource closure and limits. Independently valid patches can
produce an invalid combination. Report the target, affected JSON Pointer,
contributing package IDs, exact versions and patch entry IDs. Distinguish
an invalid individual patch from a conflict between valid contributions.
Block the proposed installation before any writes if the changes cannot
coexist. Never silently drop a provider or apply a partial result.

Preview and Tavern preflight must derive the same final content from the
same verified releases. Include the contributing declarations and merged
result in plan verification. Write each changed physical target once.

| Changes to one target | Expected outcome |
| --- | --- |
| One Mod revises the description and two others append different outfits | Keep the text and both outfits in deterministic order. |
| Two Mods set the same trigger to the same value | Apply it once. Removing either Mod leaves the value in effect. |
| Two Mods supply different descriptions | Block at `/worldbook/content` and identify both providers. |
| One Mod removes an image and another edits a different index in that array | Report the incompatible array results at `/images`. |

## Official character-pool DLC

Publish `dlc:daoyuan.workshop_character_pool` for each supported exact core
version. Align the DLC release version with that core version so historical
ranges retain their meaning. For example, release 5.6.0 directly requires
`"daoyuan.core": "5.6.0"`. A Mod can require
`"dlc:daoyuan.workshop_character_pool": "^5.5.0"`. The solver selects a
release satisfying both the Mod's range and the fixed core. A missing
compatible release makes the configuration unsatisfied.

Ship exactly eight `regex` entries with `operation: "replace"` and zero
additions. Generate their patches for the exact card from the
[character Regex contract](../../../packages/domain/src/tavern/character-regex-contract.ts).
Each targets one original stable slot ID and changes only `findRegex` and
`replaceString`. Keep the original host IDs, names, positions and switches.
Validate all eight merged results against the runtime's recognized templates
before writing. Other patches to the same slots follow the ordinary merge
rules. Missing or ambiguous targets, incompatible edits and invalid final
templates block the plan.
Card data still supplies the original pools and the runtime performs the
draw. The DLC supplies the eight edits.

Require a direct SemVer dependency on this DLC for new Mods that add
participating Characters or enable participation through a patch. The
editor can add it. Reject core alone, the old component ID and a transitive
dependency as substitutes. Use the [authored participation rule](../../../packages/domain/src/entry-content/facts/index.ts)
for additions. A default-enabled Character with beauty rankings or automatic
encounters enabled requires injection. Missing participation flags count as
enabled. A cosmetic patch alone introduces no new pool requirement. Local
switch edits never change the package graph. Historical dependencies follow
the [mapping above](#historical-releases).

Multiple Mods share one compatible DLC release. Removing one dependent
leaves the DLC in place while another requires it. Reject a configuration
that removes the DLC but retains a dependent. Removing the DLC recomputes
all eight Regex bodies from the final core version and any remaining
patches, preserving their native switches.

## In-place writes and restoration

The target retains its owner, book, UID and identity. A disabled worldbook
entry read through `getwi(null, name)` stays addressable under the same
name. Write the resulting content in place without adding another entry
or rewriting callers.

### Restoring local edits

Compute expected content from the exact installed releases by merging all
installed contributions against the target's published original. Compare
observed and expected controlled content independently of native switch
state and unmanaged host metadata. A valid combination of patches never
marks an entry as locally modified.

Both entry and package restore use the same comparison. Restore only
entries that differ, leaving the installation graph and native switches
unchanged. If the player made no edits and the contents match, disable
the action or return without a write.

| Published original | Expected with current packages | Observed | Restore local edits |
| --- | --- | --- | --- |
| A | A | A | No write |
| A | A | C | Restore A |
| A | B | B | No write |
| A | B | C | Restore B |

### Changing the installation

Compare the verified source and target declarations in the
[source-target plan](../../architecture/workshop-tavern-integration-v2.md#source-target-apply).
Reconcile by target identity, independent of action order. Compute the
final expected result from the final owner's original before any write.

| Final transition | Write |
| --- | --- |
| Same expected content, target version and binding | Preserve local edits and avoid a content write. Update provider membership if it changed. |
| Add, upgrade, downgrade, switch or remove providers while patches remain | Recompute with the final provider set. Write the changed result once. |
| Owner changes version or the card is replaced while patches remain | Verify the new binding and recompute all contributions from the new original. |
| Last patch removed, target retained | Restore the original from the owner's final exact version. |
| Target package also removed | Remove its entries normally. Skip restoration and its download. |

Use registered card source or a verified release artifact. A manifest hash
alone cannot reconstruct the original. Preview identifies the target and
all providers and warns that changing patches can discard local edits. Keep no
backup of the overwritten body, edit history or merge state.

Before mutation, verify sources and unique physical bindings, including
on removal-only paths. Block changes requiring an unavailable original,
for example after withdrawal. Preserve stale-plan checks, partial-write
reporting and durable readback. After a partial failure, recapture actual
content and expose differences from the verified installation. Matching
content alone never proves a provider is installed.

## Cutover

- Keep shipped CardManifests, signed releases, Registry history, frozen
  reviews and installed data readable and byte-stable. Normalize after
  verification. Use [schema evolution](../../architecture/schema-evolution.md)
  for changed persistent and cross-deployment contracts and record the
  lineages with their owners. Older clients must reject unsupported
  replacement releases rather than silently omit their edits.
- Replace the old Character submission rule with the official DLC rule.
  Preserve observed native Regexes on import. A reviewed Workshop body
  already present on a historical card is no proof of DLC installation.
  Preview the migration against verified source and target bodies before
  applying it. Retire component-specific peer selection and switching.
- Verify eligibility consistently in authoring, Registry, preview and
  Tavern preflight. Exercise an eight-patch DLC with zero physical additions
  and a blocked old release that can be removed.
- Exercise the merge examples in preview and preflight. Selecting the same
  packages in different orders must produce identical content. A conflict
  must identify the field and contributors before any host mutation.
- Verify a disabled EJS resource through its original lookup. Reapply
  the image example without duplication. Restore a local edit, remove one
  of two image providers, then remove the last after an owner upgrade.
  Confirm the remaining image at the first removal and the new owner's
  original list at the last, with unchanged target identity throughout.
