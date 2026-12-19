# ADR: Preinstalled DLCs, text patches and pool planning

> Status: Accepted. EC 5 text patches support exact application and cross-version three-way merge.
> Pool planning is implemented. Preinstalled DLCs remain pending.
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

The original decision required an exact body hash and deferred changed
bases. The 2026-12-18 extension keeps the signed EC 5 declaration. Read the
verified authoring original only when the selected body changed. The
signed hunks already locate the author's edits. Compute only the owner's
line changes and map the author's surviving edits to the selected version.
Every provider still meets the same original in the existing multi-provider
merge, including when one was authored on a newer release.

Keep history separate from the installed set. The Workshop origin can
fetch public Registry documents under the bucket's CORS policy. It hands
the exact historical bytes to Scripts for independent verification against
the pinned Index. Card originals already support independent host reads.
A yanked release can still prove an old body without becoming installable.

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
- Unavailable history, uncertain alignment and incompatible edits require
  an author refresh. Disjoint template edits can still interact at runtime.
  Preview identifies rebases and displays the combined text without executing it.
- A changed roster may need another solve with the official pool DLC.
  Without the pool, draws keep the distributed rosters, so absent or
  switched-off Characters can still be drawn and added ones cannot.
