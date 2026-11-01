# Workshop Tavern read capacity

## Target decoding and discovery

Settings retains the host API and native JSON parsing. Do not apply snapshot byte limits to unrelated global settings or global `charLore` row counts. Strictly decode only the current avatar's binding record: at most 1024 additional books, with duplicate current records, malformed current bindings and memory/persistence disagreement rejected. Durable capture scopes apply these checks. Session scopes answer previews from loaded bindings instead, as the [capture read scope](./workshop-tavern-capture-read-scope.md) describes.

Bound worldbook names at 16384, ownership candidates at 1024 and control records at 16384; ordinary entries do not consume control-record budget. The global index is a bounded string array used completely for discovery and creation collisions. Unrelated unaddressable/duplicate names do not block a current target; current primary, prefixed candidates and actual owner read/write targets require addressability, uniqueness and existence checks.

Discover only names retaining `DaoYuan Workshop · `. Names restrict discovery without granting ownership. Candidate read failure, malformed outer data and corrupt control evidence retain failure/ambiguity semantics. An installation renamed without the prefix requires restoring its prefix and binding before install/update/removal; do not discover, migrate or delete it automatically. Use at most four concurrent candidate reads, preserve input order and complete evidence, and reuse the existing per-capture read scope. Session previews may read unbound candidates from SillyTavern's Worldbook cache, as the [capture read scope](./workshop-tavern-capture-read-scope.md) describes; durable discovery reads every candidate from persistence.

## Shared observation limits

The shared Tavern read limits admit a 160 MiB snapshot and 16384 combined records. The byte ceiling is its own limit, sized like but not derived from the 160 MiB artifact aggregate; the accumulated Preview ReleaseDocument budget is a separate decision. Preparation and the fresh preflight project the complete required target through the shared snapshot admission before any write; artifact transfer bytes alone do not prove readback capacity. Per-field capacities are not read-only: observed text (4194304 UTF-16 code units), keyword/trimmed-string lists (1024 items of 16384 code units) and entry, Regex, card and active preset names (65536 code units) come from the single `WORKSHOP_CONTENT_LIMITS` owner that authoring validation, publication, Tavern installability and writes, and the Scripts runtime index also use. Names can carry extension-managed metadata such as AutoCardUpdater comments; they are kept verbatim and never parsed, stripped or truncated. Identity limits (character IDs, Worldbook names, identifiers) remain. See [Workshop content capacities](./workshop-content-capacities.md). Capture, observation validation, transport and Worker use the same constants. Required content, including disabled entries, must fit completely.

The capacity rollout introduced host/snapshot Envelope v5 without changing data semantics. Retain host v1-v4, raw snapshot v1 and snapshot Envelope v2-v4 readers. Deploy Workshop readers before Scripts writers; an old page fails closed on an unsupported v5 offer, and rollback keeps emitted-version readers. Frame commands, apply plans, durable ledgers and package/artifact/upload quotas retain their separate aggregate budgets and semantics; Tavern writes share the per-field content limits above.

## Optional scopes and Worker projection

Primary/managed worldbooks and character Regex are required. Prove their complete count and canonical-envelope bytes first. Global Regex and current-preset Regex consume only their own capability and arrays; execution coverage checks only required switches/allowlists. In global-then-preset order, include a whole optional scope only if it fits the remaining count and actual encoded byte budget. Otherwise omit the entire scope and set its coverage false. Never truncate or claim complete inspection. Preview and before/after-apply capture use this same read-set/CAS logic.

Unknown cross-realm snapshots still pass canonical/Zod shape, byte and combined-count checks. A verified Tavern snapshot projects directly into the local domain instead of being stringified and rechecked by the file parser's 200000-node/16 MiB budget. Only file input reports arbitrary-JSON depth/node/string statistics; report actual transport bytes and collections for Tavern input. Convenience unknown entrypoints cannot bypass limits.

Host reads and frontend capture/prepare/apply/cancel waits share a 30-second constant. Preserve progress/terminal waits, cancellation, session invalidation and unknown outcomes after apply timeout. Text-limit errors use UTF-16 units accurately; never retry writes automatically.

## Verification boundary

Cover large unrelated settings, concurrent complete discovery, snapshots beyond old limits, optional count/byte degradation, required-content rejection, historical versions, slow reads, unknown apply outcomes, ownership ambiguity and durable confirmation at existing owner/adapter/controller/codec/Worker boundaries.
