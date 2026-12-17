# ADR: One Workshop core and in-place entry replacement

**Accepted on 2026-12-15.** Amended on 2026-12-16 for line edits,
preinstalled DLCs and Character management.
The [current implementation](../architecture/workshop-card-core.md)
covers single core and JSON Patch. The amendments are pending.
The [specification](../compose/spec/workshop-single-core-and-entry-replacement.md)
defines the contracts and acceptance criteria.

## Context

In card 5.6.0 the base worldbook component owns 328 entries. An author
changing one entry should not have to replace its siblings. Splitting
components further would tie package compatibility to how the card groups
content.

An enabled EJS template can read a disabled entry by name with `getwi`.
Adding a second entry and disabling the first leaves that lookup pointing
at the original. An in-place edit preserves existing callers.

In 5.6.0, switching off the three characters and faction in the original
Taohuazhuozhuo group leaves their introductions in two shared indexes.
The Xuantian controller reads both through `getwi`. Static Regex rosters
can still draw the characters. The complete card must also work on its
own, without Workshop or a second maintained edition.

## Decision

Remove CardComponent from the active model. Derive one required logical
`daoyuan.core` and preinstalled official DLCs from the complete card at
build time. Only core and packages participate in dependency resolution.
Entry Groups organize browsing and batch switch edits. A native switch
never determines whether its owner is installed.

An `add` entry belongs to its declaring package. Preinstalled additions
reuse their original card bindings. Uninstall disables those records in
place to preserve UIDs and named lookups. Ordinary additions are deleted.
A `replace` entry edits a target owned by a direct dependency while
preserving its identity and ownership.

Apply standard JSON Patch to structured content. For Worldbook and
Character bodies, an optional `textPatch` records a Unified Diff against
the owner's exact original body. For shared indexes this is the logical
core body. Bundled DLCs contribute their passages as ordinary insertions.
Three-way merge preserves unrelated upstream changes. Edits to different
words on the same line can still conflict.

After package resolution, [merge changes](../compose/spec/workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry)
against the same published original. Multiple authors can revise a
description and add images to the same character. Reject incompatible
results before writing. Load order determines append order only.

Workshop [requires the pool during planning](../compose/spec/workshop-single-core-and-entry-replacement.md#character-management)
for changes to packages containing `character` entries and for direct
Character changes. A mandatory author dependency would require the pool
on an untouched card and disappear when a bundled faction is removed,
just when its characters must leave the static rosters.

Use `dlc:daoyuan.workshop_character_pool` with eight Regex replacements
for the exact core version. Keep it while the managed Character state
differs from the complete distribution. Runtime uses installation,
switches and participation flags to select candidates.

## Consequences

- First import recognizes bundled releases without changing the card.
  The ledger preserves subsequent removals. Rebuilding core with all
  bundled releases must reproduce the original content.
- Even an image-only Character replacement can require installing the
  pool. The same rule covers third-party packages and preinstalled DLCs
  without inspecting patch contents or generating new static rosters.
- The [historical mapping](../compose/spec/workshop-single-core-and-entry-replacement.md#historical-releases)
  preserves dependency ranges. A legacy component conflict cannot identify
  the intended edits, so it blocks installation of that release.
- Restoring local edits keeps installed patches in effect. Removing a
  provider recomputes content from verified sources and remaining patches.
  Local edits can be lost. We accept this cost to avoid storing backups.
- The [component architecture](../architecture/workshop-card-components.md)
  describes the earlier implementation. Historical readers preserve
  access to shipped data without rebuilding the old selection model.
