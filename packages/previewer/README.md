# @daoyuan/previewer

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

local configuration preview: snapshot, proposal and closure models, view model, Worker runtime and protocols, graph/inspector/diff UI and the Rust/WASM resolver with its committed artifacts; the Workshop preview session, panel, Tavern client and Worker entry seam, with the preview context test fixture

## Explicit entry examples

`/domain/*`, `/view-model/*`, `/worker/*`, `/ui/*`, `/resolver-profile` (pure metadata), `/resolver-wasm`, `/resolver-wasm-url`, `/workshop/client/*`, `/workshop/panel/*`, `/workshop/session/*`, `/workshop/worker/*`, `/testing/workshop-preview-context`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Local file card input | third-party bounded JSON, no writer/Envelope | Zod projection, exact marker/Index/RD closure; stays browser-local |
| Local Preview Worker | current-only v4 | Dedicated Worker, decoder, and in-memory projection share one build/session; exact hashed asset references, cross-build navigation reload, and disposal close the lifecycle. Reject v1–v3/future messages; recreate the session. v4 carries a failure's `exception` as bounded name/message/stack text with up to five causes instead of a cloned Error, whose class name every browser and whose cause WebKit drops. The overlay's `tavern-apply-evidence` diagnostic detail is a same-closure addition to this current-only projection. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Local Preview selected-detail channel | current-only v3 | Selected node labels and notices carry locale-neutral facts. Uses the same dedicated Worker, private session listener, and build/session closure as the main Preview channel, with no independent consumer or persisted replay. v3 adds the Worker record's optional `failureId` and the bounded exception text. Reject v1/v2/future messages; recreate the session. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Apply/resolver Worker | Apply current-only request v1, reply v3; resolver v2 | Apply replies share the main Preview channel's build/session closure; old pages retain their complete old reader/Worker closure. Reply v3 carries the optional exception as bounded text outside the Tavern apply plan and the Worker record's optional `failureId`, plus optional plan-invalid `subject`, bounded `evidence` (inventory evidence names entry-kind differences) and `evidenceOmission` (kind, issue count and schema paths of evidence that failed its schema, never its values) fields, because structured clone drops an Error's own fields; reject v1/v2/future replies and recreate the session. No exception enters Tavern wire, storage or exports. The nested resolver Worker is created by the preview Worker from the same build; v2 carries the solver failure's exception as bounded text and rejects v1. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| LocalSnapshotProvider target | proposed v1, not implemented | Records target boundary only; not proof of runtime assembly |
