# ADR: Share the App Router window virtualizer lifecycle

> Status: Implemented. Date: 2026-08-24.
>
> Sources: [project structure](../architecture/project-structure.md) and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

Wiki and Workshop window-virtualizer hooks duplicated the same lifecycle: microtask-delayed enable after client navigation, current scroll-offset reread when observers mount, instant measurement correction despite global smooth scrolling, and static initial fallback. Wiki Gallery/Fortune/Changelog and Workshop Registry grid provide four real consumers across two delivery units, already using/transpiling UI.

## Decision

`packages/ui` owns the explicit client-only `@daoyuan/ui/window-virtualizer` export with app-neutral hook/types and a direct `@tanstack/react-virtual` dependency. Remove both app-local copies, their local re-export/module entries, and switch all four consumers.

The shared hook owns React/DOM/TanStack lifecycle only. Apps retain sizes, overscan, estimate, thresholds, markup, DOM/CSS, and presentation. Register the exact entry as client runtime; do not expose it through a server barrel or rely on consumer transitive dependencies. Apps retain TanStack dependencies where their other direct consumers still need them.

## Acceptance criteria

Verify four explicit consumers, no app-local copies, the four scroll/fallback behaviors, correct dependency/runtime entry, typecheck/lint/boundaries, and relevant behavior tests. Browser navigation, initial fallback→virtual transition, and smooth-scroll measurement correction are required because jsdom cannot prove all layout timing.

## Consequences and risks

Lifecycle changes now affect the four consumers together. App-specific grids remain separate. Copies synchronized by comments, cross-app source imports, and speculative shared grid components were rejected. Exact client entry classification prevents RSC graph pollution.
