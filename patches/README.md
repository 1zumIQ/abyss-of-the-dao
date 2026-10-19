# Dependency patches

## Base UI Toast resize measurement

`@base-ui/react@1.9.0` schedules Toast resize measurements through its existing
`useAnimationFrame` utility and cancels pending work during effect cleanup. Even
without explicit `flushSync`, the Toast store's synchronous subscription can commit
pending React layout work during ResizeObserver delivery, changing an ancestor
already measured in that cycle and causing WebKit loop errors. Initial and
MutationObserver measurements keep upstream behavior.
Remove after an upstream release provides equivalent behavior and the mobile
WebKit directory regression passes.

## Vinext 1.1.0

`vinext@1.1.0` retains thirteen repository-owned capabilities:

- Exit only active request scopes: HMR leaves inactive module-local AsyncLocalStorage instances in
  vinext’s global registry; nesting exits for every historical instance overflows the call stack.
  The regression registers 20,000 inactive stores and verifies async isolation and caller restoration.
- Resolve interception ownership from committed App Elements layout IDs.
- Resolve prefetch interception through the browser runtime; return no context until available.
- Reuse prepared prefetch payloads whose mounted slots match the committed state.
- Key visited and seeded prefetch responses by their original request interception context;
  middleware-rewritten payload paths must not replace the identity used for lookup.
- Read the browser's committed query after hydration; retain the server query only for the
  hydration snapshot and server-rendered page props, including rewritten queries.
- Send only navigation-owned route graph fields to the browser.
- Preserve the application's `no-transform` directive when replacing storage policy, keeping
  Registry pointer and search byte/ETag contracts without changing CDN admission.
- Honor explicit provider cache policy for public Route Handlers that read their keyed URL/query.
  Retain their already-authored policy and tags after complete-body admission; page static proof,
  credentials, forced vetoes, Vary, Set-Cookie and stream-error checks stay authoritative.
- Cache directly matched Route Handlers at their original encoded pathname. Keep encoded/literal
  aliases isolated in both ISR and Response Store without changing the URL visible to handlers;
  route/parameter mismatches, rewrites and interception safeguards still veto unsafe sharing.
- Canonicalize complete, context-free RSC navigation after internal rewrites, including locale
  routing. Keep raw-request matches, interceptions, mounted slots and loading-shell behavior
  unchanged; the resolved locale remains part of the response identity.
- Omit the dynamic `[locale]` value from client state keys, so a language `router.refresh()`
  reconciles the same page instead of remounting it. Route params and response cache
  identities keep the locale.
- Learn optimistic loading templates from the response's concrete route identity.
  Resolve rewritten targets from fresh prefetch metadata before reusing a skeleton,
  preventing hidden-locale URLs from borrowing another page's loader. Full prefetch
  consumption and direct dynamic-route template reuse retain their existing paths.

Wiki and Workshop set `htmlLimitedBots: /.*/`, so metadata always renders in `<head>`. Vinext
streams body metadata as parser-inserted markup that React does not own, which leaves the
previous page's title and description behind after client navigation.

Vinext optimistic loading-shell navigation also consumes route `paramNames` and layout
`id`, `patternParts`, and `rootBoundaryId`; those belong in the browser projection. Its regression
tests execute the generated bootstrap and pass the projected graph to the installed navigation
consumers, in addition to checking that server-only graph data stays out.

Remove each capability only after an upstream release provides equivalent behavior and its
regression passes. The local capability manifest is installation metadata checked against the
lockfile-selected package, not a public or durable application format.

Vinext 1.1.0's request/response stages replace the old public middleware pass-through
patch. The request entry runs routing and access control on every request; the official
Response Store adapter owns shared response admission, persistent data caching, streaming
fill, and revalidation. Do not restore the old middleware helper, static RSC header patch,
or parallel-route implementation.

`@vinext/cloudflare@1.1.0` needs corrections at its existing store boundaries:
propagate a rejected edge invalidation (`edgePurgeAccepted: false`) to the existing caller
retry boundary. Both purge and SWR invalidation return an explicit acceptance result.
`backingStoreUpdated: false` alone is a valid empty match set, not an error. The old direct
Workers Cache purge patch is removed because that adapter no longer owns these caches.
Conditional and Range requests bypass the store before lookup, preserving origin validators and
partial-response semantics. Standalone 206/304 responses cannot populate a full-representation key.
These headers are absent from the upstream store key, so both the hit and fill paths need this
boundary. Regressions use the installed adapters and substitute only storage/render stages.

The capability manifest is current-only installation metadata: pnpm atomically installs
its package bytes, patch, and manifest from the lockfile. It is not shipped as application
storage or consumed from historical browser/Worker versions; mismatches require reinstalling.
Schema 13 identifies this release's thirteen capabilities. Old framework/browser wire readers
and application schema readers are unchanged.

See the [Wiki cache plane](../docs/architecture/wiki-cloudflare-runtime.md#6-cache-plane)
for the cache topology and deployment boundary.

## xyflow static node measurement

`@xyflow/react@12.11.2` and `@xyflow/system@0.0.79` backport the
`skipMeasurement` contract from [xyflow/xyflow#5826](https://github.com/xyflow/xyflow/pull/5826).
The Workshop dependency graph has authoritative static node dimensions and Handle geometry, so
observing and remeasuring every node is unnecessary and can participate in ResizeObserver delivery
loops during sustained viewport panning.

Remove both xyflow patches together after an official `@xyflow/react` release includes equivalent
static-node measurement opt-out support. Do not retain a compatibility alias or dual path.
