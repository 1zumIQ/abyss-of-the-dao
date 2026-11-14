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
| Applause HTTP/cache | v3 | Read flat v1 and Envelope v2. `catalog/applause/protocol` |
| Redis Applause account-day quota | v2 | Read persisted tuple v1 through the writer fence and Beijing-day TTL. New writes persist only v2; source/global legacy limiter fields have no current readers. |
| Redis Applause Lua command/result | Bundled current envelope | Each binary executes its own script SHA or its exact source on NOSCRIPT. Positional script results cannot survive as stored data. `redis/scripts/script-protocol.ts` |
| Applause/modal iframe messages | v3/v2 | Read flat v2/flat v1. Shared protocol entries |
