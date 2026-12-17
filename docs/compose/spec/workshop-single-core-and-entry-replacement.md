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

Card Data derives logical core and ordinary DLC releases from the complete
card using maintainer-specified entries and passages. Each bundled release
requires that exact core. Record bundled versions and reuse the distributed
physical bindings for additions.

The distribution identifies the shipped card and verifies its physical
bindings. Publish the logical owner originals with their own integrity
evidence bound to that exact distribution. Verify at build time that normal
composition of core and all bundles reproduces the distribution. A shared
index can have different logical and distributed hashes. A capture matching
the distribution alone cannot establish its logical original.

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
including intentional removals. Even an empty confirmed set must round-trip
distinctly from a legacy ledger with unknown bundle membership. Never infer
installation from native switches.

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
3. Resolve packages with their declared dependencies.
   Check that the exact selected owner provides a
   built-in or added entry of the declared type. A missing or incompatible
   target blocks apply. Never create a substitute or switch versions silently.
4. Group all declarations by target ID pair. Evaluate each independently
   against the same published original, then [merge their results](#merging-changes-to-one-entry).
   Content conflicts stay outside the dependency graph.
5. Check the [pool requirement](#character-management) against the merged
   candidates. If the pool must be added, repeat resolution and merging
   once with the exact pool release required.

Use the verified owner original before any replacements for authoring,
validation, preview, preflight and restoration. For shared entries this
is the logical core body. The editor may also show the complete card.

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

For example, an art Mod appends an outfit to a dependency's Character
with `add` at `/images/-`. The Mod supplies the outfit asset.

## Text patch eligibility

A Worldbook or Character declaration may edit `/worldbook/content` with
one Unified Diff. If it also supplies JSON Patch, the resulting JSON body
must equal the original before applying the diff. Replacing a parent
object is allowed if it preserves the body. Use JSON Patch alone for a
whole-field change.

These rules also cover mixed text and EJS. Review the effective authored
body under the applicable executable-content rules. A clean line merge
does not establish that combined templates behave correctly. Show the
combined body in preview.

### Signed declaration

Sign the exact authoring version, SHA-256 of the owner body's UTF-8 bytes
and one or more hunks without file headers. Preserve whitespace, line
endings and the presence or absence of a final newline. For example,
this edits line two of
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

### Exact body baseline

Verify the authoring version and body hash at publication. At install
time require the resolved original to match `baseHash`, even when the
dependency range permits a newer version. Identical bodies across versions
are compatible. A changed body requires the author to regenerate and review
the edit. Do not fetch historical bodies to rebase it.

Apply all hunks at their declared coordinates with exact context and
deletions. Reject malformed or partial matches without searching elsewhere.

### Line conflicts

Compare actual changed lines and insertion points. Overlapping context
and edits to adjacent lines can coexist. Apply identical edits once.
Different edits to the same line, editing a deleted line, inserting inside
a deletion and different insertions at the same interior boundary conflict.
For pure end appends concatenate distinct provider suffixes in the
[array append order](#merging-changes-to-one-entry).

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

Report invalid patches, baseline mismatches and provider conflicts with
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

Authors need no pool declaration. Honor explicit dependencies, including
historical mappings. Derive any additional requirement from the final
candidates for each slot.
Compare the [runtime selection](#runtime-selection) over the resolved
installation with the distributed static rosters, preserving candidate
identity and multiplicity. Include transitive packages and proposed switch
edits. A change of version, description or artwork alone has no effect.

If any roster differs, require the matching pool DLC. Its eight Regex
edits supply no Characters. Verify the
final selection and dependencies in preview and Tavern preflight. Reject
an unsatisfied requirement or an incompatible explicit removal. Show an
automatic installation in the same confirmation. Import stays read-only.

Keep an installed pool until explicitly removed. A plan may restore the
distributed rosters and remove the pool together when dependencies allow.
Ordinary replacement reconciliation handles the eight slots.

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
and switches. Restoring a locally edited entry with installed patches
writes the merged result.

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
- Confirm removal of all bundles survives a ledger round trip. A legacy
  ledger with unknown membership still imports bundled releases.
- On a stock card, a transitive image-only edit and a nonparticipating
  addition need no pool. A group switch changing a roster requires it.
  Reject removal while candidates differ or a dependency requires it.
  Allow removal alongside restoration of the distributed rosters.

- Resolve an eight-patch DLC with zero added entries and allow removal of
  a blocked historical release. Verify all eight switches survive.
- Combine a parent edit preserving the body with a text edit. Reject a
  second body edit in that declaration, changed identity or invalid hunk.
  Accept an unchanged body across versions and reject a changed baseline.
  Merge independent lines and report conflicting lines before writing.

- Combine a description edit and two outfit appends in different selection
  orders. Preview and preflight must agree. Reimport without duplicates,
  restore a local edit, remove one provider, then remove the last after
  an owner upgrade. Verify the remaining image and final original list.
- Verify a disabled resource through its original EJS lookup.
