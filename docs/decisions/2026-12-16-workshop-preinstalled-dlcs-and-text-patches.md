# ADR: Preinstalled DLCs, text patches and pool planning

> Status: Accepted. Exact-baseline text patches are implemented in EC 5.
> Preinstalled DLCs and pool planning are pending. Cross-version three-way merge is deferred.
>
> Date: 2026-12-16
>
> Builds on: [one Workshop core and in-place entry replacement](./2026-12-15-workshop-single-core-and-entry-replacement.md)
>
> Contracts and acceptance: [specification](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md)

## Context

In 5.6.0, switching off the three characters and faction in the original
Taohuazhuozhuo group leaves their introductions in two shared indexes.
The Xuantian controller reads both through `getwi`. Static Regex rosters
can still draw the characters.

Workshop does not control card layouts. It consumes upstream releases as
immutable inputs and must support their existing content organization,
including entries shared by several factions.

## Decision

Derive preinstalled DLCs from the upstream card as released. Reuse bundled
bindings on reinstall to preserve named lookups.

Use the distributed originals to recognize the shipped card. Its shared
indexes already contain the bundled passages. Using those indexes as the
patch base would leave the passages in place after uninstall and risk
inserting them twice on install. Compose from logical core originals
that omit those passages. At build time, verify that applying all bundled
releases reconstructs the distributed card.

This distinction follows from the ownership boundary. An upstream card that
gives each DLC its own entries also works, but the design cannot require it.

Use Unified Diff for lines in shared Worldbook and Character bodies.
Whole-field replacement alone would make independent passages conflict.

Require an exact body hash for line edits. This permits unchanged bodies
across versions and covers bundled passages. Cross-version three-way merge
is deferred, not rejected. It would require historical originals at
installation and could combine template changes outside the reviewed context.
Signing the authoring version and hash now lets it be added later without
changing published declarations.

Decide whether to [add the pool](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#character-management)
from the final draw candidates. A dependency declared by a bundled faction
would disappear on removal, just when its characters must leave the static
rosters. Requiring the pool for every Character edit would couple artwork
to eight potentially conflicting Regex writes. Comparing effective rosters
costs a planning pass but avoids both problems. Add the pool by default but
only warn without it. A stale draw is a minor defect and should not block an
unrelated installation.

## Consequences

- First import recognizes bundled releases without changing the card.
  The ledger preserves subsequent removals. Rebuilding core with all
  bundled releases must reproduce the original content.
- Until three-way merge is added, authors must refresh line edits when the
  underlying body changes. Disjoint template edits can still interact
  at runtime.
- A changed roster may need another solve with the official pool DLC.
  Without the pool, draws keep the distributed rosters, so absent or
  switched-off Characters can still be drawn and added ones cannot.
