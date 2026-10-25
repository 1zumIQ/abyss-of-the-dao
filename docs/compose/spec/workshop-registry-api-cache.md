# Registry API cache classification

Target source owner: `@daoyuan/registry` owns the complete query/client-session/publication/cache-policy capability, its repositories, presentation and tests. App routes translate package results to HTTP and bind provider cache/invalidation configuration. Package operations own business invalidation decisions and retry/recovery; the App does not retain a second Registry implementation. These [target boundaries](../../architecture/capability-package-boundaries.md) preserve the public behavior below without claiming completed source moves.

## Public read policy

Only exact enabled-zone GET/HEAD routes below expose published Registry data anonymously. Handlers retain `DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'`, input decoding, statuses/envelopes/history and unsupported-method rejection.

| Relative to `/workshop/api/registry` | Shared cache |
| --- | --- |
| `/downloads/rankings`, `/downloads/counts`, `/packages/:id/downloads` | Remaining authority asOf TTL, at most 11 seconds within 15-second propagation budget and four-second headroom |
| `/packages`, `/packages/:id`, `/packages/:id/releases`, `/packages/:id/releases/:version` | 31536000 seconds with event purge |
| Exact release `/readme`, `/readme/raw`, `/entries`, `/assets`, `/relations` | Same long policy/tag |
| `/publishers/:id`, `/publishers/:id/packages`, `/targets` | Same long policy/tag; published candidates only |
| Production exact release `/entries/:entryId/preview`, `/opening-directory`, without query | Same long policy/tag; other environments authenticated no-store |

Unknown/extended routes, dymod keys, private artifact/download, drafts/review/admin and non-Production previews keep their gates. Exclude explicitly public routes from Proxy admission that would defeat CDN caching, without bypassing their handler checks. Exact embed caches only a credential/content-free ISR shell.

Browser policy is `public, max-age=0, must-revalidate`; one-year freshness is shared-CDN-only, without stale-while-revalidate. Cache keys retain host/path/full query; all legal pagination/query variants use the same environment tag. Exact release URLs still obey current availability and are not permanently visible immutable objects. Only success caches; disabled/malformed/missing/limited/integrity/service/permission failure is no-store. Queries project verified current Index and bound ReleaseDocuments without database lookup or new cache storage. Raw README content type/CSP/length/download semantics remain.

## Event invalidation

One owner defines TTL/tag `workshop-registry-public:v1:<preview|production>`. Existing consumer invalidation revalidates `/workshop/(consumer)` layout and purges the API tag using the authenticated consumer-cache route and existing Queue/Publication calls. Publishing, withdrawal/restoration, publisher changes and candidate changes invalidate both; pure descriptor renewal/no-content checks retain caches. Download statistics use short budgets without per-download full purge.

Any required purge failure propagates through existing non-204/Queue/Workflow retries, including retries after the mutation committed and queue drained. Cloudflare uses vinext CDN context at the default Worker entrypoint and explicit success validation; a separate named Workflow cannot purge another entrypoint. Avoid zone-wide purge. Historical Vercel uses HTTP CDN tag deletion, not Data Cache-only invalidation. One-year TTL is a failure fallback, not instantaneous distributed consistency or a claim about already-open clients.

## Browser and verification boundaries

Public statistics/target callers omit credentials and allow native response caching; private helper defaults remain same-origin/no-store. Existing decode/error/retry/SWR owners remain. Read route graphs must not import maintenance/publication/purge execution.

Test final real matcher/middleware/handler/CDN headers, anonymous GET/HEAD parity, decaying/expired statistics, query isolation, all negative no-store states and retained private gates. Verify event coverage, retry after rejected purge and no unnecessary renewal purge. Local adapter tests are not live CDN HIT/purge evidence; deployed smoke separately verifies HIT to MISS/EXPIRED to HIT after authorization.
