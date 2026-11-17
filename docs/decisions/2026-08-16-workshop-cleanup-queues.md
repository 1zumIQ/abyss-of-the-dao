# ADR: Three Workshop cleanup queues with a transactional outbox

> Status: Implemented. Date: 2026-08-16.
>
> Workshop launched on 2026-08-30. The pre-launch reset described here is historical; subsequent database and durable message evolution follows [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Historical upload expiry, Raw, and 24-hour GC policies are superseded by [immediate cleanup](../compose/spec/workshop-immediate-cleanup-rebaseline.md). The three cleanup lanes and Cron reconciliation remain effective. The former decision to run Registry directly from Cron is superseded by the separate [Registry metadata lane](./2026-08-27-workshop-registry-metadata-queue.md).
>
> Owning specification: [cleanup queues](../compose/spec/workshop-cleanup-queues.md). Related decision: [database canonicalization](./2026-08-13-workshop-database-consolidation-rebaseline.md).
>
> Amended on 2026-10-29 ([#350](https://github.com/1zumIQ/abyss-of-the-dao/issues/350)): a fourth lane, `script_review_report_cleanup`, deletes the Script Review report objects an unpublished package's deletion hands off. It follows this record's outbox, Queue, DLQ, Cron and administrator recovery rules; its domain row is Script Review's report cleanup ledger, and its [specification](../compose/spec/workshop-script-security-review.md#report-cleanup) owns the details.
>
> Amended on 2026-11-13 (after the 2026-11-11 durable execution simplification): domain rows no longer keep cleanup attempts, leases or next-retry times. Queue delivery owns retries and delays, domain rows keep business state and due times, and Workflows own execution. The sentences below reflect that ownership.
>
> This record authorizes no Queue/DLQ creation, purge/replay, database/R2 reset, remote migration, deployment, release, or object deletion.

## Context

The previous two-hour `10 */2 * * *` maintenance Cron processed small expiry, private-image GC, and Publication cleanup batches, as well as Registry work. Normal due work could wait two hours; increasing batch sizes would create periodic Neon/R2 bursts and mix distinct backlogs.

Cloudflare push queues invoke no consumer while empty. Independent queues provide separate concurrency, retries, pause, and DLQ boundaries. One Worker can consume all lanes while verifying their physical `MessageBatch.queue` identity.

## Decision drivers

- GC backlog must not delay expiry or Publication cleanup.
- Each lane needs independent observation, limits, pause, alert, and controlled DLQ handling.
- Domain rows own business state (eligibility, recorded failures, completion) and due times; Queue delivery owns retries and delays, and Workflows own execution. Queues carry wake-ups, not deletion authority.
- Queue `max_retries` is the sole automatic wake-up budget. PostgreSQL transactions contain no Queue/R2/Workflow/HTTP I/O.
- Close commit-to-send gaps with a small reliable handoff, without building a generic task platform.
- Business commit succeeds independently of queue backlog. Cron resends existing pending rows and alerts on overdue work; it never invents messages from domain scans.
- One reconciliation branch failing must not cancel the others.

## Decision

### 1. Three main queues and three independent DLQs

| Domain | Production queue | Production DLQ |
| --- | --- | --- |
| Asset expiry | `daoyuan-workshop-asset-expiry` | `daoyuan-workshop-asset-expiry-dlq` |
| Asset GC | `daoyuan-workshop-asset-gc` | `daoyuan-workshop-asset-gc-dlq` |
| Publication cleanup | `daoyuan-workshop-publication-cleanup` | `daoyuan-workshop-publication-cleanup-dlq` |

Preview inserts `preview` after `workshop`, for example `daoyuan-workshop-preview-asset-expiry`. Each queue has one consumer; they may share a Worker. DLQs remain separate. Registry metadata has its own later ADR and does not alter these cleanup lanes.

### 2. Three narrow message contracts

Physical queue identity selects the handler. Each handler decodes an `unknown` value through its own current Zod envelope with literal `schemaVersion: 1`:

- expiry: `outboxId + uploadIntentId`;
- GC: `outboxId + privateObjectId`;
- Publication: `outboxId + cleanupBatchId`.

Unknown versions fail closed. The original pre-launch cutover introduced only V1 bytes; future retirement must follow the launched-system policy. The top-level `queue()` verifies `batch.queue` and delegates directly. There is no payload `kind` switch or generic `WorkshopMaintenanceMessage`.

### 3. A pending-only cleanup outbox

`workshop_cleanup_outbox` has exactly six business fields: `outboxId`, fixed topic (`asset_expiry | asset_gc | publication_cleanup`), `aggregateId`, current payload, `availableAt`, and `createdAt`. Physical types are UUID primary/aggregate IDs, fixed enum, JSONB, and non-null timestamps; `createdAt` uses database `now()`.

A row means handoff is not confirmed. Successful `Queue.send()` deletes it; failure or uncertain send retains it. Pending rows never expire by age. There is no successful-delivery history, `dispatchedAt`, dispatch status/lease/token/attempt/failure/generation, task completion, or provider identity.

Use `UNIQUE (topic, aggregate_id)` and `INDEX (topic, created_at, outbox_id)`. No payload trigger or generated state is needed. Future `availableAt` supplies queue delay; already-due rows send immediately.

The domain transaction writes authority and outbox together, returning the exact new ID. After commit, `deferWorkshopTask()` sends that ID promptly without scanning other rows or undoing a successful business result. Decode with the topic codec and verify message/row outbox and domain IDs before sending. Mismatches fail closed, preserve the row, and alert. Send success deletes by exact ID; failure logs safely.

The request publisher and Cron use no dispatch claim and may send duplicates concurrently, or after a successful send whose delete failed. This accepted at-least-once behavior is handled by domain authority and idempotent consumers.

Consumers do not query outbox existence. `outboxId` is correlation for logs/traces/DLQ, not a foreign key or authorization. Create an outbox only for first transactional handoff or explicit administrator recovery; normal retry, Workflow poll, item wave, contention, and continuation reuse the same message.

### 4. Domain state machines remain independent

Expiry targets `uploadIntentId`; GC targets `privateObjectId`; Publication targets `cleanupBatchId`. Each rereads current authority and uses its own object fence, quota/reference checks, provider settlement, and terminal state. Ineligible or re-referenced objects safely no-op; old messages do not need queue removal.

Publication retains detached batch/items, authenticated object identity, Workflow terminal checks, and completion. Active Workflow, remaining items, or future retry keep the domain non-terminal and retry the same message. Delete the old scan-based `runExpiryBatch()`, `runGcBatch()`, and Cron `runCleanupBatch(limit, budget)` paths instead of keeping compatibility adapters.

### 5. Cron reconciles handoff and observes overdue work

The deployed two-hour Cron isolates all branches with `Promise.allSettled`. Cleanup branches resend existing outbox rows; the later Registry lane supplies its own bounded fallback.

Each topic reads `(createdAt, outboxId)` order, takes 101 rows, sends only the first 100 with concurrency five, and uses row 101 solely as `hasMore`. Process one page, try each row once, do not claim, loop, repeatedly retry, or run unbounded counts. Delete successful rows; retain/report failures.

Cron does not mutate domain cleanup state. Cron never calls R2 delete/HEAD and never creates a wake-up based on domain overdue state.

A domain issue is unfinished work whose due time is at least one full two-hour window overdue. Read the owning domain's actual due-time/quiescence fields. Fetch only the oldest issue for lane warnings; administration uses separate cursor queries. Pending older than two hours, overdue, and `hasMore` generate lane-level warnings without per-object noise.

Use existing structured failure reporting. Cloudflare native metrics own backlog, saturation, delivery, and DLQ. Alert for any nonempty DLQ or explicit failed/DLQ delivery; warn on capacity only after 30 minutes of growing backlog with lane concurrency saturated. A valid delayed message's age alone is not an error. No Queue management API, metrics table, automatic replay/resurrection, or autoscaling is added.

### 6. Historical final-state cutover

The original pre-launch change switched schema, producers, exact-ID publisher, consumers, deployed-only reconciler, bindings, types, tests, and operations together. Old direct-Cron cleanup, dual writing, old message readers, scheduling backfill, shadow paths, and canary queues were removed. The final schema was later absorbed into the single pre-launch pair; shipped lineage is now immutable.

### 7. Development produces; deployed Preview owns consumption

Development shares Preview Neon/R2, but its remote producer bindings point to the Preview physical queues with `remote: true`. It sends only the current request's outbox ID. Development configuration omits queue consumers and Cron; it never scans pending outbox or performs background cleanup/Registry maintenance.

Deployed Preview exclusively consumes and reconciles Preview; Production does the same with its own resources. Scheduled runtime fails closed in Development. Consumer tests use isolated DB/R2/Queue or direct constructed batches, never Preview authority plus a local consumer. Duplicate publishers do not require a new data-plane or exactly-once protocol.

### 8. One message owns a bounded wake-up lifecycle

| Mechanism | Responsibility |
| --- | --- |
| Domain row | Eligibility, recorded failures, due time, terminal/completion |
| Outbox | First committed handoff and explicit admin recovery |
| Queue message | Wake-up, retries and delays within its bounded redelivery budget |
| Cron | Pending resend and overdue observation |
| Independent DLQ | Evidence after the message's automatic budget is exhausted |

A consumer makes one final `ack()` or `retry()` decision. A settled completed/terminal/ineligible result, or valid absent ID, acks. Non-terminal work retries at its domain due time or continues immediately. A retry without a due time, including uncertain settlement, uses the fixed infrastructure retry. Invalid schema/identity touches no domain/R2 and reaches the lane's DLQ after bounded retries. Reliably recorded non-retryable failure acks and is observed through domain alerts.

Targeted operations expose narrow results such as `completed`, `terminal`, `continue`, `not_due + retryAt`, and `retryable` with an optional due time; uncertain persistence throws or reports `unsettled`. Do not swallow settlement failure and return a normal provider classification.

Queue delivery attempts are the only attempt count. There is no domain age/attempt budget, `needs_attention`, recovery generation, reopen state machine, or retry-created outbox. Cron never revives exhausted messages. An administrator explicitly requests a new recovery handoff.

### 9. Transport parameters

Initial lane batch/concurrency/capacity were expiry `20/2/4`, GC `20/4/4`, and Publication `2/2/2`; Publication item concurrency remains two. `max_retries` is 32/32/100. A Publication batch can have 102 items; four per delivery require up to 26 deliveries without failure, so a low default retry budget is insufficient.

Do not configure global `retry_delay` or another exponential backoff based on message attempts. Use domain due times; immediate continuation stays immediate. A retry without a domain due time, such as database/settlement uncertainty or a poison message, uses a fixed 60-second fallback. `retryUntil(targetAt)` rounds up and bounds delay to Cloudflare's one-second–24-hour range.

All remote main queues and DLQs retain messages for 14 days (`1209600` seconds); DLQs have no automatic consumer. Provisioning/readback must prove support for this retention or fail closed and reopen the decision. Expiry of retention never authorizes automatic replacement messages.

### 10. Administrator recovery

The existing `/workshop/admin` cleanup-issues page presents business objects, related MOD/DLC/publisher, state, due time, delay, recent attempts, and safe failure summaries. Three independent cursor sections show only overdue eligible issues, not normal backoff, active execution, or completed work. A pending outbox displays scheduling state and disables another recovery. Transport IDs belong only in folded technical details.

Routes are domain-specific:

```text
/workshop/api/admin/uploads/{uploadIntentId}/reprocess
/workshop/api/admin/private-objects/{privateObjectId}/reprocess
/workshop/api/admin/publication-cleanups/{cleanupBatchId}/reprocess
```

Each V1 request contains browser-generated `clientRequestId` (UUIDv7), reused on network retry. No generic topic/aggregate/action/Queue input is accepted. Reuse browser mutation guard, primary-session administration, `withMutationActor()`, confirmation, failure presentation, and `manage_cleanup`; only active admins have this capability. Moderators, publishers, banned profiles, and embed sessions cannot perform it.

Audit replay verifies actor/event/domain resource by `clientRequestId`. Matching prior success returns `reprocessing_scheduled`; another command's ID conflicts. Otherwise lock/reread domain state and audit/outbox: completed returns `completed`, pending handoff returns `already_scheduled`, or create recovery outbox and immutable audit atomically. No-op results create no audit or idempotency rows.

Only new `reprocessing_scheduled` work sends after commit. No branch directly deletes R2 or resets domain failures or completion. Use existing security audit stream with separate event kinds and `eventId = clientRequestId`; details retain domain ID/new outbox ID, existing actor/time, and subject only when reliable. Outbox ID is not a FK or ordinary page output.

There is no recovery CLI, DLQ replay UI, Queue management API, generic task center, automatic recovery scanner, or second recovery state machine.

### 11. Handoff ends at successful send

The rejected design retained successful outbox records until domain completion and 30-day retention. The final design deletes immediately after confirmed queue acceptance and retains pending indefinitely. Consumers never join the outbox. Administrator replay uses durable security audit rather than old outbox IDs.

### 12. Publication polling and continuation

Query at most four active runs per delivery with concurrency two. If any is explicitly active, retry the same message after two hours. If the page is terminal but more run pages remain, continue immediately. When the last run page makes the batch eligible, continue immediately into the next delivery's item wave.

Unknown/failed status queries do not become terminal; use 60-second infrastructure retry. Cleanup advances at most four items with concurrency two, continuing immediately for ready items or at their authoritative future retry. Do not loop waves within an invocation, add polling state/callback/scheduler, or create another outbox. After reserving normal waves, the 100-retry budget allows about six days of active-Workflow waiting.

### 13. Verification and historical operator cutover

Verify atomic domain/outbox commit, successful-delete/failed-retain/duplicate send, queue codec/routing/no-op/delay/settlement, Cron 100/5/one-page/branch isolation/no-R2, RBAC/audit replay, environment bindings/retention, current-lineage catalog, typecheck/lint/tests, root check, and Cloudflare build. Narrow fault injection proves missed send recovery, safe duplicate after delete failure, fenced settlement interruption, branch isolation, and correct DLQ exhaustion without Cron revival.

The separately authorized historical cutover reused fixed-environment `workshop:db:rebaseline:<environment>` operators: read-only default, exact preflight, persistent fence, quiescence, complete inventory, R2 before database, catalog/second apply, compatibility checkpoint, authenticated Registry rebuild, runtime smoke, and resumable checkpoints. No cleanup-specific destructive CLI was introduced.

Provision and read back the environment's six queue resources without producers/consumers; fence and quiesce; purge exact R2 before reset; deploy the unique final Worker within the fence; verify compatibility; send a current no-op message with guaranteed nonexistent domain ID to each lane; prove routing/ack, no R2 mutation, main queues drained, DLQs empty; then release the fence. Preview precedes separately authorized Production. Failure after destructive work keeps the environment frozen for a forward fix, never old schema/reader/dual-write/Cron fallback.

## Shared and isolated surfaces

Share the finite outbox writer/publisher, static topic/binding map, correlation fields, pending observation, and configuration validation. Keep codecs/handlers, transport limits, eligibility/completion, admin queries, and domain persistence separate. Shared code removes handoff duplication, not state-machine ownership.

## Amendment to the no-generic-outbox decision

The database ADR's rejection of an outbox for Validation/Publication Workflow start remains effective: those work rows own their explicit retry semantics. This outbox is limited to its cleanup topics (three here, four since the 2026-10-29 amendment), never starts business Workflows, never copies domain state, and never becomes arbitrary events/payloads/plugin consumers.

## Superseded draft decisions

Rejected drafts included one asset queue, shared DLQ, retry-created outboxes, domain age/attempt budgets, `needs_attention`/reopen, dispatch claim/lease/token/failure, `dispatchedAt`, successful-outbox retention, automatic writer-gap message creation, recovery CLI, and `expectedOutboxId`. Do not restore these paths. The historical direct-Registry Cron decision alone was superseded by the later Registry metadata lane.

## Consequences

Independent backlogs and DLQs support isolated pause, observation, and capacity. Idle queues preserve scale-to-zero; reliable handoff keeps business commits independent of transport. Costs are six physical resources per environment, strict routing/binding checks, accepted harmless duplicate sends, and explicit administrator investigation after exhausted transport budgets.
