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
| Local Preview Worker | same-build, no Envelope | The page loads its dedicated Worker through Vite `?worker` from its own build, so the Worker, its Zod decoder (which strips unknown members as the React DTO allowlist) and the in-memory projection share one build/session; exact hashed asset references, cross-build navigation reload and disposal close the lifecycle, and messages carry no `schemaVersion`. A message that fails the schema ends the session. Failure `exception`s travel as bounded name/message/stack text with up to five causes, never as cloned Errors. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Local Preview selected-detail channel | same-build, no Envelope | Selected node labels and notices carry locale-neutral facts. Uses the same dedicated Worker, private session listener and build/session closure as the main Preview channel, with no independent consumer or persisted replay. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Apply/resolver Worker | same-build, no Envelope | Apply requests and replies share the main Preview channel's dedicated Worker and build/session closure. Error replies carry the optional exception as bounded text outside the Tavern apply plan, the Worker record's optional `failureId`, and for plan-invalid replies optional `subject`, bounded `evidence` and `evidenceOmission` (kind, issue count and schema paths of evidence that failed its schema, never its values). No exception enters Tavern wire, storage or exports. The preview Worker creates the nested resolver Worker through `?worker` from the same build. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| LocalSnapshotProvider target | proposed v1, not implemented | Records target boundary only; not proof of runtime assembly |
