# @daoyuan/search

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

query/pinyin, matching/ranking, substring/Orama runtime, search document/manifest formats, index build/restoration, resource integrity, provider cache and fallback; no Content/Data/App dependency

## Explicit entry examples

`/provider`, `/ranking`, `/query`, `/query/pinyin`, `/orama`, `/substring`, `/contracts`, `/resource`, `/artifacts-provider`, `/build` (Node-only)

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Orama artifact | native persistence JSON | Engine/version/fingerprint/hash/decoded-body caps and recovered-key closure bound by manifest; no project Envelope |

Orama persistence format 2 disables unused property-sort indexes. Queries retain the same tokenizer, match tiers, BM25 scores, and application ranking; only native persistence configuration and its fingerprint change. Rebuild snapshots, manifests, and revision metadata together under the existing deployment-local closure. Freshness validation compares actual payload bytes and hashes, including the disabled-sorter representation; it never normalizes native index fields.
