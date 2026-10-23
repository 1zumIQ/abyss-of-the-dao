# Vitest pools and environment measurements

This records the implementation and full-suite measurements for
[#153](https://github.com/1zumIQ/abyss-of-the-dao/issues/153).
All **18 Vitest configurations and 19 execution entries** were evaluated,
including Catalog Data's separate build integration entry. Together they cover
1,148 distinct files and 11,114 test outcomes: 11,076 passing and 38 existing
skips. Rust Resolver is not a Vitest pool; it remains in the existing aggregate
check. Browser and explicit provider commands retain their existing schedule.

## Final configuration

- Catalog uses isolated `vmThreads`, with 45 Node and 11 jsdom files.
- Auth uses isolated native `threads` for all 359 tests.
- Scripts uses isolated `threads`, with 38 Node and 34 jsdom files.
  Tests that exercise real DOM, browser diagnostics, script injection,
  storage, history or capabilities retain jsdom.
- Wiki uses `threads` for its 158-file Node project and `forks` for its
  110-file browser project. Five metadata/SSR/route TSX files in the browser
  project explicitly select Node while keeping forks. The effective environment
  count is therefore 163 Node and 105 jsdom. Browser auth channels remain
  separated by process.
- Workshop Workers uses isolated `vmThreads` for all 13 Node files / 71 tests.
  This config executes real entrypoint classes with the existing Cloudflare
  base-module doubles; it is not a custom Miniflare pool.
- Workshop main remains on forks: 463 Node and 161 jsdom files. All other
  entries retain forks.

All configurations still use `defineDaoyuanVitestConfig`. Catalog and Workshop
Workers use the existing heavy-worker ceiling (33% of cores locally, 50% under
`CI=true`) and a `256MiB` per-worker VM heap recycling threshold. Wiki's mixed
projects share one worker ceiling. No repository-wide pool override or
`--no-isolate` switch was added. VM files receive fresh contexts and module
graphs, while files in a worker share its real process; this differs from fork
isolation. See the [Vitest pool reference](https://vitest.dev/config/pool).

The shared console guard, existing Scripts console exception, mock clearing,
test/hook timeouts, and DOM cleanup for jsdom files remain in place. All 37
changed test files only add a Node environment annotation: no test body,
fixture, assertion, skip, timeout or test include coverage was weakened.
Public commands, CI/hooks, Turbo stage order and outer concurrency are unchanged.

## Method

Measured on 2026-10-23 with Node 24.15.0, Vitest 5.0.5, Apple M5 Pro (18 logical
cores, 48 GiB), and macOS 26.6.2. Every comparison uses a fresh Node process,
a warm filesystem and `--maxWorkers=4`. Repository measurements run serially.
The pinned Node executable launches each workspace's `node_modules/vitest/vitest.mjs`
directly, bypassing pnpm/Turbo startup and Turbo result caching. Normal Vitest
module caching remains enabled. The effective command is:

```text
<pinned-node> node_modules/vitest/vitest.mjs run --config <workspace-config>
  --maxWorkers=4 --pool=<candidate> --reporter=json --outputFile=<report>
```

VM trials additionally use `--vmMemoryLimit=256MiB`. The final Wiki mixed-pool
trial omits the global `--pool` override. Catalog Data unit retains its public
command's exclusion of `src/build/build-data.integration.test.ts`; that file
is measured separately as its build entry. The external provider test stays
skipped unless its existing opt-in is explicitly enabled.

Each pool first runs the complete entry once. Successful alternatives then run
three more times in alternating order; tables show their medians. Repeat timing
records the actual process exit in a waiter thread; the first screening used
polling and can include approximately one extra 50 ms sampling interval.
Failed screening times are marked with `*` and are diagnostic observations,
not accepted speedups. No failing candidate was made green by relaxing tests.
Exact sorted file/full-test-name/status inventories match the forks reference
for every successful alternative and final selected configuration.

RSS is the peak sum of the process and descendants, sampled about every 50 ms;
the table gives the median of three peaks. Shared pages can be counted more
than once for forked processes, and a short peak can fall between samples.
This is not a precise comparison of physical memory. VM heap thresholds are
recycling triggers after files, not hard RSS limits.

## Complete pool comparison

The environments in this table are those at the start of the expanded audit:
Catalog already has its Node/jsdom split, and Scripts has the first seven new
Node annotations. The additional 25 Scripts and five Wiki environment changes
are measured separately below. Small differences of a few milliseconds do not
justify changing otherwise suitable configurations.

| Entry | Files / tests (existing skips) | forks (s) | threads (s) | vmThreads (s) | vmForks (s) |
| --- | --- | ---: | ---: | ---: | ---: |
| check-ip | 1 / 8 (0) | 0.261 | 0.241 | 0.269 | 0.278 |
| rule-engine | 1 / 36 (0) | 0.216 | 0.211 | 0.233 | 0.246 |
| cloudflare-waf | 2 / 16 (0) | 0.227 | 0.216 | 0.242 | 0.250 |
| webmcp | 1 / 18 (0) | 0.223 | 0.206 | 0.231 | 0.248 |
| search | 5 / 30 (0) | 0.261 | 0.241 | 0.248 | 0.257 |
| schema | 6 / 61 (0) | 0.293 | 0.273 | 0.254 | 0.270 |
| i18n | 4 / 18 (0) | 0.592 | 0.589 | 0.611 | 0.611 |
| notifications | 3 / 79 (0) | 2.671 | 2.655 | 2.679 | 2.671 |
| monitoring | 7 / 68 (0) | 0.632 | 0.619 | 0.598 | 0.597 |
| ui | 7 / 40 (0) | 1.065 | 1.053 | FAIL 0.818* | FAIL 0.815* |
| auth | 24 / 359 (0) | 0.716 | 0.639 | FAIL 0.439* | FAIL 0.509* |
| catalog | 56 / 378 (0) | 2.634 | 2.473 | 2.266 | 2.265 |
| catalog-data | 36 / 399 (1) | 9.374 | 9.428 | 9.622 | 9.532 |
| catalog-data-build | 1 / 9 (0) | 6.362 | 6.273 | 13.510 | 13.586 |
| workshop-workers | 13 / 71 (0) | 1.132 | 1.026 | 0.803 | 0.819 |
| verification | 17 / 253 (0) | 19.492 | 19.207 | FAIL 20.241* | FAIL 20.388* |
| scripts | 72 / 1,032 (0) | 10.368 | 9.982 | FAIL 6.125* | FAIL 6.303* |
| wiki | 268 / 1,991 (34) | 28.505 | FAIL 32.217* | FAIL 20.837* | FAIL 20.865* |
| workshop | 624 / 6,248 (3) | 87.915 | FAIL 88.362* | FAIL 77.074* | FAIL 79.602* |

Median sampled peak RSS, GiB; failed candidates show their single screening
sample with `*`:

| Entry | forks | threads | vmThreads | vmForks |
| --- | ---: | ---: | ---: | ---: |
| check-ip | 0.214 | 0.167 | 0.163 | 0.208 |
| rule-engine | 0.163 | 0.145 | 0.164 | 0.212 |
| cloudflare-waf | 0.280 | 0.154 | 0.191 | 0.288 |
| webmcp | 0.163 | 0.145 | 0.164 | 0.211 |
| search | 0.260 | 0.216 | 0.236 | 0.442 |
| schema | 0.220 | 0.229 | 0.243 | 0.441 |
| i18n | 0.563 | 0.442 | 0.435 | 0.530 |
| notifications | 0.718 | 0.617 | 0.593 | 0.733 |
| monitoring | 0.718 | 0.571 | 0.556 | 0.767 |
| ui | 1.031 | 0.860 | 0.854* | 1.099* |
| auth | 0.435 | 0.338 | 0.470* | 0.656* |
| catalog | 1.088 | 1.253 | 1.168 | 1.289 |
| catalog-data | 2.832 | 2.737 | 2.961 | 3.168 |
| catalog-data-build | 1.440 | 1.329 | 1.372 | 1.396 |
| workshop-workers | 0.955 | 0.820 | 0.801 | 0.945 |
| verification | 2.589 | 2.616 | 2.676* | 2.609* |
| scripts | 2.625 | 2.382 | 2.606* | 3.236* |
| wiki | 1.982 | 2.035* | 3.727* | 3.603* |
| workshop | 7.470 | 6.621* | 6.784* | 9.696* |

## Accepted changes

The selected configurations retain the same file/test/status inventories.
Scripts and Wiki baseline runs preceded their environment and pool edits.

| Entry | Before median (s) | Selected median (s) | Reduction | Sampled RSS before / after (GiB) |
| --- | ---: | ---: | ---: | ---: |
| Auth | 0.716 | 0.639 | 10.8% | 0.435 / 0.338 |
| Catalog | 2.634 | 2.266 | 14.0% | 1.088 / 1.168 |
| Scripts | 10.368 | 7.748 | 25.3% | 2.625 / 2.413 |
| Wiki | 28.505 | 28.038 | 1.6% | 1.982 / 1.971 |
| Workshop Workers | 1.132 | 0.803 | 29.1% | 0.955 / 0.801 |

The initial Catalog migration, before this expanded audit, separately measured
the original mostly-jsdom forks configuration at 6.246 s versus 2.265 s for the
Node/jsdom VM configuration (three runs each, 63.7% lower). That original
configuration predates the environments used by the complete pool table above.
Scripts with its additional 25 Node annotations but retaining forks measured
7.962 s; selecting threads then reduced that to 7.748 s. Most of its improvement
therefore comes from avoiding unnecessary DOM setup.

These are per-entry process times. They cannot be summed to claim a root-check
speedup: Turbo still runs up to eight test tasks concurrently and Workshop main
remains the longest task.

## Rejected alternatives and evidence boundaries

- Auth VM pools each fail one original native `Response.json()` SyntaxError
  identity assertion. Crypto, jose and IndexedDB cases pass; they are not the
  observed incompatibility.
- UI VM pools each fail 13 app-entrance cases: eleven missing
  `setResourceTimingBufferSize`, one missing `getEntriesByType`, and one
  non-configurable `window.top` getter.
- Verification VM pools each fail the existing ESLint configuration loading
  test with `Unexpected token 'export'` in VM ESM loading. All 253 names collect;
  the precise imported module responsible was not identified.
- Scripts VM pools fail the real Vite/Vue build fixture with a Rolldown
  `BindingViteResolvePluginConfig.builtins` String/RegExp binding error, leaving
  its seven cases blocked. Two original v1 resume object-match assertions also
  fail despite identical printed values; the precise mismatching identity was
  not established. Both cases and the complete build fixture remain enabled.
- Wiki VM pools fail to collect 45 cases (38 proxy and seven image-worker
  cases), then fail native Vite/Rolldown and browser Performance checks.
  Whole-suite threads also fails an auth confirmation-signal assertion.
  The real named BroadcastChannel and signal-less background session refresh
  provide a supported cross-file race explanation; the sending file was not
  traced. Keeping the browser project on forks passes all three final runs.
- Workshop whole-suite threads fails the existing 10,000-level CSS fixture:
  the larger worker stack does not trigger the parser RangeError that the
  process-stack test expects. VM pools additionally fail to collect 165 cases
  and produce 36 (vmThreads) or 35 (vmForks) failures across Error/DOMException,
  structuredClone, native binding and Performance boundaries. No PGlite failure
  was established by these reports.
- A Workshop candidate kept the CSS file in forks and ran the other 623 files
  in threads. One complete run had the exact passing inventory but exited 1;
  a diagnostic rerun exited 0. Vitest's JSON reporter omits unhandled errors,
  so the first run's cause cannot be recovered. The candidate was removed;
  Workshop main remains unchanged on forks. Passing counts alone did not
  satisfy acceptance.
- Catalog Data passes all pools, including real Sharp transforms. VM pools
  nevertheless more than double its nine-test build integration time. This is
  a measured performance rejection, not an assumed native-addon incompatibility.
- The other small suites show only small absolute gains or overlapping ranges;
  their existing Node/jsdom environments and forks pools remain appropriate.

## Environment audit and memory recycling

Every remaining test file was inspected for actual DOM requirements. All 153
Workshop jsdom TSX files and eight jsdom TS files exercise DOM/render/hooks or
browser state, so none moved. Monitoring's three DOM files, Notifications' two,
UI's five and i18n's two retain real browser behavior. Auth, Schema, Search,
WebMCP, Cloudflare WAF, Rule Engine, Check IP, Catalog Data and Verification were
already Node-only. Adding a DOM environment to those entries would add unused
work rather than remove startup cost.

Separate single-worker probes observed real worker messages and termination
without changing tests. Catalog's normal 256 MiB limit did not trigger during
its 56-file run (237.79 MiB maximum heap); lowering the CLI threshold to 192 MiB
caused three within-project replacements, with all 378 tests still passing.
Workshop Workers' shipped 256 MiB limit triggered at 263.07 MiB after seven
files; a new thread completed the remaining six. A temporary 64 MiB limit used
seven threads. Both probes retained all 13 files / 71 passing tests.
No synthetic allocation or assertion change
was needed, and neither probe is part of the shipped test setup.

## Repository verification

- `TURBO_FORCE=true pnpm check` passed all 44 static tasks and all 20 test tasks,
  with zero cache hits in either stage. The existing concurrent test stage took
  91.041 s; this is an acceptance run, not a controlled aggregate speedup claim.
- `pnpm build:cloudflare` passed all five tasks, with one cache hit.
- `git diff --check` passed. Independent reviews checked configuration
  inheritance, worker ceilings, environment imports, unchanged assertions,
  exact inventories and the reported measurements.

No additional browser E2E or remote provider integration was run for this
test-runner change.
