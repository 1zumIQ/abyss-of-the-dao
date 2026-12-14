# Writing tests

A test states one behaviour and fails only when that behaviour changes. Copy
edits, restyling, a renamed CSS class or a moved helper must not fail it. These
rules apply to Vitest unit and component tests and to Playwright browser suites
alike.

## Find things the way people do

- Query by role and accessible name, label or text a person reads. Take the name
  from the owning package's message catalog, never a typed literal:

  ```ts
  import { translate } from '@daoyuan/i18n/core';
  import { messages } from './messages';

  const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
    translate(messages, 'en', key, parameters);

  screen.getByRole('button', { name: t('reviewworkspace.closeReviewWorkspace') });
  ```

  A copy edit then changes nothing, and a removed key fails typechecking instead
  of a run nobody watches. `packages/script-review/src/ui/ReportPanel.test.tsx`
  is the model.
- Copy itself is a catalog's concern. Test wording only where wording is the
  behaviour: a plural rule, an interpolated value, a locale fallback. Do that
  once, in one `it.each` over locales.
- Read state from the accessibility tree (`aria-expanded`, `aria-current`,
  `aria-pressed`, `disabled`), not from class names, `data-*` probes, test IDs
  or `parentElement` walks. Use `within(region)` to scope instead of walking the
  DOM.
- Don't glue label and value into one string (`'Package IDmod:…'`). Find the
  label's element, then assert its value.
- Assert DOM order only when reading order is the requirement.

## Assert outcomes, not wiring

- Mock only real boundaries: network, storage, the clock, the Tavern host,
  `next/navigation`, third-party widgets. Render real sibling components and
  real hooks.
- Prefer an in-memory fake with state over `vi.fn()` chains. Assert what a
  person or caller observes. Keep call assertions for side-effect contracts (a
  write, a delete, a message sent), and assert the arguments that matter.
- Errors: assert the error class or its `code`, kind or Zod issue path, not its
  English message.
- The expected value comes from a literal, an independent oracle
  (`node:crypto` for SHA-256) or a shipped fixture, never from the code under
  test.
- Don't pin a constant to its own literal. Pin it only when it's a shipped or
  persisted contract, and say which.
- Workflow's own esbuild ignores Vite aliases, so Workflow tests keep the step
  source snapshot their relative step imports resolve to; a symlink or an alias
  does not replace it.

## Time

- A unit test's duration never depends on the clock, and it never patches the
  realm's timers. No `vi.useFakeTimers`, `vi.setSystemTime`, real sleeps,
  `await Promise.resolve()` loops or `vi.getTimerCount()`.
