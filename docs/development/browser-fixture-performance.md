# Browser fixture startup and parallelism

This records the implementation and local verification for
[#154](https://github.com/1zumIQ/abyss-of-the-dao/issues/154) and
[#155](https://github.com/1zumIQ/abyss-of-the-dao/issues/155).

## Ownership and reuse

The DPoP configuration uses four workers with `fullyParallel: false`. Files and
browser projects can run concurrently; cases within a file remain sequential.
Chromium, WebKit and emulated iPad WebKit retain their existing cases, assertions,
timeouts and retry settings. See [Playwright parallelism](https://playwright.dev/docs/test-parallel).

The cookie-auth fixture reuses only certificate/key bytes and the three browser
bundle variants (Cookie, DPoP and Workshop React) inside the loaded worker
process. A fresh worker/run builds from current source and configuration. There
is no persistent artifact cache or same-process source watching. A rejected
initialization is discarded so the next setup can retry.

Each setup still owns its HTTPS listener, temporary directory and certificate
path, fresh origins and signing/encryption secrets, server bundle, repositories,
provider state and HTTP evidence. Server bundles embed those changing inputs and
are always rebuilt. Setup failure and normal teardown close the owned listener,
remove the temporary directory and release its CommonJS route cache entry.

The root Playwright configuration omits its app server only for explicit paths
to reviewed standalone specs. The selection helper distinguishes common CLI
option values from file selectors and checks their regular-expression matches
against the actual file inventory. Broad, mixed, unknown, `--` passthrough and
UI-mode selections retain the existing app startup. Current App acceptance can be selected with:

```sh
pnpm test:e2e:apps e2e/changelog-virtualization.spec.ts
pnpm --filter @daoyuan/workshop-client test:e2e shared-toast.spec.ts
pnpm --filter @daoyuan/ui test:e2e mobile-shell.spec.ts
pnpm --filter @daoyuan/editor test:e2e entry-layout.spec.ts
```

`modal-layout-parity.spec.ts` also navigates real Wiki routes and continues to
require the app server. An external `PLAYWRIGHT_BASE_URL` retains its existing
behavior. Capability fixtures now live with their owning packages and use
`@daoyuan/config/testing/browser-fixture`; the root full E2E command schedules
the package suites and Workshop compositions before App acceptance. Native-timeout recovery tests and
normal versus fixture-specific production builds are unchanged.

When the root configuration starts an application server, Playwright now sends
`SIGTERM` and allows ten seconds for teardown. This reaches the development
launcher's existing signal-forwarding and temporary-file cleanup. The previous
default immediate kill left app children behind during the baseline run.

## Measurement method

Measured locally on 2026-10-23 against baseline
`26acc1d84259e825739f5ef609e7007c23e5f25c`, with pnpm 11.6.0, pinned Node
24.15.0, Playwright 1.61.1, macOS 26.6.2 and an Apple M5 Pro with 18 logical
cores and 48 GiB memory. Browser command comparisons ran sequentially with
separate JSON reports and output directories. These are bounded local samples,
not repeated-run distributions or physical iPad acceptance.

| DPoP configuration | Command wall time | Playwright time | Result |
| --- | ---: | ---: | --- |
| Before: one worker, original fixture | 82.54 s | 81.215 s | 34 passed |
| After: four workers, worker-local immutable bytes | 27.78 s | 27.369 s | 34 passed |

The sorted file/title/project/status inventories match exactly. Both runs had
zero skips, retries, flakes and errors. This pair saved 54.76 seconds (66.3%)
for the DPoP command, including both changes; it does not isolate the worker
count's contribution or establish the same saving for the whole verification
stage.

```sh
pnpm exec playwright test --config e2e/auth/dpop.playwright.config.ts \
  --reporter=json --output=/tmp/daoyuan-dpop-measurement
```

For setup costs, temporary copies beside the fixture used `performance.now()`
around certificate generation/loading, the server esbuild call, and browser
build/reuse. Each variant ran in a fresh `pnpm exec tsx` process with one cold
setup followed by five sequential warm setups; each server stopped immediately.
No browser ran in this probe. Remaining startup includes listener creation,
provider-file writing and server-module evaluation. Cold means a fresh process,
with ordinary OS filesystem caches. Warm columns are independent medians and
need not sum exactly.

| Variant | Version | Cold total (ms) | Warm TLS (ms) | Warm server build (ms) | Warm browser build/reuse (ms) | Warm remaining startup (ms) | Warm total (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cookie | Before | 151.47 | 19.52 | 44.82 | 9.54 | 21.42 | 92.93 |
| Cookie | After | 175.40 | 0.23 | 43.89 | 0.0024 | 21.73 | 65.79 |
| DPoP | Before | 146.61 | 25.74 | 41.84 | 11.38 | 22.87 | 107.35 |
| DPoP | After | 162.78 | 0.25 | 43.33 | 0.0035 | 21.86 | 65.42 |
| Workshop | Before | 352.33 | 27.12 | 61.40 | 151.39 | 49.77 | 289.62 |
| Workshop | After | 368.83 | 0.28 | 64.75 | 0.0031 | 52.22 | 116.55 |

These samples support warm reuse savings. They show no cold-start improvement;
new workers still generate certificates and compile their first bundle variant.

## Regression verification

Fixture lifecycle tests use native HTTPS with the generated certificate and
exercise all three browser variants, independent server origins/secrets and
evidence, cross-fixture session rejection, sibling-safe teardown, early OpenSSL
failure cleanup and successful recovery in the same process.

At the original measurement, the combined shared-toast, shared-mobile-shell and workshop-entry-layout
selection passed the same 21 cases before and after. The full root discovery
inventory then contained 205 cases with the same project identities. Starting the
changed standalone selection with ports 3000–3003 empty leaves those ports
unused. A real-route gallery-query-state selection passes and still starts
the app server; normal teardown leaves no owned app listeners or child
processes. The combined baseline reused an already-started app server, so its
timing is not a cold service-startup comparison.

A separate shared-toast-only comparison starts with empty app ports and passes
the same eight Chromium Mobile cases. The original command takes 31.23 seconds
and starts the application zones; the changed command takes 21.20 seconds and
starts only the test's fixture server. This is one pair of command wall times,
not an isolated measurement of application compilation or a claim that browser
assertions became faster. The original leaked app children were explicitly
cleaned up before subsequent empty-port checks.

The existing parallel verification stage is exercised without cached task
results using its unchanged task selection and outer concurrency:

```sh
TURBO_FORCE=true pnpm exec turbo run \
  test:auth-cookie-flow test:auth-dpop-flow test:workshop-runtime \
  db:check db:verify-rebaseline db:verify-current-lineage test:e2e:navigation \
  --concurrency=4 --output-logs=new-only
```

All seven tasks passed with zero cache hits (86.27 seconds command wall time).
DPoP ran with four workers alongside the existing browser/database work:

| Browser task in the parallel stage | Passed | Reported time |
| --- | ---: | ---: |
| Cookie flow | 12 | 16.6 s |
| DPoP flow | 34 | 31.4 s |
| Workshop runtime | 44 | 1.4 min |
| Workshop navigation | 19 | 22.1 s |

Database checks, rebaseline verification and current-lineage verification also
passed. The runtime suite retained its real 41-second recovery cases and other
native deadlines. After the stage there were no cookie-auth temporary
directories or remaining Playwright workers. `pnpm check` also passed; its
verification suite contains 19 files / 273 tests, including the 20 new selection
and fixture lifecycle cases. Unchanged checks were allowed to use Turbo's cache.
`pnpm build:cloudflare` passed all five build tasks (three cache hits).
