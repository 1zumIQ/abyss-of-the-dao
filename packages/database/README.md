# @daoyuan/database

[Project structure](../../docs/architecture/project-structure.md#42-workshop) records this package's ownership within the Workshop composition.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Publication object ledger and cleanup items | relational rows, no Envelope | An image row names its own V1 or V2 pathname; `20261113105704_contract_shared_release_image_keys` relaxes the pathname check and keeps destination uniqueness for release-scoped keys only, so publications of one package may reference one package-shared image. Shipped rows are unchanged |
| Script Review report cleanup message | initial single-version v1 | The `script_review_report_cleanup` cleanup outbox payload and Queue message: `{ outboxId, packageRecordId }` for one deleted unpublished package, decoded by `scriptReviewReportCleanupMessageCodec` beside the other cleanup lanes' codecs, with frozen v1 bytes pinned in its test. A redelivered or resent message carries the same bytes; a future version needs a reader for queued v1 messages until their 14-day retention and every pending outbox row have passed. |
| Script Review report cleanup ledger | no Envelope: guarded database rows | `workshop_script_review_report_cleanups` holds one row per report object an unpublished package's deletion handed off, with typed columns copied from the report descriptors of the attempt rows that deletion locks. Its guard admits only `pending` rows, allows only `pending` to `deleted` or `blocked` and keeps identities and settled rows unchanged; rows are never deleted. Columns change only through forward migrations. |
| Wiki generation run record | no Envelope: guarded database rows | `workshop_wiki_generation_runs` and `workshop_wiki_generation_run_entries`, added by `20261115145606_expand_wiki_review_and_generation_runs`, record each run that starts a lane and each entry it considered; the same migration adds the review marker and the hide reason to `workshop_wiki_entry_revisions`. Own-row guards keep runs and outcomes as retained history (no delete; a run's identity fixed, its counters only growing and its finish once; an outcome settled once) and let a revision change only by gaining its review marker once. Wiki authoring owns the repositories. |
| Review presence | no Envelope: guarded database rows | `workshop_review_presence`, added by `20261115155446_expand_review_presence`, holds one row per reviewer per submission with the time of the reviewer's last heartbeat. Its guard stamps database time on every insert and update and keeps a row's submission and reviewer fixed; rows are advisory, deleted when they expire or the reviewer leaves, and cascade with their submission or reviewer. Review owns the repository. |
