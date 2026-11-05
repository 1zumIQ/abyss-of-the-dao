# Wiki Cloudflare Runtime

Wiki is an independent vinext Worker at preview.example.com (daoyuan-wiki-preview) and daoyuan.mayuworld.com (daoyuan-wiki). Production ingress is active. Connected Workers Builds projects update Preview from `dev-cf` and Production from `main-cf`; manually merging an explicitly authorized release PR from `dev-cf` to `main-cf` triggers matching Production builds. [Project structure](./project-structure.md) and [Workers Builds](./cloudflare-workers-builds-runtime.md) own delivery/control-plane topology.

## Ownership and composition

`apps/wiki` owns its dedicated browsing, preference, page-data and navigation features as well as Wrangler JSONC, Vite/vinext/Cloudflare configuration, configured Worker/DO entries, environment/binding decoding, routes/pages and deployment. It supplies origin/Cookie, cache, analytics, monitoring and image providers to complete capabilities. Auth owns issuance/session implementation and repositories; Applause, Sharing and Publishing own their complete feature behavior; Notifications owns its backend, deployed on its own Worker; Wiki owns catalog browsing, preferences, client data and search interaction; Search owns shared search formats/algorithms/validation and Modal owns shared detail/iframe mechanics, as defined by the [capability boundaries](./capability-package-boundaries.md).

Pure contracts and browser entries remain independent of Cloudflare runtime. Explicit server/runtime package entries may use their declared SDK/storage dependencies; Wiki supplies configured instances and retains deployable DO/Worker registration wrappers. Keep each App feature or shared capability cohesive; provider binding does not create a second owner of its business state or rules. Readiness routes compose capability-owned read-only queries; generic telemetry remains Monitoring infrastructure. Strict build selector chooses one Vercel/Cloudflare family, never hostname/binding/error fallback or both SDKs. Module-level state is immutable configuration only, never request principal/context.

Worker uses static ASSETS, Images, response storage, Upstash REST and Discord. Wiki owns no Neon/Hyperdrive/Workshop database or Scripts release. Workshop paths route independently at ingress; only explicitly configured loopback development composes Workshop. Wiki's Vite server forwards Workshop HTTP and HMR WebSocket traffic before framework routing, preserving Host/Origin/Cookie/body/RSC and keeping Workshop source modules under `/workshop-static/`. The framework's loopback rewrites remain available outside that Vite transport. Optional Scripts proxy admits enabled valid-origin anonymous GET/HEAD only and strips credentials/edge identity/hop-by-hop/Set-Cookie; non-read methods produce no upstream I/O. Disabled/missing/invalid target fails 404 and neither zone enters readiness.

## Routing and browser behavior

Preserve Next-compatible metadata/SSG/RSC, q-aware Accept text/markdown negotiation, Vary Accept, API/Auth/Redis/widget URLs and DOM/focus/history behavior. Gallery, Rankings and Changelog use the shared `/modal/**` RSC transport and retain their background locally; the address bar and ordinary links keep canonical detail URLs. Direct documents at the internal transport receive an uncached 404. Native canonical `(.)` interception remains supported. Retired version-prefixed modal paths always 404. No route loading leaf swaps an entire open modal; owning coordinator stabilizes backdrop/background, delays skeleton, then atomically replaces ready content.

Route modals project canonical display URLs through the router-integrated History API, which retains the current parallel-slot tree for Back and Forward. Each entry carries its existing versioned modal-navigation session so a restored linked modal closes back to its background. Linked pushes restore the transport before adding an entry. Explicit portrait queries follow modal navigation so version changes retain the selected image; the framework's query-free page cache identity keeps them out of ISR keys. Embed RSC navigation remains pathname-only. Scroll lock captures synchronously, preserves minimum document height, uses immediate restoration/re-pinning and stable gutter/overflow clip, and releases after background/restore paint rather than timer. Loading filter ancestors cannot use CSS filter that changes fixed containing block. Framework workarounds/current patch retirement live in patches/README; current vinext baseline is 1.4.3 with @vinext/cloudflare 1.3.3.

## Data and security

Keep same environment Upstash authority/keyspace/TTL/Lua; no automatic TCP/CF-state migration. Catalog generated artifacts are deterministic offline inputs. Cloudflare build materializes ignored private ASSETS using Wiki delivery tooling; Vercel cleans projection and directly reads Data. Both verify identical raw hash/length/version/closure. Public applause registry likewise materializes from Content's permanent character identity baseline. ASSETS paths are not new public API.

Environment/config origins are typed explicit inputs; no business host fallback. Discord/application/session/readiness and HMAC materials keep their established separation. Runtime values are parsed with dotenv as Dashboard-visible Text/JSON in current operator tooling, never shell source/eval or Git. Public origin/domain changes never migrate old browser data implicitly.

## 6. Cache plane

vinext 1.4.3 official responseStoreAdapter(mode self-contained) owns independent environment CACHE_BODIES R2 and CACHE_METADATA SQLite Durable Object. Default entry disables Workers Cache so access/routing executes on every request; the generated ResponseStoreBinding and public immutable-image WikiImageBinding entries enable it. Store only admitted complete streamed public response after EOF. Dynamic/private/cold credentialed reads, Set-Cookie/failure/final no-store veto storage. Public static content may hit after gate execution without treating unrelated Cookie as new content identity; explicit public handlers can key query and keep Vary/credential rules.

