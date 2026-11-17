# Workshop Registry metadata Queue

Current execution ownership is documented in [Workshop Cloudflare Runtime](../../architecture/workshop-cloudflare-runtime.md#8-cache-and-background-plane). The existing environment-local Queue and DLQ carry release publication, metadata updates and descriptor renewal. Publication hands off its committed request ID; the consumer writes the Registry pointer and finalizes the business result. Cron sends a reconciliation wake-up for committed requests and descriptor renewal.

## Active deployment hook

Both real active Cloudflare paths (local deploy publish and Workers Builds `cloudflare-builds:deploy`) use one post-deploy hook. Before deploy, resolve exact environment Queue identity read-only using existing account/token. After activation, Push `card_manifest_reconciliation`; lookup/auth/send failure fails the deployment command instead of claiming complete success. Repeated deployments/messages converge by drift identity. This explicit reconciliation kind also requests a full refresh of mutable Registry page/API projections even when CardManifest drift is absent; it does not broaden ordinary entity mutations or evict independent shells. The HTML/RSC cache smoke shares one such trigger across both representations. Do not add a separate secret or Queue-ID authority.

`cloudflare-builds:upload` creates an inactive version and sends no shared Preview wake. Build/prepare/dry-run, Vercel historical builds and ordinary version uploads do not trigger Registry. Hook sends the owning envelope directly without public Workshop route or copied maintenance secret.

The retired Registry maintenance route, summary transport, Preview relay, synthetic request, Vercel Cron and HTTP publish/rebuild commands are absent. The consumer-cache HTTP route remains an App adapter to the Registry-owned invalidation operation used by Publication and metadata execution. Exceptional database recovery initializes empty Registry through the same Queue and signed readback, not an independent publisher.

## Verification boundary

Verify strict wire decode, environment routing, native/development Push, request ID/blocked/terminal/continuation, post-commit defer, Cron compensation/renewal, active-deploy-only hook and readback contracts. Reuse one codec/producer/consumer/hook; avoid Queue repositories, wrappers around existing service or generic cleanup orchestration. Local checks or one environment's acceptance do not establish another environment's deployment.
