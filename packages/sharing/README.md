# @daoyuan/sharing

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Share payload (Redis `share:<id>`) | v2 | Current-only. Production has written only v2 since 20a638e49 (`main-cf` 4e74b9418, 2026-07-17), and every share key is created with the unchanged 30-day `SET NX EX` TTL and never extended, so the last flat v1 key expired by 2026-08-16. A stale or corrupt value, or one without the version every v2 writer sets, reads as a missing share. Optional `locale` (`en`/`zh`, the sharer's interface language) was added within v2: records without it, or with an unsupported value, decode with no locale and their OG image renders in English unless its URL names a language; earlier readers strip the field. `server/share-repository` |
| Migration payload | v3 entry-ID favorites | Migration reads flat v1 and v2 names through the same registry mapping. Preserve browser keys. preferences codecs |
