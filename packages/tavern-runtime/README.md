# @daoyuan/tavern-runtime

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Workshop binding write reservation (origin IndexedDB) | v1 | Stock Tavern writers compare a generation captured before the settings read. A debounce can dispatch after the confirmation deadline, so an unobserved save or lost response retains the character ID and a SHA-256 digest of its target and the other rows. A fresh matching read or a late acknowledgement of a tracked request releases the claim. Revision-aware hosts use their own conditional writes. |
| Package Installation Ledger | v5, down-level v2–v4 when exactly representable | V5 records sorted `installedBuiltinDlcs` package IDs separately from external releases, with `coreVersion`, the card the membership was recorded on. An empty array preserves explicit removal of all built-ins. After an in-place card upgrade a recorded removal stands and a preinstalled DLC the recording card did not offer reads as installed. A v5 Ledger without `coreVersion` recorded its membership on the current card: before it, only the 5.7.0 card wrote membership, and only on Preview. Read v1–v5 with unknown membership before v5. v1–v4 read as recording no replacements. V3 adds managed script IDs. V4 records optional Character injection switches. Missing switches default to enabled independently, including for old installations. V5 records in-place replacements (`replacements`: target, kind, the exact owner version the expected content was computed from, the final declarations in merge order and, for Worldbook and Character targets, the merged image list. Built-in Worldbook and Character targets with images or merged injection flags also record their UID, with any flags, for the runtime image index and selection); a package that only patches keeps a Ledger package with an empty inventory, which every version already holds. Without known membership, a Ledger without replacements keeps the version and bytes an earlier runtime wrote, so a rollback reads it; one with replacements is v5, which an earlier runtime rejects instead of dropping the patches. Reloading reads the original ledger. |
| CardComponent selection sidecar (`daoyuanWorkshopComponentSelection` on the Ledger entry) | Retired: no runtime writes it | Readers ignore it: whatever it holds, it never fails a capture, blocks a write, turns an entry on or off or reaches a snapshot, and a rewrite of the Ledger entry drops the key. Runtimes released before the single core still write it beside their own Ledger revisions and ignore any other revision's, so the key keeps arriving in Tavern state, a durable store without retirement evidence: the ignore policy stays. The frozen v1 codec remains only for its shipped-bytes test. |
| Entry extra identity | extra.daoyuanWorkshopEntry v1 | Full package/version/artifact hash/entry/kind; absent metadata permits shipped five-part name reader, invalid/future/conflicting metadata never falls back |
| Owner bridge character script capture (`captureWorkshopCharacterScripts` result read by the adapter) | Current bridge; additions are optional fields | The adapter defaults `hostScriptIdsComplete` and `synchronized` to true when an older bridge omits them and reads an omitted `synchronization`, `helperIdentifiesCharacter` or `containerWritable` as unknown; the owner's script writer then refuses a Helper namesake or an entry-list settings field before its request. `activeMatchesStored` answers only a read asked with `compareActive`; an older bridge omits it, and the controller then neither warns nor recovers Helper activation. An older adapter ignores fields it does not know |
| Owner bridge apply Worldbook writes (`applyWorldbookWrites` read by the adapter) | Current bridge adds the optional `rewriteWorkshopWorldbookEntries(name, changes, rawFingerprint, assertCanSubmit?)`: switch changes plus entries rewritten in place, keeping each stored entry's key, UID, name, display position, `extra` and host-only fields | An adapter reading an older bridge finds it absent and refuses a plan that would rewrite a primary Worldbook entry's body before any write (`host-capability-unavailable`); switch-only changes keep `setWorkshopWorldbookEntriesEnabled`. An older adapter drops the function it does not know |
| Workshop failure reporter bridge (`Symbol.for('daoyuan.workshop.tavern.sentry-reporter.v1')` on the Tavern page) | Controller installs the v1 function `(operation, error, actionId?, diagnostics?)` | Bootstrap, Character Creator and Term Widget bundles of any Scripts release call it. Additions are optional fields an older reader ignores: `diagnostics.failureId`, the caller's 32-hex host trace, which the controller reports as `daoyuan.failure_id`; an older controller keeps it in the `diagnostics` context. A changed call shape takes a new key |

Update Scripts UUID execution/recovery before Workshop multi-target capability; old executor rejects new capability before writes. No storage expiry/cleanup proof exists.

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
