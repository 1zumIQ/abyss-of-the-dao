# @daoyuan/previewer

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Local file card input | third-party bounded JSON, no writer/Envelope | Zod projection, exact marker/Index/RD closure; stays browser-local |
| Local Preview Worker | same-build, no Envelope | The page loads its dedicated Worker through a Vite-bundled module URL from its own build, so the Worker, its Zod decoder (which strips unknown members as the React DTO allowlist) and the in-memory projection share one build/session; exact hashed asset references, cross-build navigation reload and disposal close the lifecycle, and messages carry no `schemaVersion`. A message that fails the schema ends the session. Failure `exception`s travel as bounded name/message/stack text with up to five causes, never as cloned Errors. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Local Preview selected-detail channel | same-build, no Envelope | Selected node labels and notices carry locale-neutral facts. A `replacement-body` request by target reads the merged Worldbook or Character body for the current session revision. No body is sent in the graph. Uses the same dedicated Worker, private session listener and build/session closure as the main Preview channel, with no independent consumer or persisted replay. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
| Apply/resolver Worker | same-build, no Envelope | Apply requests and replies share the main Preview channel's dedicated Worker and build/session closure. Plans are the domain's Tavern apply plan V3 (single core, package `patches` and in-place `replacements`; Previewer never emits a component selection). Error replies carry the optional exception as bounded text outside the Tavern apply plan, the Worker record's optional `failureId`, and for plan-invalid replies optional `subject`, bounded `evidence` and `evidenceOmission` (kind, issue count and schema paths of evidence that failed its schema, never its values). No exception enters Tavern wire, storage or exports. The preview Worker creates the nested resolver Worker through a module URL emitted by the same build. [Lifecycle proof](../../docs/architecture/workshop-local-configuration-preview.md#preview-message-lifecycle) |
