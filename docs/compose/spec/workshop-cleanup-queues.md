# Workshop cleanup Queues

Target source ownership follows the [capability-package specification](../../architecture/capability-package-boundaries.md). Assets owns complete upload expiry/private-object GC operations, repositories and tests; Publication owns its complete cleanup lifecycle and repositories; Script Review owns its report cleanup ledger, operation and repositories. Workshop Administration owns administrator recovery UI/access/audit orchestration and invokes the owning capability operations. Database supplies the one schema and shared transaction mechanisms, preserving authority/outbox/audit atomicity. App Queue/Cron endpoints bind configured sources and invoke these package operations; no business scanner, recovery orchestrator or repository remains App-local. This target does not claim completed source moves.

## Topology and ownership

Asset expiry, Asset GC, Publication cleanup and Script Review report cleanup (added on 2026-10-29 by [#350](https://github.com/1zumIQ/abyss-of-the-dao/issues/350)) have independent environment-specific main Queues and DLQs, narrow codecs/handlers, consumer capacity, retries, leases and business state. Production names are `daoyuan-workshop-asset-expiry`, `daoyuan-workshop-asset-gc`, `daoyuan-workshop-publication-cleanup`, `daoyuan-workshop-script-review-report-cleanup` with `-dlq`; Preview inserts `preview` after `workshop`. Database stores logical topics only. Registry metadata has its [separate Queue](./workshop-registry-metadata-queue.md).

One Workshop Worker owns HTTP/Cron/Workflow and Queue entrypoint. Validate `batch.queue` against exact current-environment sources before invoking the narrow expiry/GC/publication handler. Decode unknown payloads with each owning Zod codec; unknown Queue/version/identity fails closed. Main message Envelope v1 contains `outboxId` plus `uploadIntentId`, `privateObjectId`, `cleanupBatchId` or the deleted package's `packageRecordId` respectively. These versions are shipped: future changes preserve reachable queued bytes under [schema evolution](../../architecture/schema-evolution.md).

Development writes the configured Preview transaction and publishes only that request's exact Outbox ID through HTTP Push. It does not scan shared Outbox, consume Preview messages, run scheduled cleanup or Registry maintenance. Only deployed Preview/Production owns its scanner and consumers. Development top-level Wrangler omits Queues/Cron and uses its distinct build-time producer; deployed outputs reject that provider in graph checks. Local consumer tests use isolated database/R2/Queue resources, never shared Preview storage.

## Transactional handoff

The shared `workshop_cleanup_outbox` owns only pending commit-to-send handoff. Fields are UUIDv7 `outboxId`, logical topic, UUIDv7 `aggregateId`, current encoded payload, `availableAt`, `createdAt`. Primary key, unique `(topic, aggregate_id)` and `(topic, created_at, outbox_id)` index suffice. No dispatch status/lease/token/attempt/failure/generation, provider paths/URLs or business state belongs here.

Authority mutation and Outbox creation commit in the same transaction without Queue/R2/Workflow/HTTP calls. Return exact created ID; after commit, existing request defer publishes only it. Decode payload and verify matching Outbox/aggregate IDs, choose a static environment binding and calculate delay. Queue acceptance completes handoff: delete exact row. Send failure logs safely and retains row; it never reverses committed business success. Send-success/delete-failure and concurrent Cron/request sends may duplicate; domain leases and current authority handle at-least-once delivery. Consumers never require the Outbox row to exist or treat correlation ID as authorization. Pending rows never expire by age.

Domain producers create initial handoff; admin creates explicit recovery. Normal continuation/retry does not create Outbox. Current due/lease/provider/settlement behavior is [bounded cleanup](./workshop-immediate-cleanup-rebaseline.md): ordinary not-due/held/Workflow continuation self-sends then acknowledges; real failure retries the same message. Database remains authority for eligibility, attempts, next-at, lease and terminal state. Queue delivery attempts are a separate dimension, not domain attempts.

## Capacity and failures

| Lane | Batch | Timeout | Consumer concurrency | In-invocation concurrency | Max retries |
| --- | ---: | ---: | ---: | --- | ---: |
| Expiry | 20 | 5 seconds | 2 | 4 messages | 32 |
| GC | 20 | 5 seconds | 4 | 4 messages | 32 |
| Publication | 2 | 5 seconds | 2 | 2 batches, 2 items each | 100 |
| Script Review reports | 4 | 5 seconds | 2 | 2 packages, 4 objects each | 32 |

Asset provider timeout is 45 seconds and lease five minutes. Publication advances at most four items per delivery and checks at most four Workflow runs with concurrency two. Script Review report cleanup deletes at most four due objects of one package per delivery with a 45-second provider timeout and no lease: each verified delete is idempotent and each settlement compares the row's state and failure count, so a duplicate delivery repeats only deletes ([report cleanup](./workshop-script-security-review.md#report-cleanup)). Retain narrow targeted operations, fresh environment/reference/object/lease/fence verification, exact DELETE+HEAD and quota settlement. No unbounded loops or general maintenance task framework.

Database due/lease/backoff determines delay; use ceiling seconds clamped to 1..86400, rereading authority after long waits. Infrastructure uncertainty and poison payloads use 60-second retry; do not acknowledge uncertain claims/settlement or touch domain/R2 for invalid payloads. Each message decides ack/retry once, independent of other batch successes. Known nonretryable terminal domain failures acknowledge after reliable settlement.

All main Queues and DLQs require 1209600-second retention (14 days). DLQs have no automatic consumer. Preflight blocks unsupported retention instead of silent degradation. Retry exhaustion/retention is transport state, not domain authority. Never create a second automatic age/attempt budget or resurrect overdue work from Cron.

## Two-hour reconciliation

`10 */2 * * *` isolates expiry, GC, Publication, Script Review report and Registry-scheduled results with all-settled collection. For each cleanup topic, read at most 101 pending rows ordered by createdAt/outboxId; process first 100 with send concurrency five, using row 101 only for hasMore. Each row sends once per run; no second page, claims, retries or full-table count. Success deletes exact row; failure retains it. Cron never deletes R2, modifies leases/fences, creates messages from overdue authority or replays DLQ.

Overdue means nonterminal, no valid executor and current domain due time older than a full two-hour window. Query each domain's real predicate and oldest row; no synthetic shared due/status table. Updated event-driven GC is immediately due after last reference; ready ownership lasts only to the upload deadline. Publication's current waiting/continuation rules belong to its domain/adapter, not a Cron poll interval.

Use existing scheduled structured failures for errors and one lane warning for old pending/overdue/hasMore, without object-level floods. Native Cloudflare metrics own DLQ/backlog/concurrency/delivery alerts. DLQ nonempty or failed/DLQ delivery alerts; capacity warning requires backlog growing 30 minutes at lane max concurrency, not delayed-message oldest age alone. No management API or auto scaling/replay occurs in Cron.

## Administrator recovery

Cleanup exceptions are separately paginated domain sections in `/workshop/admin` (four since 2026-10-29), showing human names, related package/publisher, status/due/last attempt and safe failure. A deleted package's Script Review reports have no package or publisher left to name. Include only overdue unfinished work with no valid lease. A pending Outbox means scheduling and disables recovery; do not claim knowledge of current Queue/DLQ state. Transport IDs are technical detail, never ordinary titles/input fields.

Use dedicated POST routes:

- `/workshop/api/admin/uploads/{uploadIntentId}/reprocess`
- `/workshop/api/admin/private-objects/{privateObjectId}/reprocess`
- `/workshop/api/admin/publication-cleanups/{cleanupBatchId}/reprocess`
- `/workshop/api/admin/script-review-report-cleanups/{packageRecordId}/reprocess`

Each route decodes its parameters and calls the owning package operation; common Envelope v1 body contains UUIDv7 `clientRequestId`, reused for network retries. Apply browser mutation guard, verified primary session, current mutation actor and `manage_cleanup`. Active admin may act; moderator/publisher/banned/embed session may not.

Within transaction, verify immutable audit replay matches actor/event/resource/command, lock authority, recheck replay and pending Outbox. Completed yields `completed`; pending yields `already_scheduled`; otherwise create recovery Outbox plus audit atomically and return `reprocessing_scheduled`. Only the latter returns 201 and defers exact handoff; no-ops return 200 without new audit. Stable audit eventId is clientRequestId, closing response-loss after sent-row deletion. Use existing security audit event types `workshop.upload_expiry_reprocess_requested`, `workshop.private_object_gc_reprocess_requested`, `workshop.publication_cleanup_reprocess_requested`, `workshop.script_review_report_cleanup_reprocess_requested`, with domain ID/outbox ID in current details. Preserve nullable subject when ownership cannot be proven. Recovery never edits domain attempts/failure/due/lease/completion or directly calls R2.

No recovery CLI, Queue-console UI, generic idempotency/recovery table, auto scanner or operator-selected retries/delay is supported. Remote creation/purge/replay/deploy/reset is separately authorized recovery/release work. Shipped migration/message readers remain immutable and reachability-governed.
