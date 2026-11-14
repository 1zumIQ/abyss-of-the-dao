# @daoyuan/sharing

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

share contracts and historical codecs, normalization, link creation with collision retry, Redis storage and retention, short and direct subject/expired-share resolution over a supplied store, content reads and site titles; Wiki composes background/return navigation, feature UI and the share OG renderer

## Explicit entry examples

`/domain`, `/client`, `/ui`, `/server`, `/server/landing`, `/og`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Share/migration payload | share v2; migration v3 entry-ID favorites | Share reads flat v1; migration reads flat v1 and v2 names through the same registry mapping. Preserve browser keys. sharing/preferences codecs |
