# ADR: Release-content presentation below Registry

> Status: Accepted and implemented.
>
> Date: 2026-12-04
>
> Amends: [capability package boundaries](../architecture/capability-package-boundaries.md),
> which placed the safe Markdown, package-tag and opening-field labels and the
> release views Review mirrors in Registry.
> Applies the evidence rule of the [measured boundaries ADR](./2026-11-13-measured-change-surface-boundaries.md).

## Context

Review and Script Review depended on `@daoyuan/registry` only for release-content
presentation: the safe Markdown and README views, the image gallery and lightbox,
the package type badge and theme tags, script entry details, opening-preset
values, the inventory and source pagers, entry flag tones and their messages and
stylesheet, plus Registry's README preview cut and its two limits. They used none
of Registry's index, session, persistence or signing. Registry is one of the most
frequently edited workspaces, so each of its edits reran Review's and Script
Review's tasks.

## Decision

1. **`@daoyuan/release-presentation` owns the release-content views** Registry's
   release pages and Review's submission views share, with their labels, byte
   formatting, messages, the release-content stylesheet and the Workshop modal
   stylesheet. It depends on Content, Domain, I18N, Modal, UI and Workshop Client,
   and on no Workshop capability package.
2. **Registry consumes it.** Registry's message catalog spreads its messages, and
   `registry.css` imports `release-content.css` right after the directory styles.
   The split moved only rules whose selectors name shared classes; three media
   rules that mixed shared and Registry-only selectors were split by selector.
   Every declaration is kept, and the rules whose order changed either never
   style the same element or set the same values (the hero metadata's children:
   the publisher byline and download count).
3. **Domain owns the README preview cut** (`@daoyuan/domain/readme-preview`) and
   its limits (`/readme-preview/limits`), which Registry's public reads, Review's
   submission preview and the safe Markdown view share.
4. **Review and Script Review do not reach Registry.** The workspace boundary
   test keeps Registry out of their closures and out of Release Presentation's;
   runtime boundary case G13 forbids all of `packages/registry/` in the Script
   Review report panel's closure.

## Evidence

The 508 pull requests merged into `dev-cf` from 2026-09-01 to 2026-12-05,
replayed against the graph at `0ec706a93` and against this change, relocating the
moved paths (`--edits` file with one `relocate` entry per move; `registry.css`
history stays with Registry):

```sh
pnpm report:change-surface --replay 2026-09-01 --graph-rev 0ec706a93 --edits <relocations>
```

| Workspace | Transit edits in PRs | Transitive dependents | Product |
| --- | ---: | ---: | ---: |
| `packages/registry` | 61 → 60 | 5 → 3 | 305 → 180 |
| `packages/release-presentation` (new) | 8 | 6 | 48 |

| Totals | Before | After |
| --- | ---: | ---: |
| Test-weighted invalidation | 322,703 | 321,400 (−0.4%) |
| Workspace invalidations | 6,718 | 6,872 (+2.3%) |

Registry edits no longer rerun Review (two dependents) or Script Review. The raw
count rises because the new workspace is itself invalidated by UI, Content,
Domain and Workshop Client edits; it holds seven test files, so the test work
those reruns cost is small and the test-weighted total falls.

## Consequences

- A Registry index, session, persistence, signing or directory change reruns
  Registry, Editor and the Apps, not Review or Script Review.
- A change to the shared release-content views, their copy or their stylesheet
  edits Release Presentation and reruns Registry, Review, Script Review,
  Editor and Workshop.
- Editor still depends on Registry for its card catalog, relation targets,
  routes and contracts.
