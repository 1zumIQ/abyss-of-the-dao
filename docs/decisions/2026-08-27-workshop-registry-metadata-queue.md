# ADR: One Registry metadata queue

> Status: Implemented. Date: 2026-08-27. Preview delivered on that date; Production producer/consumer/DLQ shipped with the 2026-08-30 launch.
>
> Workshop is released. Future durable messages/persistence follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md); pre-launch reset history is not new authorization.
>
> Runtime contract: [Workshop Cloudflare Runtime](../architecture/workshop-cloudflare-runtime.md#8-cache-and-background-plane). The original implementation is recorded in the [Registry metadata queue specification](../compose/spec/workshop-registry-metadata-queue.md).

## Context

Cleanup's three domain queues already separate execution from two-hour outbox reconciliation. Registry still had Cron HTTP draining, Vercel Cron, Production→Preview relay, synthetic self-request, and manual publish CLI for the same durable request ledger. These surfaces added no persistence guarantee and conflicted with independent environment Workers.

CardManifest is a deployment artifact. Two-hour drift polling delayed Registry convergence, while a local-only deployment hook would miss the active Workers Builds/GitHub path.

## Cron inventory

Cleanup pending resend/overdue observation remains required. Registry periodic fallback remains required but sends one wake-up, not domain execution. Normal metadata starts after commit; CardManifest drift starts after active deployment. Vercel Cron, relay/protection bypass, internal maintenance HTTP/synthetic requests, and `registry:publish:*` CLI are retired.

## Decision

### 1. One new domain lane with isolated environments

| Environment | Queue | DLQ |
| --- | --- | --- |
| Preview | `daoyuan-workshop-preview-registry-metadata` | `daoyuan-workshop-preview-registry-metadata-dlq` |
| Production | `daoyuan-workshop-registry-metadata` | `daoyuan-workshop-registry-metadata-dlq` |

Use the existing `WORKSHOP_REGISTRY_METADATA_QUEUE`, batch size one and
concurrency one. Its consumer owns release publication, metadata updates,
and descriptor renewal. PostgreSQL owns source revision, immutable input,
generation and business outcome. Queue owns delivery and retries.

### 2. Handoff after commit; Cron closes send gaps

The Publication Workflow freezes the release input and hands off its committed
request ID. Package withdraw/restore, release yank/restore and public-profile
mutations prepare their requests in their own transactions. They send
`request_committed` after commit. Scheduled reconciliation wakes requests that
were committed without a successful send, and renews an expiring descriptor
through the same writer.

### 3. Resume the pointer switch before publishing another request

The consumer checks business revisions, records the frozen signed snapshot,
writes R2 `current` with an ETag condition, and commits the matching PostgreSQL
result. If redelivery finds that snapshot already current in R2, it commits
the existing result. The consumer refreshes affected pages before acknowledging
the message. CardManifest reconciliation uses the same consumer.

### 4. Active deployment owns artifact drift

Local non-dry-run `workshop:deploy:publish:cloudflare:*`/`workshop:deploy:cloudflare:*` and Workers Builds `cloudflare-builds:deploy` share the small order `queue preflight → active deploy → post-push`. Resolve exactly one target Queue ID read-only with the active account/token before deployment; on success push CardManifest reconciliation to that resolved ID. Any stage fails the command. Repeat deployment/messages converge by drift identity.

`cloudflare-builds:upload`, build/prepare/check/dry-run, historical Vercel build, and isolated version upload do not change active deployment or send. The hook uses no HTTP maintenance route/secret, configured Queue ID, or new deployment state machine.

### 5. Remove the old control plane

Remove maintenance Registry HTTP route/summary envelope, Preview relay/target providers/protection bypass, synthetic request, Vercel Cron, manual publish CLI/scripts, and their policy/budget/module entries. Preserve Publication's consumer-cache revalidation route because it is not maintenance.

Empty initialization belongs only to the fixed database reset operator: under persisted read-only fence, send reconciliation to this same queue, await/authenticate exact Registry state, then release. Remove reset-only `registry:rebuild-empty:*`; add no second destructive entry.

## Complexity assessment

The addition is one codec, producer, consumer router, and deployment hook. Development and hooks share strict Cloudflare Queue List/Push primitives; deployed runtime uses native binding. The queue carries at-least-once triggers while the existing ledger retains all durable authority. Do not split facts into factory/handler chains, combine cleanup lanes, or keep HTTP/Cron execution fallback.

## Supersession

This supersedes Vercel Cron/maintenance CLI/Production relay scheduling in [local preview and Registry](./2026-07-20-workshop-local-preview-and-registry-index.md), direct-Registry/no-fourth-queue in [cleanup queues](./2026-08-16-workshop-cleanup-queues.md), and the retained HTTP plane in [compatibility sweep D6](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md). Cleanup lane/outbox authority and safety remain unchanged.

## Consequences and external boundary

Metadata no longer waits for the next two-hour tick, and active deployment precisely triggers CardManifest convergence. Isolated version uploads do not alter Preview Registry. Deployment success includes queue handoff; remote provisioning/token/readback and any subsequent deployment remain separately authorized operations. Launch completion does not imply permission for future push, dashboard changes, purge, or release.
