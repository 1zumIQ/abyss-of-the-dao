# ADR: Separate Workshop monitoring layers and use a two-hour maintenance cadence

> Asset five-hour eligibility and 24-hour grace from the Cron era are superseded by [immediate cleanup](../compose/spec/workshop-immediate-cleanup-rebaseline.md). Current Asset lifecycle uses an absolute three-minute deadline and immediate Queue progress; two-hour Cron is reconciliation fallback only.
>
> The readiness logging rule in Decision §4 is superseded by [exceptions in Workers Logs](../operations/observability.md#exceptions-in-workers-logs): probe failures record the original provider exception, while tokens and signatures stay excluded. Readiness bodies remain empty.
>
> Status: Accepted. Code, deployment, L1, and status-page migration implemented; remote L3 frequency reduction awaited Better Stack MCP support.
>
> Date: 2026-07-28.
>
> Scope: Workshop Production monitoring and Production/Preview maintenance.
>
> Supersedes the eight-hour Cron decision in [scale-to-zero maintenance](./2026-07-28-workshop-neon-scale-to-zero-maintenance-cadence.md); other still-applicable safety/capacity rules remain with their owners.
>
> Operations specification: [status monitoring](../operations/status-monitoring.md).

## Context

Public Registry serving reads/verifies private `current.json` and its public immutable Index, with verified snapshot materialization; Neon is not an online dependency. `/workshop/api/readyz/registry` instead audits Neon head/snapshot/object ledger against pointer, Index, signatures, ETag, length, and SHA-256. Using it as a three-minute public availability signal falsely reports browsing down during Neon failures and prevents Neon's five-minute idle threshold from being reached.

At the historical preflight, browsing/Registry ran every 180 seconds, authoring every 1800, and downloads every 1800 while repeating the Registry audit. The account UI offered 3/5/10/15/30 minutes; 30 minutes was an account constraint, not a documented universal API maximum. See [Better Stack frequency](https://betterstack.com/docs/uptime/check-frequency/) and [monitor API](https://betterstack.com/docs/uptime/api/create-a-new-monitor/). The prior Cron was `10 */8 * * *`; its safety limits belonged to the earlier ADR.

## Decision drivers

Status reflects real user impact. Count only Neon-reading probes toward its wake budget; retain full integrity checks. Reuse serving/publication readers without cache, locks, singleflight, queues, or another scheduler. One GET obtains both metadata and bytes. End server-side before the monitor's 15-second timeout. Balance maintenance latency against Preview wakeups.

## Decision

### 1. Four monitoring layers

| Layer | Production probe | Interval | Public status |
| --- | --- | ---: | --- |
| L0 liveness | `/api/healthz`, no external dependencies | 3 minutes | No |
| L1 user availability | Public Registry serving API | 3 minutes | Workshop browsing |
| L2 feature readiness | Actual authoring/download hard dependencies | 30 minutes | Corresponding feature |
| L3 integrity | `/api/readyz/registry` control-plane audit | 30 minutes | No |

L1 is `GET /workshop/api/registry/packages?limit=1`, expects `200`, and uses no readiness Bearer. It exercises the real rewrite/function/pointer/Index/cache/versioned codec; the API verifies schemas before returning success, so the monitor need not decode provider data. It never reads Neon.

Access gates explicitly bypass only `GET`/`HEAD` on that exact pathname in Preview/Production; query strings do not classify access. Other paths/methods remain fail-closed under the access-gate ADR. This grants no user, authoring, download, or administration capability.

L2 retains empty `204/503` responses. Authoring concurrently performs `SELECT 1` and private-pointer HEAD as reachability only, without Index/L3. Downloads concurrently checks the normal materialized Registry reader, Redis, and configuration; select the first downloadable release deterministically and read its exact private artifact fact from Neon, or use minimal Neon connectivity if the catalog is empty. Validate Auth origin/session/subject HMAC/DPoP/Redis/private signer configuration without issuing download capabilities.

L3 retains URL/Bearer auth, becomes internal Registry Integrity, and leaves public browsing status.

### 2. L3 uses two fresh GETs

Read Neon durable state and authenticated private-pointer GET (`useCache: false`) in parallel; verify the descriptor, then authenticated Index GET (`useCache: false`). Each GET supplies its body, ETag, size, content type, and identity for cross-checking against durable descriptor hash/current ETag/Index ETag/length/SHA-256 and signature trust.

[Blob `get()`](https://vercel.com/docs/vercel-blob/using-blob-sdk#get-a-blob) supplies all needed metadata; `uploadedAt` is irrelevant. Removing two HEADs reduces four operations to two without weakening proof; separate HEAD/GET were never atomic. A future `ifNoneMatch`/`304` continuity check cannot replace periodic body hashing.

### 3. Reuse publication's immediate guarantees

Publication already verifies Index/descriptor/signature/object identity before pointer CAS, confirms the pointer afterward, and finalizes durable state transactionally. Rebuild/adoption reuse existing validation. Do not invoke L3 from Workflow/maintenance/rebuild or redownload the verified immutable Index after CAS. L3 owns independent periodic auditing and manual deployment acceptance.

Blob CAS and Neon finalization are not atomic together. Failure after CAS uses existing retry/reconciliation without promising pointer rollback; readers still verify signatures/content independently.

### 4. Deadline

L3 has a fixed 12-second total budget. One AbortSignal cancels cancellable provider operations at expiry and the server returns `503` before 15 seconds. Keep readiness bodies empty; do not log URLs, tokens, signatures, public-key IDs, headers, bodies, or provider exception detail. Add no stage timing/performance sampling.

### 5. Common timing baseline

Neon idle threshold is five minutes. L0/L1 run every three minutes without Neon. Neon-reading L2 authoring/downloads and L3 run every 30 minutes, aligned near the same minute. Ignoring user traffic, duration, and confirmation retries, theoretical sleep is `(30 - 5) / 30 = 83.3%`.

The three maintenance Crons become `10 */2 * * *`, even UTC hours `00:10`–`22:10`. Two hours is four monitor cycles; alignment can reuse a Production wake, while phase drift affects cost only. Historical daily dispatch increased from 9 to 36, maximum environment executions from 18 to 72, and Preview maintenance windows from 3 to 12, still 92.5% below the original 480/960.

At this Cron-era decision: the 24-hour descriptor renewal window offered about 11 meaningful attempts; five-hour quarantine eligibility implied about seven-hour processing and an eight-hour jitter allowance; 24-hour unreferenced grace implied first GC by about 26 hours; publication/metadata scheduling delay was about two hours. Capacity per environment/day was 192 expired uploads, 192 GC objects, 48 cleanup batches, and 48 metadata requests. Asset timings are now superseded by immediate cleanup as stated above. One-hour cadence would double Preview windows/dispatch for only one hour less delay; change later only for measured sustained backlog.

Conditional foreground validation polling (1.5–6 seconds), authoring refresh (five seconds), and publication refresh (five seconds) run only for active users/tasks and stop at terminal state; they are not fixed idle wake sources.

## Remote migration order

After implementation and narrow tests/typecheck/lint: separately authorize Preview deployment and verify public L1/builds (`readyz` remains Production-only `404` in Preview); separately authorize Production deployment; smoke-check four endpoints; create successful three-minute L1; move browsing status to L1; rename/remove public L3 and reduce it to 30 minutes; align the three Neon-reading monitors. The original migration had explicit authorization; subsequent monitoring/status/deployment writes require separate authority.

### Migration evidence and remaining remote limitation

Preview/Production built independently and Production bound `https://workshop.daoyuan.mayuworld.com`. Main-domain L1 returned `200`, `schemaVersion: 2`; three readiness probes returned empty `204`. Monitor `4735518` was created at 180 seconds/15-second timeout/Asia/200-only and reported Up. Browsing status switched to L1; authoring/download resources were reattached and the page became Operational.

Old Registry monitor `4729858` left the public page but retained its old name and 180-second frequency because Better Stack MCP exposed read/create, not update/pause/delete. Under the MCP-only write boundary, reduction to 1800 seconds remained blocked; healthz `4729863` similarly remained at 1800. No GitHub CI or GitHub-triggered deployment was added.

## Non-goals

No L3 result cache, distributed lock, singleflight, audit queue, relaxed timeout, removed integrity validation, Downloads-to-L3 call, post-CAS audit runner, HTTP readiness in publication, or fixed sampling/timing metrics.

## Consequences

### Positive

Browsing status tracks real serving behavior; L3 halves Blob round trips and downloads avoids duplicate auditing. Publication owns immediate verification, L3 periodic audits, and a 30-minute Neon baseline is explicit.

### Costs and risks

Until remote monitor updates are available, old L3 still wakes Neon every three minutes and the target sleep budget is not realized. Periodic detection may take 30 minutes; new generations remain immediately verified. L2 samples one release, not all historical artifacts. Cross-provider failures require reconciliation. Preview windows and empty queries are four times the eight-hour scheme, while still 92.5% below the original.
