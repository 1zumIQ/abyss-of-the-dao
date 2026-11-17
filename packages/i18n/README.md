# @daoyuan/i18n

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

supported `en`/`zh` locales, request negotiation, internal locale paths, translation/interpolation, durable browser preference and React context

## Explicit entry examples

`/core`, `/middleware`, `/routing`, `/browser`, `/react`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

I18N has not shipped to Production. Its locale preference is a current-only `en`/`zh` Cookie; the former localStorage envelope and locale event payload are retired without migration. Same-document change events carry no data. This exception does not change other shipped browser or Scripts contracts.
