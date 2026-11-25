# @daoyuan/workshop-governance

[Project structure](../../docs/architecture/project-structure.md#42-workshop) records this package's ownership within the Workshop composition.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Authoring/moderation commands and audit | each shipped v1 | HTTP/durable audit/database/rolling deployment require readers; owning authoring/moderation modules |
| Works and work-version administration responses | current v1 | Current-only first-party page projections (schema evolution §2.1): changed in place with their pages, shipped bytes rejected, an open page refreshes; moderation/domain/governance and release-governance |
| Publisher administration responses (list, detail, works, ban and role history) | current v1 | Current-only first-party page projections (schema evolution §2.1): changed in place with the publisher pages, shipped bytes rejected, an open page refreshes; the audit records they read keep their v1 readers; identity/domain/administration |
