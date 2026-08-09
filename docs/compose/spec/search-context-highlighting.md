---
feature: search-context-highlighting
status: delivered
updated: 2026-08-09
branch: compose/search-context-highlighting
commits: b4d7bef19b9cf2b896e0e009cec0ab6690bffaab..8166a8c3b173eed0e284cbba168f991aea3698df
---

# Search Context Highlighting

## Report

**What was built** — Canonical Gallery modals now recover the originating search query from their retained background interaction state, so matching text is highlighted again in both character and Lore content. An explicit `q` on the current detail URL remains authoritative, and hard-loaded canonical pages keep their previous URL-only behavior.

The behavior is composed through one modal-owned provider and the existing shared text/Markdown highlighter. Canonical routes, filter and history state, portrait/share behavior, rendered structure outside search marks, and highlight styling are unchanged.

**Verification** — `pnpm --filter @daoyuan/wiki exec vitest run src/modules/catalog/modal/ui/ModalSearchHighlightProvider.test.tsx src/shared/ui/SearchHighlight.test.tsx src/modules/catalog/modal/character/ModalCharacterRouteView.test.tsx src/modules/catalog/modal/lore/LoreModalShell.test.tsx` passed 4 files and 13 tests. Targeted Wiki ESLint passed. `pnpm --filter @daoyuan/wiki typecheck` passed. `pnpm validate:module-boundaries` passed for 3,293 production sources. The pre-commit affected gate passed all 41 tasks, including 1,508 Wiki tests and 3,352 Workshop unit/integration tests plus workflow and Workers suites. `pnpm --filter @daoyuan/wiki build:cloudflare` completed successfully.

**Journey log**

- The regression came from the canonical intercepted-route migration: Gallery `q` correctly moved out of the modal URL, but the highlighter still read only the visible location.
- The first composition point under modal client infrastructure violated the repository dependency direction; moving it to the modal UI boundary preserved the existing architecture without weakening the gate.
- Nullish precedence lets an explicit URL `q`, including `q=`, override the in-memory Gallery fallback without adding a second matching implementation.
- Independent review passed spec compliance, correctness, and codebase consistency with no findings.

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
- [x] T3: Verify the affected Wiki behavior and repository boundaries — acceptance: focused tests, Wiki typecheck/lint, and the relevant production build complete successfully or any pre-existing failure is recorded (covers: S2; depends: T2)
