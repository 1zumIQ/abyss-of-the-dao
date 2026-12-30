# Vinext patch design and regression tracking

## Scope and reviewed baseline

This document tracks why each retained vinext patch exists, which behavior owns
the fix, how later changes interact with it, and what must pass before changing
or retiring it. It covers all fourteen capabilities in the installed vinext
manifest, the five capabilities retired through 1.4.7, the adjacent
Cloudflare adapter and Response Store corrections (A01–A07), and the related metadata configuration. The [dependency patch index][patch-index] remains the short inventory;
the [Wiki runtime specification][wiki-runtime] owns deployment and cache topology.

### Vinext 1.4.8 upgrade

On 2026-12-11 the patches were rebased onto Vinext 1.4.8 and the Cloudflare
adapter 1.5.1, both published on 2026-12-07. The adapter requires Vinext 1.4.8
and still pins Response Store 1.2.1, the latest release, so the
[Response Store patch][rs-patch] is unchanged. The installation manifest retains
the same fourteen capabilities. Neither release provides a retained capability,
so none is retired.

| Upstream change | Effect on the patches |
| --- | --- |
| A final-response veto recorded while the body streams keeps the response private ([#4960][upstream-4960]) | Adds an early return where V07 returns a Handler's preserved policy |
| An intercept's `force-dynamic` no longer applies to direct loads of its owner ([#4961][upstream-4961]) | The request stage computes `forceDynamic` just above V10's cache-path lines |
| Cached response bodies are sent without being read in JavaScript ([#4976][upstream-4976]) | HIT responses pass the request method to `publicResponse`, the function A02 and A03 patch |
| A data entry that a newer build cannot replay is expired instead of failing its regeneration ([#5003][upstream-5003]) | None. The App response-stage protocol also moves from 13 to 14, so invocations stored by the 1.4.7 build are refused after deployment, as another build ID already was. Their data entries now expire and are recomputed |
| Fully buffered responses and deduplicated fetches no longer keep their request alive on workerd ([#4944][upstream-4944], [#4941][upstream-4941]) | None |
| Navigation transition types reach view transitions (#4962) | Reorders the navigation shim imports that V01 and V02 change |

The new patches were generated from pristine and patched package trees. Every
hunk applies at its recorded line, which pnpm's exact-context rule requires: it
allows no fuzz and at most 20 lines of offset. Apart from the merge decisions
below and the manifest version, both patches change the same lines as their
1.4.7 and 1.5.0 predecessors. The other hunks only moved by up to 18 lines.

| Re-created hunk | Capability | Cause | Resolution |
| --- | --- | --- | --- |
| Three hunks in `dist/entries/app-rsc-entry.js` | V18 | Upstream code moved them 40–42 lines, beyond pnpm's offset limit | Unchanged content |
| Cache path in `dist/server/app-rsc-handler.js` | V10 | #4961 inserted `activeInterception` and `forceDynamic` into the context | Upstream's two lines stay above V10's |
| Captured `app-route` response in `dist/server/cacheability-request.js` | V07 | #4960 returns without shared policy at the same point | Upstream's `finalResponseVetoReason` return runs before V07's `preserveProviderPolicy` return. In the other order, a veto recorded while an explicit-policy Handler streams would not keep its response private, which V07 excludes |
| Imports in `dist/shims/app-router-navigation.js` | V01, V02 | Upstream reordered and added imports | Same import changes |
| `dist/daoyuan-patches.json` | Manifest | Release | Version 1.4.8 and the required capabilities |
| Import in `dist/cache/response-store-adapter.worker.js` | A02 | #4976 changed the adjacent import | Same `evaluateStaticPreconditions` import |
| `publicResponse` in the same file | A03 | The function gained a `requestMethod` parameter | The parameter stays; the HEAD length restore is unchanged |
| Stored-page lookup in the same file | A02 | #4976 passes `false, request.method` to the stored HIT responses | `answerStored(stored)` and the generated-ETag 304 branch pass the same arguments, so a HEAD HIT records no response-start span, as upstream's HITs do |

| Installed patch | SHA-256 |
| --- | --- |
| [Vinext 1.4.8][vinext-patch] | `a259659d2066c0429af24d135e89950a7ae3ee9b94cef11c954a8a17f02d8e2b` |
| [Cloudflare adapter 1.5.1][cf-patch] | `23b30de87cff59e72a675d4e567853f65ddbef6c05d3bfb1d1abfff6a9707f77` |
| [Response Store 1.2.1][rs-patch] | `919dc4b49ceddacfbe3649d9ec9a9d41ddbfb6f3d23fa3e5402926c41afc731a` |

Verification repeats the checks of the 1.4.7 upgrade below. Because #4961
changes how `forceDynamic` is derived, the landing redirect and public JSON route
tests are part of it; the release's metadata fixes change rendered head output,
so the Wiki and Workshop head assertions are too.

| Local verification on the upgraded packages (2026-12-11) | Result |
| --- | --- |
| Installation | pnpm 11.29.1 applied both patches and verified the original 1.4.8 manifest before the metadata simplification. The lockfile now holds one vinext instance instead of two. `pnpm verify:runtime` passed and `pnpm peers check` found no peer issues. |
| Production audit | `pnpm audit --prod --audit-level high` exited 0 with five moderate advisories and one ignored high advisory. |
| Focused suites | All 219 tests in the 18 files under `apps/wiki/tooling/build/vinext`, including the Response Store purge and concurrency cases, passed. 1.4.8 removed `renderMetadataToHtml`'s pathname parameter, because it resolves each URL against `metadataBase` when it resolves the metadata; the Workshop metadata test dropped the argument and its canonical and `hreflang` assertions pass unchanged. |
| Repository checks and Cloudflare build | `pnpm check` passed 130 static tasks and 72 test tasks, and all six `pnpm build:cloudflare` tasks passed. The build emitted the same diagnostic classes as on 1.4.7. |
| Built-Worker browser selections | Not run here; the local `pnpm verify:local` gate runs the [reproduction entrypoints](#reproduction-entrypoints). |

### Vinext 1.4.7 upgrade

On 2026-12-02, [#753](https://github.com/1zumIQ/abyss-of-the-dao/issues/753)
moved the three workspace consumers to Vinext 1.4.7 and the Cloudflare
adapter to 1.5.0. The adapter pins Response Store 1.2.1. Installation schema 21
retains fourteen framework capabilities, including V17–V19. Upstream now owns V15.
The App Router navigation shim checks decoded slot identities and resolves
prefetch context from the committed source. Optimistic templates check the
response's route graph ID before reusing the resolved route.

| Installed patch | SHA-256 |
| --- | --- |
| Vinext 1.4.7 (`vinext@1.4.7.patch`) | `35bceb4a42e70742c94dfc1ca108c70fb06d8d224d73baf681d2913fe2bdbdaa` |
| Cloudflare adapter 1.5.0 (`@vinext__cloudflare@1.5.0.patch`) | `53fc8e069e7f4951be604eb9eb4eebf738bac14deb637eeea464adf2a44c602f` |
| [Response Store 1.2.1][rs-patch] | `ae050415fd44c5557fef05d4739daf3f1504bd72dea41f4d9ba0ea7e1e36b6d1` |

Local verification passed all 209 tests in the 19 focused Wiki files and all
four Workshop directory prefetch tests. These include the upstream Vary behavior,
the new intercept loaders, and A01–A05. The batched purge case uses real local
R2 and SQLite with a controlled edge response.

| Local verification on the upgraded packages | Result |
| --- | --- |
| Installation | All 29 patched files matched the installed package bytes. `pnpm verify:runtime` passed and `pnpm peers check` found no peer issues. |
| Production audit | `pnpm audit:prod` exited 0 under the repository policy. It reported five moderate advisories and one ignored high advisory. |
| Repository checks and Cloudflare build | `pnpm check` passed 126 static tasks and 65 test tasks. All six `pnpm build:cloudflare` tasks passed. Vite and Rolldown still emitted diagnostics also seen on 1.4.3, including the native config loader, sourcemaps, CSS filename conflicts, ineffective dynamic imports and chunk size. |
| Preview Wiki Worker, KV catalog | Four built-cache Playwright tests passed. The same new Lore URL returned a no-store 503 with its catalog missing from KV, a no-store 404 with the old catalog and 200 with its published body after the catalog pointer advanced, all within one Worker run. |
| Preview Wiki Worker, multi-version assets | The 24 Chromium cases selected below passed, including Gallery modal open and reopen in English and Chinese, locale switching, prefetch reuse and scroll behavior. The Gallery owns its loading UI inside the page. Its tree-only prefetch keeps the scrolled Changelog visible until navigation commits. |
| Built Workshop Worker | Public HTTP and conditional checks passed against the signed Registry fixture. All 25 selected browser cases passed, with 25 project-specific skips. Back restored the selected sort and the recorded nonzero directory scroll position. |

## Identity and ownership rules

Several fixes deliberately use different identities. Combining them must preserve
their separate responsibilities:

| Responsibility | Identity or authority | Prohibited conflation |
| --- | --- | --- |
| Client visited/prefetch response lookup | Original request URL and request interception context, with mounted-slot compatibility | Replacing the request context with a middleware-rewritten payload context |
| Shared response admission and storage | Framework-normalized request, resolved locale, representation, and existing response proof | Treating HTML, full RSC, and a loading shell as interchangeable, or dropping locale from response identity |
| Optimistic loading template ownership | Actual route carried by the response; fresh resolved-target metadata for rewritten navigation | Inferring the skeleton owner from an ambiguous public URL |
| React client state continuity | Semantic segment keys, omitting only the dynamic `locale` value | Removing language from server params or response cache keys |
| Route interception | Committed layout ownership and the navigation runtime | Inferring ownership from URL shape or slot visibility alone |
| Cache fill and invalidation | Existing Response Store, completed-response admission, existing tag/path invalidation callers | Adding an application cache or a second retry/purge owner |

The request entry continues to execute access control and routing before shared
response lookup. A successfully cached shell does not by itself authorize an
optimistic transition. Without a real `LoadingBoundary` marker, a loading-shell
response cannot become a loading template. A valid template still has to satisfy
route identity and existing layout/segment preservation checks.

## Vinext capability registry

The identifiers retain their original numbering. V04, V05, V09, V11 and V15 are
retired. The other fourteen match the installed manifest. Unless an upgrade note says
otherwise, “Interaction” describes the combined UI loading fix and the
context-free RSC/empty-slot changes reviewed on 2026-10-18.

### V01 — `mounted-slot-prefetch-compatibility`

- **Origin:** `c96dd8a7c` introduced the prepared-payload compatibility path on
  vinext beta5; `a2653ae5e` carried it into the 1.1.0 Response Store baseline.
- **Original problem:** A prefetch's recorded mounted-slot header can differ from
  the slots revealed after decoding. Rejecting solely on the header discards a
  usable payload and causes another RSC request.
- **Design and owner:** `dist/shims/app-router-navigation.js` first retains the existing
  header comparisons, then compares the prepared payload's mounted-slot set.
  Equality remains required; this is not unconditional prefetch reuse.
- **Interaction:** V14 improves the classification of genuinely empty prepared
  slots. Nonempty, unknown, or unresolved content still constrains reuse. V13's
  metadata lookup uses the same compatibility boundary without consuming a shell.
- **Regression evidence:** [Prepared-prefetch tests][prefetch-tests] cover matching,
  mismatching, and empty wrapped slots. [Modal navigation][modal-tests] and
  [scroll/navigation tests][scroll-tests] cover opening, history, and reopening
  without another target RSC fetch.

### V02 — `prefetch-interception-context`

- **Origin:** Runtime delegation began in `c96dd8a7c`; the retained beta9 design
  in `c249b4497` removes independent fallback inference before runtime ownership
  is available. It was retained by `a2653ae5e` and ported to 1.3.0.
- **Original problem:** Prefetch and click navigation could derive different
  interception contexts for the same link, preventing reuse or selecting the
  wrong route behavior.
- **Design and owner:** `dist/server/app-browser-entry.js` exposes the existing
  navigation request-state calculation through the runtime;
  `dist/shims/app-router-navigation.js` consumes it. Missing runtime ownership produces no
  inferred interception context. Runtime validation and declarations include the hook.
  Vinext 1.3.0 captures the source pathname before its asynchronous manifest load;
  1.4.7 captures the interception source from the committed tree when available.
  The hook answers only while that source is still current and
  otherwise sends no context, so the prefetch key matches what navigation sends.
- **Interaction:** Shared-cache normalization still rejects actual interception
  context/IDs. Empty-slot classification does not replace this context resolver.
- **Regression evidence:** [Interception ownership tests][interception-tests]
  include pre-bootstrap behavior; [Gallery modal routing][modal-tests] exercises
  the real request context across target and background changes.

### V03 — `route-group-interception-ownership`

- **Origin:** `6903bf584` added ownership checks; `ef9e25780` changed the evidence
  from a manifest lookup by route ID to committed App Elements layout IDs.
- **Original problem:** Route groups are absent from public URLs. Path matching
  alone can incorrectly apply a modal interception outside its owning layout,
  including ordinary Lore navigation.
- **Design and owner:** `dist/server/app-browser-interception-context.js` checks
  the current layout IDs in both ordinary and middleware-rewrite matching.
  Ownerless interceptions retain their existing behavior.
- **Interaction:** V14 can remove an empty mounted-slot header, but does not remove
  the committed layout or weaken interception ownership. V11 retains both
  interception-context and interception-ID exclusions.
- **Regression evidence:** [Ownership tests][interception-tests] distinguish inside,
  outside, rewritten, and ownerless cases; [Wiki prefetch regressions][budget-tests]
  and [modal routing][modal-tests] cover ordinary and intercepted navigation.

### V06 — `active-request-scope-exit`

- **Origin:** `56ce9f0b8` added the fix to beta9; `a2653ae5e` retained it for 1.1.0,
  and the 1.3.0 port keeps the same hunk.
- **Original problem:** HMR leaves inactive module-local AsyncLocalStorage stores
  in the global registry. Nesting an exit for every historical store overflows
  the call stack.
- **Design and owner:** `dist/shims/internal/als-registry.js` exits only stores
  with a currently entered value. Caller restoration and asynchronous isolation
  remain owned by AsyncLocalStorage.
- **Interaction:** No changes to this hunk or request-scope ownership.
- **Regression evidence:** [Request-scope tests][scope-tests] register 20,000
  inactive stores and verify asynchronous isolation and caller restoration.

### V07 — `explicit-route-provider-cache-policy`

- **Origin:** `a2653ae5e` introduced the 1.1.0 adaptation. `10cc122ee` also restored
  eligibility at the affected Wiki public JSON route owners.
- **Original problem:** A public Route Handler reading its keyed URL/query can be
  classified as dynamic even though it explicitly declares a shared policy.
  Replacing its authored policy can also lose the intended TTL or tags.
- **Design and owner:** `dist/server/cacheability-request.js` honors the explicit
  public provider outcome for `app-route` responses. The exception does not apply
  to page static proof. Credentials, forced-dynamic reasons, unsafe Vary,
  Set-Cookie, final vetoes, failures, and clean EOF remain authoritative.
- **Interaction:** V11 is an App-page request normalization change; it does not
  expand the Handler exception or grant shared caching to private pages.
  Since 1.4.3, Handler dispatch keeps the complete request cache identity rather
  than upstream's query-free identity ([#4445](https://github.com/cloudflare/vinext/pull/4445)),
  which assumes a handler reading its URL is never admitted; applying it would
  conflate different queries. Metadata dispatch remains upstream-owned.
  Since 1.4.8, upstream returns a captured Handler body without shared policy
  when a final-response veto was recorded while it streamed ([#4960][upstream-4960]).
  That return precedes the preserved provider policy, so such a veto stays authoritative.
- **Regression evidence:** [Admission tests][admission-tests], [encoded Handler
  tests][encoded-tests], and [public JSON route tests][json-tests] retain policy,
  invalid-input, private-response, method, and query coverage.

### V08 — `request-interception-cache-identity`

- **Origin:** `c59a78e78`, with the public/internal context mismatch recorded in
  that commit's implementation lineage.
- **Original problem:** Lookup used a public context such as `/v53`, while the
  payload carried `/en/v53`; storing under the payload context caused later misses.
- **Design and owner:** `resolveVisitedResponseInterceptionContext` in
  `dist/server/app-elements.js` prefers the request context and falls back to the
  payload context only when the request provides none.
- **Interaction:** V14 changes another function in this file, but preserves this
  rule. V13 intentionally uses response route identity for skeleton ownership;
  that separate decision must not replace the response-cache lookup identity.
- **Regression evidence:** [Gallery modal routing][modal-tests] covers changed
  source contexts; [reopening/history checks][scroll-tests] retain response reuse.

### V10 — `encoded-route-handler-cache-identity`

- **Origin:** `10cc122ee`.
- **Original problem:** A legal encoded pathname can resolve to the same Handler
  and decoded params while remaining observably different to the Handler.
  Rejecting all such paths loses caching; coalescing their raw URLs can return
  the wrong representation.
- **Design and owner:** `dist/server/app-rsc-handler.js` permits the verified
  direct-Handler case while retaining the original request pathname as ISR and
  Response Store identity. Route/param mismatches, rewrites, and interceptions
  still prevent unsafe sharing.
- **Interaction:** The new normalization hunk in this file only handles App pages.
  The Handler correction and its original-URL semantics remain unchanged.
  Since 1.4.8 the request stage derives `forceDynamic` from the active interception
  just above this correction ([#4961][upstream-4961]); the Handler cache path is unaffected.
- **Regression evidence:** [Encoded Handler tests][encoded-tests] distinguish
  literal, encoded, percent-case and query variants, malformed encodings,
  response vetoes, ISR keys, and Handler conditional/Range bypasses.

### V12 — `locale-independent-client-state`

- **Origin:** `d3af712d2`; equivalent commits also appear on other local branches.
- **Original problem:** A language `router.refresh()` changed the hidden `[locale]`
  segment key and remounted the same logical page, closing Settings, resetting
  inputs and re-entering loading states.
- **Design and owner:** `dist/server/app-page-segment-state.js` omits only the value
  of the dynamic `locale` segment from client state keys. Server params and
  response cache identities retain the locale.
- **Interaction:** V11 retains resolved-language response identity. V13 retains
  existing semantic layout/segment preservation checks during optimistic loading.
  A navigation between languages also keeps the mounted `[locale]` layout and its
  props, so the client reads the rendered locale from the route params
  (`RouteLocaleProvider` in `packages/i18n/src/address.tsx`).
- **Regression evidence:** [Locale tests][locale-tests] verify first-response
  language without JavaScript, retained Settings/input state, and language through
  back/forward/reload and a navigation that changes it. [Locale/cache tests][locale-cache-tests] verify storage isolation.

### V13 — `optimistic-loading-route-identity`

- **Origin:** UI commit `6646c0251`, integrated into this branch by `b30a488eb`.
- **Original problem:** Matching a hidden-locale public URL against internal route
  patterns can assign a prefetched response to another route's loading template.
  A subsequent navigation can display the wrong skeleton while its response is pending.
- **Design and owner:** `dist/server/app-optimistic-routing.js` learns ownership
  and template params from the response's concrete route, so hidden locale rewrites
  do not shift the params used to rebind layout state to another version.
  `app-browser-entry.js` learns from the
  original public request once per entry and requires resolved metadata before
  reusing a rewritten template. `peekPrefetchedRenderedHref` reads fresh,
  non-redirecting prefetch metadata without consuming a loading-only response.
  Direct dynamic-route reuse and full-prefetch consumption keep their existing paths.
- **Interaction:** V11/V14 make more valid context-free prefetches reusable, so
  correct template ownership is essential. The merge retained all UI runtime
  patch sections and its regression files unchanged while composing the cache fix.
- **Regression evidence:** [Manifest tests][manifest-tests] retain direct dynamic
  template reuse and hidden-locale cross-version layout rebinding through the
  upstream-decoded manifest. [Prefetch tests][prefetch-tests] reject stale/redirected metadata
  and avoid consuming shells. [Workshop built-artifact tests][workshop-browser-tests]
  cover early Configuration loading, completed prefetch reuse, and retaining admin
  content while unresolved Review loads. [Wiki tests][budget-tests] prevent a
  prefetched Fortune shell from replacing an unresolved Lore route; [Gallery
  loading tests][scroll-tests] verify the correct early skeleton and scroll geometry.

### V14 — `empty-slot-cache-context`

- **Origin:** Reviewed 2026-10-18 working changes; not yet committed at this baseline.
- **Original problem:** A default/catch-all modal returning `null` is transported
  inside framework boundary objects. Treating every non-null outer object as
  mounted made ordinary Gallery/Changelog requests carry slot context and remain no-store.
- **Design and owner:** `getMountedSlotIds` in `dist/server/app-elements.js` looks
  through resolved Flight lazy nodes, fragments, RedirectBoundary and
  BfcacheSegmentBoundary. Empty React values do not create mounted context.
  Arbitrary components, nonempty elements, and pending/rejected nodes remain contextual.
- **Interaction:** This only classifies request context; it does not mutate the
  slot payload, execute arbitrary client components, or remove server-side slot
  read/write vetoes. Render errors still follow the original render path. V01's
  compatibility checks and V03's ownership checks remain independent protections.
- **Regression evidence:** [Prepared-prefetch tests][prefetch-tests] cover empty
  framework wrappers, client-owned content, nonempty elements and unresolved lazy
  components. [Built browser tests][budget-tests] cover open/switch/close context;
  [modal history][modal-tests] and [scroll checks][scroll-tests] preserve background,
  reopening, optimistic modal surfaces and back/forward behavior.

### V16 — `external-history-restore-url-state`

- **Origin:** 2026-11-12, from the Workshop directory flickering and jumping on
  return from a package page after its sort was changed.
- **Original problem:** nuqs writes shallow query updates with
  `history.replaceState`, which makes the entry an external history entry that
  claims the live tree. On Back, `restoreHistoryStateSnapshot` renders that
  entry's tree synchronously and only afterwards commits the browser URL to the
  navigation store. External entries do not activate the render snapshot, so
  `usePathname()` and `useSearchParams()` read the store, which still holds the
  URL of the page being left. The directory therefore mounted with an empty
  query: default sort for one render, a second render in the saved sort, and a
  scroll position restored against the first layout.
- **Design and owner:** `dist/server/app-browser-entry.js` commits the URL state
  inside the restore's `beforeCommit` for external entries, before the restored
  tree is dispatched. It passes `releaseSnapshot: false`, as the existing commit
  after the render does, so snapshot accounting is unchanged. Router-owned
  entries keep the upstream render-snapshot path.
- **Interaction:** None with the cache and interception capabilities. V12 still
  decides whether a restored page remounts.
- **Regression evidence:** The [Workshop public directory test][public-directory-tests]
  changes the sort in place, opens a package page, goes back, and requires
  every committed render of the sort control after the return to show the
  chosen sort. A frame-sampled local run on 2026-11-12 showed one painted frame
  on return with the saved sort, columns and scroll position.

### V17 — `contextual-loading-shell-cache-bypass`

- **Origin:** 2026-11-21, from Production R2 evidence in [#677][issue-677]: a
  Workshop directory loading-shell prefetch from Configurations read one empty
  Response Store key on every hover and never wrote it.
- **Original problem:** A full prefetch also requests the target's loading
  shell. When the target has no main-tree loading boundary
  (`canUseCanonicalLoadingShell` false), the request stage does not canonicalize
  that request, so it keeps `Next-Router-State-Tree`, `Next-Url` and the state
  fingerprint. Completed-response admission then has no request identity and
  denies storage, yet the request stage still chose the shared stage, and the
  adapter looked the response up first.
- **Design and owner:** `dist/server/app-rsc-handler.js` chooses `bypass` for an
  App-page RSC loading-shell request of such a route, before the adapter's
  lookup, and marks the response never-cacheable as for other contextual
  bypasses. The bypassed render would otherwise carry the route's
  `s-maxage` policy. The router payload and its request-scoped headers are
  unchanged.
- **Interaction:** Canonical loading shells (routes with a loading boundary),
  full navigation payloads and HTML keep their shared admission, locale identity
  and V13 template rules. The Wiki landing redirect's separate bypass is
  application segment config (`dynamic = 'force-dynamic'`, [#676][issue-676]), not
  this capability.
- **Regression evidence:** The [Workshop directory prefetch test][directory-prefetch-tests]
  runs the real Proxy, request stage and Response Store adapter: two
  Configurations-to-directory shell prefetches per locale perform no store
  operation and stay `no-store`, while directory navigation and the canonical
  Configurations shell still go MISS then HIT.

### V18 — `request-owned-module-loads`

- **Origin:** 2026-11-22, from Production Sentry and Workers evidence in
  [#692][issue-692] and [#698][issue-698].
- **Original problem:** Vinext memoizes App initialization (`__ensureInstrumentation`,
  which imports the middleware and, in the response entry, the root modules) and
  each route's and intercept's lazy module imports as one in-flight promise for
  the isolate, and keeps the creating request alive with `waitUntil()`
  (upstream [#4024][upstream-4024]). In Production that did not keep the
  creator's imports alive. A `/v55/lore` RSC request canceled after 53 ms left
  `route.__loading` pending; `/v53/lore`, the same route, awaited it 2.5 s later
  and failed with workerd's "This promise was created by a request that has
  since ended" exception at `ensureRouteLoaded`. In Singapore a character embed
  canceled after 19 ms was followed by five embed 500s, each in about 13 ms and
  3 ms CPU at the request stage's `await __ensureInstrumentation(ctx)`. A runtime
  without workerd's orphaned-await rejection hangs instead.
- **Design and owner:** `dist/server/app-route-module-loader.js` and the App entry
  generator in `dist/entries/app-rsc-entry.js` share only completed loads: assigned
  module namespaces, the route's `__loaded` flag and an `__applicationInitialized`
  flag. A request that finds a load incomplete runs its own imports. The module
  registry evaluates each module once, so concurrent requests receive the same
  namespaces; in the response entry the first to finish assigns the derived root
  state. These loaders no longer use `shareIsolatePromise`, and intercept load
  state keeps only loaded modules.
- **Interaction:** `ensureInstrumentationRegistered` still shares `register()`,
  which Next.js runs once per process; the Wiki defines none. vinext's other
  `shareIsolatePromise` memos (client-reference preload, plugin-rsc's SSR client
  require, server references, the cache handler, ISR coalescing, `next/og`,
  `next/dynamic` and hybrid Pages initialization) keep upstream's `waitUntil()`
  approach: no Production event names them yet. Extend this capability to one
  when the same exception does. Application state follows the same rule at its
  own owners ([Wiki runtime][wiki-runtime]).
- **Regression evidence:** The [module-load tests][module-load-tests] run the
  installed loader with a first import that never settles, as when its request
  ended, and require the next request's route, intercept page, not-found and
  layout loads to complete. All four timed out on unpatched 1.4.3. The 1.4.7
  suite also covers an intercept owner's default and whole-intercepting-route slot
  hydration. A loaded route is shared without importing again.

### V19 — `navigation-signal-tracing`

A missing Workshop package calls `notFound()` in `generateMetadata`. Vinext
propagated that signal to its 404 handler and also recorded it as a framework
span exception. The framework tracer now consults Vinext's existing navigation
signal validator before it records an exception, error type or error status.
The [metadata tracing test][metadata-tracing-tests] exercises the installed
metadata resolver and checks that ordinary metadata errors still reach the span.
For this regression the installed patch SHA-256 was
`40d411e70b47a8efad1ae3532922c67bf76bfab29eb2bb1359e38864a94470f0`.
The Production observation is recorded in [#789][issue-789].

## Cloudflare adapter and adjacent configuration

### A01 — Propagate unsuccessful invalidation

- **Origin:** `88017c1da` rejected unsuccessful legacy purge results;
  `a2653ae5e` adapted the contract to the 1.1.0 Response Store.
- **Problem and design:** `dist/cache/response-store-data.runtime.js` checks
  `edgePurgeAccepted` for both purge and SWR invalidation. A failed edge update
  throws to the existing caller retry boundary. `backingStoreUpdated: false`
  with an accepted edge operation is a valid empty match set, not an error.
- **Interaction:** No new retry owner or cache layer was introduced. Vinext 1.3.0
  logs, rather than rethrows, a CDN-adapter purge failure after the data cache is
  invalidated. The Response Store CDN adapter has no separate purge, and Workshop's
  `purgeWorkshopCdnTag` awaits the data handler directly, so this check is still
  what reaches the retry boundary. [Invalidation
  tests][invalidation-tests] cover both operations, tag identity, empty input,
  empty matches and thrown storage failures. The real Workshop fixture exercises
  backing-store invalidation/refill; it does not prove native deployed edge purge.

### A02 — Answer conditional and Range requests by response owner

- **Origin:** `a2653ae5e` at the Response Store boundary; reworked for adapter
  1.2.0 by [#179][issue-179].
- **Original problem:** Conditional/Range headers are absent from the store key.
  The 1.1.0 patch bypassed lookup whenever any of six such headers was present.
  Browser revalidation of a cached page therefore rendered a full `no-store` 200
  instead of a 304, and the bypass also hid upstream's stored-page validation
  ([cloudflare/vinext#3832][upstream-3832]) once the adapter shipped it.
- **Design and owner:** `dist/cache/response-store-adapter.worker.js` keeps the
  lookup for pages, whose stored or rendered response is the selected
  representation. RFC 9110 section 13.2.2 steps 1-2 run first: `If-Match` uses
  strong comparison, so the store's weak ETag never satisfies it and only `*` does;
  `If-Unmodified-Since` applies only to a valid date and a stored `Last-Modified`.
  A failed precondition answers 412 `no-store`; a 412 on a miss still fills the
  entry. Upstream's `storedForRequest()` then answers a matching `If-None-Match`,
  including `*`, with 304 for GET and HEAD without replacing the entry. Route
  Handlers and metadata routes retain application-owned validators and partial
  content. For [#216](https://github.com/1zumIQ/abyss-of-the-dao/issues/216), admission
  records an internal marker when no ETag was authored. A fresh successful marked
  entry answers `If-None-Match` with 304 on a match or the full response otherwise,
  including a new revision regenerated by the store. Stale/edge `UPDATING` entries,
  unmarked entries and authored ETags retain handler validation. Other handler
  preconditions and GET `Range` bypass lookup. The marker is stripped publicly;
  old stored entries remain readable without it. `isCacheable()` excludes 206 as
  well as upstream's 304.
- **Row-by-row behavior for a stored page:**

  | Request | Result | RFC 9110 basis |
  | --- | --- | --- |
  | GET or HEAD with matching `If-None-Match` | 304 HIT, entry kept | 13.1.2 |
  | GET with `If-None-Match: *` | 304 HIT | 13.1.2 |
  | GET with unsatisfied `If-Match` | 412 HIT, entry kept | 13.1.1, 13.2.2 |
  | GET with invalid `If-Modified-Since` | 200 HIT | 13.1.3 (ignored) |
  | GET with `If-Range` and no `Range` | 200 HIT | 13.1.5 (ignored) |
  | HEAD with `Range` | 200 HIT | 14.2 (only GET defines Range) |
  | GET with `Range` | 200 HIT, complete page | 14.2 (a page's renderer ignores Range) |

  A Route Handler receives application-owned validators, other preconditions and
  GET `Range` itself (BYPASS); its own 304, 412 or 206 is returned and never stored.
- **Interaction:** V11 does not remove these HTTP headers. Upstream's page
  validation follows Next.js: a request carrying `If-Modified-Since` or
  `Cache-Control: no-cache` receives the page rather than a 304, because pages have
  no `Last-Modified`. [Transport tests][transport-tests] run the installed adapter
  and request stage with stored page and handler ETags, checking 304, changed
  representations and subsequent ordinary reads; [encoded Handler tests][encoded-tests]
  cover Handler bypass when storage supplies no fresh validator. The Workshop
  [preview runner][workshop-runner] repeats the page rows against
  the real Response Store's generated ETag under Miniflare. Since adapter 1.5.1, a
  HIT is sent as a fully buffered body and receives the request method for its
  response-start span ([#4976][upstream-4976]); the patched HITs pass it as upstream's do.

### A03 — Preserve response fill time and cached HEAD length

- **Design and owner:** The Cloudflare adapter passes the render's start time
  to the Response Store for the foreground fill and any paired HTML or RSC
  response. The store's existing tag fence then prevents work started before
  an invalidation from publishing a fresh entry. For a successful HEAD response,
  the adapter preserves the authored GET length in a private stored header
  because the store drops body framing headers. On a HIT it restores the
  length and removes the private header. Since adapter 1.5.1, `publicResponse`
  also takes the request method; the length restore is unchanged.
- **Regression evidence:** [Transport tests][transport-tests] pause a fill
  across an invalidation and verify that a cached HEAD has no body and reports
  the corresponding GET length. Retire the two behaviors independently as the
  upstream adapter or store takes ownership.

### A04 — Settle queued Response Store tombstones before acknowledging

- **Origin:** [#755][issue-755] under #754; a [Response Store patch][rs-patch] of
  `@cloudflare/workers-response-store@1.1.5`, the store `@vinext/cloudflare@1.3.3`
  pinned for both Workers at the time.
- **Problem and design:** A scoped `purge()` drained and flushed only the
  tombstones it created, and it deletes its matches' tag index in the same
  transaction. A same-scope retry after a refused edge purge therefore matched
  nothing and answered `edgePurgeAccepted: true` without an edge request. The
  same happened after a partially refused purge, after a refill of some purged
  keys, and after a failed R2 tombstone write, which left R2 serving the purged
  body. The patch has each shard's `CacheMetadata` settle its queue for every
  scoped `purge()` and `invalidate()`. A settlement snapshots the shard's
  tombstone sequence when its first page starts and covers everything queued
  up to it. Each page writes up to 400 R2 tombstones and reads the edge rows
  for purges and invalidations independently. An inline page or alarm sends up
  to 400 rows per operation in batches of 100. It records each accepted batch
  immediately. A refusal or a 60-second timeout ends that operation's loop,
  and the other operation can still clear its rows. After a refusal, continuation
  pages still drain R2, which serves edge misses.
  Default-mode acknowledgement requires the full snapshot to settle. With
  `purgeBatchWindow`, each page confirms or schedules an alarm after draining
  R2, even when a repeated purge matches zero new rows. An earlier alarm keeps
  its deadline. A confirmed alarm handles the edge rows, and a scheduling
  failure triggers an inline flush. R2 failures propagate to the caller.
  Callers with the same snapshot and deadline can share a queued page. Pages
  run one at a time together with the alarm's bounded retry, so
  pages and the alarm never send a row twice at once. Two paths can still
  repeat a row's edge update alongside a page: the store's write-failure
  reconciliation (`invalidatePublishedRevision`), which still drains and
  purges one key outside the queue, and an edge request abandoned after the
  60-second timeout, which may still be in flight when a later page or the
  alarm resends its rows. Both repeat only an idempotent edge update. A shard
  with nothing queued answers at once.
- **Interaction:** A01 throws on `false` and propagates the store's
  `AggregateError`, so both reach the existing caller retry boundary. No new
  retry owner is added: the existing `CacheMetadata` alarm retry is serialized
  with inline settlement. The scope is shard-wide, not tag-precise, because
  queued rows keep no tags: a call also waits for, and fails on, other scopes'
  refused work queued on its shard. This deliberately departs from upstream's
  snapshot-only draining. One such call sits on the read path: when a stored
  data entry fails to deserialize, `@vinext/cloudflare`'s
  `WorkersResponseStoreCacheHandler.get()` awaits a `pathPrefixes` purge of it
  during the render. That read now waits behind the shard's running pages and
  settles the shard's whole queue, so it can hold a render for as long as a
  large settlement takes; its handler catches a failure and reads a miss. It
  needs a corrupt entry of the same version, so the read keeps this path rather
  than a separate own-rows purge. `purgeEverything`, which no application
  calls, keeps upstream's acknowledgement, except that an R2 drain failure now
  throws without first sending the drained rows' edge purges; the alarm
  retries them.
- **Regression evidence:** The [purge retry tests][purge-retry-tests] run the
  installed store in workerd with real SQLite metadata and R2, stubbing only
  the edge (`ctx.cache`, which Miniflare lacks) and R2 write failures.
  Unpatched 1.1.5 fails the same-scope retry after a refused, partially
  accepted (101 and 401 responses) or partly refilled purge, which must resend
  exactly the refused tags; a retry while the edge still refuses (one, 101 and
  401 responses); and a retry after a failed R2 tombstone, where the first
  purge rejects with `AggregateError` and the purged body must read as `MISS`
  after the retry, not `BLOB-FRESH`. The 401-response purge spans two
  settlement pages.
  Guards pass on both: a refused retry of a refilled purge stays
  unacknowledged, an acknowledged purge sends nothing more, four concurrent
  purges of one shard send their 120 tags once each, and a stale invalidation
  retry resends its refused update. A purge or stale invalidation of 401
  responses that the edge refuses leaves none of them served fresh from R2, and
  that refused purge sends no tag twice; its second page writes R2 only.
  The edge purge waits for its R2 tombstone: while R2 writes fail, a purge
  sends no edge request even though the edge would accept it, which holds on
  both versions; the retry that writes the tombstone then sends the one purge,
  which unpatched 1.1.5 never sends because its retry matches nothing, as in
  the failed-R2-tombstone case. Letting queued edge rows skip the R2-written
  filter fails the test's first half.
  On 1.2.1, two batched purges of the same tag return after R2 is updated,
  with zero inline edge requests. After a partial refusal for 101 rows, the
  next flush sends only the refused row. With both operation kinds queued,
  the flush records the accepted invalidation even when the purge is refused.
  The next flush retries only that purge.
  Overlap between an actual alarm and inline settlement remains unmeasured. A call that
  joins another call's queued page has its own rows included, but ordering a
  purge between that queueing and the page's start needs internals or a fixed
  wait. The 60-second edge timeout would need a hung request and a 60-second
  wait. `purgeEverything`'s change on an R2 drain failure has no caller to
  test it through. The page bound itself is not enforced locally: workerd
  applies neither the subrequest budget nor the service-binding invocation cap,
  and whether that cap counts the object's loopback calls to
  `ResponseStoreBinding` toward the original request is not verified.

### A05 — Isolate Response Store I/O and fence R2 revisions

[#782](https://github.com/1zumIQ/abyss-of-the-dao/issues/782) extends the
[Response Store patch][rs-patch]. Each binding invocation owns its R2 read and
SQLite write reservation. The isolate caches completed misses for one second.
A read can add its miss only if no write has invalidated a read since it began.

R2 conditions compare body ETags. A fill, stale rewrite or tombstone stores its
SQLite revision in the first eight bytes of the active object (unsigned,
big-endian), with `revisionPrefix: "1"` in custom metadata. Readers skip those
bytes before decoding response headers or serving the payload. Unmarked objects
and objects shorter than eight bytes are cache misses. Soft invalidation
tombstones them. For a valid object it streams the original headers and
payload with the new prefix and a known length.

The [workerd concurrency tests][concurrency-tests] pause individual R2 operations
across binding invocations and refill unmarked and truncated objects. Retire this
correction when the upstream store passes these scenarios and can read active
objects written by this patch for any version namespace it reuses.

### A06 — Purge the edge by a purge's own tags

- **Origin:** [#123][issue-123], December 4 Production recurrence. Extends the
  [Response Store patch][rs-patch]. Patch SHA-256 after this change:
  `919dc4b49ceddacfbe3649d9ec9a9d41ddbfb6f3d23fa3e5402926c41afc731a`.
- **Problem:** Upstream purges each matched response at the edge by its own
  `runtime-cache-<key hash>` tag, 100 tags per request. `ctx.cache.purge()`
  always has the Free plan's purge limit of 25 requests at once, then 5 a minute.
  Trace `3eeb334c3aa8b42a3ef430bcd0670817` and its first attempt show a Wiki
  refresh settling twelve 400-row pages, roughly 4,500 responses. The edge
  accepted 30 requests, then refused with `1134`. The `WikiCatalogPointer` alarm
  then failed attempts 1–6 at its 5–80 second backoff. Meanwhile the
  `CacheMetadata` alarm's 60-second retry drew on the same limit.
- **Design:** Upstream serves every edge copy with only the response's own tag,
  because entries read from R2 and the response a regeneration serves carry no
  cache tags. Each revision now stores its edge tags in R2: in custom metadata
  (`daoyuanEdgeTags`), or in the response-metadata prefix when metadata passes
  the store's 7 KiB budget (R2 allows 8,192 bytes). Every serve path builds
  `Cache-Tag` from that list. `CacheMetadata` records each revision it publishes
  (`daoyuan_durable_edge_tags_revision`), and a stale rewrite carries the record
  forward. A scoped tag purge covers a matched response with one of its own tags
  only when that record equals its active revision and its stored tags include
  the purge tag. A revision another build published leaves the record behind. Tags are taken greedily while
  each covers at least two uncovered rows. Each flush sends the tags before any
  per-response request, at most 100 per request and four requests per flush, and
  carries the rest to the next page. It sends them only once every covered row
  has its R2 tombstone. It marks the rows by key and revision when the last
  request is accepted, so a row queued again in flight stays pending. One covered
  row's R2 tombstone failing three times releases the other rows to per-response
  purges, with a log of the hold. The patch's schema lives in
  `daoyuan_patch_migrations` and `daoyuan_`-prefixed columns, outside upstream's
  numbered migrations. An object recording an upstream migration past 10, or an
  unknown patch migration, refuses to start, failing every request to that
  object. Any upgrade of the Response Store must port this patch first; the
  [patch index](../../patches/README.md#workers-response-store-purge-acknowledgement)
  gives the steps and the test file that proves the port.
- **Interaction:** A04's queue, snapshot and serialization are unchanged. A
  refused or failed tag purge counts as a refused purge for that flush; the next
  settlement or alarm resends the tags. Revisions written before the patch,
  unpublished by it, or dropping a tag from the header keep one tag per response,
  as do path-prefix purges and stale invalidations. A put's refused inline
  replacement purge queues nothing outside `purgeBatchWindow`. A later tag purge
  evicts the older copy only if that copy carried the tag, where a per-response
  purge always did. Wiki and Workshop tags are derived from the route, so a key's
  revisions carry the same tags.
- **Regression evidence:** The [purge retry tests][purge-retry-tests] model the
  edge as copies of each `ResponseStoreBinding.fetch()` response with their
  `Cache-Tag`, evicted by tag. Each case checks which copies remain:
  - copies filled on a miss for 401 responses, and copies a regeneration filled,
    leave with one tag request;
  - a revision rewritten without stored tags reads as having none and gets its own tag,
    and so does one another build republished over a marked revision;
  - a stale invalidation's rewrite stays covered;
  - copies filled from objects whose tags sit in the metadata prefix leave with one request;
  - copies that cannot carry the tag keep their own tags;
  - a refused tag purge is resent as the tag, and so is one whose acceptance was lost;
  - nothing is sent while R2 tombstones fail;
  - a third R2 failure of one row releases the other 100 to per-response tags;
  - 401 tags over 802 responses go out as requests of 100, 100, 100, 100 and 1;
  - a response stored, read and purged again while the tag request is in flight is
    purged by its own tag;
  - a batched flush sends one request, and an object recording a newer upstream or
    unknown patch migration refuses to start;
  - an object with upstream 1.2.1's schema, rows and queued tombstones upgrades:
    its queued rows and old revisions go out one tag each, and new revisions are covered.

  Mutations each fail their case: blank tags on the regeneration response, on R2
  reads or in the prefix, coverage without the revision mark or without comparing
  it to the active revision, no stale carry-forward, marking rows by their current
  revision, dropping the carry-over and removing the failure limit. The A04 cases for 101, 401
  and refilled responses purge by path prefix, which keeps one tag per response.
  Edge acceptance in a deployed Worker and the Production purge count after
  deployment are not measured.

### A07 — Key the edge page lookup by Worker version

- **Origin:** [#985][issue-985]. Extends the [Response Store patch][rs-patch].
  Patch SHA-256 including the [retirement RPC](../operations/response-store-retention.md#scheduled-retirement)
  covered by `response-store-purge-retry.test.ts` is
  `1df07eb78dced56c0dbc1ba9263b2ba6991c2198f136aef5f041694b4b1c8939`.
- **Problem:** The Wiki shares Workers Cache entries across Worker versions
  (`cache.cross_version_cache`) so optimized images stay warm after a
  deployment. The switch is Worker-wide, so it also covers
  `ResponseStoreBinding`. The binding keeps its R2 objects and `CacheMetadata`
  shards under the Worker version, but an edge HIT answers before the binding
  runs. Without a version in the lookup, version B would serve the HTML, RSC or
  data version A stored for the same path.
- **Design:** The self-contained facade's `fetch()` sets the
  `Cloudflare-Workers-Version-Key` request header, which Workers Cache adds to
  the key, to `CF_VERSION_METADATA.id`, overwriting any value the lookup
  request carried. A missing version ID fails before the binding is reached,
  which the vinext adapter treats as a miss. Upstream's service-binding client
  passes the version as `ctx.props.versionId` instead ([upstream
  source][upstream-rs-client]), but Cloudflare also scopes purges by
  `ctx.props`, and every purge and invalidation, including those
  `CacheMetadata` sends, runs with empty props. The header keeps them reaching
  every copy. Only the facade's `fetch()` changes; `put`, `refresh`,
  `invalidate` and `purge` are RPC calls that never touch the edge cache key.
- **Interaction:** A Worker without `cross_version_cache` (Workshop) already
  keys by version, so its key gains a redundant component and refills once on
  the deployment that ships it, as every deployment does.
  A04–A06 purge paths are unchanged.
- **Regression evidence:** The [version key tests][version-key-tests] run the
  installed facade in workerd: a lookup that carried a forged key reaches the
  binding with the Worker's version, and a Worker without version metadata
  never reaches it. Removing the header assignment fails both. Edge isolation
  and page-tag purges on a deployed Worker are recorded in #985's Preview
  acceptance.

### C01 — Keep metadata in the document head

- **Origin:** `d3af712d2`, alongside V12.
- **Problem and design:** Streamed body metadata was inserted outside React's
  ownership, leaving the previous title/description after client navigation.
  [Wiki configuration][wiki-config] and [Workshop configuration][workshop-config]
  retain `htmlLimitedBots: /.*/` to render metadata in the head.
- **Interaction:** No configuration change. [Locale regressions][locale-tests]
  check that old descriptions do not survive navigation and language changes.

## Historical implementations that must not be restored

| Former workaround | Recorded replacement | Constraint on future changes |
| --- | --- | --- |
| Static RSC cache-header patch | Beta9 completed-response admission, retained by 1.1.0 | Never infer cacheability before the streamed response completes |
| Custom intercepted-slot persistence | Upstream parallel-route handling adopted in `c249b4497` | V14 classifies empty content; it must not become another slot persistence implementation |
| Custom canonical client-reuse policy from `ef9e25780` | Upstream canonical RSC request helpers, with V11 retired in 1.4.3 | Do not reintroduce parallel application header/cache logic or cached shells for ordinary routes without loading boundaries |
| Public middleware pass-through exception from `2bbd4dab8` | 1.1.0 request/response stages in `a2653ae5e` | Routing/access control must still run before shared response reuse |
| Legacy direct Workers Cache purge path | Official Response Store invalidation | Preserve A01's acceptance check and the existing caller's retry responsibility |
| V04 `browser-route-manifest-projection` | Published 1.3.0 browser manifest module ([#190][issue-190]) | Do not reintroduce a second projection or runtime map list |
| V05 `cache-control-no-transform` reinsertion | Published 1.3.0 Route Handler browser policy ([#190][issue-190]) | Pages that need the directive must author it at their owner and add a regression |
| V09 `browser-search-params-identity` snapshot | Published 1.4.3 browser/hydration snapshots ([upstream #4250](https://github.com/cloudflare/vinext/pull/4250)) | Keep browser query and SSR hydration coverage |
| V11 `context-free-rsc-cache` normalization | Published 1.4.3 canonicalization ([upstream #4253](https://github.com/cloudflare/vinext/pull/4253)) and route-tree-only prefetch ([upstream #4501](https://github.com/cloudflare/vinext/pull/4501)) | Preserve locale separation and real loading-boundary behavior |
| V15 `interception-source-response-vary` exception | Source middleware uses its own context in 1.4.7 ([upstream #4650][upstream-4650]) | Keep the locale rewrite and target Vary regression |

The patch and lockfile install the manifest together. The build checks the
package version and the fourteen capabilities directly. No older manifest
survives an install or requires a versioned reader.

## Recorded regression review

### Behavioral requirements retained by the browser tests

| Scenario | Required observable result |
| --- | --- |
| Known target loading shell; full navigation response held | The target's correct skeleton appears before the response; Gallery geometry and scroll remain correct |
| Another route's prefetch is warm; target remains unresolved | Current content remains visible; no unrelated skeleton replaces it |
| Completed full prefetch | Navigation reuses it without another complete target request |
| Full prefetch plus loading-only prefetch | At most the expected one request per representation; clicking does not refetch the same representation |
| Empty modal, then open/switch/close | Ordinary requests omit mounted context; active modal requests retain it; closing restores ordinary context |
| Locale refresh and browser history | Settings/input state survives; SSR and navigated text use the selected language; the address shows `/zh/...` for Chinese and the unprefixed path for English, and `/en/...` never appears |
| Query and encoded URL variants | Controls follow the committed URL; Handler-observable URL variants remain separately keyed |
| Dynamic/private/error response or actual slot context | Shared-cache admission remains rejected |

### Reproduction entrypoints

The focused suites live under `apps/wiki/tooling/build/vinext`. Run the
unit regression suites and the [capability verifier][verifier] linked by this document using
the Wiki `vitest run` command. Use the existing root `pnpm check` and
`pnpm build:cloudflare` gates when the runtime patch changes.

For the recorded Wiki browser selection, first start a fresh Cloudflare production
artifact with appropriate local runtime configuration, then set
`PLAYWRIGHT_BASE_URL` to that local server. A Vite development server or an
unidentified existing listener is not equivalent evidence. The review's Wiki
runtime used local Response Store resources and synthetic service configuration;
its temporary launcher is not a checked-in fixture or a deployment command.

```sh
DAOYUAN_PREFETCH_BUDGET_E2E=true pnpm exec playwright test \
  e2e/wiki-prefetch-budget.spec.ts \
  e2e/gallery-query-state.spec.ts \
  e2e/locale-routing.spec.ts \
  e2e/wiki-scroll-navigation.spec.ts \
  e2e/gallery-modal-routing.spec.ts \
  --grep 'production Wiki prefetch budget|Wiki locale|Chinese modal|gallery loading stays|Gallery navigation keeps|reopening the same route modal|first Gallery modal|restores gallery sorting|Gallery modal keeps background state|changelog linked history' \
  --workers=1

pnpm --filter @daoyuan/workshop test:e2e:cloudflare-preview \
  --project chromium \
  --grep 'completed prefetch|known Configuration loading shell|keeps admin content|loads the private Review route|fails the Authoring API closed'
```

The [Workshop runner][workshop-runner] builds a fresh artifact, seeds local signed
Registry fixtures, checks public HTTP/cache semantics, and runs the selected
browser tests. Temporary logs are not a durable acceptance artifact; preserve new
results against a commit/patch hash when updating this record.

## Remaining verification boundaries

- **Deployed edge behavior:** Same-POP edge hits, native edge purge acceptance,
  active deployed versions and CPU reduction were not established by this local
  review. HTML hits cannot stand in for RSC evidence. Keep requests, representation,
  source headers, POP and body identity explicit in a later authorized edge check.
- **Browser scope:** The recorded integration selections use Chromium. They do
  not establish exhaustive WebKit, mobile WebView or mixed-deployment acceptance.
- **External providers:** Local storage/service fixtures and deliberately absent
  sessions exercise contracts, not real Redis/Discord credentials or provider availability.
- **Old clients:** A client still sending actual mounted-slot context remains
  no-store. Unknown or pending slot content is intentionally conservative; the
  patch does not promise every prefetch becomes cacheable.
- **Delivery versus deployment:** The file-introduction commit contains V14 and
  the V11 extension; the preceding UI merge alone does not. Record any later
  deployment and its acceptance separately.

## Maintenance and retirement

When an upstream version or local hunk changes, trace its actual consumers and
update the affected capability entry, provenance, and evidence hash. Keep all
independent negative cases; a passing cache-hit test does not replace skeleton,
interception, privacy, failure, or recovery coverage.

Retire a local capability only when the upstream implementation provides the
same behavior and its linked regressions pass against the installed replacement.
Update the patch, lockfile, manifest/verifier and short inventory together. For
projection or loading changes, exercise the real generated manifest and pending
browser transition. For cache changes, exercise the owning response stage/store
and distinguish local backing-store evidence from deployed edge evidence.

[metadata-tracing-tests]: ../../apps/wiki/tooling/build/vinext/metadata-tracing.test.ts
[issue-789]: https://github.com/1zumIQ/abyss-of-the-dao/issues/789
[patch-index]: ../../patches/README.md
[vinext-patch]: ../../patches/vinext@1.4.8.patch
[cf-patch]: ../../patches/@vinext__cloudflare@1.5.1.patch
[verifier]: ../../apps/wiki/tooling/build/vinext/verify-patches.ts
[issue-190]: https://github.com/1zumIQ/abyss-of-the-dao/issues/190
[issue-676]: https://github.com/1zumIQ/abyss-of-the-dao/issues/676
[issue-677]: https://github.com/1zumIQ/abyss-of-the-dao/issues/677
[issue-692]: https://github.com/1zumIQ/abyss-of-the-dao/issues/692
[issue-698]: https://github.com/1zumIQ/abyss-of-the-dao/issues/698
[issue-123]: https://github.com/1zumIQ/abyss-of-the-dao/issues/123
[issue-755]: https://github.com/1zumIQ/abyss-of-the-dao/issues/755
[rs-patch]: ../../patches/@cloudflare__workers-response-store@1.2.1.patch
[issue-985]: https://github.com/1zumIQ/abyss-of-the-dao/issues/985
[version-key-tests]: ../../apps/wiki/tooling/build/vinext/response-store-version-key.test.ts
[upstream-rs-client]: https://github.com/cloudflare/vinext/blob/5f3eb71dbf5f64cb7ef229ee9daf912379ecabe0/packages/workers-response-store/src/index.ts#L140-L151
[upstream-4650]: https://github.com/cloudflare/vinext/pull/4650
[upstream-4024]: https://github.com/cloudflare/vinext/pull/4024
[upstream-4941]: https://github.com/cloudflare/vinext/pull/4941
[upstream-4944]: https://github.com/cloudflare/vinext/pull/4944
[upstream-4960]: https://github.com/cloudflare/vinext/pull/4960
[upstream-4961]: https://github.com/cloudflare/vinext/pull/4961
[upstream-4976]: https://github.com/cloudflare/vinext/pull/4976
[upstream-5003]: https://github.com/cloudflare/vinext/pull/5003
[issue-179]: https://github.com/1zumIQ/abyss-of-the-dao/issues/179
[upstream-3832]: https://github.com/cloudflare/vinext/pull/3832
[verifier]: ../../apps/wiki/tooling/build/vinext/verify-patches.ts
[public-directory-tests]: ../../apps/workshop/tooling/testing/browser-fixtures/public-production/public-production.spec.ts
[directory-prefetch-tests]: ../../apps/workshop/src/app/workshop/%5Blocale%5D/(site)/(consumer)/directory-prefetch-cache.test.ts
[wiki-runtime]: ../architecture/wiki-cloudflare-runtime.md
[prefetch-tests]: ../../apps/wiki/tooling/build/vinext/prefetch-cache.test.ts
[interception-tests]: ../../apps/wiki/tooling/build/vinext/interception-ownership.test.ts
[manifest-tests]: ../../apps/wiki/tooling/build/vinext/browser-route-manifest.test.ts
[admission-tests]: ../../apps/wiki/tooling/build/vinext/cdn-admission.test.ts
[scope-tests]: ../../apps/wiki/tooling/build/vinext/request-scopes.test.ts
[module-load-tests]: ../../apps/wiki/tooling/build/vinext/request-owned-module-loads.test.ts
[encoded-tests]: ../../apps/wiki/tooling/build/vinext/encoded-route-cache.test.ts
[locale-cache-tests]: ../../apps/wiki/tooling/build/vinext/locale-cache.test.ts
[json-tests]: ../../apps/wiki/src/app/testing/integration/public-json-cache.test.ts
[invalidation-tests]: ../../apps/wiki/tooling/build/vinext/response-store-invalidation.test.ts
[transport-tests]: ../../apps/wiki/tooling/build/vinext/response-store-transport.test.ts
[concurrency-tests]: ../../apps/wiki/tooling/build/vinext/response-store-concurrency.test.ts
[purge-retry-tests]: ../../apps/wiki/tooling/build/vinext/response-store-purge-retry.test.ts
[budget-tests]: ../../e2e/wiki-prefetch-budget.spec.ts
[modal-tests]: ../../e2e/gallery-modal-routing.spec.ts
[scroll-tests]: ../../e2e/wiki-scroll-navigation.spec.ts
[locale-tests]: ../../e2e/locale-routing.spec.ts
[workshop-browser-tests]: ../../apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/preview-worker.spec.ts
[workshop-runner]: ../../apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts
[wiki-config]: ../../apps/wiki/next.config.mjs
[workshop-config]: ../../apps/workshop/next.config.mjs
