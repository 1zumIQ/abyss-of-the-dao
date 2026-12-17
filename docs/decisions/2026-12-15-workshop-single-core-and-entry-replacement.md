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

Use one required core and ordinary packages. Derive preinstalled DLCs
from the complete card so maintainers can ship one edition. Keep Entry
Groups for browsing and batch switching without giving them installation
state. Reuse bundled bindings on reinstall to preserve named lookups.
Separate the distributed card used for recognition from the logical
originals used for composition. Verify their equivalence by reconstructing
the complete card at build time.

Use JSON Patch for structured edits and Unified Diff for lines in shared
Worldbook and Character bodies. Whole-field replacement alone would make
independent passages conflict. [Merge independent results](../compose/spec/workshop-single-core-and-entry-replacement.md#merging-changes-to-one-entry)
against the same owner original so load order only orders appends.

Require an exact body hash for line edits. This permits unchanged bodies
across versions and covers bundled passages. Defer automatic three-way
rebasing. It would require historical originals at installation and could
combine template changes outside the reviewed context.

Derive the [pool requirement](../compose/spec/workshop-single-core-and-entry-replacement.md#character-management)
from the final draw candidates. A dependency declared by a bundled faction
would disappear on removal, just when its characters must leave the static
rosters. Requiring the pool for every Character edit would couple artwork
to eight potentially conflicting Regex writes. Comparing effective rosters
costs a planning pass but avoids both problems.

## Consequences

- First import recognizes bundled releases without changing the card.
  The ledger preserves subsequent removals. Rebuilding core with all
  bundled releases must reproduce the original content.
- Authors must refresh line edits when the underlying body changes.
  Disjoint template edits can still interact at runtime.
- A changed roster may require another solve with the official pool DLC.
  Restoring the original rosters permits its explicit removal if no
  package requires it.
- The [historical mapping](../compose/spec/workshop-single-core-and-entry-replacement.md#historical-releases)
  preserves dependency ranges. A legacy component conflict cannot identify
  the intended edits, so it blocks installation of that release.
- Restoring local edits keeps installed patches in effect. Removing a
  provider recomputes content from verified sources and remaining patches.
  Local edits can be lost. We accept this cost to avoid storing backups.
- The [component architecture](../architecture/workshop-card-components.md)
  describes the earlier implementation. Historical readers preserve
  access to shipped data without rebuilding the old selection model.
