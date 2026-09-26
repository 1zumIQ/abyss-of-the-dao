---
feature: workshop-workflow-liveness-and-cpu
status: delivered
updated: 2026-09-25
branch: ui
commits: 5f69db8ce28375d60a59b16cf059fe223cb497a1..9fd33720c430abee97aa73393b6a6a1c57461984
---

# Workshop Workflow Liveness and CPU

## Report

**What was built** — Publication now seals the immutable Registry snapshot and commits the current pointer in separate durable Cloudflare Workflow steps, retaining the existing CAS, signature, readback and fence checks. The Index composer reuses verified canonical bytes and budget counters instead of repeatedly parsing the same value. An expired release-owned FIFO head is observed at a 60-second interval; the existing scheduled Worker checks the exact original Workflow and makes bounded, fenced restart claims every ten minutes. Validation retries outwait its 45-second database claim and settles an overdue run through the existing report owner after bounded recovery. Content-rule findings remain ordinary completed validation results.

The 2026-09-18–24 UTC read-only production sample contained 116 Publication JavaScript RPC records totaling **4,580.864 seconds CPU** (39.49 seconds per record on average; 19 CPU-limit outcomes), and 128 Validation records totaling **537.408 seconds CPU** (4.20 seconds per record on average; zero CPU-limit outcomes). A later blocked release waited about ten hours and made 5,816 one-second observations behind the expired head. These are observed invocation totals, not a post-change per-step CPU forecast. The read-only current Production Index profile used generation 415 with 130 packages, 334 releases, seven CardManifests and 1,593,729 canonical bytes. On the same snapshot and local release mutation, median Node process CPU for Index composition was **1,319.0 ms before** and **1,129.9 ms after** the change (three samples each); retained current-Index verification and composed-byte verification measured about 0.3 seconds each. Workflow steps still execute in a Worker script under the configured 60-second CPU limit. The new seal and commit step CPU require observation when a new Production publication runs.

**Verification** — `pnpm check`: 57/57 tasks, Workshop 611 files and 5,298 tests. `pnpm build:cloudflare` and `pnpm build:vercel`: 5/5 tasks each. `pnpm --filter @daoyuan/workshop db:check`: 12 migrations. `pnpm --filter @daoyuan/workshop db:verify-current-lineage`: 12 first applications, zero second applications. `pnpm validate:module-boundaries`: 4,073 production sources. Focused Publication PGlite integration: 31/31. Read-only Production-shape benchmark, `git diff --check`, and the 39/39 affected pre-commit tasks passed. The native PostgreSQL 17 lineage check was unavailable at local delivery but passed before the Production migration. An independent read-only review of `5f69db8ce..9fd33720c` found no unresolved critical issue and judged the added complexity proportionate. No remote data, deployment, release, or push was changed at local delivery.

**Production rollout (2026-09-25)** — The forward migration moved Production from 11 to 12 journal entries on PostgreSQL 17; its final hash is `63ef4b4f1441b01521eb2364834e6cadfec50501b2bd710dcfa17c06d4bd592e`. The local PostgreSQL 17 lineage replay passed. The strict remote catalog verifier reported two additional Neon-managed `cloud_admin` default-privilege rows; all other catalog categories matched and the remote ownership safety policy passed. After the separately required Better Stack download-monitor timeout was changed from 15 to 30 seconds and read back, `ui` fast-forwarded `main-cf` to `ef5ac52fd`, the full pre-push gate passed, and the branch was pushed. Cloudflare Worker version 61 (`aee45176-a299-4719-b18b-5df9810ac04c`) serves 100% of Production traffic with the ten-minute recovery Cron. The previously stuck Validation run `01a0d315-ba80-75db-a5db-5fc7ce6cf6b7` restarted once and settled as `failed` with a persisted `rule_execution_timed_out` report; its Workflow is `complete`. The final read-only counts were zero running Validation runs and zero pending or running Registry requests. Production health, public Registry, and download-readiness checks returned 204, 200, and 204 respectively. A fresh author action is required for a new content validation; the expired run was not marked as passed.

**Journey log**

