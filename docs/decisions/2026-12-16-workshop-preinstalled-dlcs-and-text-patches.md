# ADR: Preinstalled DLCs, text patches and pool planning

> Status: Accepted. EC 4 text patches support exact application and cross-version three-way merge.
> The 5.7.0 bundles and unified Workshop Injection are implemented. Publishing their releases is a separate operator action.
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

### 5.7.0 Workshop Injection

This revision supersedes the original proposal to strip bundled passages
from logical core and reinsert them with per-bundle text patches. Such
patches track installation but cannot by themselves reflect independent
entry switches. Multiple providers would also edit the same directories.

Keep the three complete directories in core. Characters can be listed
in either realm. Use one EC 4 `textPatch` per controller (93
and 155) to change only directory reads so unrelated edits can merge. Render
the rows from versioned card resources and effective entry state at prompt
time. The original reads remain available for standalone operation and as
fallback. The [specification](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#runtime-directories)
owns filtering, fallback and verification.

Extend the existing official pool package under the display name Workshop
Injection (创意工坊注入). Retaining its identity preserves dependencies and
installed references. One package gives both functions the same lifecycle,
including when the last content bundle is removed. Keep historical releases
and their capabilities intact.

5.7.0 is the first public card with this layout. Keep the existing
version alignment and scope cross-card conversion to the
[migration panel](../compose/spec/workshop-preinstalled-dlcs-and-text-patches.md#migration-from-56x-to-570).
Older installations record manual package choices but lack the preinstalled
bundle identities. Copying their package list as a complete installation
would lose target defaults or overwrite intentional removals. Resolve
packages on the target and treat source switch choices separately.

Use Unified Diff for lines in shared Worldbook and Character bodies.
Whole-field replacement alone would make independent passages conflict.

The original decision required an exact body hash and deferred changed
bases. The 2026-12-18 extension keeps the signed EC 4 declaration. Read the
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

Plan injection from final directory and draw differences. A dependency
from the bundles would disappear on removal, just when filtering matters.
Keep the optional retry and warning policy so a conflict in one template
does not prevent an otherwise valid content change.

## Consequences

- First import recognizes bundled releases without changing the card.
  The ledger preserves subsequent removals. Rebuilding core with all
  bundled releases must reproduce the original content.
- Unavailable history, uncertain alignment and incompatible edits require
  an author refresh. Disjoint template edits can still interact at runtime.
  Preview identifies rebases and displays the combined text without executing it.
- A directory-only change also installs the eight pool replacements.
  A conflicting Regex can therefore prevent directory injection. Declining
  injection or falling back to static reads may expose disabled content.
  Preview must explain the affected output. No partial package is installed.
