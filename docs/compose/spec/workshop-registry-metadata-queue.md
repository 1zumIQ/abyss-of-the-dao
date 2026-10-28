# Workshop Registry metadata Queue

Target source owner: `@daoyuan/registry` owns the complete request/snapshot/head repositories, writer/CAS, metadata drain, renewal, cache-invalidation policy and lifecycle tests. Publication coordinates approved release stages through explicit Registry operations in the shared Database transaction where required. App Queue/Cron/Workflow endpoints and deployment hooks bind configuration and invoke package operations; they do not retain business orchestration. These [target boundaries](../../architecture/capability-package-boundaries.md) are not a claim that all current App modules have moved.

## Durable authority

Each Preview/Production environment has one Registry metadata Queue and DLQ. The owning current envelope represents `request_committed` with request UUID, `card_manifest_reconciliation`, `scheduled_reconciliation`, or `continuation`. Message data is a wake/correlation fact, never another work state. Future versions follow shipped [schema evolution](../../architecture/schema-evolution.md).

Existing Registry request/snapshot/head ledger owns strict FIFO, single writer, lease, generation, immutable source/failure lineage, R2 current-pointer CAS and final database commit. Consumer decodes then claims current FIFO head, not the message's old request. Duplicate/out-of-order wakes do not create tasks or rerun terminal requests. `release_published` is coordinated by the Publication execution capability through Registry-owned operations for atomic publication/Registry finalization; metadata waits on that writer lease. Queue concurrency is one while database writer lock remains authoritative.

## Handoff and bounded drain

Withdraw/restore, release yank/restore and publisher-profile mutations prepare frozen requests transactionally. Only after commit, request lifecycle defer sends exact `request_committed`; rollback sends nothing. Send failure logs safe facts and leaves pending ledger for scheduled compensation. Public API does not expose internal request IDs.

Consumer bounded-drains FIFO. Success with more sends continuation. Active writer/post-CAS reconciliation retries by lease/infrastructure delay. Persisted terminal failure is diagnosed then acknowledged, preserving one Registry failure lineage. Successful generation change reuses the [Registry-owned scoped consumer invalidation](../../architecture/workshop-cache-invalidation.md). The internal refresh header identifies durable request IDs; the receiver derives affected page paths and API scopes rather than accepting arbitrary tags. Recovered commits and empty redelivery still complete a previously lost refresh before acknowledgement; a false changed flag is not proof that no invalidation remains. Every Queue redelivery uses the full fallback because a wake-up message may have drained a different FIFO request on its earlier delivery; the message's request ID cannot reconstruct that lost refresh scope.

Two-hour Cron reconciles the three cleanup Outbox lanes and sends scheduled Registry reconciliation. The consumer compensates pending requests and checks the seven-day descriptor's 24-hour renewal window; prepare/publish stays inside the consumer. Cron does not load CardManifest, publish directly or invoke internal HTTP/relay.

## Active deployment hook

Both real active Cloudflare paths (local deploy publish and Workers Builds `cloudflare-builds:deploy`) use one post-deploy hook. Before deploy, resolve exact environment Queue identity read-only using existing account/token. After activation, Push `card_manifest_reconciliation`; lookup/auth/send failure fails the deployment command instead of claiming complete success. Repeated deployments/messages converge by drift identity. This explicit reconciliation kind also requests a full refresh of mutable Registry page/API projections even when CardManifest drift is absent; it does not broaden ordinary entity mutations or evict independent shells. The HTML/RSC cache smoke shares one such trigger across both representations. Do not add a separate secret or Queue-ID authority.

`cloudflare-builds:upload` creates an inactive version and sends no shared Preview wake. Build/prepare/dry-run, Vercel historical builds and ordinary version uploads do not trigger Registry. Hook sends the owning envelope directly without public Workshop route or copied maintenance secret.

The retired Registry maintenance route, summary transport, Preview relay, synthetic request, Vercel Cron and HTTP publish/rebuild commands are absent. The consumer-cache HTTP route remains an App adapter to the Registry-owned invalidation operation used by Publication and metadata execution. Exceptional database recovery initializes empty Registry through the same Queue and signed readback, not an independent publisher.

## Verification boundary

Verify strict wire decode, environment routing, native/development Push, FIFO/blocked/terminal/continuation, post-commit defer, Cron compensation/renewal, active-deploy-only hook and readback contracts. Reuse one codec/producer/consumer/hook; avoid Queue repositories, wrappers around existing service or generic cleanup orchestration. Local checks or one environment's acceptance do not establish another environment's deployment.
