# @daoyuan/editor

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

content editor draft change model: entry, section and asset changes, section size limits, Tavern JSON import, blank and quick-character drafts, basic package metadata and the shared authoring command and error contracts; localized local entry checks and reusable editor components (the accessible sortable list and keyword chips) with their messages; authoring read models and contracts, server authoring queries, commands and repositories, the Draft storage and slice repositories, and the dashboard, create and editor workbench views

## Explicit entry examples

`/domain/*`, `/ui/local-validation`, `/ui/messages`, `/ui/components/*`, `/authoring/domain`, `/authoring/domain/*`, `/authoring/server/*`, `/authoring/ui/*`, `/drafts`, `/drafts/*`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Authoring read projections | no new storage shape | Read known base/slice v1/v2/v3 in read-only transaction; script entries project their name and `scriptOrder` position; validate selected fields and relevant complete slices, tombstone never falls back. Lists read identity/name/order/length without unseen-body or aggregate hashing. Full materialization/submission/diff/review/artifact keeps full checks. [Selective reads](../../docs/compose/spec/workshop-hot-path-performance.md#dashboard-and-section-selective-reads) |
| Authoring entry HTTP | entry list v2, entry read v3, entry commands v3, entry source read v1, Draft diff v2 | Entry commands v3 replace Regex/script body edits with the metadata command (`PATCH …/entries/:id/metadata`); creation and replacement go through the asset entry-content upload. v1/v2/v3 create, import or update commands that carry a Regex/script body are rejected with `ENTRY_CONTENT_RESOURCE_REQUIRED`, never silently ignored. Entry read v3 returns reference metadata and resource facts; the readonly source read v1 (`GET …/entries/:id/source`) materializes one entry. The strict entry-kind unions gained `script`, so each moved to v2 earlier. Entry list/read responses accept only their current v2/v3 envelopes, and Draft diff reads accept only v2; old pages refresh, and the editor has no inline-resource view for old server responses. Historical Draft/base/slice decoding remains at storage. V1 commands keep their meaning and cannot carry scripts or `scriptOrder`; an absent `scriptOrder` in a v1 reorder leaves scripts unchanged. `editor/authoring/domain`, `editor/domain/entry-mutations` |
| Validation Report UI metadata | immutable terminal ValidationRun v1 | SQL projection validates owning fields, source version/run/snapshot/Submission/count/gate/failure lineage. No second report or findings-body claim; canSubmit is UI only. Execution/submission/replay keeps full hash/schema |
| Authoring Dashboard HTTP | paged v1 at `/workshop/api/authoring/dashboard/packages` | The former full-list endpoint is removed. Already-open older Dashboard pages must refresh after the switch; no compatibility window is maintained for this read. |
| Opening-presets authoring | GET/save result v1; independent PUT/command v2 | Full presets/order/expectedRevision. Existing section mutation merges against current Draft preserving presets; v1 PUT rejects; CAS emits DRAFT_REVISION_CONFLICT |
