# Workshop single core and entry replacement

**Accepted target behavior.** The [current implementation](../../architecture/workshop-card-core.md)
supports single core and JSON Patch. Text patches, preinstalled DLCs and
the new Character management rules are pending. See the
[architecture decision](../../decisions/2026-12-15-workshop-single-core-and-entry-replacement.md).

## Installation model

Maintain and ship one complete card that runs without Workshop. For each
card version, Workshop represents that distribution as one required,
non-removable `daoyuan.core` and its preinstalled official DLC releases.
Only core and [packages](../../architecture/workshop-dymod-format.md)
participate in dependency resolution. Each entry has one owner, either
core or the package that adds it.

Remove CardComponent from the active model, including authoring, Registry,
resolution, preview, apply and saved selections. Ignore historical
component selections and stop writing the selection sidecar.

### Preinstalled DLCs

Card maintainers identify the entries and shared passages belonging to
each DLC. At build time derive logical core and ordinary DLC releases
from the complete source. Each bundled release requires its exact core.
Card data records the bundled versions and reuses the original bindings
for their additions. Verify that core plus all bundled releases reconstructs
the distributed content under the normal merge rules.

For example, in 5.6.0 `dlc:daoyuan.taohuazhuozhuo` owns the three
Characters (UIDs 293–295) and the faction entry (302). Its two positive
`textPatch` declarations insert the faction introduction and the character
section into the shared Xuantian indexes (24 and 36). Both indexes stay
in core. Removing the DLC drops its contributions while the existing
`getwi` calls in entry 93 keep reading the same indexes.

Import is read-only. On first import, use the card's bundled releases as
the installed set. When reading a legacy ledger that predates preinstallation,
include those releases alongside its recorded packages. Preserve observed
switches even when all are off. The next confirmed apply records the final
set in the installation ledger. Thereafter the ledger determines membership,
including intentional removals. Never infer installation from native switches.

Workshop exposes a bundled DLC toggle as an ordinary install or uninstall
request. Resolve dependents, conflicts and replacements as for any package.
An uninstalled owner cannot supply a replacement target even if its physical
record remains in the card.

## Entry Groups

Card data lists built-in entry IDs by group for browsing and batch edits.
Groups have no ownership, dependency role or saved switch. An entry in
multiple groups shares one switch. Show enabled and total counts and
identify unavailable members.

