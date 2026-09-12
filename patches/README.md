# Dependency patches

## Vinext beta9

`vinext@1.0.0-beta.9` retains six repository-owned capabilities:

- Exit only active request scopes: HMR leaves inactive module-local AsyncLocalStorage instances in
  vinext’s global registry; nesting exits for every historical instance overflows the call stack.
  The regression registers 20,000 inactive stores and verifies async isolation and caller restoration.
- Resolve interception ownership from committed App Elements layout IDs.
- Resolve prefetch interception through the browser runtime; return no context until available.
- Reuse prepared prefetch payloads whose mounted slots match the committed state.
- Send only navigation-owned route graph fields to the browser.
- Preserve the application's `no-transform` directive when replacing storage policy, keeping
  Registry pointer and search byte/ETag contracts without changing CDN admission.

Beta9 optimistic loading-shell navigation also consumes route `paramNames` and layout
`id`, `patternParts`, and `rootBoundaryId`; those belong in the browser projection. Its regression
tests execute the generated bootstrap and pass the projected graph to the installed navigation
consumers, in addition to checking that server-only graph data stays out.

Remove each capability only after an upstream release provides equivalent behavior and its
regression passes. The local capability manifest is installation metadata checked against the
lockfile-selected package, not a public or durable application format.

Beta9 replaces the old static RSC header patch with completed-response CDN admission, replaces
the canonical client-reuse policy with [upstream canonical RSC requests](https://github.com/cloudflare/vinext/pull/3002),
and replaces intercepted background-slot preservation with [upstream parallel-route handling](https://github.com/cloudflare/vinext/pull/2880).
Do not restore those old implementations. Ordinary Wrangler deployments retain the upstream
no-manifest runtime path. Middleware-eligible routes remain no-store by default. The App Router
patch allows an explicitly `public` middleware pass-through to proceed to normal completed-response
CDN admission, provided it performs no rewrite or request-header override and sets no cookie.
Only the anonymous Workshop Registry document allowlist opts in; dynamic rendering and final
private/no-store/Set-Cookie/stream-failure vetoes remain authoritative. This fixes beta9's blanket
middleware veto without making access-controlled pages cacheable.

`@vinext/cloudflare@1.0.0-beta.7` still needs the explicit `success: true` purge acceptance check.
Rejected or malformed results throw bounded numeric diagnostics; provider messages are omitted,
and owning callers retain retry responsibility. Remove this patch when upstream rejects these
results and the purge contract tests pass.

See [the upgrade specification](../docs/compose/spec/vinext-beta9-upgrade.md) for delivery evidence.

## xyflow static node measurement

`@xyflow/react@12.11.2` and `@xyflow/system@0.0.79` backport the
`skipMeasurement` contract from [xyflow/xyflow#5826](https://github.com/xyflow/xyflow/pull/5826).
The Workshop dependency graph has authoritative static node dimensions and Handle geometry, so
observing and remeasuring every node is unnecessary and can participate in ResizeObserver delivery
loops during sustained viewport panning.

Remove both xyflow patches together after an official `@xyflow/react` release includes equivalent
static-node measurement opt-out support. Do not retain a compatibility alias or dual path.
