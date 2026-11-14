# @daoyuan/workshop-governance

[Project structure](../../docs/architecture/project-structure.md#42-workshop) records this package's ownership within the Workshop composition.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| CardManifest administration response | shipped v1 | Retain v1; administration/domain/contracts |
| Authoring/moderation/governance/audit | each shipped v1 | HTTP/durable audit/database/rolling deployment require readers; owning authoring/moderation modules |
