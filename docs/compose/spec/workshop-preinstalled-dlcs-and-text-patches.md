# Workshop preinstalled DLCs, text patches and pool planning

> Status: Accepted. EC 4 text patches support exact application and cross-version three-way merge.
> The 5.7.0 bundles and unified Workshop Injection are implemented. Publishing their releases is a separate operator action.
>
> Decision: [Preinstalled DLCs, text patches and pool planning](../../decisions/2026-12-16-workshop-preinstalled-dlcs-and-text-patches.md).
>
> Extends: [single core and entry replacement](./workshop-single-core-and-entry-replacement.md),
> whose rules apply unless this page changes them.

## Preinstalled DLCs

A card version becomes one logical `daoyuan.core` and its preinstalled
official DLC releases. An entry belongs to core or to the DLC that adds it.

Card Data derives logical core and bundled releases from the verified
distribution. Each bundle requires that exact core. Record its version and
reuse the distributed bindings. Bind each owner's original and integrity
evidence to that distribution. At build time, composing core and all bundles
without Workshop Injection must reproduce the complete upstream card.

### 5.7.0 ownership

Each [5.7.0 bundle](../../../packages/content/src/workshop-identity/preinstalled-dlcs/5.7.0)
has a JSON file containing its package ID, display name and ordered pairs
of source UID and permanent release entry ID. Preserve entry IDs across
edits. Register new files in the [bundle loader](../../../packages/content/src/workshop-identity/bundles.ts).
Run `pnpm --filter @daoyuan/card-data generate:workshop-card-manifests`
after changing membership. The generator derives directory labels from
the card and character registry, and migration titles from the matching
5.6.0 Manifest bindings. Do not edit the generated projection by hand.

Map each stable built-in ID and its original primary-book binding to one
bundle package and release entry ID. Verify the mapping against the exact
distribution. Use that same mapping for groups, migration, replacements,
draws and inventory. Exclude the mapped entries from logical core. Never
create a managed-book duplicate or allow a second writer for the same UID.

Filter only rows that identify an entry by its own label. For example,
if a kingdom's description mentions a guild, disabling the guild leaves
the kingdom's description intact. An entry without a directory row still
has a switch and retains its original pool eligibility.

Each bundle has one install toggle. Its faction and Character entries have
independent switches. Never follow references in prose, cascade a faction
switch to its Characters or rewrite mentions in other entries.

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
| Bundled owner reinstalled | Reuse its original bindings and initialize its entries from the effective defaults. Preserve unrelated local body edits. Never allocate duplicates. |

When both a provider and its bundled owner leave, show restoration of
the previously patched entry in Preview. Include its original content hash
in the plan and verify the outgoing release before restoring the primary
record. A disabled binding can later become active on reinstall.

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

The editor, submission and review use the exact authoring version.
Verify its body against `baseHash`. At installation, resolve dependencies
and check the selected owner, target and kind as usual. If the resolved
original matches `baseHash`, apply the edit directly at any permitted
version. No history is needed.

Apply all hunks at their declared coordinates on the matching original.
Require exact context and deletions. Reject malformed or partial matches
without searching elsewhere.

### Cross-version three-way merge

When the resolved body differs, obtain the same owner's original addition
at `baseVersion` by stable entry ID and kind. This works in either version
direction. Verify the historical body against `baseHash` before reading
the hunks. An unavailable or substituted original blocks any result that
requires it. Current Tavern content never supplies a historical base.

- For core, use that version's Registry CardManifest and verified original
  parts. Scripts also pins the manifest against its registered hash.
- For a package, use its exact ReleaseDocument from the pinned Registry.
  A yanked release with a retained document may supply history. A withdrawn
  package without a document cannot. History grants no installation rights,
  adds no solver candidates and needs no private archive.

Compare the signed edits to the owner changes from the historical body to
the selected original. Preserve non-overlapping changes. Drop changes the
owner already made and subtract shared deletions. Refuse conflicting edits
and ambiguous matches across repeated lines. Owner appends precede provider
appends. Preserve the contributor even when the owner absorbed its change.

Map each declaration independently to the selected original's coordinates
before merging providers. Apply JSON operations to the selected original,
including any tests. They must still preserve its body when accompanied
by a text patch. Never rebase a whole-field JSON assignment.

Show the authoring versions used for a three-way merge and the combined
body in Preview. Report owner conflicts against the author's version and
provider conflicts against the selected version. Preview and Tavern verify
the inputs independently and agree on the final content hash before writes.
Recompute from the current owner when providers change. Removing the last
provider restores that owner's original. Keep the signed declaration,
live switches and existing local edit policy. Store no rebased diff or body.

### Line conflicts

