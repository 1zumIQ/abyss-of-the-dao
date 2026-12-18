# Workshop preinstalled DLCs, text patches and pool planning

> Status: Accepted. Exact-baseline text patches are implemented in EC 5.
> Preinstalled DLCs and pool planning are pending. Cross-version three-way merge is deferred.
>
> Decision: [Preinstalled DLCs, text patches and pool planning](../../decisions/2026-12-16-workshop-preinstalled-dlcs-and-text-patches.md).
>
> Extends: [single core and entry replacement](./workshop-single-core-and-entry-replacement.md),
> whose rules apply unless this page changes them.

## Preinstalled DLCs

A card version becomes one logical `daoyuan.core` and its preinstalled
official DLC releases. An entry belongs to core or to the DLC that adds it.

Card Data derives logical core and ordinary DLC releases from the complete
upstream card using reviewed entries and passages. Each bundled release
requires that exact core. Record bundled versions and reuse the distributed
physical bindings for additions.

The distribution identifies the shipped card and verifies its physical
bindings. Publish the logical owner originals with their own integrity
evidence bound to that exact distribution. Verify at build time that normal
composition of core and all bundles reproduces the distribution. A shared
index can have different logical and distributed hashes. A capture matching
the distribution alone cannot establish its logical original. Patches to a
shared entry use the logical core body as their original. The editor may
also show the complete card.

For example, in 5.6.0 `dlc:daoyuan.taohuazhuozhuo` owns the three
Characters (UIDs 293–295) and the faction entry (302). Its two positive
`textPatch` declarations insert the faction introduction and the character
section into the shared Xuantian indexes (24 and 36). Both indexes stay
in core. Removing the DLC drops its contributions while the existing
`getwi` calls in entry 93 keep reading the same indexes.

Import is read-only. On first import, use the card's bundled releases as
the installed set. When reading a legacy ledger that predates preinstallation,
include those releases alongside its recorded packages. Preserve observed
switches even when all are off. Never infer installation from them.

For a card with bundled releases, the next confirmed apply records the
final set in a new ledger version. From that version on, the ledger
determines membership, including intentional removals and an empty set.
Never write such a ledger at an earlier version, even when it holds no
replacements: earlier versions mean unknown bundle membership.

Workshop exposes a bundled DLC toggle as an ordinary install or uninstall
request. Resolve dependents, conflicts and replacements as for any package.
An uninstalled owner cannot supply a replacement target even if its physical
record remains in the card.

Individual and group switches cannot activate entries of an absent owner.

### Bindings

| Transition | Behavior |
| --- | --- |
| Bundled owner removed | Disable its additions in place, retaining their names and UIDs. Exclude them from the installed inventory. |
| Bundled owner reinstalled | Reuse its original bindings and initialize its entries from the effective defaults. Never allocate duplicates. |

## Text patches

A `replace` entry supplies at least one of `patch` or `textPatch`.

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
are compatible. For now a changed body blocks the patch until the author
regenerates and reviews the edit.

Cross-version three-way merge is deferred. `baseVersion` locates the
authoring original, `baseHash` verifies it and `diff` reproduces the
author's result, so adding the merge later needs no new signed fields.
Until then installation uses `baseVersion` only to report a mismatch.

Apply all hunks at their declared coordinates with exact context and
deletions. Reject malformed or partial matches without searching elsewhere.

### Line conflicts

Compare actual changed lines and insertion points. Overlapping context
and edits to adjacent lines can coexist. Apply identical edits once.
Different edits to the same line, editing a deleted line, inserting inside
a deletion and different insertions at the same interior boundary conflict.
For pure end appends concatenate distinct provider suffixes in the
[array append order](./workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry).

Merge by line when every body change comes from `textPatch`. Otherwise the
body stays indivisible: whole-string and local edits can coexist only when
their results agree. Report baseline mismatches and affected lines with
other conflicts. Never insert conflict markers.

## Character management

Authors need no pool declaration. Honor explicit dependencies, including
historical mappings. Otherwise decide from the final candidates for each
slot whether to add the pool.
Compare the [runtime selection](#runtime-selection) over the resolved
installation with the distributed static rosters as sets of distinct
candidates per slot. Include transitive packages and proposed switch
edits. A change of version, description or artwork alone has no effect.

If any roster differs, add the matching pool DLC by default and show it in
the same confirmation. Its eight Regex edits supply no Characters. The user
can decline it. If it is declined or cannot be installed, warn in preview
that draws keep the distributed rosters: absent or switched-off Characters
can still be drawn and added ones cannot. The rest of the plan proceeds.
Tavern preflight verifies the planned packages without recomputing rosters.
Import stays read-only.

Check the rosters after merging. To add the pool, repeat resolution and
merging once with its exact release. If that fails, including the
[template check](./workshop-single-core-and-entry-replacement.md#official-character-pool-dlc),
keep the first result and warn. An explicitly selected or required pool
still blocks on that check.

Keep an installed pool until explicitly removed. Removing it while a roster
differs shows the same warning. Only a package dependency blocks removal.
Ordinary replacement reconciliation handles the eight slots.

## Runtime selection

Draw only from installed owners and enabled entries. Filter original
slot membership by the same rules, even when an uninstalled character's
physical record remains. Use the merged `beautyRankings` and
`automaticEncounters` flags for the respective pools. Missing flags
default to enabled. These flags affect selection only. The runtime already
filters by enabled entries but ignores flags patched onto built-in Characters.

## Cutover

Replace the [current submission rule](../../architecture/workshop-card-core.md#official-character-pool-dlc)
with the planning default. Follow [schema evolution](../../architecture/schema-evolution.md)
for the signed `textPatch` field and the new ledger version, including an
earlier Scripts runtime after a rollback. Clients must reject unsupported
edits.

## Acceptance

- Import the complete 5.6.0 card without writes or a pool install. Remove
  the bundled faction and confirm the pool in one plan. Check both indexes
  through entry 93, unrelated edits, the three characters' absence from
  draws and the four retained bindings. Reimport, reinstall and verify
  the original UIDs and one copy of each passage.
- Confirm removal of all bundles survives a ledger round trip. A legacy
  ledger with unknown membership still imports bundled releases.
- On a stock card, a transitive image-only edit and a nonparticipating
  addition need no pool. A group switch changing a roster adds it by default.
  Declining it, a pool conflict and removing it while candidates differ each
  warn without blocking the plan. Reject removal only while a package
  depends on it.
- Combine a parent edit preserving the body with a text edit. Reject a
  second body edit in that declaration, changed identity or invalid hunk.
  Accept an unchanged body across versions and reject a changed baseline.
  Merge independent lines and report conflicting lines before writing.
