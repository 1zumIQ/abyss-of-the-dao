# ADR: Retire unused whole-Draft authoring commands

> Date: 2026-08-18. Status: Closed as a standalone proposal; the same whole-Draft command stack was subsequently removed on 2026-08-25 in `refactor(workshop): simplify authoring review publication flow`.
>
> Workshop is released. New persisted or cross-process changes follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Sources: [authoring editor](../architecture/workshop-authoring-editor.md), [schema evolution](../architecture/schema-evolution.md), and [database canonicalization](./2026-08-13-workshop-database-consolidation-rebaseline.md).

## Context

Browser authoring uses bounded section reads, lazy body loading, section commands, global revision, and CAS. Complete Draft content is for internal validation, submission, diff, preview, and publication; it must not cross Route Handlers, Server Component props, or other browser boundaries.

The old stack exposed `getDraft`, `listPackages`, and `saveDraft` across command contracts, service, request service, persistence, and unused HTTP response schemas. The dashboard had an independent bounded read model, the editor used section mutations, and no route/UI called these commands. The sole live service `getDraft` consumer was asset rename/delete preprocessing for revision checking and README/style reference rewrites. Existing current-draft source already materialized/validated persisted base/slices and checked actor/package capability.

## Decision

The standalone proposal was closed initially; the later owning refactor removed the unused command schemas/methods/HTTP responses and reused the current-draft source for internal needs. Preserve section mutation, `mutateDraft`, bounded read models, and internal complete-content reads. Registry's unrelated `listPackages` is outside this scope.

Do not resurrect browser-shaped whole-Draft get/list/save through compatibility aliases, empty routes, spare persistence methods, or a new generic internal query framework. Do not reconstruct complete content by joining browser section projections.

## Semantic preservation for asset mutations

Keep unauthenticated `401`; missing owning Draft returns `DRAFT_NOT_FOUND` and rolls back lazy profile creation. Preserve package capability/error mapping, persisted storage integrity, expected revision, asset existence/path conflict, reference rewrite, transaction, outbox, and private image GC handoff ordering.

## Contract boundary

Draft pages/section APIs, envelope/base/slice canonical bytes and hashes, database schema, dashboard/diff/submission/review/publication, asset lifecycle, identity/session/quota/CAS/outbox, and failure mapping remain unchanged. Complete Draft remains a real internal capability; only unused generic public-shaped commands were retired.

## Verification

Meaningful existing tests cover asset success, authentication/missing Draft, revision conflict, reference rewrite failure, and cleanup handoff at their owning boundary. Retired-only cases were removed or migrated without losing storage corruption, capability, next-version, or rewrite invariants. Focused authoring/asset/current-source/section/Drizzle checks and typecheck prove the surviving behavior.

## Consequences

Authoring interfaces align with the real section-based UI and one storage-integrity source. Future internal consumers choose current-draft source, a bounded read model, or a concrete mutation instead of reviving whole-Draft browser commands.
