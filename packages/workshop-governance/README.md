# @daoyuan/workshop-governance

[Project structure](../../docs/architecture/project-structure.md#42-workshop) records this package's ownership within the Workshop composition.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| CardManifest administration response | shipped v1 | Retain v1; administration/domain/contracts |
| Authoring/moderation commands and audit | each shipped v1 | HTTP/durable audit/database/rolling deployment require readers; owning authoring/moderation modules |
| Works and work-version administration responses | current v1 | Current-only first-party page projections (schema evolution §2.1): changed in place with their pages, shipped bytes rejected, an open page refreshes; moderation/domain/governance and release-governance |
| Publisher administration responses (list, detail, works, ban and role history) | current v1 | Current-only first-party page projections (schema evolution §2.1): changed in place with the publisher pages, shipped bytes rejected, an open page refreshes; the audit records they read keep their v1 readers; identity/domain/administration |
| Cleanup administration lists and reprocess replies | lists current v1 (uploads) and v2; replies shipped v1 and v2 | Lists are current-only first-party page projections (schema evolution §2.1): changed in place with the cleanup page, shipped bytes rejected, an open page refreshes. Reprocess replies are a mutation contract and keep their shipped item shape; commands and audits keep v1 readers; administration/domain/cleanup |
| Management navigation response | current v1 | Current-only first-party page projection (schema evolution §2.1) read by the management rail: changes in place with it, an open page refreshes; administration/domain/navigation |
| Wiki entry administration reads (a work's Wiki entries tab, the entry editor, a revision) | current v1 | Current-only first-party page projections (schema evolution §2.1): changed in place with the Wiki pages (the entries tab now carries the work's head and is addressed by record ID; the editor names the work's record ID), shipped bytes rejected, an open page refreshes. The revision command and its reply are a mutation contract and keep their v1 shape; administration/domain/wiki-entries |
| Wiki destination (queues, generation runs and their outcomes, the bulk command, the generation plan) | initial v1 | Current-only first-party page projections (schema evolution §2.1) added with the Wiki destination: the queue, run list and run responses change in place with the pages, and an open page refreshes. The bulk command and its reply are a first-party mutation contract; the generation command and response moved here from the Workshop route unchanged, with an optional `rewrite` added; administration/domain/wiki-queue |