- Move time through the seam the code has: `TestClock` in `it.effect` tests,
  `makeTestRunner()` for an owner that takes a runner, `createVirtualTimers()`
  for an Effect-free entry. See [writing code with Effect](./effect.md#tests).
- Wait for what the code does (a resolved call, an emitted event, a state a
  person sees), not for a duration.

## Game versions

- For behavior involving the default, latest, or all published series, take the
  expected keys and labels from the version registry. Give any synthetic
  version fixture its own explicit availability set and exercise gaps against
  that set. Avoid rebuilding the product's selection logic in the assertion.
- Use exact card versions when testing a historical route, identity, or wire
  contract. For checks that iterate registered cards, use each card's shipped
  input as the comparison when behavior is authored there.
- Use `unregisteredVersions()` for fixtures that add a patch or a series. A
  real release can then take the next number without colliding with a test.

## One behaviour per test

- Name the behaviour: "keeps the draft when the save fails".
- One action and its outcome per test, about five assertions. Split a test that
  walks through phases.
- Vary data with `it.each`, not copied tests.
- Fixtures carry the data; the test asserts the few fields it's about, with
  `toMatchObject` rather than a deep equal of the whole object. Byte goldens are
  for shipped artifacts only.

## Property tests

A fixed bug whose failing input stands for a class becomes a property, not one
more example. Write `<module>.property.test.ts` beside the module with
`fast-check`; `packages/schema/src/canonical-json.property.test.ts` and
`tooling/verification/tests/ci-plan.test.ts` are models.

- State a law the code must keep: decoding what was encoded gives it back,
  applying twice equals applying once, order doesn't change the result, a
  limit is never exceeded, the result agrees with a simpler model. The oracle
  is independent of the code under test.
- The generator produces the class the bug lived in: empty segments, astral
  code points, duplicate keys, boundary sizes, a trailing slash. Check that
  the property fails with the fix reverted; a generator too weak to do that
  needs strengthening, not a lower bar.
- When the inputs are few enough to list, list them all, and title the test
  "for every …". That is a proof over those inputs. A random run is evidence;
  don't call it a proof.
- Pass a fixed `seed` and at most 300 runs. A property file takes about two
  seconds or less: it runs in the commit gate.
- A counterexample you won't fix in the same change stays as `it.fails`, with
  the smallest input in a comment. The test turns red when the behaviour
  changes, which is when to decide what it should be. Never narrow a
  generator to make a property pass.

## Runtime and memory probes

A suite that starts workerd or Miniflare, or runs a Node subprocess under a
capped heap, is a probe. List it under `probes` in its workspace's
`defineDaoyuanVitestConfig` options. Probes form the `probes` Vitest project,
which the workspace's `test:probes` task runs one file at a time
(`VITEST_MAX_WORKERS=1` in the script, because that variable overrides any
configured `maxWorkers`). Other suites stay in `test:unit`. Wiki explicitly
separates Node and jsdom projects from its probe project. Both tasks run
in `pnpm check` and CI.
Within a probe file, build a bundle or fixture once when its inputs are the
same, and keep heap caps, shapes and lifecycle samples as they are: a slow
probe gets its own budget, not a larger timeout.

## Unit test groups

Workshop splits its unit suites by the application module they test, and
Editor by layer, under `groups` in their `defineDaoyuanVitestConfig` options. Each group is the Vitest
project `unit:<name>` and the cached Turbo task `test:unit:<name>`. A group
task hashes only what its suites load: the directories that hold the sources
they import (without subdirectories or other suites), its own suites by
name, and the `transit` task of each workspace package they reach. An edit
to a registry handler reruns the groups that import it, and a dependency
that only the review routes import reruns the review group alone. Suites no
group claims stay in `test:unit`, which hashes the whole workspace minus the
grouped suites.

A grouped suite and the workspace sources it loads must not read files,
list directories or start processes, and may load a computed module only
when a string in the call names the file, as in
`import(pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href)`. No
static analysis can tell what such a read depends on, so exclude those suites
with a `!` pattern and leave them in `test:unit`. Writing temporary files is
fine.

After changing a group or what its suites import, run
`pnpm -s write:test-groups`. It rewrites the group tasks in the workspace's
`turbo.json` and their scripts. Name a new group in the root `check:test`
command. Verification's `test-groups` suite fails when a suite is in two
projects or none, the inventory differs from the ungrouped one, the written
tasks are stale, a grouped suite reads files, or Turbo does not hash a file
a group loads. `pnpm --filter @daoyuan/workshop test` still runs every unit
project in one Vitest run.

## Browser suites

- Run correctness checks in `pnpm check` or `pnpm verify:local`. Keep real
  clicks, visible results, pixel discrimination, animation order, stable
  scrolling and geometry in these checks. Dialog size measures layout.
  Presented pixels require captured frames aligned with the page input clock.
- Use event barriers to hold an in-flight request or release a database
  operation. Use one controlled clock for a business deadline and the
  corresponding wait. Keep meaningful limits on work, such as concurrency,
  requests or renders, and retain heap caps and hang protection.
- A change in machine speed alone must not fail correctness. Keep absolute
  time goals in [browser benchmarks](../operations/ci.md#browser-benchmarks).
  A CPU throttle multiplies the current host speed. Keep the original
  target, workload, statistic and samples together. Tag the measured path
  `@performance-budget`. Share the interaction with the correctness test so
  exercising either path still checks the outcome.
- In a measured run, fail on missing samples or unsupported observers. A
  supported Long Tasks observer can report zero entries. This records a zero
  peak above the browser's detection threshold, not a zero-cost interaction.
  Repeated timing samples are independent measurements. Never retry a slow
  sample to select a better result.
- Fixture pages mount the same shell production mounts, so phone controls that
  live in the shell's dock exist in the fixture too.
- No test waits on the network. The Wiki suite's development server
  projects catalog images through `e2e/fixtures/catalog-asset-origin.ts`,
  which answers each image with a
  stand-in of its catalog size; a spec that holds or inspects image requests
  matches `catalogAssetOrigin`, never a CDN host.
- Geometry: assert containment (`child.right <= container.right`), no overflow
  (`scrollWidth <= clientWidth`, no page scroll) and alignment between two
  elements. Never assert against literal viewport pixels.
- Viewports: one width per breakpoint where behaviour changes (a phone width
  and a desktop width, plus a boundary when the boundary is the subject). Don't
  loop identical assertions over many widths.
- No fixed sleeps (`waitForTimeout`). Wait on observable state:
  `expect(...).toBeVisible()`, `toBeInViewport()`, `expect.poll` on a value,
  `element.getAnimations()` settling.
- A missing fixture row fails the test; never `test.skip` on a condition the
  fixture should guarantee.
- Unit tests already cover component behaviour. A browser test covers what only
  a real browser shows: layout, scrolling, focus, pointer and keyboard,
  animation.

## Profiling test time

Measure before raising a timeout, adding workers or splitting a file.
`pnpm -s profile:tests` runs a command and writes its evidence to
`.daoyuan/test-profiles/<time>-<label>/`, which Git ignores:

```bash
VITEST_MAX_WORKERS=2 pnpm -s profile:tests --label schema --runs 3 vitest -- pnpm --filter @daoyuan/schema test:unit
pnpm -s profile:tests --label gate turbo -- test:unit --filter=@daoyuan/schema
DAOYUAN_BROWSER_RETRIES=1 pnpm -s profile:tests --label mobile playwright -- --project=chromium-mobile e2e/changelog-virtualization.spec.ts
```

- `vitest` runs any command. Every Vitest run it starts adds a reporter that
  records each module's environment, prepare, setup and collect (import and
  transform) time apart from its tests, every case's duration and retries, the
  pool and worker cap each project resolved, and the workers it used.
- `turbo` adds `--summarize`: each task's duration and whether it replayed
  from cache. A replayed task runs no Vitest, so only misses add timings.
- `playwright` adds the JSON reporter and counts first-attempt failures apart
  from tests that passed on a retry, with the time the retries took.
- Every mode records CPU count, load, the run's peak resident memory and
  process count, and the PGlite snapshots already cached. `--runs <n>` repeats
  the command and ranks modules by their median; compare at least three runs
  before drawing a timing conclusion. `--cold` gives each run an empty
  temporary directory, so PGlite snapshots start uncached, and passes
  `--force` to Turbo.

Profiling adds reporters only: test selection, timeouts and worker caps stay
those of the command. Run repository-wide profiles, such as
`turbo -- test:unit`, through the shared verification slot, one at a time.
