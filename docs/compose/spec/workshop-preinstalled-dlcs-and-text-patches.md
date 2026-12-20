# Workshop preinstalled DLCs, text patches and pool planning

> Status: Accepted. EC 4 text patches support exact application and cross-version three-way merge.
> The 5.7.0 card supplies preinstalled DLCs (C2). The [on-demand injection amendment](../../decisions/2026-12-19-workshop-builtin-injection.md)
> is accepted. Implementation and migration are pending.
>
> Decision: [Preinstalled DLCs, text patches and pool planning](../../decisions/2026-12-16-workshop-preinstalled-dlcs-and-text-patches.md).
>
> Extends: [single core and entry replacement](./workshop-single-core-and-entry-replacement.md),
> whose rules apply unless this page changes them.

## Preinstalled DLCs

The verified CardManifest supplies one required `daoyuan.core` and optional
DLCs. Each built-in entry has one owner and keeps its permanent Manifest
entry ID, original content and physical binding. With every preinstalled DLC installed
and no other changes, Workshop must reproduce the standalone card.

### 5.7.0 ownership

Maintain one JSON file per DLC with only `packageId`, `displayName` and
ordered `memberEntryIds`. The CardManifest generator includes these
definitions in v2 as `preinstalledDlcs`. Reuse the DLC ID, display name
and Entry Group member schemas. Require unique package IDs and nonempty,
disjoint member lists of primary Worldbook, Character or card Regex entries.
The opening creator and each of the three MVU status bars ship as separate
preinstalled DLCs with their original Regex IDs and default switches.
Core owns the remainder. Entry Groups can still overlap and share each
entry's native switch. They confer no ownership or installation state.

Run `pnpm --filter @daoyuan/card-data generate:workshop-card-manifests`
after membership changes. Derive physical UIDs, kinds, defaults, directory
labels and migration bindings from the corresponding card inputs. Keep
only generated projections where readers need them. Never allocate a
Workshop UUID for a member or maintain a second ownership table.

Filter only rows that identify an entry by its own label. For example,
if a kingdom's description mentions a guild, disabling the guild leaves
the kingdom's description intact. An entry without a directory row still
has a switch and retains its original pool eligibility.

### Earlier cards

Cards from 5.4.2 to 5.6.0 offer the opening creator and their two MVU
status bars as the same Regex-only DLCs, so a historical creator or
status bar conflict can exclude them there too. Their shipped v1
Manifests and hashes stay unchanged: reading a verified v1 Manifest adds
each DLC whose members the card carries. The generator records each
card's own Regex IDs and script names, which name the DLC. Worldbook
content DLCs and directories stay on 5.7.0, so core keeps every Worldbook
entry of an earlier card and no directory is filtered there.

### Resolution and replacements