- Cloudflare Workflows are Worker scripts with a CPU budget per step; moving work out of HTTP admission alone does not remove that budget. The durable `ready` checkpoint provides a narrow step boundary without a new queue or execution framework.
- A synthetic Index profile understated the release path. Replacing it with the current public Index and OpeningDirectory gave reproducible, read-only composition evidence while keeping live Worker CPU as a deployment telemetry gate.
- The integrated recovery test must preserve the original attempt's lease and start-time identity. An expired execution can safely terminalize with the existing lease-expired failure code, then release its Registry head for the next request.
- An intervening artifact Redis commit was outside this feature. The reviewed base is `5f69db8ce`, which excludes that unrelated change.

## [S1] Problem

Production Registry publication sometimes exhausts the Workshop script's 60-second CPU limit while executing `publish registry snapshot`. The terminated Workflow can leave its exact Registry request as the running FIFO head. The next publication cannot claim that head, and its expired lease makes the queue-turn delay fall to one second. On 2026-09-24/25 this produced a ten-hour wait and 5,816 repeated publish observations before the original publication was manually retried.

Validation has a separate liveness failure. A transient database error left a claim with a 45-second lease; the Cloudflare retry callback observed a plain serialized Error and retried every second, exhausting execute and settle attempts before the lease expired. The Workflow errored while its database run remained `running`. Completed validation reports with content findings are expected rule results and must continue to block submission.

The existing Registry serialization-wait specification covers healthy single-writer contention. This feature extends that behavior to lost Workflow executors; it does not replace the Registry ledger or its FIFO authority.

## [S2] Registry CPU boundary and publication integrity

- Keep HTTP publication admission and dispatch lightweight. Cloudflare Workflow owns all publication execution. Split its Registry work at the already durable `ready` snapshot checkpoint: one step claims, composes, verifies and seals the immutable snapshot; a later step performs current-pointer CAS and fenced post-CAS finalization. An existing `ready` snapshot skips composition on replay. Both steps use the same Registry business owner; the historical WDK adapter may call a sequential wrapper around those operations.
- Persist only compact identities and outcomes at Workflow step boundaries. Index and ReleaseDocument bytes remain in the existing content-addressed R2 objects and Registry ledgers; a non-stream Workflow step result never carries the full Index. Re-entry verifies persisted identities before use.
- Keep canonical bytes, SHA-256, signatures, bounded decoding, object readback, Registry request and Publication execution fences, FIFO, CAS, and post-CAS reconciliation. Remove repeated complete parsing of the same already-verified immutable value within one execution only when the existing verified capability proves the same invariant. Do not change public wire formats or weaken a boundary check.
- Keep the configured 60-second CPU limit as the delivery target. Use a representative current-size Registry fixture and phase-level profiling to identify remaining CPU cost. A higher global Worker CPU limit is only a separately reviewable fallback if the split still exceeds the target; it is not the primary repair.

## [S3] Lost-executor recovery and bounded queue observation

- Reuse Workshop's existing scheduled handler and Cloudflare Workflow bindings. Add a focused ten-minute recovery trigger while retaining the existing two-hour cleanup/metadata trigger. The recovery branch reads at most the expired Registry release-owned FIFO head and a bounded batch of expired validation runs; it does not compose Registry content or perform business publication in the scheduled Worker.
- A publication is eligible only when the exact Registry head, active Publication attempt and their leases have expired and their persisted run IDs and fences still agree. A validation run is eligible only after its execution deadline and claim lease have expired. The recovery branch checks the addressed Workflow instance; it restarts an `errored` or `terminated` instance with its original ID and payload. An active instance is left alone. Unknown or inconsistent provider/business state is reported and remains fail closed. For bounded Validation batches, recording a non-actionable observation without consuming a restart rotates older active/unknown runs out of the next scan so later failed runs can progress.
- Make recovery claims atomic in the existing rows, with a short cooldown and a bounded restart count. A repeated scheduled invocation cannot restart the same run concurrently or forever. Append a forward migration for the claim metadata with defaults that old deployments ignore; no new table, Queue, generic scheduler or separate business state machine is introduced. When the bound is exhausted, emit an actionable structured failure and retain the existing manual Publication recovery path. After bounded recovery attempts, an overdue validation must reach a terminal infrastructure report rather than remain `running` indefinitely.
- A later Registry request never steals, skips or fails an earlier release-owned head. When an unrelated head's lease is already expired, wait on the normal 60-second observation interval, not the one-second lease-margin minimum. Recovery of the original owner, or its existing safe failure reconciliation, is what frees the head.

