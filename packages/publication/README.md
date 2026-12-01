# @daoyuan/publication

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

release publication lifecycle models and policies: publication input, attempts, build plans and builds, execution, object ledger, cleanup runs, releases, failures, visible state and the browser transport; server publication and cleanup repositories, fenced asset and artifact execution, administration reads, manual retry, terminal execution reconciliation, the Registry publication business port, and the Workflow's step sequence, step operations and retry policy, with artifact test fixtures

## Explicit entry examples

`/domain`, `/domain/*`, `/server`, `/server/*`, `/workflow/operations`, `/workflow/orchestration`, `/workflow/terminal-error`, `/testing/artifact-fixtures`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| BuildPlan/compiler profile | Plan v4, `workshop-dymod-content-v4` profile v4, ZIP profile v1/v2 | The frozen profile decides where a publication's images are published and signed: profile v4 at package-shared V2 pathnames, profiles v1–v3 at release-keyed V1 pathnames, also when such a plan is built after the writer deploys. Plan v3 froze the archive writer profile for approvals (v1, then v2 from the script capacity writer step); archive profile limits are literals, never the live capacity; read Plan/profile v1–v4 with original verified identity; profile v1 produced both Manifest v1/v2, so profile alone cannot choose replay; profiles v2/v3 produce Manifest v2/v3 and profile v4 Manifest v2/v3/v4. Shipped Plan v1/v2 envelopes reject profile v3 and Plan v3 rejects profile v4. The single-image identity reader used by Draft and Review image previews reads Plan v1–v4 without `approvalCatalog` through `publicationBuildPlanWithoutCatalogWireSchema`. It keeps each version's field and profile rules and skips the plan and catalog hashes; all other readers keep the original verified identity |
| PublicationBuild | Envelope v5 | Read v1–v5 and original nested Plan v1–v4/Manifest v1–v4; shipped Build v4 rejects Plan v4 and Manifest v4, and Manifest v4 requires a profile v4 plan; preserve sealed identity, signature and inventory |
| PackageRelease | Envelope v6 (admits Build v5) | Read v1–v6 without rewriting nested Build/AuthoringSnapshot; each asset pathname is the layout of its plan's profile; historical preset comparison treats missing collection as empty. Shipped v5 rejects Build v5 |
| Other publication persistence | archive context/failure v1; publish/failure-record result v2 | Read old publish/failure-record v1 to resume old Workflow. Cleanup batches and items are relational rows; the unused cleanup envelopes had no writer or replay reader. Cleanup row decoding keeps the original object identity checks, including the optional `blurDataURL` for images |
