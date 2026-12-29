# @daoyuan/sharing

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Wiki entry card RPC | v1 | `og/wiki-subjects` owns the optional `card` projection. An older Wiki ignores the third argument and returns a v1 entry document, a superset accepted by the card reader. Without that argument, older OG callers and excerpt requests keep receiving the original document. |
| Share payload (Redis `share:<id>`) | v3 (v2 for a character share) | Reads v2 and v3. v3 names its subject: a builtin character, a Workshop Wiki entry, a package or an exact release. A v2 record is a character share, and a character share is still written as v2, so a build from before v3 keeps reading it. Production writes no other subject until every reader (OG Worker, Wiki, Workshop, and the builds they can roll back to) decodes v3: `writesWorkshopShares` in `domain/share` is that gate. Retire the v2 reader 30 days after the last v2 writer stops, because every share key is created with an unchanged 30-day `SET NX EX` TTL and never extended. The flat v1 key expired by 2026-08-16. A stale or corrupt value reads as a missing share. Optional `locale` (`en`/`zh`, the sharer's interface language) was added within v2: records without it, or with an unsupported value, have no locale and their OG image renders in English unless its URL names a language. `server/share-repository` |
| Migration payload | v3 entry-ID favorites | Migration reads flat v1 and v2 names through the same registry mapping. Preserve browser keys. preferences codecs |