## [S4] Validation retry and terminal behavior

- Cloudflare validation retries must not depend on JavaScript subclass identity surviving the Workflow boundary. A busy claim waits past the persisted 45-second claim lease before retrying. An initial transient error may retry, but execute and settle cannot exhaust solely while the same claim is still live.
- After the aggregate deadline, the owning validation service writes its existing failed report with a stable infrastructure/deadline reason, preserving claim fencing and report identity. Restart or repeated dispatch must return the same settled run rather than create a second report. Existing completed reports with rule findings, including all security and data-integrity findings, remain unchanged.
- Preserve shipped validation and publication step readers. New durable step outputs use new stable step names and validated current shapes; no shipped schema version is redefined or historical reader removed.

## [S5] Verification and operational boundary

- Regression tests reproduce: CPU-interrupted Registry step followed by an expired head and a second queued release; safe recovery of the original owner then FIFO progress without hot polling; concurrent recovery ticks claim at most one restart; post-CAS recovery and stale-fence rejection; validation database failure followed by lease-aware retry and a terminal result after the deadline.
- Run focused Registry, publication, validation, Workflow-runtime and scheduled-handler tests; Workshop typecheck and lint; database migration/lineage, module-boundary and Cloudflare build checks. A representative current-size Index benchmark is evidence for CPU direction, not a deterministic CI timing assertion. Review the full diff for correctness and for unnecessary layers, duplicate state machines, compatibility aliases or repeated validation work.
- Local code and migration are delivered without applying them to Preview/Production. Deployment order is forward migration, Worker/Workflow deployment, then read-only checks of CPU outcomes, recovered runs and queue depth. Existing remote stuck records require separately authorized incident action if ordinary upgraded recovery cannot settle them.

## [S6] Out of scope

- No bypass of content validation, image integrity, Registry signatures, immutable-object verification, FIFO or pointer CAS.
- No remote database mutation, Workflow restart, deploy, release, push, rebaseline or cleanup in this local task.
- No new delivery unit, external job system, general-purpose retry framework or public API change.

## Tasks

- [x] T1: Reproduce the two liveness failures — acceptance: focused tests fail against current 1-second Registry expired-head observation and validation retry exhaustion; existing content-rule results remain passing (covers: S1, S3, S4, S5)
- [x] T2: Split Registry Workflow work at the ready checkpoint — acceptance: Cloudflare uses two durable Registry steps with compact validated outputs; replay from `ready`, stale fence, post-CAS recovery and WDK sequential behavior pass focused tests (covers: S2, S4, S5; depends: T1)
- [x] T3: Add bounded lost-executor recovery — acceptance: ten-minute scheduled branch claims only eligible expired runs, restarts each exact instance at most once per cooldown and at most the configured bound, observes non-actionable Validation candidates so the bounded scan rotates fairly, and leaves active/unknown/inconsistent runs without business mutation; append migration and compatibility checks pass (covers: S3, S5; depends: T1)
- [x] T4: Repair validation retry and settlement — acceptance: a transient database error cannot consume all retries before the 45-second claim expires; an overdue run reaches one persisted terminal report without changing rule findings (covers: S4, S5; depends: T1)
- [x] T5: Remove proven redundant Registry CPU work — acceptance: representative current-size profile shows the retained checks and their phase costs; safe internal reuse reduces measured local CPU without changing canonical identities, budget decisions or object readback (covers: S2, S5; depends: T2)
- [x] T6: Verify integrated behavior and boundaries — acceptance: specified focused tests, typecheck, lint, migration/lineage checks, module boundaries, Cloudflare build and `git diff --check` have fresh results, with every failure classified (covers: S2, S3, S4, S5, S6; depends: T2, T3, T4, T5)
- [x] T7: Independent correctness and complexity review — acceptance: a fresh reviewer confirms every criterion, security/data integrity, codebase consistency and proportionate complexity, with no unresolved critical finding (covers: S5, S6; depends: T6)
