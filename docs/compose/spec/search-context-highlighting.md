---
feature: search-context-highlighting
status: in-progress
updated: 2026-08-09
branch: compose/search-context-highlighting
commits:
---

# Search Context Highlighting

## Report

## [S1] Problem

Catalog search results still render matching text with the shared highlight treatment, but a Gallery character or Lore result opened through the canonical intercepted modal no longer does. The canonical-route migration correctly moved Gallery filters, including `q`, out of the modal URL and into the retained modal interaction state; the modal highlight provider still reads only the current URL, so it loses the originating query.

## [S2] Design

Keep the canonical intercepted route and Gallery background-state contracts unchanged. Introduce one modal-owned highlight boundary that resolves `q` from the current detail URL when present and otherwise falls back to the retained Gallery `backgroundSearch`. Both character and Lore modal route views consume this boundary, while the existing shared highlighter remains the single renderer for plain text and Markdown matches.

The current detail URL is authoritative when it explicitly contains `q`; the background query is a soft-navigation fallback only. An absent or empty query produces no search marks. The change must preserve existing modal routing, filtering, history, portrait parameters, sharing behavior, DOM structure outside the provider boundary, and the current highlight CSS.

Testing is limited to the context boundary and route-view integration needed to prove the regression: canonical modal URLs recover the Gallery query from interaction state, while an explicit detail query remains authoritative. Existing text and Markdown tests continue to own match rendering behavior.

## [S3] Out of Scope

- Adding Gallery filters to canonical detail URLs or modal RSC cache keys.
- Persisting transient Gallery search context across a hard reload or a newly opened canonical tab.
- Changing search matching, ranking, highlight colors, spacing, or animation.
- Refactoring unrelated modal navigation or standalone detail layouts.

## Tasks

- [x] T1: Add a failing regression test for canonical modal search context — acceptance: a modal child highlights the Gallery `backgroundSearch` query even when the current canonical URL has no `q`, and an explicit URL `q` takes precedence (covers: S2)
- [x] T2: Add a reusable modal-owned search highlight boundary and adopt it for character and Lore route views — acceptance: both modal types receive the resolved search query without changing their route targets or visual markup (covers: S2; depends: T1)
- [ ] T3: Verify the affected Wiki behavior and repository boundaries — acceptance: focused tests, Wiki typecheck/lint, and the relevant production build complete successfully or any pre-existing failure is recorded (covers: S2; depends: T2)