Use the existing [built-in DLC node](../../../packages/domain/src/resolution/historical-relations.ts)
for each preinstalled DLC and for [Workshop Injection](./workshop-single-core-and-entry-replacement.md#official-character-pool-dlc)
where supported. Each has the card's version and requires that exact core.
Reserve built-in IDs against external publication. Handle [existing injection
releases](#migrating-published-workshop-injection) before rejecting collisions.

Selection and ownership are independent. Core and preinstalled DLCs own
originals. A card without preinstalled DLCs can still offer injection.
For a frozen catalog recover the registered Manifest by version and hash
before deriving ownership. Reject a mismatch. Preserve historical bytes.

Apply the [per-card relation rules](./workshop-single-core-and-entry-replacement.md#historical-releases).
Include selected built-ins as roots and order each once in the existing
graph. Treat removed preinstalled DLCs as exclusions across reloads and
migration. Follow [character management](#character-management) for
on-demand selection. Only external releases enter artifact selection,
downloads and managed package inventories. Keep the existing solver wire.

Use the existing `{ packageId, entryId }` replacement target. Core and
selected preinstalled DLCs expose their own Manifest IDs. External packages
expose Workshop entry IDs. Require a direct dependency on the actual owner
and check membership and kind at the selected version. Reject wrong-owner
aliases, including attempts to address a DLC member through core. Read
built-in originals through Card Originals for editing, validation, merging,
preflight and restoration. An external declaration keeps its own Workshop ID and
signature. Apply the usual merge and local-edit rules.

### Bindings

Use the existing `installedBuiltinDlcs` set in the Ledger and captured
summary for all selected built-ins, including injection on older cards.
Encode unique IDs in deterministic order. Omit the field on cards with
no built-in candidates. If absent on import, default to preinstalled DLCs
only. A recorded set, including `[]`, is authoritative for the card it was
recorded on, which the Ledger names beside it. After an in-place card
upgrade, a preinstalled DLC that card did not offer starts installed and
recorded removals stand. A solved repair or pool suggestion records the
first set on a card whose Ledger has none. Preserve observed switches and
never infer installation from them.

Carry the observed and proposed membership in the existing source and
target plan, the source with its recorded card. Preserve unknown source
membership for stale-plan checks. A renamed card's package-only recovery
checks retained packages against the recorded card, never a guessed one,
and keeps the recorded built-in patches of card-owned entries untouched.
On a card with built-ins, a confirmed apply records the final set, even
when no native switch changes. Reuse `primaryWorldbooks` and `cardRegexes` for
switch changes. Compare membership during no-op detection, fresh preflight and
durable readback. Store no second switch list or saved uninstall snapshot.

Require the exact core version even on membership-only plans. Tavern
identifies the captured card independently, verifies the authenticated
Index manifest against the hash pinned by Scripts, checks source membership
against the Ledger and validates target IDs and bindings. Reject missing
or ambiguous bindings, stale input, an enabled member of an absent DLC or
a retained replacement without its owner before writing. Check unchanged
members outside the sparse write scope too. External releases still require
their ordinary transport evidence.

Before applying a selection, Tavern checks dependencies and conflicts
involving built-ins against the authenticated Index and card, including
retained packages without transfers and plans without patches. Use the
same selected graph for provider order. Verify the proposed selection
without rerunning the solver.

Member binding checks and the following transitions apply only to
preinstalled entries. Removing injection follows the ordinary
[provider removal rules](./workshop-single-core-and-entry-replacement.md#changing-the-installation).

| Transition | Behavior |
| --- | --- |
| Installed | Each member has its own switch. Do not cascade faction changes or follow references in prose. |
| Removed | Disable members in place. Retain names and native IDs. Individual and group edits cannot re-enable them. |
| Reinstalled | Reuse original bindings and effective defaults. Preserve unrelated local edits and never allocate duplicates. |

When the last provider and its built-in owner both leave, use the existing
core restoration path. Verify the recorded source target and binding,
check the verified card original against the planned hash and restore in place
with the switch off. The outgoing provider's evidence can establish that
local edits are safe to keep. If unavailable, warn and recompute as usual.
A withdrawn provider cannot prevent restoration solely by being unavailable.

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

When the resolved body differs, obtain the same owner's original entry
at `baseVersion` by stable entry ID and kind. This works in either version
direction. Verify the historical body against `baseHash` before reading
the hunks. An unavailable or substituted original blocks any result that
requires it. Current Tavern content never supplies a historical base.

- For core and built-in DLCs, verify ownership in that version's Registry
  CardManifest and use its verified original parts. Scripts also pins
  the manifest against its registered hash.
- For an external package, use its exact ReleaseDocument from the pinned Registry.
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

Injection starts off. Show it alongside other DLCs with its targets,
dependencies and conflicts. An unselected on-demand DLC is available to
satisfy a dependency. Show required changes in Preview and honor explicit
exclusions. A direct or transitive requirement cannot be silently dropped.

Reuse the [pool planner](../../../packages/previewer/src/domain/character-pool.ts)
for optional suggestions. Compare the final [slot candidates](#runtime-selection)
and [rendered directories](#runtime-directories) with the original card,
including transitive edits and proposed switches. Artwork alone changes
neither. If either differs and injection is available, unselected and allowed,
show the reason and try the built-in candidate once in the same Preview.
A directory-only change includes the pool edits too.

If the user declines or the optional attempt fails, keep the original
valid plan. Warn when static draws or directories can omit additions or
include disabled content. Apply the same warning on removal. Refusal or
removal excludes injection for the rest of this plan. A later operation
may suggest it again. Persist only installation. Keep installed injection
until explicitly removed, even after the last bundle leaves. Tavern checks
the confirmed result without repeating the optional solve.

## Runtime directories

Core retains the complete original directories. Content bundles contribute
no patches to directories or controllers. The selected injection DLC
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

Ship compatible Workshop and Scripts readers before enabling conversion.
Follow [schema evolution](../../architecture/schema-evolution.md) for
changed contracts. Preserve shipped Manifests, hashes and historical
readers. Reject unsupported plans before writing. Down-level only when
the complete state round-trips.

Deploy built-in injection with the earlier-card support in Workshop and
Scripts before publishing migrated packages. Never publish an external
`dlc:daoyuan.workshop_character_pool`: a 5.7.0-only release would break
every package that depends on injection on an earlier card.

- Import runs Repair whenever the card shows built-in DLC controls. Publish
  each de-conflicted release, such as a Mod that drops a status bar
  conflict it never needed, at cutover. Repair then upgrades it instead of
  removing the player's built-in status bars.
- Worldbook content entries belong to `daoyuan.core` before 5.7.0 and to
  their DLC on 5.7.0. A replacement or text patch authored on 5.7.0 can
  conflict on an earlier card: pin such a release to core 5.7.0 and keep
  its predecessor for earlier cards.
- A release that drops a dependency removes it on upgrade when it was
  installed automatically. Its release notes say how to restore a status
  bar the player had replaced.
- Verify each publication on 5.4.2, 5.5.4, 5.6.0 and 5.7.0, with fresh
  installations and with Ledger v2–v4 installations through upgrade,
  Repair and removal.

## Migrating published Workshop Injection

Reserve the [injection ID](./workshop-single-core-and-entry-replacement.md#official-character-pool-dlc)
for built-in use. Stop new external creation, submission and publication
under it, including next versions and queued writes. Retire the independent
release procedure. Keep signed history, documents and archives available
under their original rules. No backfill, yank or Registry reset is needed.

When building a catalog from the verified Index, classify former official
releases once using the environment and existing signed package and
artifact identities. Keep them out of external candidates before checking
built-in ID collisions. Reject unknown or mismatched records, including
mixed histories. The [deployment gate](./workshop-single-core-and-entry-replacement.md#workshop-deployment-gate)
and normal resolution use that same catalog. Frozen plans retain their
original inputs. Require a fresh Preview if replay is unsupported.

### Source and target selection

Use the ordinary [source-target plan](./workshop-single-core-and-entry-replacement.md#changing-the-installation).
On import, keep an installed external release in the source. Propose
replacing its inventory reference with built-in membership in the target.
Show the change and any patch differences in Preview. Require confirmation
even when the ID and version match. Block conversion if the source is
ambiguous, the card lacks support or an unresolved pin prevents the change.
Apply injection once. Subsequent imports read the resulting membership.

## Migration from 5.6.x to 5.7.0

Use the existing [Settings migration panel and Tavern maintenance bridge](../../architecture/workshop-tavern-integration-v2.md#installation-maintenance).
Copy into Local Preview on the target card. Leave the source installation
untouched. Preserve package selections, version choices and pins present
after the fresh target read. Replacing an existing snapshot clears unsaved
edits, temporary pins and Undo history. Use the captured switches and
recorded bundle membership as the baseline. Only a confirmed target apply
writes changes.

- Copy missing manual package IDs unlocked in the existing batch. Resolve
  versions and dependencies on 5.7.0. A manual pool selection proposes built-in
  Workshop Injection under the same ID, subject to the [provider transition](#source-and-target-selection).
  Recompute automatic injection from the final target plan. Never copy
  source Regex bodies, controller patches, Ledger records or bindings.
- A 5.6.x card has no preinstalled membership to transfer. On a fresh
  target start with the preinstalled DLCs only. On an existing target
  respect explicit removals. Never infer an uninstall from missing package IDs
  or from a group whose entries were all switched off.
- The current manual-package handoff carries no source switches. To
  offer switch migration, read the source card's actual built-in switches
  through the existing maintenance flow when the source is identifiable
  and readable. Verify each source binding by its own UID and original
  title, and each source creator or status bar Regex by that card's own
  Regex ID and script name. Transfer only `entryId` and `enabled` per switch. Resolve the
  permanent ID against the target Manifest for its current owner and UID.
  Show proposed changes separately for confirmation,
  keep target values for unknown entries and skip absent owners. A source
  with only switch choices must be selectable when that read is available.
  Without this capability keep package copying available and explain that
  switches remain at target values.
- Resolve each migrated Mod against the target owners. If a release
  addresses a former core entry now supplied by a bundle, select a
  compatible release or report the affected Mod and target in Preview.
  Never silently rewrite a signed target or install a second copy.
  Recompute rosters and directories after the proposed switch changes.

## Acceptance

- Bootstrap an empty Registry and upgrade heads with zero, one or multiple
  verified official releases without a prerequisite publication. Reject
  a mixed spoofed history before solving.
- Exercise a fresh card, a pool-only card, an explicit removal and an
  inherited dependency without any external injection artifact. Verify
  default-off behavior, exclusion handling and the same final patches
  in Preview and Tavern. Removing injection preserves unrelated patches.
- Use a retained official 5.7.0 release beside the same-version built-in.
  Verify frozen replay, cancellation without writes, a confirmed switch
  with one provider, stale-plan refusal, interrupted readback and repeat
  import. Reject spoofed identities and unsupported readers. Compare
  final bindings, switches and membership as well as content.
- With no content DLC releases in Registry, resolve and apply a dependent
  Mod and a built-in replacement. Reject a conflicting selection. Compare
  server and Preview decisions, verify restoration and require no built-in
  artifact fetch.
  Reject duplicate ownership, spoofed packages, wrong-owner targets and
  mismatched card evidence. Keep every shipped Manifest hash unchanged.
- Reject a removal that breaks a retained dependency even with no patches
  or downloads. Check provider order through a built-in dependency. Remove
  a withdrawn provider with its owner and verify in-place restoration.
- Distinguish an installed DLC with all switches off from its removal.
  Confirm the membership-only transition survives reload and stale plans
  fail. Match migration by permanent ID even when the target UID changes.
- Migrate a 5.6.0 installation with manual Mods and the old pool package.
  Check a clean target and one with a removed bundle. Preserve pins present
  after capture. Cover mixed and all-off switches, missing source switch
  access, incompatible Mods,
  cancellation, repeated migration and readback after apply. Verify the
  source is unchanged and the target uses its own bindings and templates.
- Import stock 5.7.0 without writes or injection. Preserve observed switches
  even when all are off. Remove and reinstall each bundle, verifying the
  original bindings, effective defaults and absence of duplicates.
- Compare stock, single and multiple removals with shared references,
  and all content bundles removed. Check row order, headings and enabled
  Characters under disabled factions. Removing only the creator or a
  status bar must leave pool candidates unchanged.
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
  ledger with unknown membership defaults only to preinstalled DLCs.
- On a stock card, a transitive image-only edit and a nonparticipating
  addition need no pool. A group switch changing a roster suggests injection.
  Declining it, a pool conflict and removing it while candidates differ each
  warn without blocking the plan. Do not suggest it again in that plan.
  A retained dependency blocks removal.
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
