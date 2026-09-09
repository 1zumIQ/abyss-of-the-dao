---
feature: shared-markdown-content-alignment
status: delivered
updated: 2026-09-10
branch: preview-cf
commits: 98311164b175d2aff4810ac4eb36d7cdec0b3ae3..b1dc50857a5ef5baead90a589f842b92cd918a2f
---

# Shared Markdown Content Alignment

## Report

**What was built** — Shared Markdown now keeps its content at the start of the
panel using `align-content: start`. Taller README previews leave spare space
after the content, while existing typography, gaps, parsing, dimensions, and
long-content scrolling remain intact. No runtime code or dependencies were added.

**Verification** — `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3000 node
node_modules/@playwright/test/cli.js test e2e/shared-markdown-layout.spec.ts
--reporter=line` passed 3/3 tests. Before the fix, both short-content cases failed
on 75px text-position drift; the scrolling case already passed. Fixtures use
`setContent` and do not contact the configured base URL. Both
`pnpm --filter @daoyuan/ui --filter @daoyuan/e2e typecheck` and the corresponding
`lint` command passed. The implementation commit's `pnpm check:affected` hook
passed 42/42 tasks (21 cached), including Workshop's 548 files / 4,556 tests and
Cloudflare Workflow's 7 files / 41 tests. `git diff --check` passed. An isolated
Chromium comparison using the actual shared renderer showed the corrected
layout, no console/page errors, and no horizontal overflow. Independent review
passed spec compliance, correctness, codebase consistency, and complexity.
Full application-shell/authenticated authoring flows and production builds were
not rerun for this stylesheet-only repair.

**Journey log**

1. Traced the regression to the shared Grid introduced by `194954cdd34f`, combined
   with the README panel's pre-existing minimum height.
2. Browser tests compare visible text positions as panels grow, avoiding exact
   typography assertions and Grid item boxes that themselves stretch.
3. Kept the repair in the shared presentation owner, without app-specific
   overrides or changes to Markdown soft-line-break semantics.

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

- [x] T1: Add browser regressions — acceptance: short-content tests fail on the existing stretching behavior; coverage includes desktop split, mobile preview, and scrolling long content (covers: S2).
- [x] T2: Correct shared content alignment — acceptance: growing a panel preserves visible content positions and long content remains reachable, without new presentation owners or runtime abstractions (covers: S2; depends: T1).
- [x] T3: Verify and independently review — acceptance: focused browser tests, affected typechecks/lints, and independent correctness, consistency, and complexity review pass (covers: S2; depends: T2).
