# @daoyuan/tavern-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Tavern host/controller, installation, persistence, recovery, bootstrap coordination, entry-index state, the public Host API and the managed host-operations entry every script uses for host work

## Explicit entry examples

`/entrypoint`, `/runtime`, `/host-operations`, `/sentry`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Package Installation Ledger | v3, down-level v2 while the inventory has no script ([§2.4](../../docs/architecture/schema-evolution.md#24-entry-content-tag-and-down-level-emission)) | Read shipped v1/v2/v3; v3 inventories may record `{ kind: 'script', scriptId }`, the only ownership evidence for a native script. No writes on read, next explicit apply migrates in-place; old Scripts rejects v3, so a Scripts rollback leaves script installations frozen and scriptless installations working |
| CardComponent selection sidecar | independent strict v1 | Same ledger transaction installationId/revision/planHash; missing key bootstraps, empty selection valid. Canonical sort/dedupe after bounds/ID validation. Actual switches and current component identity determine reconciliation |
| Entry extra identity | extra.daoyuanWorkshopEntry v1 | Full package/version/artifact hash/entry/kind; absent metadata permits shipped five-part name reader, invalid/future/conflicting metadata never falls back |

Component selection's known v1 broken/missing hash recovery does not loosen shipped schema: validate other identity/transaction fields, then use reserved `sha256:` plus 64 zeros only in memory for unknown baseline. It cannot authorize identity/selection/license. Reads do not rewrite; successful current proposal writes actual Manifest hash, uninstall-only retains placeholder. Invalid IDs/transactions/future versions never enter recovery. Update Scripts UUID execution/recovery before Workshop multi-target capability; old executor rejects new capability before writes. No storage expiry/cleanup proof exists.
