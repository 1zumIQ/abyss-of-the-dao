# @daoyuan/monitoring

Current ownership of this package; [project structure](../../docs/architecture/project-structure.md#6-shared-packages) holds the repository rules and indexes every package README.

## Owned capability

neutral server health/readiness responses and Bearer semantics; browser-safe Sentry destination policy, reported-failure limits (causes, serialization depth, text length), the canonical copied failure report, request-lifetime facts and the readiness secret format; shared operation tracing and failure-phase diagnostics, with platform providers inside the package; invocation identity (isolate ID, in-flight invocations, start records for runtime terminations); health/readiness factories receive a required App-owned environment reader

## Explicit entry examples

`/server`, `/production-readiness-secret`, `/sentry`, `/failure-limits`, `/failure-report`, `/tracing`, `/failure-phase`, `/invocation`

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| User error-report preference | independent browser Envelope v1 | Missing/invalid/future/storage failure means off; consent cannot be inferred across partitions |
