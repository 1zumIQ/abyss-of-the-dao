# @daoyuan/applause

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Applause contracts and periods/rankings, runtime protocol and codecs, client store, feature UI and rank badge, the Wiki embed client, ranking snapshots and cache, Redis repository, Lua scripts and their generator, the HTTP handlers over a deployment's runtime services, failure log, trusted origins and CDN headers, and the Applause Widget

## Explicit entry examples

`/domain`, `/protocol`, `/application`, `/client/*`, `/ui`, `/rank-badge`, `/embed`, `/server/*`, `/server/http`, `/widget`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Applause HTTP responses and Runtime Cache (weekly, ranking, POST response, error) | v3 | Current-only. Production has written only v3 since b4a9f28d7 (`main-cf` e7cb3a2b2, 2026-08-07). Flat v1 and featured-Top-N v2 bodies lived only in Runtime Cache, keyed by `schema-<version>` with a TTL ending 4 s before the 15 s freshness bound, and in the CDN for at most `s-maxage=11` (browsers `max-age=0`); POST responses and errors are `no-store`. A stale body now fails closed as a cache miss or failed read and is refetched. `catalog/applause/protocol` |
| Applause POST request | v3 | Current-only. Its last flat v1 writer was the Wiki client before 7fa53c092 (`main-cf` c41e68ed5, 2026-07-17); no Scripts Widget release posts it, since the Widget delegates writes to the Wiki embed iframe. The body exists only in flight, so no v1 request can arrive from a deployed build; a straggler gets `400 INVALID_REQUEST` without a Redis write. `catalog/applause/protocol` |
| Applause quota sessionStorage/BroadcastChannel | v4 | Current-only. Production has written only v4 since 7fa53c092 (`main-cf` c41e68ed5, 2026-07-17). Flat v2/v3 lived in per-tab sessionStorage (`daoyuan:applause-quota:v2`/`:v3`), whose records expire at their Beijing-day reset, and in BroadcastChannel messages from tabs of pre-2026-07-17 builds; no deployed build sends them. A stale record or message is ignored and costs one quota refetch. `client/quota` |
| Redis Applause account-day quota | v2 | Read persisted tuple v1 through the writer fence and Beijing-day TTL. New writes persist only v2; source/global legacy limiter fields have no current readers. |
| Redis Applause Lua command/result | Bundled current envelope | Each binary executes its own script SHA or its exact source on NOSCRIPT. Positional script results cannot survive as stored data. `redis/scripts/script-protocol.ts` |
| Applause/modal iframe messages | v3/v2 | Read flat v2/flat v1. Shared protocol entries; the common iframe messages are `@daoyuan/embed/protocol/messages` |
