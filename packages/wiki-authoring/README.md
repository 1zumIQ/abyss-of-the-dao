# @daoyuan/wiki-authoring

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

Wiki publication for the Workshop: the PostgreSQL read of current selections with derived source eligibility, the projection of Datasets, manifests and the catalog with its selection fingerprint, the ordered KV publication, key retention, entry takedown, the publication Workflow input, the one function that runs a task of it and the record of a finished run; the WikiSummaryAgent's generation lanes, source tools, summary gate, settings policy and SDK contract, and the Agent itself; Workshop binds the namespace, the Workflows and the Agent's bindings and model access

## Explicit entry examples

`/publication`, `/server/publication-source`, `/agent/*`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Published Wiki SDK and lane document tools | Contract 3, manifest envelope v1 | Contract 3 reads release and SDK documents by path with a UTF-8 byte continuation. Previously published contract 2 revisions and lanes prepared by the previous Worker retain their original tools. Select a contract 2 revision before rolling back to a Worker that only supports 2. |
| WikiSummaryAgent settings | Unversioned operator-edited SQLite rows | The Workshop Durable Object holds the provider and model selection. `agent-runtime/settings` reads existing access modes and accepts `ai-gateway-anthropic` and `ai-gateway-openai` (the native Responses endpoint) with a vendor model ID. For groups of up to 64 entries the policy defaults a new `agent` row to 400 steps and 60 minutes per turn and caps them at 800 and 120; a row created earlier keeps its stored budget (Production's 200 steps and 25 minutes) until an operator raises it. Before rolling back to a Worker that predates these changes, select a supported provider and model and lower the budget to that Worker's caps of 400 steps and 30 minutes, or its reads report the settings invalid. |
| WikiSummaryAgent usage and lane result | no Envelope: lane-scoped Agent KV record and Workflow step output | The attempt Agent adds each model request to `wiki-summary:usage` (`agent-runtime/usage`), and the lane's `read usage` step returns it in the lane result the Workflow logs as `wiki.generation_lane`. A lane running across a deployment can hold the earlier record of input, output and steps alone, in the KV record or a replayed step: `readAgentModelUsage` reads it with zero cache, reasoning and peak counters and no upstream models. Both go with the Agent's release at the lane's end. `wiki-authoring/agent/generation` |
| Wiki publication Workflow input | initial v1, unreleased | The task of one run: `publish` with the origin that requested it, `retain`, or `takedown` with the package and entry. Queued instances keep it across a deployment; no Production instance has been created, so the origin and the takedown task were added in place. An input this version cannot read fails its run without a step. `wiki-authoring/publication` |
| Wiki generation Workflow input | v2 with v1 reader and lossless writer | Queued lanes keep their input and checkpoints across a deployment. V1 retains its auto-selection, historical `rewrite` behavior, revision-ID settlement checkpoints and its shipped bound of 12 entries per group, written as a literal apart from the current group size. V2, unreleased, names explicit review generation, which saves a proposal without selecting it, and holds groups of up to 64 entries; both changes are folded into it. The writer emits v1 whenever it round-trips, so only review lanes and lanes with a group above 12 entries are v2. Workers that only read v1 reject those inputs. `wiki-authoring/agent/generation` |
| Stored Wiki regeneration proposal | Wiki entry document v1 | The run's entry row holds the checked document using the same codec as an editorial revision. The run detail reads its summary, and approval decodes the document before creating a revision. Proposals are retained with their run. `wiki-authoring/server/entry-revisions` |
