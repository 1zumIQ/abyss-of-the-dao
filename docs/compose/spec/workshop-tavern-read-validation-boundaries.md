# Workshop Tavern read validation boundaries

## Required character and worldbook data

Read-only capture verifies persisted Regex, current character identity and in-memory Regex agreement. It does not inspect editor DOM or compare serialized `json_data` formatting. Same-character chat changes, unrelated JSON differences, absent editor controls and empty Regex remain readable. Writes retain exact avatar, precommit conflicts, durable readback and partial-outcome semantics.

For full worldbook content, missing/null `displayIndex` falls back to host UID with stable ordering in memory. Reject invalid explicit values and consumed business fields; do not persist the fallback.

`getWorldbook` defaults to complete reads. Optional `{ scope: 'ownership' }` projects only fixed-name binding/ledger control entries without ordinary-body/sort requirements. Fully validate control entries; corrupt same-name controls remain ambiguity evidence. Business identity still depends on UID, control name and valid envelope.

## Discovery and target addressing

Only request ownership reads for names retaining `DaoYuan Workshop · `. Runtime entity capture uses the same discovery; complete snapshots read the primary book and proven managed books. Missing/unreadable primary content fails instead of becoming empty. Candidate failures never mean uninstalled.

Names restrict discovery, not authorization. Bindings, character/installation IDs, control credentials and ledger integrity jointly determine write authority. A renamed installation lacking the prefix requires restoring the prefix and original binding before management. Do not scan, rename, claim, migrate or delete it automatically. Prefixed orphans retain existing blocking/diagnostic behavior.

The global name index validates a bounded string array and retains all names for discovery/create collisions. Unrelated invalid addressing or duplicates do not block current operations. Primary/candidate/actual read-write targets still validate addressability, unique index identity and existence. Preserve original bindings for prewrite comparisons and readback.

## Settings and optional scopes

Within one read scope, name reads consume only `world_names`. Binding reads strictly decode only `charLore` records matching the current avatar. Reject duplicates, malformed current records and memory disagreement, without validating unrelated `extraBooks`. Exact binding readback uses the same decoder.

Global Regex consumes its extension container and array; current-preset Regex consumes its actual capability and array, or returns empty when no preset exists. Execution coverage consumes only enable/allow switches and required active-preset containers/allowlists. A failed target becomes unknown through existing coverage, never falsely empty, disabled or complete. Healthy optional scopes do not degrade for unrelated failures.

## Mixed bridge lifecycle

The optional argument changes a same-origin live call, not persisted or wire schemas. New bridges keep the old default behavior. Old bridges may ignore the new argument and return complete data; new adapters then filter control names. Old cached controllers retain their earlier discovery behavior until upgraded. Preserve historical envelopes/readers; do not claim atomic byte replacement.

Verification covers owner/adapter/controller combinations, skipped nonprefixed books, required content, retained/removed prefixes, target duplicates, character changes, genuine conflicts, ownership, persistence and historical reads. Request scope/count can be an observable contract; source-text assertions are not a substitute.
