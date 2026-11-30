# @daoyuan/registry

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Registry contracts, presentation and package-tag/opening-field labels; the verified consumer client, session and trust root; server materialized reads, private-download policy, download rankings, history adoption, snapshot publication, signing coordination, metadata reconciliation, the Registry Queue consumer and the governance producer; directory, package, publisher and release views with their messages and action slots, and modal asset test fixtures

## Explicit entry examples

`/domain`, `/domain/*`, `/client`, `/client/*`, `/server`, `/server/*`, `/messages`, `/action-slots`, `/ui/*`, `/ui/client/*`, `/testing/modal-asset-fixture`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Registry metadata Queue wake-up | shipped v1 | Correlation/reconciliation/continuation only; ledger owns durable FIFO/failure. Retain still-deliverable queued v1 |
| Registry consumer-cache refresh header | optional GET `X-DaoYuan-Registry-Cache-Refresh` strict plain JSON, no Envelope | Missing header retains full mutable-Registry refresh; old receivers ignore the additive header and use their existing full refresh. Receivers reject any value they cannot decode, including an earlier build's v1 Envelope, with 400, and the caller falls back to one full refresh through the existing retry boundary, so no historical reader is needed. Header identifies persisted requests or publication/attempt identity; their stored source and Workflow/Queue lineages remain unchanged. [Scope contract](../../docs/architecture/workshop-cache-invalidation.md#refresh-failure-and-mixed-version-behavior) |
| RegistryPublicationSource | v5: v4 (script counts) whose package projections are the Index v6 model, so a release thumbnail may be package-shared | Read v1–v5 after original database source hash; shipped v4 rejects a package-shared thumbnail and reads unchanged as v5; old counts gain zero presets and scripts, old avatar stays null. Idempotent preparation and maintenance retry compare decoded source facts plus the original request lineage/timestamp, so a newer envelope version alone cannot make a pending or failed request diverge. Frozen sourceEnvelope/sourceHash are never overwritten; sealed publication keeps using that original identity. Package authority rebuilds release history from the newest succeeded release source alone, after its original database source hash: preparation froze its target equal to that authority and Index composition matched it to the published history, so it carries every earlier release; a release it does not carry is read from its own source. |
| Exact release/package detail/release entries HTTP | current-only v3 | Current server projections include `contentVersion`, preset/script counts, and script entries ordered after Regex. Readers reject older HTTP shapes and require refresh; persisted Registry publication sources, signed Index/ReleaseDocument, and independent client protocols retain their own historical readers. |
| Other Registry/page projections | each shipped v1 | Retain package list/history/relations/README/assets/directory/publisher and consumer projections. Consumer package/exact-release counts gained an optional `script` count read as 0 when absent, like `openingPresets`: producers before it rejected script releases |
| Browser ReleaseDocument presentation | no Envelope; owning Zod schemas validate preset summaries/detail branch | Same-build page-memory UI, no HTTP/Worker/RSC/store; no writer or reader has serialized it since the shipped baseline `e69328810bc0`, so the former test-only v1 codecs are removed. Old page keeps its own modules. Script entries are listed after Regex and detailed as inert source text. Underlying RD v1/v2 lifecycle remains independent; explicit collection disambiguates overlapping IDs |
| Workshop package favorites | independent browser Envelope v1 (`daoyuan_workshop_package_favorites`) | Package IDs only; Wiki shares the origin but keeps its own key. Malformed or future bytes are preserved, and favoriting stays disabled until they are readable. Writes re-read storage first so other tabs' changes survive; `storage` events refresh open tabs. `registry/domain/favorite-packages` codec, `registry/ui/client/favorites` store |
