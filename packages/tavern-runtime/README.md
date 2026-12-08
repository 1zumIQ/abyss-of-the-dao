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
| Workshop binding write reservation (origin IndexedDB) | v1 | A generation fences cooperating Workshop writers. An unconfirmed submission retains its reservation across tabs and reloads. |
| Package Installation Ledger | v4, down-level v2 or v3 when exactly representable | Read v1–v4. V3 adds managed script IDs. V4 records optional Character injection switches. Missing switches default to enabled independently, including for old installations. Reloading reads the original ledger. |
| CardComponent selection sidecar | independent strict v1 | Same ledger transaction installationId/revision/planHash; missing key bootstraps, empty selection valid. Canonical sort/dedupe after bounds/ID validation. Actual switches and current component identity determine reconciliation |
| Entry extra identity | extra.daoyuanWorkshopEntry v1 | Full package/version/artifact hash/entry/kind; absent metadata permits shipped five-part name reader, invalid/future/conflicting metadata never falls back |
| Workshop failure reporter bridge (`Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1')` on the Tavern page) | Controller installs the v1 function `(operation, error, actionId?, diagnostics?)` | Bootstrap, Character Creator and Term Widget bundles of any Scripts release call it. Additions are optional fields an older reader ignores: `diagnostics.failureId`, the caller's 32-hex host trace, which the controller reports as `daoyuan.failure_id`; an older controller keeps it in the `diagnostics` context. A changed call shape takes a new key |

Component selection's known v1 broken/missing hash recovery does not loosen shipped schema: validate other identity/transaction fields, then use reserved `sha256:` plus 64 zeros only in memory for unknown baseline. It cannot authorize identity/selection/license. Reads do not rewrite; successful current proposal writes actual Manifest hash, uninstall-only retains placeholder. Invalid IDs/transactions/future versions never enter recovery. Update Scripts UUID execution/recovery before Workshop multi-target capability; old executor rejects new capability before writes. No storage expiry/cleanup proof exists.
