# Structural refactoring progress

Branch: `refactor/overnight-2026-10-20` (from `dev-cf` at `160266d5c`).

Iteration: 2

## Baseline

Recorded 2026-10-20 on a clean tree (README "Core checks"):

| Command | Result |
| --- | --- |
| `pnpm check` (typecheck, lint, `validate:module-boundaries`, `test:unit`, `test:resolver-wasm`, `test:workflow:cloudflare`) | pass — 35/35 Turbo tasks |
| `pnpm build:cloudflare` | pass — 5/5 Turbo tasks |
| `pnpm validate:catalog-versions` | pass |
| `pnpm peers check` | pass — no peer issues |

Pre-existing failures: none.

Not run (out of scope for refactoring verification; need databases, browsers or
remote providers): `pnpm verify:local` e2e/database steps, Vercel verification.
The Husky pre-commit hook runs `pnpm check:affected` on every commit.

Search note: `apps/workshop/.tmp/workflow-vitest` holds ~1,243 copied files;
exclude hidden directories (use `git grep`) when counting callers.

## Checklist

Paths are relative to the repository root; `W` = `apps/workshop/src`. Ordered by
priority (breadth of use, recurring change cost, competing ownership). Survey
leads are unverified until promoted to a task.

1. [ ] Publication ↔ Registry publication seam — `W/modules/publication/server`,
   `W/modules/registry/server/publication`. Leads: obsolete `publishRegistrySnapshot`
   (→ T1); duplicated runtime-component resolution in
   `publication/server/runtime-configuration.ts:47-79` and
   `registry/server/publication/runtime.ts:63-82`; unimplemented port types in
   `publication/server/persistence.ts:349-427`.
2. [ ] Workshop runtime environment and public-origin resolution —
   `W/platform/runtime-environment`, `W/platform/providers/cloudflare/runtime-environment.ts`,
   `W/platform/blob/server/r2-runtime-config.ts`, `W/modules/publication/server/runtime-config.ts`,
   `W/modules/registry/server/materialized-read-runtime.ts`, `W/modules/dymod/server/key-environment.ts`.
   Leads: one-member `WorkshopRuntimeEnvironmentVariable` parameter; environment→trust
   mapping and public Blob origin parsing written three times.
3. [ ] Admin route gate pipelines — `W/app/workshop/api/admin/**`, `W/modules/administration/server`,
   `W/modules/notifications/server/handlers.ts`, `W/app/workshop/api/_lib`. Lead: five
   gate copies with differing step order (order change is externally visible).
4. [ ] Workshop identity and publisher administration — `W/modules/identity/{server,domain}`.
   Lead: `manage_roles` checked in service and persistence; pass-through request service.
5. [ ] Admin query/URL codecs — `W/modules/administration/{routes,ui/data}`,
   `W/app/workshop/[locale]/(site)/(private)/admin/_lib`, `W/modules/client-data/domain/keys.ts`.
   Lead: each list query encoded/decoded in four places.
6. [ ] Workshop authoring — `W/modules/authoring` (272 files).
7. [ ] Workshop local preview — `W/modules/local-preview` (202 files).
8. [ ] Workshop validation and workflow dispatch — `W/modules/validation`,
   `W/platform/workflow-dispatch`. Lead: `workflow-dispatch/persistence.ts:311-323`
   re-implements the validation snapshot lineage check.
9. [ ] Workshop review, moderation, content and content-diff — `W/modules/{review,moderation,content,content-diff}`.
10. [ ] Workshop shell UI and client data — `W/modules/shell/ui`, `W/modules/client-data`.
    Lead: access-gate 403 classified differently in three client classifiers.
11. [ ] Registry snapshot trust admission and reads — `W/modules/registry/{domain,server}`
    (non-publication), `W/modules/monitoring/server/registry-readiness.ts`. Leads: trust
    admission repeated in four readers; `ARTIFACT_CONSUMER_LIMIT` mirrored as a Lua literal.
12. [ ] Workshop access gate and proxy — `W/modules/access`, `W/proxy.ts`.
13. [ ] Workshop cleanup lanes and assets — `W/modules/cleanup`, `W/modules/assets/server`,
    publication `cleanup-service.ts`. Lead: dead `updateLockedUsage`.
