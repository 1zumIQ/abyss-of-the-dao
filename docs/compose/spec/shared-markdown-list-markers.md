---
feature: shared-markdown-list-markers
status: in-progress
updated: 2026-08-26
branch: dev-cf
commits: 947c300aab32bdc00f1c0edc375f37d1309d9652..947c300aab32bdc00f1c0edc375f37d1309d9652
---

# Shared Markdown List Markers

## Report

## [S1] Problem

Workshop README preview and public Markdown render ordered-list items without
their numeric markers. Wiki uses the same shared Markdown renderer and stylesheet,
so its character and Lore readers have the same defect.

The shared stylesheet currently relies on browser list defaults for ordered
lists even though Tailwind Preflight resets `ol` and `ul` to markerless lists.
It restores the intended DaoYuan marker for `ul` but never restores the numeric
marker for `ol`. The Markdown parser still emits correct `ol`/`ul`/`li`
structure; the defect belongs to the single shared presentation owner.

## [S2] Design

### [S2.1] Restore native list semantics in the shared owner

Keep `@daoyuan/ui/markdown.css` as the only owner of neutral Markdown list
presentation for Wiki and Workshop. Explicitly restore decimal markers for
ordered lists and the existing DaoYuan marker for unordered lists after the
global reset. Ordinary list items must remain native list items so ordered
`start` values, nesting, copy behavior, and accessibility semantics continue to
come from HTML rather than a custom counter or generated-content implementation.

Preserve the existing Grid spacing, nested-list inset, and separation: browser
verification shows its direct children retain `display: list-item` and the
explicit unordered markers remain visible. GFM task lists remain intentionally
markerless with their current disabled checkbox presentation; they must not
inherit ordinary markers.

### [S2.2] Regression boundary

Add observable renderer coverage for ordered, unordered, nested, and GFM task
lists on Workshop public Markdown, Workshop authoring preview, and Wiki Markdown.
Add browser-level coverage against a real Wiki reader route whose content
contains ordered and nested unordered lists, because DOM-only tests cannot prove
that CSS markers survive Preflight and layout computation. The browser proof
must show non-markerless computed list presentation without horizontal overflow.

## [S3] Out of Scope

- Do not change Markdown source data, parsing, sanitization, URL handling,
  heading mapping, image policy, Registry/API/persistence contracts, or routes.
- Do not add app-specific Wiki or Workshop list overrides, compatibility
  selectors, custom counter state, duplicated renderers, or a styling framework.
- Do not deploy, push, release, or mutate Preview/Production data.

## Tasks

- [ ] T1: Establish list regressions at renderer and browser boundaries — acceptance: focused tests cover ordered, unordered, nested, and task-list structure across Workshop public/authoring and Wiki, and the real Wiki reader browser test fails on the current markerless computed presentation (covers: S2.1, S2.2)
- [ ] T2: Restore shared native list presentation — acceptance: the shared stylesheet explicitly restores ordered markers alongside the existing unordered markers, ordinary list items retain native marker generation and current spacing, and task lists remain markerless without app-specific overrides (covers: S2.1; depends: T1)
- [ ] T3: Verify the integrated Wiki and Workshop surfaces — acceptance: focused renderer tests, the real-route browser regression, affected workspace checks, module-boundary validation, and the relevant production build pass; desktop and mobile visual checks show visible nested markers with no relevant console error or horizontal overflow (covers: S2.1, S2.2; depends: T2)
