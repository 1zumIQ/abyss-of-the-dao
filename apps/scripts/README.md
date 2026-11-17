# Scripts

[Project structure](../../docs/architecture/project-structure.md#43-scripts) records what this App owns.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Script release manifest | v6 | Read flat v1 and Envelope v2–v5; normalize current browser-revalidate/one-day-edge policy. v6 optional consent-loaded Sentry is not invented for old manifests. Scripts manifest codec |
