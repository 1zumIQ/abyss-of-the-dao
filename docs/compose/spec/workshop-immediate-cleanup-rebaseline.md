# Workshop bounded uploads and immediate cleanup

Target source owner: `@daoyuan/assets` owns the complete upload, normalization, quota, private-object repository and expiry/GC lifecycle, including UI and tests. Editor coordinates Draft attachment through explicit Assets operations in one Database transaction. Publication owns release cleanup; Workshop Administration owns administrative recovery. App routes and configured Queue/Cron/provider bindings invoke package operations. These [target boundaries](../../architecture/capability-package-boundaries.md) do not alter the shipped state machine or claim completed extraction.

## Upload lifecycle

A single source upload is at most 10 MiB and has absolute `uploadDeadlineAt = createdAt + 3 minutes`. Expiry/cancellation/failure requires starting again. The same-origin normalize Route Handler receives an exact bounded binary body; source bytes exist only in invocation memory. Browser presigned PUT, Raw/quarantine objects, grants and callbacks are retired.

Begin verifies rights, locks usage, atomically creates reserved intent, reserves declared bytes plus 8 MiB normalization headroom and writes deadline-triggered expiry Outbox. Responses expose intent/deadline/public limits, never provider URLs/tokens/paths. Normalize validates identity, deadline, MIME, exact declared Content-Length and limits before reading. Reject multipart, unknown/chunked/mismatched lengths. Reader is bounded by source size, declared size and remaining deadline; no normalization claim/provider work occurs until the complete body arrives.

Claim atomically releases declared reservation, retaining headroom. Use the single normalizer, canonical plan, bounded Blob PUT and deadline-fenced finalize. Only observed provider success before deadline becomes ready; attach immediately. Client uses the same deadline, same-origin credentials and progress with best-effort cancellation preserving the original failure.

## Quota and objects

Intent states are `reserved -> processing -> ready -> attached`, with failed/expired terminal outcomes. Object states are `planned -> active | pending_delete -> deleted`. Plan exchanges headroom atomically for exact canonical bytes. Before plan, terminal intent releases remaining headroom; after plan the object owns quota until verified physical deletion. No duplicate release/transfer on replay.

Processing lease ID is an invocation ownership fence without independent TTL/renewal; deadline limits processing and ready. Before deadline cleanup cannot steal a valid current owner; after it, finalize fails and Queue may take over. Attach creates a reference and removes ready ownership. Cancel/expiry after plan queues immediate GC. Last Draft/Submission reference removal atomically freezes unreferencedAt, sets pending_delete and writes due-now GC Outbox; there is no 24-hour grace.

GC locks and checks current state, ready owner, references, environment and settlement. Only `DELETE + HEAD(null)` permits deleted/quotaReleasedAt and exact-byte release. Provider failures retain existing backoff and retry. Old deliveries, reattach races and duplicates use row locks/CAS/reference checks. An uncancellable provider PUT can finish late; this accepted residual risk does not create a permanent unknown state, heartbeat or bucket-generation framework.

## Queue behavior

For expiry/GC `not_due` or `lease_held`, self-send the exact current envelope to its due time and acknowledge only after send succeeds. Real provider/service/settlement/send failures retry the current message within existing retry/DLQ budgets.

Publication ordinary continuation immediately self-sends; waiting Workflow self-sends after 60 seconds; not-due/held uses database time. Retryable failures retry the current message. A send-before-ack interruption may duplicate delivery; batch identity, CAS, lease/fence and terminal readback remain idempotent. No continuation Outbox or second retry ledger is introduced.

Cleanup Outbox and two-hour Cron reconciliation remain as [cleanup queues](./workshop-cleanup-queues.md). Registry uses its separate [metadata Queue](./workshop-registry-metadata-queue.md), not the retired direct maintenance control plane.

## Post-launch evolution and verification

Prelaunch rebaseline machinery is not ordinary evolution. Workshop is released: preserve shipped SQL/metadata/bytes, append migrations and keep reachable readers under [schema evolution](../../architecture/schema-evolution.md). Exact-target destructive recovery requires separate authorization, evidence and the existing operator; do not revive asset-in-place staging or silently replace buckets/URLs/artifact authority.

Verify bounded/incorrect/disconnected uploads, absolute deadline, reservation transfer, immediate zero-reference GC, cancellation/replay, attach/delete races, durable deletion, continuation versus actual retry and Cron-only reconciliation. Existing normalization limits (8 MiB, 40 MP, 4096 edge, lossless static WebP/LQIP) and 128 MiB account quota retain their owning contracts.
