# @daoyuan/workshop-administration

[Project structure](../../docs/architecture/project-structure.md#42-workshop) records this package's ownership within the Workshop composition.

## Owned capability

The Workshop administration console: the management frame (navigation rail, list and detail frames, loading states) that Review's desk also renders in, the publisher, work, release, CardManifest, cleanup and Wiki management views with their data hooks, the console's contracts and route builders, and its server side (administration access policy and HTTP access errors, management navigation, CardManifest catalog and cleanup administration with scheduled maintenance). It consumes Workshop Governance's identity and moderation contracts and policy; Governance holds no view, so the packages that only authorize against it stay outside this console's change surface

## Explicit entry examples

`/domain`, `/routes`, `/server/access-policy`, `/server/cleanup/operations`, `/ui/admin-page`, `/ui/administration-list`, `/ui/administration-navigation`, `/ui/data/*`, `/ui/wiki/*`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| CardManifest administration response | shipped v1 | Retain v1; domain/contracts |
| Cleanup administration lists and reprocess replies | lists current v1 (uploads) and v2; replies shipped v1 and v2 | Lists are current-only first-party page projections (schema evolution §2.1): changed in place with the cleanup page, shipped bytes rejected, an open page refreshes. Reprocess replies are a mutation contract and keep their shipped item shape; commands and audits keep v1 readers; domain/cleanup |
| Management navigation response | current v1 | Current-only first-party page projection (schema evolution §2.1) read by the management rail: changes in place with it, an open page refreshes; domain/navigation |
| Wiki entry administration reads (a work's Wiki entries tab, the entry editor, a revision) | current v1 | Current-only first-party page projections (schema evolution §2.1). The revision command retains its shipped actions and adds summary acceptance, identified by generation run and fenced by the head the editor reviewed. The reply keeps its v1 shape; domain/wiki-entries |
| Wiki destination (queues, generation runs and their outcomes, the bulk command, the generation plan) | current v1 | Current-only first-party page projections (schema evolution §2.1). Run detail includes the current and proposed summaries for a proposed outcome. Bulk regeneration and explicit generation with `rewrite` produce proposals. Other generation requests keep their v1 behavior. Generation plans count `unchanged_source` entries and a page whose source holds the release's entry content is current; producer and consumer change together; domain/wiki-queue |
