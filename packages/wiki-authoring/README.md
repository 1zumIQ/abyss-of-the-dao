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
| WikiSummaryAgent settings | Unversioned operator-edited SQLite rows | The Workshop Durable Object holds the provider and model selection. `agent-runtime/settings` reads existing access modes and accepts `ai-gateway-anthropic` with a vendor model ID. Select a supported provider and model before rolling back to a Worker that predates the new access mode. |
| Wiki publication Workflow input | initial v1, unreleased | The task of one run: `publish` with the origin that requested it, `retain`, or `takedown` with the package and entry. Queued instances keep it across a deployment; no Production instance has been created, so the origin and the takedown task were added in place. An input this version cannot read fails its run without a step. `wiki-authoring/publication` |
| Wiki generation Workflow input | initial v1, unreleased | One lane of a run: the run, lane, package, release, actor and entry groups, and whether the run rewrites. Queued instances keep it across a deployment; no Production instance has been created, so `rewrite` was added in place, and an input without it reads as no rewrite. An input this version cannot read fails its run without a step. `wiki-authoring/agent/generation` |
