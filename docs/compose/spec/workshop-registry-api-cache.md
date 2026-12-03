# Registry API cache classification

Target source owner: `@daoyuan/registry` owns the complete query/client-session/publication/cache-policy capability, its repositories, presentation and tests. App routes translate package results to HTTP and bind provider cache/invalidation configuration. Package operations own business invalidation decisions and retry/recovery; the App does not retain a second Registry implementation. These [target boundaries](../../architecture/capability-package-boundaries.md) preserve the public behavior below without claiming completed source moves.

The complete current page/API inventory, dependency scopes and compatibility rules are in the [Workshop cache invalidation contract](../../architecture/workshop-cache-invalidation.md). This specification retains the HTTP admission and lifetime rules.

## Public read policy

Only exact enabled-zone GET/HEAD routes below expose published Registry data anonymously. Handlers retain `DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'`, input decoding, statuses/envelopes/history and unsupported-method rejection.

| Relative to `/workshop/api/registry` | Shared cache |
| --- | --- |
| `/downloads/rankings`, `/downloads/counts`, `/packages/:id/downloads` | Remaining authority asOf TTL, at most 11 seconds within 15-second propagation budget and four-second headroom |
| `/packages`, `/packages/:id`, `/packages/:id/releases`, `/packages/:id/releases/:version` | 31536000 seconds with event purge |
| Exact release `/readme`, `/readme/raw`, `/entries`, `/assets`, `/relations` | Same long policy with dependency-scoped tags |
| `/publishers/:id`, `/publishers/:id/packages`, `/targets` | Same long policy with dependency-scoped tags; published candidates only |
| Production exact release `/entries/:entryId/preview`, `/opening-directory`, without query | Same long policy with dependency-scoped tags; other environments authenticated no-store |

Unknown/extended routes, dymod keys, private artifact/download, drafts/review/admin and non-Production previews keep their gates. Exclude explicitly public routes from Proxy admission that would defeat CDN caching, without bypassing their handler checks. Exact embed caches only a credential/content-free ISR shell.

Browser policy is `public, max-age=0, must-revalidate`; one-year freshness is shared-CDN-only, without stale-while-revalidate. Cache keys retain host/path/full query; all legal pagination/query variants carry the same applicable dependency tags and the retained environment-wide force-refresh tag. Exact release URLs still obey current availability and are not permanently visible immutable objects. Only success caches; disabled/malformed/missing/limited/integrity/service/permission failure is no-store. Queries project verified current Index and bound ReleaseDocuments without database lookup or new cache storage. Raw README content type/CSP/length/download semantics remain.

## Event invalidation

Registry owns the shared lifetime and `workshop-registry-public:v1:<preview|production>` tag family. Successful mutable reads retain the unscoped tag for explicit force refresh and compatibility, and carry the applicable directory, targets, openings, package, history, release-availability or publisher dependency tags. The [complete inventory](../../architecture/workshop-cache-invalidation.md#scope-contract-and-tags) specifies each scope.

Existing Publication and metadata Queue callers use the authenticated consumer-cache GET. The optional v1 scope header identifies committed publication or Registry requests; the receiver rebuilds effects from the committed request and its package/release rows. Page invalidation enumerates the affected concrete paths, including both locales and historical same-package release pages. It does not purge the shared consumer layout for an ordinary entity mutation. Unrelated publishers/packages and generation-independent configuration/embed shells retain their entries.

Publishing refreshes the changed package's latest/history and owner aggregates; publisher convergence also affects sibling package pages. Exact-release HTTP overviews/content do not acquire unrelated latest/history or publisher dependencies. Withdrawal/restoration changes package visibility; release yank/restore changes its exact availability projections. Publisher profile changes refresh only responses embedding/searching those facts. CardManifest content changes affect Targets, and descriptor-only renewal/no-content scheduled checks retain caches. Download statistics keep their separate short budget without per-download full purge.

Explicit `card_manifest_reconciliation` remains a deployment/operator full refresh of mutable Registry pages and the unscoped API tag, even when drift reconciliation is a no-op. Missing or undecodable scope, unrecoverable request facts, or a scoped refresh still refused late in its retry budget retains that safe full-refresh fallback. This explicit operation does not evict independent shells or immutable objects under the new policy.

Any required purge failure propagates through existing non-204/Queue/Workflow retries, including retries after the mutation committed and the queue drained. Retry resolves the same durable mutation scope; `changed: false` alone cannot skip a lost refresh. Cloudflare uses vinext context at the default Worker entrypoint and waits for backing-store and edge acknowledgement; no second edge purge/retry owner is added. One-year TTL is a failure fallback, not instantaneous distributed consistency or a claim about already-open pinned browser sessions.

## Browser and verification boundaries

Public statistics/target callers omit credentials and allow native response caching; private helper defaults remain same-origin/no-store. Existing decode/error/retry/SWR owners remain. Read route graphs must not import maintenance/publication/purge execution.

Test final real matcher/middleware/handler/CDN headers, anonymous GET/HEAD parity, decaying/expired statistics, query isolation, all negative no-store states and retained private gates. Verify event coverage, retry after rejected purge and no unnecessary renewal purge. Local adapter tests are not live CDN HIT/purge evidence; deployed smoke separately verifies HIT to MISS/EXPIRED to HIT after authorization.
