# ADR: Rebaseline the Local Preview Worker to current Envelope v6

> Status: Implemented. Date: 2026-08-18.
>
> Workshop launched on 2026-08-30. This is a historical pre-launch retirement; the shipped protocol is now a compatibility baseline. Later changes must address old pages, Worker assets, and independently released Scripts under [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Sources: [schema evolution](../architecture/schema-evolution.md), [local preview](../architecture/workshop-local-configuration-preview.md), and [multi-zone structure](./2026-07-16-monorepo-turborepo-multi-zone.md).

## Context

The outer module Worker and its browser creator belong to one `apps/workshop` build and transient page session. Each tab owns its Worker and terminates it on provider unmount, refresh, close, or `pagehide`. It is not a Service Worker, persistent queue, database message, or independently released artifact.

Before this retirement, the protocol maintained Envelope v1–v6, migrated v1–v5, and named current types `RequestV5`, `ResponseV5`, and `ViewStateV4`. This created historical state without deployed consumers. The inner resolver already used current-only Envelope v2; Tavern snapshot used current-only v1.

## Decision

Keep only outer Preview Envelope v6 request, response, view state, and structured failure. Remove v1–v5 schemas, decoder branches, migrations, and fixtures; name types v6 or unambiguously current. Keep `createVersionedEnvelopeCodec`, strict unknown/Zod decoding, transferable byte limits, session revision, action ID, snapshot identity, latest-wins behavior, stale-message isolation, failure redaction, and unknown/future-version rejection. The error mapper is a current structured-failure mapper, not a historical migration.

Do not redesign the inner resolver or Tavern snapshot in this decision. Registry descriptor/Index, ReleaseDocument, and snapshot limits remain unchanged.

## Atomicity precondition

Actual fresh Cloudflare and Vercel builds proved the creating client and content-hashed Worker asset were in the same build's static tree. The Worker URL was build-generated/content-addressed; neither provider had an independent release or persistent registration command; refresh obtained a matching pair.

The retirement depended on that complete artifact closure. If a future supported mixed-version path exists, reclassify it and retain the readers needed for its window. Source co-location, session scope, or a content hash alone is not sufficient post-launch evidence. Never hide mismatch with user-agent branches, timers, or silent downgrade.

## Verification

Representative v6 round trips, malformed/oversized/future input, session identity, provider/Worker integration, typecheck, builds, actual Worker URL/cache inspection, and documentation ownership were verified. Historical-only tests were removed while surviving behavior remained covered.

## Consequences

Five unreachable pre-launch wire generations and misleading aliases were removed. A stale development bundle or mismatched old page fails clearly and recovers by refresh. Moving migrations to another package or accepting arbitrary common fields would preserve complexity or weaken the boundary and was rejected.