Compare actual changed lines and insertion points. Overlapping context
and edits to adjacent lines can coexist. Apply identical edits once.
Different edits to the same line, editing a deleted line, inserting inside
a deletion and different insertions at the same interior boundary conflict.
One exception applies both when rebasing against the owner and when merging
providers. If one edit only changes the final line terminator (absent, LF
or CRLF) and the other only replaces that line's text while preserving its
original terminator, keep the new text with the new terminator. Both edits
must replace the same single final line. Deletions and multi-line rewrites
remain subject to the ordinary conflict rules.

For pure end appends, join distinct provider suffixes in the
[array append order](./workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry).
Apply the same rule to owner and provider appends. Keep the separator
that connects an unterminated line to a suffix separate from the payload.
Use it only when the preceding output is nonempty and unterminated.
Otherwise preserve the payload alone, including intentional blank lines.
When a separator becomes necessary, use the original final line ending
or LF if none was supplied. A former final line that now precedes a
suffix must retain a line boundary even if its terminator was removed.

Merge by line when every body change comes from `textPatch`. Otherwise the
body stays indivisible: whole-string and local edits can coexist only when
their results agree. Report baseline mismatches and affected lines with
other conflicts. Never insert conflict markers.

## Character management

Honor explicit dependencies and historical mappings. Otherwise compare
the merged plan, including transitive packages and proposed switches,
with the distribution. Compare distinct [candidates](#runtime-selection)
per slot and the [rendered directories](#runtime-directories).
Artwork alone changes neither. Show which differences triggered the proposal.

If either differs, propose the one official Workshop Injection DLC in the
same confirmation. Repeat resolution and merging once with the compatible
release. A directory change alone brings in all pool Regex edits too.
Check the [final templates](./workshop-single-core-and-entry-replacement.md#official-character-pool-dlc)
in Preview and Tavern preflight. Preflight verifies the selected plan
without repeating the optional solve. Explicit selections and requirements
still block on conflicts.

On refusal or failed optional resolution or validation, keep the original
valid plan and warn about each affected output. Static draws may include
absent Characters or omit additions. Static directories may still describe
disabled or uninstalled entries. Retain installed injection until explicitly
removed, even after removing all bundles. Apply the same warnings on removal
and respect package dependencies. Never immediately re-add a declined or
removed release in that plan.

## Runtime directories

Core retains the complete original directories. Content bundles contribute
no patches to directories or controllers. The shared injection release
applies one EC 4 `textPatch` per controller to the EJS reads identified
by the [directory contract](../../../packages/domain/src/tavern/directory-contract.ts).
Preserve all other calls and their order. Restore the original reads
through normal replacement reconciliation when injection is removed.

At build time derive row labels from the verified source. Check
each mapping is unique and complete and that rendering all entries enabled
reproduces every directory byte for byte. Share the rendering rule between
Preview and Runtime. For each generation use the current installed owners
and effective switches. Include a mapped row exactly when its owner is
installed and that entry is enabled. Pool participation flags and the
normally disabled directory storage entries do not gate rows. Keep a
Character heading while any of its rows remain, even with the faction off.
Derive heading visibility from all descendant rows. Keep a section when
any uncontrolled content remains, including local additions.
Preserve unrelated text, formatting and order. Preserve unrelated edits
in effective directory bodies where mappings remain unambiguous. Report
incompatible edits during planning if a mapping cannot be established.

Directory storage entries are constant. When injection is active, exclude
their direct World Info output for the bound card during generation while
keeping the entries readable by name. Never change their stored switches.
Turning off a controller must not trigger a substitute directory. If a host cannot
isolate direct output, flag enabled storage entries in Preview and at
runtime as a bypass of filtering. Do not claim filtered output in that state.

Return the rendered text directly to the calling controller. Never persist generated
directories to the Worldbook or Ledger. Without injection the original
card runs independently. If the Runtime API is unavailable or returns a
nullish result, use the corresponding original `getwi` read and surface
the loss of filtering. An empty string is a successful result.

## Runtime selection

Draw only from installed owners and enabled entries. Filter original
slot membership by the same rules, even when an uninstalled character's
physical record remains. Use the merged `beautyRankings` and
`automaticEncounters` flags for the respective pools. Missing flags
default to enabled. These flags affect selection only.

Bundled Characters retain their original per-slot memberships.
Filter them once as built-ins, even though the bundles own them. Only
genuinely new Characters enter the ordinary package addition path.

## Cutover

Ship all configured bundles and the unified injection release together for
5.7.0. There is no earlier public 5.7.0 pool-only release to upgrade.
Earlier cards retain their pool-only behavior. Keep shipped releases immutable.

The Production baseline for this change is Workshop `8fadd5a2e` and Scripts
`20261216205209-cb5096b`. Registry generation 1082 carries EC 1–3.
Following [schema evolution](../../architecture/schema-evolution.md), ship
JSON and text replacements together in EC 4. Ledger v5 and snapshot v7
carry replacements and explicit bundle membership. Host v12 carries
replacement diagnostics and migration sources. Deploy the page reader
and compatible Scripts before publishing the four releases. Every prepare
uses frame v3 and plan V3, even when removing all packages. Older Scripts
reject the frame before any write. The ready handshake stays unchanged.

### Migration from 5.6.x to 5.7.0

Use the existing [Settings migration panel and Tavern maintenance bridge](../../architecture/workshop-tavern-integration-v2.md#installation-maintenance).
Copy into Local Preview on the target card. Leave the source installation
untouched. Preserve package selections, version choices and pins present
after the fresh target read. Replacing an existing snapshot clears unsaved
edits, temporary pins and Undo history. Use the captured switches and
recorded bundle membership as the baseline. Only a confirmed target apply
writes changes.

- Copy missing manual package IDs unlocked in the existing batch. Resolve
  versions and dependencies on 5.7.0. A manually selected pool package
  resolves to Workshop Injection under the same ID. Recompute automatic
  injection from the final target plan. Never copy source Regex bodies,
  controller patches, Ledger records or physical bindings.
- A 5.6.x card has no bundle membership to transfer. On a fresh target
  start with all configured bundles installed. On an existing target respect
  explicit removals. Never infer an uninstall from missing package IDs
  or from a group whose entries were all switched off.
- The current manual-package handoff carries no source switches. To
  offer switch migration, read the source card's actual built-in switches
  through the existing maintenance flow when the source is identifiable
  and readable. Match only reviewed stable entry identities to the target
  bundle resources. Show proposed changes separately for confirmation,
  keep target values for unknown entries and skip absent owners. A source
  with only switch choices must be selectable when that read is available.
  Without this capability keep package copying available and explain that
  switches remain at target values. Version any changed bridge contract.
- Resolve each migrated Mod against the target owners. If a release
  addresses a former core entry now supplied by a bundle, select a
  compatible release or report the affected Mod and target in Preview.
  Never silently rewrite a signed target or install a second copy.
  Recompute rosters and directories after the proposed switch changes.

## Acceptance

- Migrate a 5.6.0 installation with manual Mods and the old pool package.
  Check a clean target and one with a removed bundle. Preserve pins present
  after capture. Cover mixed
  and all-off switches, missing source switch access, incompatible Mods,
  cancellation, repeated migration and readback after apply. Verify the
  source is unchanged and the target uses its own bindings and templates.
- Import stock 5.7.0 without writes or injection. Preserve observed switches
  even when all are off. Remove and reinstall each bundle, verifying the
  original bindings, effective defaults and absence of duplicates.
- Check every bundle installation combination against the original pools.
  Exercise independent entry switches, all-on and all-off states and mixed
  selections across bundles. Verify row order, heading visibility, unchanged
  cross-references and enabled Characters under disabled factions.
- Exercise each patched controller through EJS, World Info activation and
  Regex processing. Capture final outbound model messages before transport
  for stock, partial, all-removed and restored states. Check directory rows,
  eligible draws and activated details separately from incidental mentions.
  Enable directory entries individually and by group, then disable each
  controller. Check for duplicate or unfiltered output and verify switches survive. Distinguish
  missing Runtime (original directory reads and pool placeholders) from
  standalone operation (original reads and static draws). Test empty output.
- With stock switches and all bundles installed, compare each slot’s
  candidate set with the original card in Preview and Runtime. Disabling
  or removing members may only subtract them from their original slots.
- Check directory-only and roster-only changes, a disjoint controller edit,
  a conflicting read, a Regex conflict and removal of injection. Verify
  warnings, restoration and unchanged stored directory bodies.
- Confirm removal of all bundles survives a ledger round trip. A legacy
  ledger with unknown membership still imports bundled releases.
- On a stock card, a transitive image-only edit and a nonparticipating
  addition need no pool. A group switch changing a roster adds it by default.
  Declining it, a pool conflict and removing it while candidates differ each
  warn without blocking the plan. Reject removal only while a package
  depends on it.
- Combine a parent edit preserving the body with a text edit. Reject a
  second body edit in that declaration, changed identity or invalid hunk.
  Accept an unchanged body across versions without reading history.
- Merge independent changes from several authoring versions against the
  selected core or package. Confirm the historical version never appears
  in the installation. Reject missing or altered evidence, owner conflicts
  and conflicting providers before writing.
- Reopen an installation with rebased edits. Preserve local edits on an
  unchanged reconciliation, restore the combined body on explicit reset and
  restore the current owner's body on removal of the final provider.
