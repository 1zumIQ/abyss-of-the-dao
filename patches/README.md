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

- [V01](../docs/development/vinext-patch-regression-tracking.md#v01--mounted-slot-prefetch-compatibility) `mounted-slot-prefetch-compatibility`
- [V02](../docs/development/vinext-patch-regression-tracking.md#v02--prefetch-interception-context) `prefetch-interception-context`
- [V03](../docs/development/vinext-patch-regression-tracking.md#v03--route-group-interception-ownership) `route-group-interception-ownership`
- [V06](../docs/development/vinext-patch-regression-tracking.md#v06--active-request-scope-exit) `active-request-scope-exit`
- [V07](../docs/development/vinext-patch-regression-tracking.md#v07--explicit-route-provider-cache-policy) `explicit-route-provider-cache-policy`
- [V08](../docs/development/vinext-patch-regression-tracking.md#v08--request-interception-cache-identity) `request-interception-cache-identity`
- [V10](../docs/development/vinext-patch-regression-tracking.md#v10--encoded-route-handler-cache-identity) `encoded-route-handler-cache-identity`
- [V12](../docs/development/vinext-patch-regression-tracking.md#v12--locale-independent-client-state) `locale-independent-client-state`
- [V13](../docs/development/vinext-patch-regression-tracking.md#v13--optimistic-loading-route-identity) `optimistic-loading-route-identity`
- [V14](../docs/development/vinext-patch-regression-tracking.md#v14--empty-slot-cache-context) `empty-slot-cache-context`
- [V16](../docs/development/vinext-patch-regression-tracking.md#v16--external-history-restore-url-state) `external-history-restore-url-state`
- [V17](../docs/development/vinext-patch-regression-tracking.md#v17--contextual-loading-shell-cache-bypass) `contextual-loading-shell-cache-bypass`
- [V18](../docs/development/vinext-patch-regression-tracking.md#v18--request-owned-module-loads) `request-owned-module-loads`
- [V19](../docs/development/vinext-patch-regression-tracking.md#v19--navigation-signal-tracing) `navigation-signal-tracing`

`@vinext/cloudflare@1.5.0` carries three corrections:

- [A01](../docs/development/vinext-patch-regression-tracking.md#a01--propagate-unsuccessful-invalidation) Propagate unsuccessful invalidation
- [A02](../docs/development/vinext-patch-regression-tracking.md#a02--answer-conditional-and-range-requests-by-response-owner) Answer conditional and Range requests by response owner
- [A03](../docs/development/vinext-patch-regression-tracking.md#a03--preserve-response-fill-time-and-cached-head-length) Preserve response fill time and cached HEAD length

Wiki also relies on unpatched vinext behaviour that an upgrade must re-verify: `cacheLife()`
outside a "use cache" scope keeps a render out of the response cache (the Wiki Datasets
section of the [Wiki runtime](../docs/architecture/wiki-cloudflare-runtime.md) names the check),
and a `force-dynamic` page bypasses the shared response stage before its lookup, which keeps the
landing redirect off the Response Store ([#676](https://github.com/1zumIQ/abyss-of-the-dao/issues/676);
`apps/wiki/src/app/[locale]/landing-cache.test.ts` runs the installed request stage and adapter).

Remove each capability only after an upstream release provides equivalent behavior and its
regression passes. Schema 21 identifies this release's fourteen capabilities. The [upgrade record](../docs/development/vinext-patch-regression-tracking.md#vinext-147-upgrade) records the three patch hashes and local verification.

## Workers Response Store purge acknowledgement

The `@cloudflare/workers-response-store@1.2.1` patch's purge acknowledgement and edge tag purge are
designed and tested in [A04](../docs/development/vinext-patch-regression-tracking.md#a04--settle-queued-response-store-tombstones-before-acknowledging)
and [A06](../docs/development/vinext-patch-regression-tracking.md#a06--purge-the-edge-by-a-purges-own-tags).

The patch keeps its schema out of upstream's numbered migrations (`metadata_schema_migrations`,
which 1.2.1 ends at 10). Its migrations are named rows in `daoyuan_patch_migrations`
(`edge-tag-purge-1`), and its columns and tables start with `daoyuan_`. A `CacheMetadata` object
refuses to start when it records an upstream migration newer than 10, or a patch migration this
build does not know. The refusal is in the object's constructor, so every request that reaches
the object fails. It is deliberately loud, and it turns an unported upgrade into an outage.

Any upgrade of `@cloudflare/workers-response-store`, including one that only `@vinext/cloudflare`
pulls in, must port this patch before it merges:

1. Re-create the patch on the new release (`pnpm patch`, then `pnpm patch-commit`), even when
   pnpm still applies the old one cleanly.
2. Read the new release's `metadata-do.js` migrations. If they go past 10, check that none of
   them touches a `daoyuan_` column or table, then raise `DAOYUAN_PATCH_UPSTREAM_SCHEMA` to the new
   highest version.
3. Change the patch's own schema only through a new named migration in `daoyuan_patch_migrations`,
   never a numbered one, and fold changes that have not shipped into the unshipped migration.
4. Run `apps/wiki/tooling/build/vinext/response-store-purge-retry.test.ts`. Every store test in
   it starts a `CacheMetadata` object, so an unported schema fails the whole file. Its upgrade
   case also starts the patched store on storage with upstream's schema, rows and queued
   tombstones.
5. Record the new patch hash in A06.

Remove the purge correction when an upstream release no longer acknowledges a purge or
invalidate while earlier tombstones are queued in R2 or
at the edge, never lets concurrent settlements or alarm retries send a queued row twice at once,
keeps each Durable Object call bounded, serves every copy of a revision with that revision's tags
and purges the edge for a tag purge in about one request per 100 of its tags rather than per 100
matched responses, and passes `response-store-purge-retry.test.ts` without the patch.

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
Introduced by `1b4d02286`.
Remove when the upstream lint path skips these same unused steps.
