# @daoyuan/publishing

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Agent search | V1 path Envelope v1; independent V2 paging path v2 | Keep V1 HTTP/decoder; V2 cannot reinterpret truncated V1 as complete pages. `packages/publishing/src/agent-knowledge/contracts.ts` |
| Agent continuation | URL-safe Base64 Envelope v1 | Bind query/scope/version/limit/offset/resource/provider; corruption/query mismatch rejects, changed resource/provider yields `STALE_RESOURCE`; no permission or persistence. `packages/publishing/src/agent-knowledge/contracts.ts` |