Use the ordinary switch preview and confirmation flow. **Turn all on**
and **Turn all off** affect every editable member. **Restore defaults**
applies each editable member's effective default. For example, the
unmodified 5.6.0 Xuantian group restores one controller on and nine
resources off. Individual and group switches cannot activate entries
of an absent owner. Both use the same [Character rules](#character-management).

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

Use one `entries` collection keyed by the declaring package's entry ID.
Worldbook, Character, Regex and Script share their existing editors,
review, resource handling and version diff across both operations.

| Operation | Fields besides `type` and `operation` | Effect |
| --- | --- | --- |
| `add` | `content` | Supply a package-owned entry, reusing its card binding when preinstalled. |
| `replace` | `target` and at least one of `patch` or `textPatch` | Modify the existing target in place. |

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
3. Resolve packages including [the pool requirement](#character-management).
   Check that the exact selected owner provides a
   built-in or added entry of the declared type. A missing or incompatible
   target blocks apply. Never create a substitute or switch versions silently.
4. Group all declarations by target ID pair. Evaluate each independently
   against the same published original, then [merge their results](#merging-changes-to-one-entry).
   Content conflicts stay outside the dependency graph.

The published original is the owner's entry before any replacements.
For shared core entries, generate and verify patches and `baseHash`
against the logical core entry at the corresponding version.
The editor can show the complete distribution alongside the owner source.
Never use the already composed card as a patch base.

## JSON Patch and resources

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

For example, an art Mod can append an outfit to another Mod's character.

```json
{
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
```

## Text patch eligibility

A `worldbook` or `character` replacement may include one `textPatch`.
It always edits `/worldbook/content`, regardless of content or line count.
The editor generates a Unified Diff. Whole-field JSON replacement remains
available for every supported string field.

If a declaration includes both forms, compare the JSON Patch result's
body with the original. An unchanged body leaves the text patch free to
apply, even if the JSON operations replaced a parent object. An actual
body change follows the same whole-string conflict rule as any other
contribution.

### Signed declaration

Record the target owner's exact authoring version, SHA-256 of the normalized
body's UTF-8 bytes and a Unified Diff with one or more hunks. Omit file
headers. Preserve whitespace, line endings and the final newline if present.
This example edits line two of
`"Ascension\nSurvive three trials.\nGain five years of life.\n"`.

```json
{
  "textPatch": {
    "baseVersion": "5.6.0",
    "baseHash": "sha256:de63cb9b8e08f9808610b39b8d5632737d816110532b75aafeeafc1e900d7834",
    "diff": "@@ -1,3 +1,3 @@\n Ascension\n-Survive three trials.\n+Survive nine trials.\n Gain five years of life.\n"
  }
}
```

### Three-way merge across versions

1. Verify the base version and hash at publication. At install time, use
   the resolved original if its body matches `baseHash`. Otherwise read
   the verified body from `baseVersion` and check its hash. Missing or
   mismatched evidence blocks the patch.
2. Apply the diff at the declared coordinates on that exact base. Require
   valid hunks and exact context and deletions. Never search for another
   match or apply only part of the diff.
3. When upstream changed, three-way merge the author's result and the
   resolved original against the authoring base. In the example, an
   upstream reward of eight years survives alongside nine trials. An
   upstream edit to five trials conflicts with the author's nine.
4. Express each provider's result relative to the resolved original and
   combine the changes using the same line rules.

### Line conflicts

Compare actual changed lines and insertion points. Overlapping context
and edits to adjacent lines can coexist. Apply identical edits once.
Different edits to the same line, editing a deleted line, inserting inside
a deletion and different insertions at the same interior boundary conflict.
For pure end appends keep the upstream suffix first, followed by distinct
provider suffixes in the [array append order](#merging-changes-to-one-entry).

## Merging changes to one entry

Compare each independent result with the resolved original. Merge actual
value changes, including changes within a replaced object. Never replay
one provider's operations on another provider's result.

1. Ignore unchanged values. Apply identical changes or deletions once,
   retaining all contributor IDs. Distinguish missing values from JSON `null`.
2. Merge objects recursively by member, including additions to a previously
   absent object. Deletion or a type change conflicts with a different
   edit to that value or its descendants.
3. Use [line merging](#line-conflicts) when every body change comes from
   `textPatch`. Otherwise treat scalars as indivisible. Whole-string and
   local edits can coexist only when their results agree.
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

Report invalid patches, upstream conflicts and provider conflicts with
the target, field, affected lines where applicable, package versions and
entry IDs. Block the plan before writing. Never drop a contributor or
insert conflict markers.

## Official character-pool DLC

Publish `dlc:daoyuan.workshop_character_pool` for each supported core
version. Align release numbers with core for [historical ranges](#historical-releases).
For example, DLC 5.6.0 directly requires `"daoyuan.core": "5.6.0"`.
A Mod requiring `"dlc:daoyuan.workshop_character_pool": "^5.5.0"` can use
that release on core 5.6.0.

Generate eight `regex` replacements and zero additions from the
[character Regex contract](../../../packages/domain/src/tavern/character-regex-contract.ts).
Each changes only `findRegex` and `replaceString` on one original slot.
Merge other providers normally. Before writing, verify all eight final
templates with the runtime's slot recognition rules. Card data supplies
the original pools and the runtime performs the draw.

### Character management

Workshop supplies the pool requirement during planning. Authors need
no pool dependency declaration. Honor explicit dependencies, including
historical mappings, through normal resolution.

A release contains Characters if any entry has `type: "character"`.
Count both `add` and `replace`, including image-only edits, disabled
entries and characters excluded from both pools. Apply this test to
all Mods and DLCs regardless of origin.

Preview and Tavern preflight use two comparisons over the full dependency
closure, including transitive changes.

1. **Current to target.** An install, removal or version change requires
   the pool if either the outgoing or incoming release contains Characters.
   Direct Character edits, restores and switch changes, including batch
   edits, also require it.
2. **Complete distribution to target.** The pool must remain installed
   while a release containing Characters differs in presence or version,
   or a managed Character switch differs from its distributed setting.

When required, include the matching pool DLC in resolution and show any
installation in the same confirmation. Declining cancels the plan.
Viewing or importing a card never installs anything.

Remove the pool only on explicit request. Reject removal if the second
comparison or a package dependency still requires it. Otherwise a plan
using the installed pool may restore the distributed Character state and
remove the pool together. Recompute the eight slots from their originals
and remaining providers. Never generate custom static rosters for
individual selections.

### Runtime selection

Draw only from installed owners and enabled entries. Filter original
slot membership by the same rules, even when an uninstalled character's
physical record remains. Use the merged `beautyRankings` and
`automaticEncounters` flags for the respective pools. Missing flags
default to enabled. These flags affect selection only.

## In-place writes and restoration

Write each changed target once in its original location. A disabled
worldbook entry remains accessible to existing `getwi` callers by name.

### Restoring local edits

Entry and package restore compare observed controlled content with the
expected result of all installed contributions. Ignore native switches and
unmanaged host metadata. Restore only actual drift. Preserve providers
and switches, applying the pool requirement for Character changes.

| Published original | Expected | Observed | Restore |
| --- | --- | --- | --- |
| A | A | A | No write |
| A | A | C | Restore A |
| A | B | B | No write |
| A | B | C | Restore B |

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
| Owner removed | Delete ordinary additions. Disable additions bound to the original card in place, retaining their names and UIDs. Exclude both from the installed inventory. |
| Bundled owner reinstalled | Reuse its original bindings and initialize its entries from the effective defaults. Never allocate duplicates. |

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

Replace component-specific injection rules and mandatory author dependency
checks with the plan requirement. Preserve observed Regexes on import.
Preview migration against verified bodies even when the old card already
contains Workshop templates.

## Acceptance

- Import the complete 5.6.0 card without writes or a pool install. Remove
  the bundled faction and confirm the pool in one plan. Check both indexes
  through entry 93, unrelated edits, the three characters' absence from
  draws and the four retained bindings. Reimport, reinstall and verify
  the original UIDs and one copy of each passage.
- Require the pool for a transitive image-only Character replacement,
  a release dropping its last Character and a group Character switch.
  Reject premature pool removal. Allow explicit removal when the same
  plan returns to the distributed state and dependencies permit it.
  A Worldbook-only change on a stock card needs no pool.
- Resolve an eight-patch DLC with zero added entries and allow removal of
  a blocked historical release. Verify all eight switches survive.
- Combine a parent-object edit that leaves the body unchanged with a text
  edit. Reject a changed identity, a missing required base and an invalid
  hunk. Check the three-way example and report conflicting lines before
  writing.
- Combine a description edit and two outfit appends in different selection
  orders. Preview and preflight must agree. Reimport without duplicates,
  restore a local edit, remove one provider, then remove the last after
  an owner upgrade. Verify the remaining image and final original list.
- Verify a disabled resource through its original EJS lookup.
