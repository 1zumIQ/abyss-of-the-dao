# Dependency patches

## Think submission turns

`@cloudflare/think@0.22.0` runs each submitted turn, such as a Workflow's
`step.prompt()`, from its `_cfRunSubmission` queue job, which awaited the whole
turn. The alarm that dispatched the job therefore stayed open for the turn's
length and bore all of its CPU and wall time. Every failed Production Script
Review of November 18 to 22 ended that way: five alarms passed the Worker's
60-second CPU limit and three the 15-minute alarm limit, and the Agents SDK
warned that the job had been dispatching for over 30 seconds
([#691](https://github.com/1zumIQ/abyss-of-the-dao/issues/691)).

The patch hands the turn off as Think's own recovery continuations do, through
the SDK's `dispatchChatRecoveryToHandoff`. The job returns once the turn's chat
Task is durably accepted, and the turn runs on as tracked alarm work under its
own keepAlive. Each 30-second heartbeat alarm is then a short invocation of its
own. A failure before the handoff stays the job's. After it, a reset is
recovered from the durable chat Task on the next wake, as before.
`packages/agent-runtime/src/think-submission.workerd.test.ts` runs the installed
Think in workerd. It checks that the alarm that starts a turn ends while the
turn runs, and that a turn whose object resets after the handoff still
completes. Upstream tracks the defect in
[cloudflare/agents#2699](https://github.com/cloudflare/agents/issues/2699);
Think's `main` still awaits the turn. Remove the patch when a Think release
returns from the job before the turn ends and that test passes without it.

## Base UI Toast resize measurement

`@base-ui/react@1.9.0` schedules Toast resize measurements through its existing
`useAnimationFrame` utility and cancels pending work during effect cleanup. Even
without explicit `flushSync`, the Toast store's synchronous subscription can commit
pending React layout work during ResizeObserver delivery, changing an ancestor
already measured in that cycle and causing WebKit loop errors. Initial and
MutationObserver measurements keep upstream behavior.
Remove after an upstream release provides equivalent behavior and the mobile
WebKit directory regression passes.

## Vinext 1.4.7

The [design and regression tracking document](../docs/development/vinext-patch-regression-tracking.md)
records each capability's original problem, Git provenance, retained boundaries,
cross-capability interactions, regression owners, and dated verification limits.

`vinext@1.4.7` carries fourteen repository-owned capabilities:

- Exit only active request scopes: HMR leaves inactive module-local AsyncLocalStorage instances in
  vinext’s global registry; nesting exits for every historical instance overflows the call stack.
  The regression registers 20,000 inactive stores and verifies async isolation and caller restoration.
- Resolve interception ownership from committed App Elements layout IDs.
- Resolve prefetch interception through the browser runtime; return no context until available.
  A prefetch whose captured source pathname is no longer current sends no context.
- Reuse prepared prefetch payloads whose mounted slots match the committed state.
- Key visited and seeded prefetch responses by their original request interception context;
  middleware-rewritten payload paths must not replace the identity used for lookup.
- Honor explicit provider cache policy for public Route Handlers that read their keyed URL/query.
  Retain their already-authored policy and tags after complete-body admission; page static proof,
  credentials, forced vetoes, Vary, Set-Cookie and stream-error checks stay authoritative.
  Keep the complete request identity for these handlers: upstream's new query-free identity
  assumes a handler reading its URL is never admitted. Metadata routes retain upstream keying.
- Cache directly matched Route Handlers at their original encoded pathname. Keep encoded/literal
  aliases isolated in both ISR and Response Store without changing the URL visible to handlers;
  route/parameter mismatches, rewrites and interception safeguards still veto unsafe sharing.
- Omit the dynamic `[locale]` value from client state keys, so a language `router.refresh()`
  reconciles the same page instead of remounting it. Route params and response cache
  identities keep the locale.
- Learn optimistic loading templates from the response's concrete route identity.
  Resolve rewritten targets from fresh prefetch metadata before reusing a skeleton,
  preventing hidden-locale URLs from borrowing another page's loader. Full prefetch
  consumption and direct dynamic-route template reuse retain their existing paths.
- Exclude resolved empty modal/default slot content from mounted-slot request context, looking
  through only React fragments and the framework's redirect/segment wrappers. Pending or rejected
  Flight nodes, arbitrary client components and nonempty slots remain contextual. Preserve slot
  payloads and navigation/history semantics; do not remove server-side mounted-slot cache vetoes.
- Commit the browser URL state before a restored history entry renders when that entry's URL was
  written through the History API (a shallow query update). Upstream renders the restored tree
  with the pathname and query cached from the page being left and corrects them afterwards, so
  `useSearchParams()` readers mounted with stale values: the Workshop directory returned in its
  default sort for one render and lost its scroll position. Router-owned entries keep upstream's
  snapshot path.
- Bypass the shared response stage for a loading-shell prefetch of a route without a main-tree
  loading boundary, and keep that response uncached. Upstream keeps such a request's router-state
  headers, so admission can never store it, yet looked it up on every prefetch: the Workshop
  directory, prefetched from Configurations, read one empty Response Store key per hover
  ([#677](https://github.com/1zumIQ/abyss-of-the-dao/issues/677)). Canonical loading shells, full
  navigation payloads and HTML keep their shared cache.
- Share only completed module loads across requests: route and intercept modules, and App
  initialization. workerd ties a dynamic `import()` to the request that starts it; in Production
  a canceled creator left the isolate's shared load pending despite `waitUntil()`, and every later
  request awaiting it failed ([#692](https://github.com/1zumIQ/abyss-of-the-dao/issues/692)). A
  request that finds a load incomplete runs its own imports, including the slot owner's default
  and the modules used to render a whole intercepting route.
- Leave framework spans free of exceptions and error status when route code throws a valid
  navigation signal. Metadata lookups still propagate the signal to the route handler.

Wiki also relies on unpatched vinext behaviour that an upgrade must re-verify: `cacheLife()`
outside a "use cache" scope keeps a render out of the response cache (the Wiki Datasets
section of the [Wiki runtime](../docs/architecture/wiki-cloudflare-runtime.md) names the check),
and a `force-dynamic` page bypasses the shared response stage before its lookup, which keeps the
landing redirect off the Response Store ([#676](https://github.com/1zumIQ/abyss-of-the-dao/issues/676);
`apps/wiki/src/app/[locale]/landing-cache.test.ts` runs the installed request stage and adapter).

Response caching and optimistic loading have separate eligibility rules. A loading-shell template
needs a real `LoadingBoundary` marker, the response's route identity and fresh resolved-target
metadata before a rewritten navigation can use it. Empty-slot classification does not relax
those checks. Ordinary prefetches without a loading boundary now return only the route tree,
without rendering layouts or storing a shell; do not restore the old cached-shell workaround.

Vinext 1.4.7 retires V15, `interception-source-response-vary`. Source middleware
runs in its own request context, so a locale-rewritten Gallery and its modal target
can negotiate different response headers. The installed request-stage Vary regression
covers this upstream behavior. [cloudflare/vinext#4650](https://github.com/cloudflare/vinext/pull/4650)

Vinext 1.4.3 retired `browser-search-params-identity`: upstream
[#4250](https://github.com/cloudflare/vinext/pull/4250) reads the committed browser query after
hydration while preserving hydration snapshot identity. It also retired `context-free-rsc-cache`:
upstream [#4253](https://github.com/cloudflare/vinext/pull/4253) normalizes rewritten RSC requests,
and [#4501](https://github.com/cloudflare/vinext/pull/4501) replaces no-loading-boundary shell
renders with the route-tree-only path. Locale, query and loading regressions remain.

Wiki and Workshop set `htmlLimitedBots: /.*/`, so metadata always renders in `<head>`. Vinext
streams body metadata as parser-inserted markup that React does not own, which leaves the
previous page's title and description behind after client navigation.

Vinext 1.3.0 owns the browser route-manifest projection and Route Handler `no-transform`
preservation that the 1.1.0 patch carried locally ([#190](https://github.com/1zumIQ/abyss-of-the-dao/issues/190)).
Optimistic loading-shell navigation still consumes route `paramNames` and layout `id`,
`patternParts`, and `rootBoundaryId`. Its regression tests execute the generated manifest module,
decode it as the browser does and pass it to the installed navigation consumers, in addition to
checking that server-only graph data stays out. Admission tests keep the Registry pointer and
search Route Handler byte, ETag and `no-transform` contracts against the upstream policy path.
Vinext 1.3.0 also fixed incomplete Flight-row buffering
([#191](https://github.com/1zumIQ/abyss-of-the-dao/issues/191)). The 1.4 series removes the
stylesheet-hint rewrite entirely ([#4242](https://github.com/cloudflare/vinext/pull/4242)); its
retired normalizer and the two tests dedicated to that transform are no longer retained.

Remove each capability only after an upstream release provides equivalent behavior and its
regression passes. The local capability manifest is installation metadata checked against the
lockfile-selected package, not a public or durable application format.

Vinext's request/response stages replace the old public middleware pass-through
patch. The request entry runs routing and access control on every request; the official
Response Store adapter owns shared response admission, persistent data caching, streaming
fill, and revalidation. Do not restore the old middleware helper, static RSC header patch,
or parallel-route implementation.

`@vinext/cloudflare@1.5.0` needs corrections at its existing store boundaries:
propagate a rejected edge invalidation (`edgePurgeAccepted: false`) to the existing caller
retry boundary. Both purge and SWR invalidation return an explicit acceptance result.
`backingStoreUpdated: false` alone is a valid empty match set, not an error. Vinext logs,
rather than rethrows, a failed CDN-adapter purge after the data cache is invalidated; the Response
Store's CDN adapter has no separate purge. Workshop awaits the data handler's invalidation
directly, so its rejection still reaches the existing retry boundary. The old direct
Workers Cache purge patch is removed because that adapter no longer owns these caches.
Conditional and Range headers are absent from the store key, so the adapter decides who answers
them ([#179](https://github.com/1zumIQ/abyss-of-the-dao/issues/179)). Pages, including App RSC
payloads, use the stored or rendered page as the selected representation (RFC 9110 section 13.2.2):
an unsatisfied `If-Match` (strong comparison) or `If-Unmodified-Since` answers 412; upstream's
page validation then answers a matching `If-None-Match`, including `*`, with 304 for GET and HEAD
without replacing the entry. Invalid or inapplicable conditions, `If-Range` without `Range`, and
`Range` (which a page ignores) receive the complete page. For Route Handlers and metadata routes,
the adapter records whether admission supplied an ETag before the store generates one
([#216](https://github.com/1zumIQ/abyss-of-the-dao/issues/216)). Fresh successful representations
with generated ETags answer `If-None-Match` with 304 on a match or the complete response otherwise.
This also reuses a newly regenerated response when the browser carries an expired revision's tag.
Application-owned validators, other handler preconditions and GET `Range` still reach the handler.
The ownership header stays internal; older unmarked entries keep handler validation. Stale and
edge `UPDATING` responses cannot validate a handler request from the store.
`Range` on HEAD and `If-Range` without `Range` are ignored for them too. Upstream excludes a
standalone 304 and a Range request's 206 from full-response admission. The patch excludes every 206, including one returned without a Range request. Regressions use the
installed adapters and substitute only storage/render stages; the Workshop Cloudflare preview
checks the same rows against the real Response Store's validator.

Staged response writes pass the render start time to the Response Store's existing
tag invalidation fence. A render that started before an invalidation cannot refill
a fresh entry after it. Stored HEAD responses preserve the GET representation's
authored length separately from the empty body stored for HEAD.

The capability manifest is current-only installation metadata: pnpm atomically installs
its package bytes, patch, and manifest from the lockfile. It is not shipped as application
storage or consumed from historical browser/Worker versions; mismatches require reinstalling.
Schema 21 identifies this release's fourteen capabilities. The [upgrade record](../docs/development/vinext-patch-regression-tracking.md#vinext-147-upgrade) records the three patch hashes and local verification.

See the [Wiki cache plane](../docs/architecture/wiki-cloudflare-runtime.md#6-cache-plane)
for the cache topology and deployment boundary.

## Workers Response Store purge acknowledgement

`@cloudflare/workers-response-store@1.1.5` acknowledged a scoped `purge()` from only the
tombstones that call created ([#755](https://github.com/1zumIQ/abyss-of-the-dao/issues/755)).
The Wiki and Workshop now use the patched 1.2.1 release pinned by `@vinext/cloudflare@1.5.0`. A scoped purge removes its matches' tag index in the same transaction. After an edge
refusal (code `1134`), a same-scope retry therefore matched nothing and returned
`edgePurgeAccepted: true` without an edge request, while the earlier tombstones waited for the
`CacheMetadata` alarm. Three other cases ended the same way:

- A partially refused purge: one refused 100-tag request left its whole 400-row group queued,
  including tags the edge had accepted, and every later group with it.
- A retry after some purged pages were stored again: it sent only the refilled keys.
- A purge whose R2 tombstone write failed: the retry succeeded while R2 still served the purged
  body.

The patch makes each shard's `CacheMetadata` settle its whole queue for every scoped `purge()`
and `invalidate()`. A settlement snapshots the shard's tombstone sequence when its first page
starts and covers everything queued up to it. Each Durable Object call writes up to 400 R2
updates. An inline flush can send up to 400 purges and 400 invalidations in batches of 100.
The binding requests pages until the snapshot is settled. With `purgeBatchWindow`, each page
confirms or schedules an alarm for its edge work, including when the caller matched no new rows.
An earlier alarm keeps its deadline. If scheduling succeeds, the caller returns success once all
R2 updates finish. If scheduling fails, the page flushes inline. R2 write failures propagate to
the caller. Queued pages with the same snapshot and deadline share their work. Pages run one at a
time, and the alarm's retry joins the same queue, so pages and the alarm never send a row twice at once. Two
paths can still repeat a row's edge update alongside a page: the store's write-failure
reconciliation (`invalidatePublishedRevision`), which still drains and purges one key outside the
queue, and an edge request abandoned after the 60-second timeout below, which may still be in
flight when a later page or the alarm resends its rows. Both repeat only an idempotent edge
update. Each accepted batch is recorded immediately. A refusal stops further batches of that
operation for this flush. The other operation still runs, so an unavailable purge endpoint cannot
starve invalidations. After a refusal, continuation pages finish outstanding R2 writes, and the
next settlement or alarm retries the remaining edge rows. An edge request unanswered after 60 seconds counts as refused. A shard with
nothing queued answers at once. The adapter correction
[A01](../docs/development/vinext-patch-regression-tracking.md#a01--propagate-unsuccessful-invalidation)
then throws on `false` to the existing caller retry boundary; no retry owner is added.
[A04](../docs/development/vinext-patch-regression-tracking.md#a04--settle-queued-response-store-tombstones-before-acknowledging)
records the design and its regression evidence.

Acknowledgement is shard-wide, not tag-precise: queued rows keep no tags of their own, so a call waits for,
and fails on, everything queued on its shard when it settles, including other scopes' refused
work. This deliberately departs from upstream's snapshot-only draining (its end-to-end case
"purge only drains R2 and edge work from its snapshot"). The data cache's read path makes one
such call: when a stored data entry fails to deserialize, `@vinext/cloudflare` awaits a
`pathPrefixes` purge of it during the render. That read now waits for the shard's settlement and
can hold the render while a large backlog settles; the handler still treats a failure as a miss.
It needs a corrupt entry of the same version, so it has no separate path. `purgeEverything`,
which no application calls, keeps upstream's acknowledgement, except that an R2 drain failure
now throws without first sending the drained rows' edge purges; the alarm retries them.
Miniflare provides no `ctx.cache`, so locally every purge on a store fails once one purge with
matches has run there. Local workerd enforces neither the per-invocation subrequest budget nor
the service-binding invocation cap, so the page bound has no local test, and whether that cap
counts the object's loopback calls to `ResponseStoreBinding` is not verified. Alarm and inline
serialization, a call joining another call's queued page, the 60-second edge timeout and
`purgeEverything`'s change on an R2 drain failure have no test either; A04 gives the reasons.

Upstream purges each matched response at the edge by its own `runtime-cache-<key hash>` tag, 100
tags per request. `ctx.cache.purge()` always has the Free plan's purge rate limit: a burst of 25
requests, then 5 a minute, shared by every purge and invalidation. A Production Wiki page
refresh on December 4 settled twelve 400-row pages, roughly 4,500 stored responses and 45
requests. The edge accepted 30, then refused with code `1134`. The refresh alarm failed six
attempts over about eight minutes while the rest trickled through
([#123](https://github.com/1zumIQ/abyss-of-the-dao/issues/123)). The patch therefore lets a
scoped tag purge stand in for its matches at the edge. Each response's edge copy carries its
cache tags in `Cache-Tag` (the binding and `CacheMetadata` read the same list from
`edge-cache-tags.js`). `purgeMatching` records which of the purge's own tags those copies carry,
taken greedily while each covers at least two responses not yet covered. It queues the
covered rows with the call's tombstone sequence, and keeps the tags in
`pending_edge_tag_purges`. Every flush, inline or from the alarm, sends a call's tags, at most
100 per request and four requests per flush, once every row they cover has its R2 tombstone.
It records each accepted request at once and marks the rows when the last one is accepted.
A refused tag purge ends that flush's purges, as a refused per-response request does. The rows
then wait for the next settlement or alarm to resend the tags, never one tag per response.
Uncovered responses keep their own tag. These include copies whose header dropped the tag as
unprintable or past 16 KiB, and every match of a `pathPrefixes` purge or stale invalidation.
A covered row that a later purge, invalidation or replacement queues again is no longer
covered and gets per-response handling. A tag purge also evicts copies stored again after
the purge, which then refill from R2. One R2 tombstone that keeps failing now also holds back
the edge purge of every row covered with it. Before, the other rows' per-response requests
went out.

A refused inline replacement purge on a `put` queues nothing outside `purgeBatchWindow`, so the
old edge copy can outlive it. Before this change a later per-response purge of the key also
evicted that copy. A tag purge now does so only if the old copy carried the tag. The Wiki and
Workshop derive tags from the route, so a key's copies carry the same tags.

`apps/wiki/tooling/build/vinext/response-store-purge-retry.test.ts` runs the installed store in
workerd with real SQLite metadata and R2 and a stubbed edge. Remove the purge correction when an upstream
release no longer acknowledges a purge or invalidate while earlier tombstones are queued in R2 or
at the edge, never lets concurrent settlements or alarm retries send a queued row twice at once,
keeps each Durable Object call bounded, purges the edge for a tag purge in about one request per
100 of its tags rather than per 100 matched responses, and passes that test without the patch.

The same patch also scopes reads and writes to their binding invocation and
includes the revision in active R2 object bytes. A missing marker or a
truncated revision prefix is a cache miss. See the retirement criteria in
[A05](../docs/development/vinext-patch-regression-tracking.md#a05--isolate-response-store-io-and-fence-r2-revisions).

## zod size bounds before elements

`zod@4.4.3` backports [colinhacks/zod#6652](https://github.com/colinhacks/zod/pull/6652)
(commit `a0ebf970`) for `GHSA-mrhx-c7xc-m3w5`: an array, set or map that exceeds a leading
`.max()`, `.length()` or `.size()` bound is rejected with that bound's issue before any element
is parsed, instead of collecting one issue per failing element. The upstream compiled-parser
change has no counterpart in 4.4.3. As upstream, that issue aborts its schema, so a plain `z.union`
reports the rejection as `invalid_union` containing the bound's `too_big`; objects, optionals and
discriminated unions still report `too_big` directly. The catalog pins zod exactly and an override routes the
vulnerable transitive 4.1.11 to this version; other copies already use a fixed upstream release.

Upstream ships the fix only in 4.6.6 and later, which also measure string `min`/`max`/`length` in
code points instead of UTF-16 units. Remove this patch, its override and the audit exception
together when the repository adopts a patched zod release with an audited UTF-16 to code-point
migration and the development `vercel` CLI no longer resolves the unpatched zod 3.22.4, which the
same advisory-wide exception also hides.

## Picomatch repeated extglobs

Both locked versions, `picomatch@2.3.2` and `picomatch@4.0.7`, reuse the
parser's safe fallback when a repeated extglob contains an unbounded wildcard
token ([CVE-2026-112366](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)).
The parser keeps existing safe character-class reductions and otherwise treats
the group as literal text. Ordinary globs, escaped stars, and repeated groups
without unbounded wildcard tokens keep their existing behavior.

The advisory remains associated with the published version numbers, so the
audit exception covers the two locally patched versions. Remove the patches
and the exception once both dependency paths use fixed releases.

## Orama token threshold counting

`@orama/orama@3.1.18` counts each query token at most once per document and property for
threshold matching in `search()` of the browser, CommonJS, Deno and ESM component builds. Each
token's expanded dictionary words still contribute to scores, but they record matches in a
per-token map that adds one count per document and property afterward, instead of incrementing
the shared keyword match count once per expanded word. Upstream treats the number of prefix
expansions as query-token coverage, so a document matching two expansions of one token could
satisfy a missing token, one cause of unrelated characters in catalog search for `双修`.
Introduced by `38b8d4134` with the [Catalog search fusion specification](../docs/compose/spec/catalog-search-fusion.md);
`packages/search/src/orama-count.test.ts` covers the counting.
Remove after an upstream release counts distinct query tokens for threshold matching and that
test passes without the patch.

## decode-named-character-reference in Workers

`decode-named-character-reference@1.3.0` maps its `browser` export condition to `./index.js`
instead of `./index.dom.js`. The DOM implementation calls `document.createElement` when the
module loads, and browser-condition bundles include Web Workers, where `document` does not
exist; the DOM-free implementation is the one the package already selects for `worker` and
`workerd`. Introduced by `84a2f7895` (`fix(workshop): start local preview worker`).
Remove after an upstream release stops selecting a `document`-dependent module under the
`browser` condition and the Workshop local preview worker starts without the patch.

## React Hooks lint compiler output

`eslint-plugin-react-hooks@7.1.1` passes `cloneInputAst: false` and `code: false` to the React
Compiler's `transformFromAstSync` call in both the development and production lint bundles.
Each transform receives a fresh, locally owned AST and the plugin discards the printed output, so
skipping the clone and Babel code generation preserves diagnostics while reducing lint time.
Introduced by `1b4d02286`; [native linting](../docs/development/native-linting.md) records the
measurements.
Remove when the upstream lint path skips these same unused steps.