14. [ ] Notifications across Wiki and package — `packages/notifications`,
    `apps/wiki/src/modules/notifications`. Lead: reminder ordering implemented twice.
15. [ ] Wiki and package auth — `packages/auth/src`, `apps/wiki/src/modules/auth`.
    Lead: test-only `getConsumerPolicy`, redundant persistent DPoP policy guard.
16. [ ] Catalog search ranking — `packages/search`, `packages/catalog/src/search`,
    `apps/wiki/src/modules/catalog/search`. Lead: tier literals instead of
    `CATALOG_SEARCH_MATCH_TIER`.
17. [ ] Wiki composition layer and lore directory — `apps/wiki/src/app/composition`,
    `apps/wiki/src/modules/catalog/lore`. Lead: uncontrolled `LoreDirectory` path used only by tests.
18. [ ] Wiki preferences, gallery and modal — `apps/wiki/src/modules/catalog/{gallery,modal,preferences}`,
    `packages/catalog/src/modal`. Lead: preference re-sanitising effects.
19. [ ] Embed protocol and Scripts Workshop integration — `packages/catalog/src/embed`,
    `apps/scripts/src/modules/workshop`, `apps/scripts/src/platform`.
20. [ ] Applause — `apps/wiki/src/modules/catalog/applause`, `packages/catalog/src/applause`,
    Scripts applause widget (Redis/Lua contracts are review-only).
21. [ ] Locale parsing across apps — `packages/i18n`, `apps/check-ip`, `apps/scripts/src/platform/embed`.
22. [ ] Catalog data Workshop projections — `packages/catalog-data/src/workshop`.
23. [ ] Wiki providers and platform — `apps/wiki/src/platform`.
24. [ ] Deployment tooling — `apps/{wiki,check-ip}/tooling/cloudflare/workers-builds.ts`,
    `W/../tooling/{database,deployment}` (compatibility guards are review-only).
25. [ ] Verification tooling and e2e — `tooling/verification`, `tooling/dev`, `e2e/`.

## Tasks

### T1 — Remove obsolete `publishRegistrySnapshot` combinator

- Status: DONE — `8e0e65855`
- Anti-pattern: 8 (dead/obsolete path) and 4 (pass-through).
- Paths: `W/modules/publication/domain/execution.ts:753-756` (interface member,
  documented "Historical WDK step"), `W/modules/registry/server/publication/release-steps.ts:480-487,603`
  (implementation: `sealRegistrySnapshot` then `commitRegistrySnapshot`),
  `W/modules/registry/server/publication/service.ts:102`,
  `W/modules/publication/workflow/operations.test.ts:68,217`,
  `W/modules/registry/server/publication/service.test.ts` (16 call sites).
- Callers/owner: no production caller (`git grep`). Cloudflare Workflow operations
  call `sealRegistrySnapshotOperation` and `commitRegistrySnapshotOperation`
  (`publication/workflow/operations.ts:290,314`) as separate durable steps. The WDK
  workflow that used the combinator was removed by ADR
  `docs/decisions/2026-10-20-retire-workshop-vercel-target.md`, which defers this
  removal to "a separate Registry change".
- Costly change today: every change to the Registry step-service contract must keep
  a third, unused entry point and its mock in sync; tests exercise the combinator
  rather than the two steps production runs.
- Repair: delete the interface member, implementation and service export; type
  `claimReleaseRequest` input as `PublishRegistrySnapshotWorkflowStepInput`; Registry
  service tests call a test-local helper that runs seal then commit (identical
  semantics to the removed combinator), keeping every assertion.
- Acceptance: `publishRegistrySnapshot` has zero references in `apps/`; the Registry
  step service exposes exactly the operations the Cloudflare Workflow runs; all
  previously asserted behaviours still asserted.
- Result: before — three Registry publish entry points (seal, commit, combinator)
  plus two mocks of the unused one; after — two, matching the Workflow steps.
  `git grep publishRegistrySnapshot apps packages` is empty; the 12 Registry service
  test call sites run seal then commit via a test-local helper with unchanged
  assertions; the ADR's deferred-removal note is updated. Full baseline suite green.

## Decisions needed

(none yet)
