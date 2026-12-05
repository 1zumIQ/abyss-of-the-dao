# Vinext patch design and regression tracking

## Scope and reviewed baseline

This document tracks why each retained vinext patch exists, which behavior owns
the fix, how later changes interact with it, and what must pass before changing
or retiring it. It covers all fourteen capabilities in the installed vinext
manifest, the five capabilities retired through 1.4.7, the adjacent
Cloudflare adapter and Response Store corrections (A01–A06), and the related metadata configuration. The [dependency patch index][patch-index] remains the short inventory;
the [Wiki runtime specification][wiki-runtime] owns deployment and cache topology.

The review recorded on **2026-10-18** used:

| Item | Reviewed value |
| --- | --- |
| Packages | `vinext@1.1.0`, `@vinext/cloudflare@1.1.0` |
| Installation contract | Schema 14, fourteen vinext capabilities |
| Local branch and committed base | `preview-cf`, `792372e92ba8210542a95dc259f4bec952e63742` |
| UI integration | Merge of `3896b8b97` into `7565449d8`, recorded by `792372e92` |
| Additional reviewed changes | Context-free loading-shell normalization, empty-slot classification, and associated regressions were uncommitted at review time |
| Vinext patch SHA-256 | `af4baf9da99ff8d9366893ff0b6f0b8906b0e755aeb36bf32b52f37b3347d320` |
| Cloudflare adapter patch SHA-256 | `4b6ad77dfbd2403c8a812360561f60ca19194e57fb266e33b4a826cffc971931` |
| Deployment evidence | Local builds and runtimes only; no push or deployment in this review |

These are a dated evidence snapshot, not a claim that later working trees or
deployments contain the same bytes. The [patch][vinext-patch], [adapter patch][cf-patch],
[lockfile][lockfile], and [installed-capability verifier][verifier] determine the
current implementation. The V11 extension, V14, associated regressions and this
record are delivered together in the commit that introduces this file. Resolve
that delivery commit from Git without embedding a commit's own hash in its contents:

```sh
git log --diff-filter=A --format='%H %s' -- docs/development/vinext-patch-regression-tracking.md
```

The pre-commit review baseline above remains historical. Local delivery does not
establish deployment acceptance.

### Vinext 1.3.0 upgrade

The upgrade recorded on **2026-10-23** moved the installation to:

| Item | Value |
| --- | --- |
| Packages | `vinext@1.3.0`, `@vinext/cloudflare@1.2.0`, `@cloudflare/workers-response-store@1.1.2` |
| Framework peers | React, React DOM and `react-server-dom-webpack` 19.3.1; `@vitejs/plugin-rsc` 0.5.38 |
| Installation contract | Schema 15, twelve vinext capabilities |
| Retired capabilities | V04 and V05, now owned by the published release ([#190][issue-190]) |
| Consumers | Wiki, Workshop and Check IP resolve the same `vinext` and plugin-rsc versions; `pnpm peers check` reports no issues |

Plugin-rsc 0.5.38 vendors the newer Flight codec, so the Check IP Worker, which
does not declare `react-server-dom-webpack`, uses the same codec generation as
Wiki and Workshop. The regenerated patches were ported hunk by hunk against the
published 1.3.0 and 1.2.0 `dist` files; each retained capability's linked
regressions passed against the installed patched packages. The delivery commit
is the one that introduces `patches/vinext@1.3.0.patch`:

```sh
git log --diff-filter=A --format='%H %s' -- patches/vinext@1.3.0.patch
```

Vinext 1.3.0 also contains upstream [cloudflare/vinext#3717][upstream-3717]: the
Flight preload-hint normalizer forwards an incomplete non-hint row instead of
carrying and rescanning it until its newline arrives ([#191][issue-191]). The
issue's direct reproduction against the installed package produced 1,368 output
chunks for 1,368 input chunks, the first after two input chunks, with identical
SHA-256. The 1.4 series subsequently removed the stylesheet-hint transform
([#4242](https://github.com/cloudflare/vinext/pull/4242)), so the normalizer and
its two dedicated tests no longer exist; no replacement buffering transform is added.

Historical origins below were traced through local Git diffs and commit messages.
An origin identifies the retained implementation lineage; it does not imply that
every original incident had a separate Issue or that the same code survived every
framework upgrade. Inspect a cited change with `git show <commit> -- patches`.

### Vinext 1.4.3 upgrade

The upgrade on **2026-11-05** uses `vinext@1.4.3`,
`@vinext/cloudflare@1.3.3` and `@cloudflare/workers-response-store@1.1.5`.
React 19.3.1 and plugin-rsc 0.5.38 remain compatible. Installation schema 16
identifies ten retained capabilities plus the new V15 correction; V09 and V11
are now upstream-owned. The two adapter corrections remain local. Schema 17
(2026-11-12) adds V16, schema 18 (2026-11-21) adds V17 and schema 19
(2026-11-22) adds V18. Schema 20 (2026-12-01) adds V19 to the same package versions.

V07 also preserves a Route Handler's complete request identity before cache
lookup. Upstream [#4445](https://github.com/cloudflare/vinext/pull/4445) drops
handler queries on the assumption that reading a URL makes the response
uncacheable. V07 intentionally allows an explicit public provider policy for
URL-dependent responses, so applying that new keying would conflate different
queries or skip validation on a warm entry. Metadata routes keep upstream's
query-free identity. The existing public JSON regression warms rankings and
then requires `?unexpected=1` to remain an uncached 400.

V13 keeps upstream's new optimistic-template params and segment-state rebinding
while retaining response-owned route identity for hidden locale rewrites.
The adapter port preserves upstream's intercepted response params and coordinated
HTML/RSC fill and regeneration, alongside local validator ownership and purge
failure propagation. Ordinary no-loading-boundary prefetches now return only
the route tree, without rendering layouts; their response is not a reusable
loading template or a stored shell. The built-artifact regression distinguishes
this Lore response from Fortunes' cacheable loading boundary.

The built-artifact Gallery modal regression also exposed V15: middleware response
headers now enter the request context, and source/target `Vary` differs when only
the detail route negotiates Markdown. Comparing those response negotiation fields
rejected the otherwise valid hidden-locale source with 404. The source guard now
ignores only `Vary`, retaining other request-header, cookie and authorization
checks. A focused locale/cache regression covers this request-stage failure.

Local verification for the upgrade baseline, before the P2 follow-up below:

| Gate | Result |
| --- | --- |
| Installed framework/adapter regressions and public JSON integration | 12 files, 134 tests passed |
| `pnpm check` | 112 static tasks and 56 test/workflow tasks passed; existing provider-only skips remain |
| `pnpm build:cloudflare` | All 6 build tasks passed |
| `pnpm peers check` | No peer dependency issues |
| Wiki production-artifact browser/HTTP selection | 18 Chromium tests passed, including the new route-tree-only prefetch expectation |
| Workshop production-artifact selection | 5 Chromium tests passed; startup also verifies local public HTTP/cache, conditional requests and signed Registry semantics |
| Installation integrity | Installed patched files match both regenerated patches |

Upgrade baseline patch SHA-256 values are
`43b80c7732c2753c0abafaa9366fcde86dc24fdc244ed9baeb975ecf1f319964`
for vinext and
`0b8b488c50788356292d199288804ce3b76313b2dd5c9d96c22f674bcaa15378`
for the Cloudflare adapter. Wiki ran the fresh artifact on Miniflare with local
Response Store resources and synthetic provider configuration; Workshop used its
existing signed local fixture. These results establish no deployment, real
provider availability, deployed edge-purge behavior, WebKit acceptance or measured
performance improvement.

The P2 follow-up derives template params from the same internal response path
used for route matching. One added manifest regression checks hidden-locale
parameter extraction and cross-version layout rebinding; the six-test manifest
suite, `pnpm check` and `pnpm build:cloudflare` pass. The updated vinext patch SHA-256 is
`53de29115e5d409cc18fe7edce4e9b51f4ad8c14c7451f97bb74a96eb1a02626`.

Pre-commit cache/ISR verification on the updated patch:

- The 12 focused framework/adapter/public JSON files pass all 135 tests.
- The current Wiki artifact, with real local R2/SQLite Response Store resources,
  fills English and Chinese HTML from MISS to HIT and seeds the matching RSC
  entries during the same render. Stored validators answer 304 and 412; session
  responses remain private and bypass storage.
- The existing weekly `revalidatePath` route invalidates both Gallery locales
  in the backing store. Subsequent HTML reads go MISS to HIT with new ETags,
  their RSC counterparts publish new revisions too, and an unrelated Fortunes
  page retains its original HIT and ETag.
- A temporary two-second ISR page built with the installed patched packages
  serves the old generation at expiry, regenerates in the background, then
  publishes matching new HTML/RSC generations and revision-specific ETags.
- The Workshop artifact runner verifies lazy public-page ISR and conditional
  requests against its signed local fixture; the completed-prefetch browser
  regression passes on the updated patch.

Miniflare does not provide `ctx.cache`: the Wiki invalidation request therefore
returns 500 when native edge purge cannot be acknowledged, as the retained
failure-propagation patch requires. Backing-store invalidation and refill still
complete. This is not successful edge-purge or deployed acceptance evidence.
The short-TTL fixture and operation scripts live outside the repository.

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
| [Vinext 1.4.7][vinext-patch] | `35bceb4a42e70742c94dfc1ca108c70fb06d8d224d73baf681d2913fe2bdbdaa` |
| [Cloudflare adapter 1.5.0][cf-patch] | `53fc8e069e7f4951be604eb9eb4eebf738bac14deb637eeea464adf2a44c602f` |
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

- **Origin:** `c9b523058` introduced the prepared-payload compatibility path on
  vinext beta5; `6a9764a2f` carried it into the 1.1.0 Response Store baseline.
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

- **Origin:** Runtime delegation began in `c9b523058`; the retained beta9 design
  in `fccd85d8c` removes independent fallback inference before runtime ownership
  is available. It was retained by `6a9764a2f` and ported to 1.3.0.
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

- **Origin:** `9cfdce596` added ownership checks; `2c57c7481` changed the evidence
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

### V04 — `browser-route-manifest-projection` (retired in 1.3.0)

- **Retirement:** Published 1.3.0 encodes the browser manifest in its own
  module (`toBrowserRouteManifestWire`/`decodeBrowserRouteManifest`), ships the
  same six maps and route/layout/slot/interception/root-boundary fields, prunes
  unused records and validates the decoded shape in the navigation runtime. The
  local projector, its runtime map list and its duplicate declarations were
  removed. The [manifest tests][manifest-tests] now execute the generated
  manifest module and decode it as the browser does; their server-only exclusion,
  loading-layout, encoded-param, dynamic-template and registration checks still pass.
- **Origin:** `fb003738d` reduced the browser graph. `3d13c43db` aligned runtime
  validation, `10c6602c8` aligned declarations, and `12e33a053` restored fields
  required by optimistic loading after the beta9 upgrade.
- **Original problem:** Sending the complete server graph adds unused payload.
  Over-trimming it, or leaving runtime validation/types inconsistent with the
  projection, breaks bootstrap registration, route params, or loading preservation.
- **Design and owner:** `dist/entries/app-browser-entry.js` projects route/layout
  fields; `dist/client/navigation-runtime.js` and `.d.ts` accept the same shape.
  Route `paramNames` and layout `id`, `patternParts`, and `rootBoundaryId` remain.
- **Interaction:** V13 uses these retained route and layout fields. The combined
  patch preserves the projection and does not introduce a dependency on omitted maps.
- **Regression evidence:** [Manifest projection tests][manifest-tests] execute the
  generated bootstrap and real installed consumers, including omitted mounted
  layouts, encoded params, direct dynamic templates, and runtime registration.

### V05 — `cache-control-no-transform` (retired in 1.3.0)

- **Retirement:** The only production authors are the Registry pointer and
  Wiki search Route Handlers. Published admission keeps their authored browser
  policy, including `no-transform`, both under an explicit storage veto and when
  their public provider policy is admitted. The [admission tests][admission-tests]
  cover both paths with body and ETag identity. The removed ordinary-page test
  exercised a synthetic page policy that no production page authors.
- **Origin:** `fccd85d8c` retained application byte contracts while adopting beta9
  completed-response admission; `6a9764a2f` adapted the patch to vinext 1.1.0.
- **Original problem:** Replacing cache headers can discard `no-transform`, which
  protects Registry pointer and search resource bytes and ETag semantics.
- **Design and owner:** `dist/server/cache-control.js` preserves one effective
  `no-transform` directive while the existing code selects storage/browser policy.
- **Interaction:** V11 changes eligible request normalization, not this response
  constraint. `no-transform` does not override private/no-store or admission vetoes.
- **Regression evidence:** [Completed-response admission tests][admission-tests]
  cover the directive, provider policy, tags, response bodies, and final vetoes.

### V06 — `active-request-scope-exit`

- **Origin:** `74b1d93c6` added the fix to beta9; `6a9764a2f` retained it for 1.1.0,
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

- **Origin:** `6a9764a2f` introduced the 1.1.0 adaptation. `10cc122ee` also restored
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
  than upstream's query-free identity; metadata dispatch remains upstream-owned.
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

### V09 — `browser-search-params-identity` (retired in 1.4.3)

- **Retirement:** Upstream [#4250](https://github.com/cloudflare/vinext/pull/4250)
  reads committed browser search params after hydration and preserves object
  identity when browser and hydrated queries agree. The local snapshot hunk is
  removed; query, locale and history regressions remain.
- **Origin:** `c59a78e78`, alongside removal of the redundant Gallery query adapter.
- **Original problem:** A retained server navigation context could keep supplying
  stale search params after hydration, leaving sorting/filter controls out of
  sync with the committed browser URL.
- **Design and owner:** `getSearchParamsSnapshot` in `dist/shims/navigation.js`
  reads committed browser state after hydration. SSR/hydration still use the
  separate server snapshot, including server-rewritten queries.
- **Interaction:** V13 adds metadata lookup in the same module but retains the
  snapshot behavior. V11 does not replace application query identity with `_rsc`.
- **Regression evidence:** [Gallery query-state tests][query-tests], [locale
  history/input tests][locale-tests], and [modal background tests][modal-tests].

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
- **Regression evidence:** [Encoded Handler tests][encoded-tests] distinguish
  literal, encoded, percent-case and query variants, malformed encodings,
  response vetoes, ISR keys, and Handler conditional/Range bypasses.

### V11 — `context-free-rsc-cache` (retired in 1.4.3)

- **Retirement:** Upstream [#4253](https://github.com/cloudflare/vinext/pull/4253)
  accepts resolved rewrite matches during canonical RSC normalization.
  Loading-boundary shells retain canonicalization and locale separation.
  Upstream [#4501](https://github.com/cloudflare/vinext/pull/4501) makes ordinary
  no-loading-boundary prefetches route-tree-only, so extending cached-shell
  normalization to those responses is obsolete. The full local normalization
  hunk is removed. Unit coverage retains actual loading-boundary cache isolation;
  the browser/HTTP regression verifies the uncached Lore route tree separately.
- **Origin:** `f418ee1b4` added `rewritten-navigation-rsc-cache` for complete
  navigation after locale rewrites. The reviewed 2026-10-18 working changes extend
  it to loading shells and rename the capability; those changes were not yet committed.
- **Original problem:** A `resolved` locale rewrite failed the normalization gate.
  Source router state, Next-Url and the state fingerprint then prevented shared
  admission. The earlier fix only covered `navigation`; loading-shell prefetches
  remained MISS. Lore also lacked the route-level loading-boundary eligibility flag.
- **Former design and owner:** The local hunk in `dist/server/app-rsc-handler.js` used the existing canonical
  request helpers for ordinary or resolved, non-intercepted App-page RSC requests
  without mounted slots. It retained shell mode, recomputed `_rsc`, and permitted
  normalization without a loading boundary, subject to final storage proof.
- **Interaction:** Full RSC, loading shells, and locales stayed separate. Raw-request
  matches, actual slots/interceptions and final private/error vetoes stayed excluded.
  This normalization never created a `LoadingBoundary` marker or disabled V13's
  template acceptance and route-identity checks.
- **Regression evidence:** [Locale/cache tests][locale-cache-tests] retain
  loading-boundary locale separation, replay and private responses.
  [Canonical request tests][canonical-tests] retain helper-level context exclusions.
  [Real built-RSC tests][budget-tests] retain source-state headers and verify
  shell hits, body stability, and separation from complete navigation.

### V12 — `locale-independent-client-state`

- **Origin:** `719fb5558`; equivalent commits also appear on other local branches.
- **Original problem:** A language `router.refresh()` changed the hidden `[locale]`
  segment key and remounted the same logical page, closing Settings, resetting
  inputs and re-entering loading states.
- **Design and owner:** `dist/server/app-page-segment-state.js` omits only the value
  of the dynamic `locale` segment from client state keys. Server params and
  response cache identities retain the locale.
- **Interaction:** V11 retains resolved-language response identity. V13 retains
  existing semantic layout/segment preservation checks during optimistic loading.
- **Regression evidence:** [Locale tests][locale-tests] verify first-response
  language without JavaScript, retained Settings/input state, and language through
  back/forward/reload. [Locale/cache tests][locale-cache-tests] verify storage isolation.

### V13 — `optimistic-loading-route-identity`

- **Origin:** UI commit `3896b8b97`, integrated into this branch by `792372e92`.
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

### V15 — `interception-source-response-vary` (retired in 1.4.7)

- **Origin:** Vinext 1.4.3 upgrade on 2026-11-05; exposed by the existing
  Gallery modal and Chinese modal production-artifact regressions.
- **Original problem:** Upstream now mirrors ordinary middleware response
  headers onto the downstream request. Gallery advertises language negotiation,
  while character details additionally negotiate `Accept`. Replaying the public
  Gallery source through locale middleware changes that mirrored `Vary` and
  caused the interception-source guard to return 404.
- **Retirement:** 1.4.7 runs source middleware in its own request context and
  applies its access decision independently. Upstream removed the source/target
  header comparison, superseding the local exception for `Vary`. [cloudflare/vinext#4650][upstream-4650]
- **Regression evidence:** [Locale/cache tests][locale-cache-tests] run the real
  proxy and request stage with differing response negotiation. [Gallery modal
  routing][modal-tests], [Chinese modal routing][locale-tests], and [mounted-slot
  context][budget-tests] exercise the built browser path.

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

- **Origin:** `5652fcb93` rejected unsuccessful legacy purge results;
  `6a9764a2f` adapted the contract to the 1.1.0 Response Store.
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

- **Origin:** `6a9764a2f` at the Response Store boundary; reworked for adapter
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
  the real Response Store's generated ETag under Miniflare.

### A03 — Preserve response fill time and cached HEAD length

- **Design and owner:** The Cloudflare adapter passes the render's start time
  to the Response Store for the foreground fill and any paired HTML or RSC
  response. The store's existing tag fence then prevents work started before
  an invalidation from publishing a fresh entry. For a successful HEAD response,
  the adapter preserves the authored GET length in a private stored header
  because the store drops body framing headers. On a HIT it restores the
  length and removes the private header.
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

### C01 — Keep metadata in the document head

- **Origin:** `719fb5558`, alongside V12.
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
| Custom intercepted-slot persistence | Upstream parallel-route handling adopted in `fccd85d8c` | V14 classifies empty content; it must not become another slot persistence implementation |
| Custom canonical client-reuse policy from `2c57c7481` | Upstream canonical RSC request helpers, with V11 retired in 1.4.3 | Do not reintroduce parallel application header/cache logic or cached shells for ordinary routes without loading boundaries |
| Public middleware pass-through exception from `a44b63c2b` | 1.1.0 request/response stages in `6a9764a2f` | Routing/access control must still run before shared response reuse |
| Legacy direct Workers Cache purge path | Official Response Store invalidation | Preserve A01's acceptance check and the existing caller's retry responsibility |
| V04 browser manifest projector | Published 1.3.0 browser manifest module | Do not reintroduce a second projection or runtime map list |
| V05 `no-transform` reinsertion | Published 1.3.0 Route Handler browser policy | Pages that need the directive must author it at their owner and add a regression |
| V09 browser query snapshot | Published 1.4.3 browser/hydration snapshots | Keep browser query and SSR hydration coverage |
| V11 rewritten RSC normalization | Published 1.4.3 canonicalization and route-tree-only prefetch | Preserve locale separation and real loading-boundary behavior |
| V15 interception Vary exception | Source middleware uses its own context in 1.4.7 ([upstream #4650][upstream-4650]) | Keep the locale rewrite and target Vary regression |

The installation manifest is separate from these runtime/wire contracts. Its
schema and capability tuple are current-only package metadata, installed together
with the patch and lockfile. Schema 21 identifies the fourteen installed capabilities.

## Recorded regression review

### Results for the reviewed patch hashes

The following gates passed during the implementation/combination review on
2026-10-18. This documentation pass checked their saved output and patch identity;
it did not rerun the full suites solely for prose changes.

| Gate | Recorded result | What it establishes |
| --- | --- | --- |
| Vinext and adapter focused suites | 11 files, 90 tests passed | Installed patch behavior, admission, identities, projection, scope isolation and adapter contracts |
| `pnpm check` | 43 static-check tasks and 36 test tasks successful | Repository type/lint/boundary checks and configured unit/workflow gates; some tasks used Turbo cache |
| Wiki unit tests within the full gate | 1,843 passed, 34 skipped | Current configured Wiki unit coverage; skipped provider tests are not accepted as passed |
| Workshop unit tests within the full gate | 5,668 passed, 3 skipped | Current configured Workshop unit coverage |
| `pnpm build:cloudflare` | 5 tasks successful | Current default build and artifact constraints |
| Wiki production-artifact browser selection | 18 passed in Chromium | Loading/skeleton routing, cache representations, locale/query/history, empty/active modal behavior |
| Workshop production-artifact browser selection | 5 passed in Chromium | Known shell, completed prefetch, unresolved-target preservation and private route/API behavior |
| Final E2E typecheck/lint and diff integrity | Passed | Final test edits typecheck/lint; no unresolved conflict or whitespace errors |
| Installation/merge integrity | Passed | Both patch hashes agree with the lockfile; fourteen installed capabilities; UI runtime hunks and both restored cache hunks preserved |

The earlier HTTP replay used real source-state headers and the framework's
`createRscRequestUrl()`, without test-side canonicalization. English and Chinese
variants of Lore, Fortunes, Gallery and Changelog, for both full RSC and loading
shells, produced sixteen MISS -> HIT -> HIT sequences with identical body hashes
within each sequence. The combined review retained the same server correction
and reran the built Lore/Fortunes shell and full-response separation regressions.
This does not claim byte equality across different builds.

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

Test repairs made during the review preserved these requirements: language tests
select the combobox in the active Settings panel instead of an obsolete label;
modal tests distinguish `aria-modal="true"` content from notification dialogs;
loading tests hold an actual navigation response after obtaining a known shell
instead of assuming network throttling will necessarily expose a fallback on HIT.

### Reproduction entrypoints

The focused suites live under `apps/wiki/tooling/build/vinext`. Run the
unit regression suites and the capability verifier linked by this document using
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

| Review date | Baseline / change | Outcome and next update |
| --- | --- | --- |
| 2026-10-18 | `792372e92` plus the two reviewed uncommitted cache corrections; hashes above | No remaining newly introduced product regression found in the recorded scope; this remains the pre-commit review snapshot. |
| 2026-10-18 | Commit introducing this file, identified by the Git query above | V11 extension, V14, regression tests and this tracking record delivered together locally. No push or deployment. |
| 2026-10-23 | Commit introducing `patches/vinext@1.3.0.patch` | Upgrade to vinext 1.3.0 and adapter 1.2.0; V04/V05 retired, twelve capabilities ported. Local verification only; no deployment. |
| 2026-10-23 | Following A02 rework | Stored pages answer validation from their stored validator; Handler conditionals still reach the handler. Local verification only; no deployed CPU measurement. |
| 2026-11-05 | Vinext 1.4.3, adapter 1.3.3 and Response Store 1.1.5 | V09/V11 retired; ten capabilities retained, V15 added, both adapter corrections ported. Local checks/build and 23 built-artifact browser tests passed; no deployment or performance claim. |
| 2026-11-12 | V16 added to vinext 1.4.3; schema 17 | External history entries restore with their own URL state. Local dev-server browser checks only; no built-artifact run or deployment. |
| 2026-11-21 | V17 added to vinext 1.4.3; schema 18 | Contextual loading shells of routes without a loading boundary skip the Response Store. Focused installed-runtime tests only; no built-artifact run or deployment. |
| 2026-11-22 | V18 added to vinext 1.4.3; schema 19 | Route, intercept and App initialization loads share only completed modules. Installed-runtime tests and a local built Preview Worker run with canceled first requests; local workerd honors `waitUntil()`, so the Production failure itself was not reproduced locally. No deployment. |
| 2026-11-30 | A04 added: Response Store 1.1.5 patch | Installed-store workerd tests only; no deployment, no measured edge acceptance. |
| 2026-12-01 | V19 added to vinext 1.4.3; schema 20 | Local installed-runtime metadata tracing regression for missing pages and ordinary failures. |
| 2026-12-02 | Vinext 1.4.7, adapter 1.5.0 and Response Store 1.2.1 | Schema 21 retires V15 and retains V19. A04 supports scheduled edge flushes alongside A05 revision fencing. See the [local upgrade verification](#vinext-147-upgrade). |
| 2026-12-04 | A06 added to the Response Store 1.2.1 patch | Revisions store their edge tags in R2, so a tag purge can evict their copies. Installed-store workerd tests with a modeled edge only; no deployment, no measured edge acceptance. The upgrade table above keeps the 2026-12-02 hash; A06 records the current one. |

[metadata-tracing-tests]: ../../apps/wiki/tooling/build/vinext/metadata-tracing.test.ts
[issue-789]: https://github.com/1zumIQ/abyss-of-the-dao/issues/789
[patch-index]: ../../patches/README.md
[vinext-patch]: ../../patches/vinext@1.4.7.patch
[cf-patch]: ../../patches/@vinext__cloudflare@1.5.0.patch
[issue-190]: https://github.com/1zumIQ/abyss-of-the-dao/issues/190
[issue-191]: https://github.com/1zumIQ/abyss-of-the-dao/issues/191
[issue-676]: https://github.com/1zumIQ/abyss-of-the-dao/issues/676
[issue-677]: https://github.com/1zumIQ/abyss-of-the-dao/issues/677
[issue-692]: https://github.com/1zumIQ/abyss-of-the-dao/issues/692
[issue-698]: https://github.com/1zumIQ/abyss-of-the-dao/issues/698
[issue-123]: https://github.com/1zumIQ/abyss-of-the-dao/issues/123
[issue-755]: https://github.com/1zumIQ/abyss-of-the-dao/issues/755
[rs-patch]: ../../patches/@cloudflare__workers-response-store@1.2.1.patch
[upstream-4650]: https://github.com/cloudflare/vinext/pull/4650
[upstream-4024]: https://github.com/cloudflare/vinext/pull/4024
[issue-179]: https://github.com/1zumIQ/abyss-of-the-dao/issues/179
[upstream-3832]: https://github.com/cloudflare/vinext/pull/3832
[upstream-3717]: https://github.com/cloudflare/vinext/pull/3717
[lockfile]: ../../pnpm-lock.yaml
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
[canonical-tests]: ../../apps/wiki/tooling/build/vinext/canonical-rsc-request.test.ts
[json-tests]: ../../apps/wiki/src/app/testing/integration/public-json-cache.test.ts
[invalidation-tests]: ../../apps/wiki/tooling/build/vinext/response-store-invalidation.test.ts
[transport-tests]: ../../apps/wiki/tooling/build/vinext/response-store-transport.test.ts
[concurrency-tests]: ../../apps/wiki/tooling/build/vinext/response-store-concurrency.test.ts
[purge-retry-tests]: ../../apps/wiki/tooling/build/vinext/response-store-purge-retry.test.ts
[budget-tests]: ../../e2e/wiki-prefetch-budget.spec.ts
[modal-tests]: ../../e2e/gallery-modal-routing.spec.ts
[scroll-tests]: ../../e2e/wiki-scroll-navigation.spec.ts
[query-tests]: ../../e2e/gallery-query-state.spec.ts
[locale-tests]: ../../e2e/locale-routing.spec.ts
[workshop-browser-tests]: ../../apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/preview-worker.spec.ts
[workshop-runner]: ../../apps/workshop/tooling/testing/browser-fixtures/cloudflare-preview/run-preview.ts
[wiki-config]: ../../apps/wiki/next.config.mjs
[workshop-config]: ../../apps/workshop/next.config.mjs