Hashed search JSON and applause rankings use the default route mode so their explicit response policies reach the shared response stage. They do not set route-level revalidation: search resources retain one-year immutable caching, while rankings retain only the snapshot's remaining shared freshness (at most 11 seconds within the 15-second propagation budget). Invalid resource locators and rejected requests remain no-store.

Public browser policy and internal shared TTL/tags are separate. Hide internal headers; observe X-Vinext-Cache/X-Nextjs-Cache. Stored pages answer If-None-Match (304) and failed If-Match/If-Unmodified-Since (412) from their stored validator. Fresh successful Route Handler responses with store-generated ETags answer If-None-Match from the stored representation: 304 on a match, otherwise the full response. Application-owned validators, other handler preconditions and GET Range reach the handler; 206/304 never populate the complete key. ETag ownership is recorded at admission in an internal header and stripped from public responses; older unmarked entries retain handler validation. Invalidation updates durable data and edge store, with acknowledged failure throwing rather than false success. Preview Wiki/Workshop cache resources were enabled on 2026-10-12; Production buckets were precreated without Production deployment. Real Preview request/revalidation HIT→MISS→HIT evidence is separate from ongoing deployment authorization.

The `/modal/**` GET/HEAD RSC projection contains the complete public modal target;
background state and portrait display choices stay with the browser. Before framework
routing, the Worker canonicalizes only this internal transport to a full RSC request,
removing inherited interception, mounted-slot and navigation-state selectors and
recomputing `_rsc`. Locale cookies, credentials and other request headers remain.
The existing completed-response admission, private/dynamic vetoes, locale identity,
tagging and ISR regeneration remain authoritative. Other routes retain vinext's
contextual-slot cache restrictions. No application-owned cache is added.

### 6.1 Image delivery

UI imports a neutral image adapter: Vercel Next/image; Cloudflare Unpic responsive URL plus the Wiki endpoint/IMAGES binding/Workers Cache. Wiki and Workshop share the size candidates and URL protocol through `@daoyuan/ui/image/cloudflare`. Only immutable Catalog source mappings and canonical published Workshop release-image paths are transformable; no arbitrary URL proxy. Validate canonical source/size/format bounds before I/O and key cache by actual source/transform identity. Configured source origins, the image endpoint and platform transform/cache binding stay in Wiki. Catalog images use `DAOYUAN_ASSET_ORIGIN`; published Workshop images use `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN`, declared separately for Production and Preview in Wiki's Wrangler configuration. Draft/private images retain their authenticated delivery and never enter this public cache. Content/Data own Catalog image identity and deterministic source facts; Wiki browsing owns thumbnail prewarm state and selection behavior. Modal thumbnail prewarm is in `apps/wiki/src/features/modal` over the bound adapter's image requests, not a provider concern. Optimized bytes never alter canonical object/hash identity. Reject untrusted origins/paths/query/unsupported dimensions and preserve safe fallback/accessibility.

The default entry validates the image method and canonical URL before invoking the cached `WikiImageBinding` with a fresh anonymous GET. Non-GET requests, including HEAD, retain 405; malformed private image requests retain 400 and never reach the cache. On a miss, the existing handler fetches only the configured asset origin without redirects or client headers, requires an image response, and uses IMAGES to emit non-animated WebP at quality 75 with scale-down. Successful responses keep the one-year immutable browser/CDN policy and full-URL transform identity; validation, origin and transformation failures remain no-store. Other requests retain their original authentication headers and framework routing.

The gateway exposes the inner entry's optional `CF-Cache-Status` as `X-Wiki-Image-Cache`; the diagnostic header does not change request or cache identity. The local workerd/Images tests in `tooling/build/platform/wiki-image-worker.test.ts` cover transformations, rejection, failures and authentication forwarding. Miniflare does not simulate per-entry Workers Cache, so local repetition cannot prove an edge HIT.

Read-only edge verification uses an existing deployment and canonical image URL:

```sh
pnpm -s daoyuan verify image-cache --origin "$WIKI_ORIGIN" --image-url "$WIKI_IMAGE_URL"
```

The verifier requires a subsequent GET in the same POP with `X-Wiki-Image-Cache: HIT`, consistent bytes, public image access with invalid credentials, parameter/method rejection, and private no-store session responses. Missing trustworthy image HIT evidence fails verification; outer gateway `CF-Cache-Status`/`Age`, page `X-Vinext-Cache`, and local simulation are not substitutes. Cloudflare builds omit vinext `imagesOptimizer()` so the private Wiki endpoint remains the sole image transformation owner.

## Observability and delivery

Cloudflare Web Analytics replaces Vercel-only analytics/custom sampled modal events for this provider. Safe server monitoring keeps health vs protected production readiness distinct; Workflow/flags are not Wiki probes. Wrangler checked-in config and explicit ignored environment input own build/dry-run/deploy. `daoyuan deploy check --worker wiki` is non-writing; deploy/push/resource creation requires separate authorization. Ordinary build reads no deployment token or publishes CDN.

Verify Cloudflare production builds and graph/provider-exclusive closures (append Vercel artifact checks only with `DAOYUAN_VERIFY_VERCEL=true` or an explicit Vercel validation task), ASSETS bytes/search closure, real RSC/navigation/modal history/scroll, Auth and conditional/cache/Markdown headers, exact image rejection/cache, anonymous Scripts proxy and fail-closed disabled routes. Preserve remote state/schema and independent rollback; cache invalidation/rendering tests do not prove every region/device or production rollout.
