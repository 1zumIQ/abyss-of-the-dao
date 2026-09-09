---
feature: shared-markdown-content-alignment
status: in-progress
updated: 2026-09-10
branch: preview-cf
---

# Shared Markdown Content Alignment

## Report

## [S1] Problem

README previews spread short Markdown content across their tall panels. Commit
`194954cdd34f` introduced a shared Grid container whose automatic rows stretch
to consume the preview's existing minimum height.

## [S2] Design

The shared `@daoyuan/ui/markdown.css` owner keeps content packed at the start of
its block axis. Increasing a preview's height must leave the extra space after
the content, without moving successive headings or paragraphs farther apart.
Keep the current Grid gaps, typography, Markdown parsing, and consumer-owned
panel dimensions and scrolling. Fix the shared owner without adding components,
wrappers, per-app overrides, dependencies, or JavaScript layout logic.

Use the existing Playwright runner for focused CSS layout regressions with the
real shared stylesheet and README panel stylesheet. Check visible text positions
as desktop split and mobile preview panels grow, and verify long split-preview
content remains scrollable to its end. These isolated layout fixtures do not
claim to exercise authoring persistence or the complete application shell.

## [S3] Out of Scope

Markdown soft-line-break semantics, data and API contracts, authentication,
publication, and deployment remain outside this layout repair.

## Tasks

- [ ] T1: Add browser regressions — acceptance: short-content tests fail on the existing stretching behavior; coverage includes desktop split, mobile preview, and scrolling long content (covers: S2).
- [ ] T2: Correct shared content alignment — acceptance: growing a panel preserves visible content positions and long content remains reachable, without new presentation owners or runtime abstractions (covers: S2; depends: T1).
- [ ] T3: Verify and independently review — acceptance: focused browser tests, affected typechecks/lints, and independent correctness, consistency, and complexity review pass (covers: S2; depends: T2).
