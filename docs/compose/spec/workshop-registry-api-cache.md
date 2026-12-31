# Registry API cache classification

Dependency scopes, tags, mutation effects and refresh/failure behavior are in the [Workshop cache invalidation contract](../../architecture/workshop-cache-invalidation.md). This specification retains the HTTP admission and lifetime rules.

## Public read policy

Only exact enabled-zone GET/HEAD routes below expose published Registry data anonymously. Handlers retain `DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'`, input decoding, statuses/envelopes/history and unsupported-method rejection.

| Relative to `/workshop/api/registry` | Shared cache |
| --- | --- |
| `/downloads/rankings`, `/downloads/counts`, `/packages/:id/downloads` | Dynamic GET/HEAD with ETag revalidation. Bypass the Response Store. Runtime Cache holds the verified projection for at most 296 seconds within 300 seconds of `asOf`, reserving four seconds for delivery. |
| `/packages`, `/packages/:id`, `/packages/:id/releases`, `/packages/:id/releases/:version` | 31536000 seconds with event purge |
| Exact release `/readme`, `/readme/raw`, `/entries`, `/assets`, `/relations`, [`/browse`](../../architecture/workshop-cache-invalidation.md#exact-release-browsing) | Same long policy with dependency-scoped tags |
| `/publishers/:id`, `/publishers/:id/packages`, `/targets` | Same long policy with dependency-scoped tags; published candidates only |
| Production exact release `/entries/:entryId/preview`, `/opening-directory`, without query | Same long policy with dependency-scoped tags; other environments authenticated no-store |

Unknown/extended routes, dymod keys, private artifact/download, drafts/review/admin and non-Production previews keep their gates. Exclude explicitly public routes from Proxy admission that would defeat CDN caching, without bypassing their handler checks. Production caches the verified entry body in the exact embed. Preview and development cache only a credential-free shell and authorize each entry read.

Browser policy is `public, max-age=0, must-revalidate`; one-year freshness is shared-CDN-only, without stale-while-revalidate. Cache keys retain host/path/full query; all legal pagination/query variants carry the same applicable dependency tags and the retained environment-wide force-refresh tag. Exact release URLs still obey current availability and are not permanently visible immutable objects. Only success caches; disabled/malformed/missing/limited/integrity/service/permission failure is no-store. Queries project verified current Index and bound ReleaseDocuments without database lookup or new cache storage. Raw README content type/CSP/length/download semantics remain.

## Event invalidation

Any required purge failure propagates through existing non-204/Queue/Workflow retries, including retries after the mutation committed and the queue drained. Retry resolves the same durable mutation scope; `changed: false` alone cannot skip a lost refresh. Cloudflare uses vinext context at the default Worker entrypoint and waits for backing-store and edge acknowledgement; no second edge purge/retry owner is added. One-year TTL is a failure fallback, not instantaneous distributed consistency or a claim about already-open pinned browser sessions.

## Browser and verification boundaries

Public statistics/target callers omit credentials and allow native response caching; private helper defaults remain same-origin/no-store. Existing decode/error/retry/SWR owners remain. Read route graphs must not import maintenance/publication/purge execution.

Test final real matcher/middleware/handler/CDN headers, anonymous GET/HEAD parity, decaying/expired statistics, query isolation, all negative no-store states and retained private gates. Verify event coverage, retry after rejected purge and no unnecessary renewal purge. Local adapter tests are not live CDN HIT/purge evidence; deployed smoke separately verifies HIT to MISS/EXPIRED to HIT after authorization.
