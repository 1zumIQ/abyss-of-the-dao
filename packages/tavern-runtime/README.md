# @daoyuan/tavern-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Workshop binding write reservation (origin IndexedDB) | v1 | Stock Tavern writers compare a generation captured before the settings read. A debounce can dispatch after the confirmation deadline, so an unobserved save or lost response retains the character ID and a SHA-256 digest of its target and the other rows. A fresh matching read or a late acknowledgement of a tracked request releases the claim. Revision-aware hosts use their own conditional writes. |
| Package Installation Ledger | v4, down-level v2 or v3 when exactly representable | Read v1–v4. V3 adds managed script IDs. V4 records optional Character injection switches. Missing switches default to enabled independently, including for old installations. Reloading reads the original ledger. |
| CardComponent selection sidecar | independent strict v1 | Same ledger transaction installationId/revision/planHash; missing key bootstraps, empty selection valid. Canonical sort/dedupe after bounds/ID validation. Actual switches and current component identity determine reconciliation |
| Entry extra identity | extra.daoyuanWorkshopEntry v1 | Full package/version/artifact hash/entry/kind; absent metadata permits shipped five-part name reader, invalid/future/conflicting metadata never falls back |
| Owner bridge character script capture (`captureWorkshopCharacterScripts` result read by the adapter) | Current bridge; additions are optional fields | The adapter defaults `hostScriptIdsComplete` and `synchronized` to true when an older bridge omits them and reads an omitted `synchronization`, `helperIdentifiesCharacter` or `containerWritable` as unknown; the owner's script writer then refuses a Helper namesake or an entry-list settings field before its request. `activeMatchesStored` answers only a read asked with `compareActive`; an older bridge omits it, and the controller then neither warns nor recovers Helper activation. An older adapter ignores fields it does not know |
| Workshop failure reporter bridge (`Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1')` on the Tavern page) | Controller installs the v1 function `(operation, error, actionId?, diagnostics?)` | Bootstrap, Character Creator and Term Widget bundles of any Scripts release call it. Additions are optional fields an older reader ignores: `diagnostics.failureId`, the caller's 32-hex host trace, which the controller reports as `daoyuan.failure_id`; an older controller keeps it in the `diagnostics` context. A changed call shape takes a new key |

Component selection's known v1 broken/missing hash recovery does not loosen shipped schema: validate other identity/transaction fields, then use reserved `sha256:` plus 64 zeros only in memory for unknown baseline. It cannot authorize identity/selection/license. Reads do not rewrite; successful current proposal writes actual Manifest hash, uninstall-only retains placeholder. Invalid IDs/transactions/future versions never enter recovery. Update Scripts UUID execution/recovery before Workshop multi-target capability; old executor rejects new capability before writes. No storage expiry/cleanup proof exists.

### Recovering an unconfirmed stock Tavern binding

Reload Tavern and retry from a fresh settings read. If the previous request
landed, its saved bindings and the other characters' rows prove the result.
An unmatched write stays blocked while a delayed whole-file save could
overwrite another card. Preview build `c8be9bedb` recorded only a boolean
for outstanding writes, so those records cannot prove delivery.

For a stranded reservation, first close all Tavern tabs on this origin and
confirm that the host has drained its settings writes and the stored links
are correct. If a manual reset is needed, remove only the `settings` entry
in the `writes` store of `daoyuan-workshop-binding-writes` in that browser's
IndexedDB, then reload Tavern. Leave chat data and installation ledgers intact.
