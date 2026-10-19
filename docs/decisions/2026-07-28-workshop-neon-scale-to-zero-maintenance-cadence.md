# ADR: Adapt Workshop maintenance to Neon scale to zero

> Cron-era Asset five-hour intent and 24-hour GC timings are superseded by [immediate cleanup](../compose/spec/workshop-immediate-cleanup-rebaseline.md). Current Asset lifecycle has an absolute three-minute deadline with immediate Queue progress. This document retains historical scheduling rationale.
>
> Status: Accepted. The eight-hour Cron decision is superseded by [monitoring layers](./2026-07-28-workshop-monitoring-layering.md); remaining applicable safety/capacity rules retain their owning specifications.
>
> Date: 2026-07-28. Scope: Production/Preview Registry, assets, and publication maintenance.
>
> Supersedes the 15-minute Registry cadence in [local preview and Registry index](./2026-07-20-workshop-local-preview-and-registry-index.md).
>
> Specifications: [content platform](../architecture/workshop-content-platform.md) and [status monitoring](../operations/status-monitoring.md).

## Context

Historically, Production Vercel Cron ran asset maintenance every five minutes (288/day; 16 expired uploads plus 16 GC objects per environment), publication cleanup every 15 minutes (96/day; four batches), and Registry maintenance every 15 minutes (96/day; four metadata requests followed by descriptor checks). Production also relayed each request to stable Preview, giving 480 dispatches and up to 960 environment executions/day, including empty-queue database queries.

[Neon scale to zero](https://neon.com/docs/introduction/scale-to-zero) and [compute management](https://neon.com/docs/manage/endpoints/) document the Free compute five-minute idle threshold and connection wakeups. Five-minute assets Cron prevented both computes from sleeping. [Vercel Cron](https://vercel.com/docs/cron-jobs) and [management](https://vercel.com/docs/cron-jobs/manage-cron-jobs) use UTC/Production, may duplicate delivery, and do not retry failures; existing lease/CAS/fence/idempotency handles reentry.

### Non-Cron wake sources

Historical enabled monitors were Registry `4729858` at 180 seconds (durable state), authoring `4729859` at 1800 (`SELECT 1`), and downloads `4729860` at 1800 (durable state/connectivity). Registry alone prevented Production sleep. User-driven wakeups remain expected.

The account UI offered 3/5/10/15/30-minute choices. [Better Stack documentation](https://betterstack.com/docs/uptime/check-frequency/) specifies minimums, and its [API documentation](https://betterstack.com/docs/uptime/api/create-a-new-monitor/) does not define a universal maximum. Treat 30 minutes as the observed account constraint, not a permanent API limit.

## Decision drivers

Create idle windows beyond five minutes, count unavoidable 30-minute readiness in Production's budget, retain descriptor renewal opportunities after failed invocations, bound cleanup/backlog, and preserve slug reuse with never-reused `packageRecordId`. Make metadata propagation delay explicit without introducing a new queue/scheduler solely for early low traffic.

## Confirmed business and capacity boundaries

### Asset maintenance

Historical quarantine eligibility was five hours. The former six-hour completion target combined TTL, frequent Cron, retries, and queue allowance; it was not an absolute safety deletion deadline. Canonical private WebP needed 24 continuous unreferenced hours for GC. Each pass bounded both upload and GC work at 16; without backlog/failure, raw deletion was approximately five hours plus interval. These Asset timings are now superseded.

### Publication cleanup

Only objects of never-published packages that were hard-deleted qualify, after associated Workflow termination. Delayed cleanup cannot block released slug reuse or delete a new package's objects. One pass claims at most four batches; Cron does not retry failed invocations.

### Registry maintenance

Descriptors last seven days and renew in the remaining 24-hour window. At most four metadata requests propagate withdrawal/restoration, yank/restoration, and publisher profile changes. Twelve-hour cadence leaves one meaningful worst-phase attempt; 24 hours can first run near expiry. Eight hours leaves approximately 16-hour and eight-hour remaining attempts and was the reliability lower bound without changing the renewal window.

## Decision

### 1. Align Production readiness at 30 minutes

Neon-reading Registry/authoring/download monitors use 1800 seconds near the same minute. At decision time, authoring/downloads already matched; Registry remained 180 and required an external update. Theoretical sleep, ignoring traffic/duration/retries, is `(30 - 5) / 30 = 83.3%`. Cron can reduce extra wakes and Preview/query/function cost, not exceed this Production limit.

### 2. Align three Vercel Crons every eight hours

Historical decision: `10 */8 * * *`, at `00:10`, `08:10`, and `16:10` UTC, aligned where possible with monitor clusters. Drift affects cost only; prior schedules already overlapped, so this creates no new concurrency class. Dispatch drops 480→9/day (98.1%), and environment executions 960→18.

At that cadence, no-backlog/failure quarantine processing was about 13 hours, with 14-hour jitter allowance; zero-reference GC about eight hours beyond grace; cleanup/metadata additional delay about eight hours. Each environment could process 48 uploads, 48 GC objects, 12 batches, and 12 metadata requests/day. Preview had three fixed maintenance windows, while Production retained the 30-minute readiness limit. Sustained intake beyond capacity requires a shorter interval or larger existing bounded batch rather than silent backlog. The later monitoring ADR replaces this with two hours.

### 3. Preserve safety timings

Scheduling alone did not change five-hour eligibility, at-most-six-hour V2 retention horizon, 24-hour continuous-zero-reference grace, seven-day validity/24-hour renewal, persisted schema, Blob paths, leases, CAS/fences, or Preview relay. Apply the explicitly superseding Asset lifecycle rather than these historical timings today.

## Implementation

The original implementation aligned three `apps/workshop/vercel.json` Crons, content/platform/format/preview/monitoring docs, and retention comments with eight-hour/14-hour/30-minute semantics. State-machine values remained unchanged. Authoring/downloads read back 1800 seconds; Registry's remote 180→1800 update remained pending. Later owners determine current configuration.

## Consequences

### Positive

Cron no longer keeps both computes continuously awake at low traffic; fixed Production readiness is explicitly budgeted. Empty queries/functions decrease and eight-hour Registry maintenance retains two meaningful renewal attempts.

### Costs and risks

Cleanup, recovery, moderation/profile propagation are delayed. Larger average batches and limited capacity slow backlog recovery. Failed invocations wait for the next window. Production cannot claim eight-hour continuous sleep; that window describes maintenance delay, Preview wakes, and query volume.
