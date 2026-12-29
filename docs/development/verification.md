# Builds and validation

[Checks by change](#checks-by-change) · [Browser tests](#browser-tests) ·
[Local verification](#local-verification) · [Build targets](#build-targets)

## Checks by change

Run the narrowest matching checks before committing. Run `pnpm verify:runtime`
once before any focused package command. Use the [worktree slot](#worktree-slot)
for repository-wide commands when configured.

| Change | Run before committing |
| --- | --- |
| Markdown only (docs, READMEs, agent instructions and skills) | `pnpm --filter @daoyuan/verification test:repo-docs`. Add `test:repo-references` for heading changes under `docs/`. |
| Code inside one workspace | Run the [workspace checks](#workspace-checks) below. |
| Route wiring, barrels, runtime composition or public entries | Add `pnpm validate:module-boundaries` ([why](../../CONTRIBUTING.md#workshop-import-boundaries)) |
| Added or removed exports, files or dependencies | Add `pnpm validate:unused` |
| Workspace, build, runtime or deployment boundaries | `pnpm check` and `pnpm build:cloudflare` |
| Database schema or migrations | Follow the [database checks](#database-checks) below. |
| Persisted or cross-process JSON/API contracts | Read [schema evolution](../architecture/schema-evolution.md) first. Test each reader and writer. Update the owning README's [Wire lineages](../architecture/schema-evolution.md#3-registered-wire-lineages) row. |
| UI in a package with capability browser suites | Add `pnpm test:e2e:capabilities` |
| Character Creator source or its Scripts build | Add `pnpm test:e2e:character-creator` |
| Workshop review, administration or shell UI | Add `pnpm test:e2e:workshop-composition` |
| Wiki pages, modals or cross-zone routing | Free ports 3000–3005, then add `pnpm test:e2e:wiki-apps`. |
| The login of the world map, or how a scene covers it | Hosted runners have no graphics card, so run it on a machine with one: `DAOYUAN_E2E_GRAPHICS_CARD=true DAOYUAN_E2E_SUITE=pages DAOYUAN_E2E_OWN_SERVERS=true pnpm test:e2e:apps --project=graphics-card` |
| Tavern host transport | Add `pnpm test:e2e:tavern-transport` |
| Game version data | The [game version maintenance guide](../operations/maintenance.md) |

The pre-commit hook checks staged files and `commit-msg` checks the subject.
Pushing starts no local checks. See [continuous integration](../operations/ci.md)
for automatic checks.

### Workspace checks

```bash
pnpm --filter <package> typecheck
pnpm --filter <package> lint
pnpm --filter <package> exec vitest run --config vitest.config.ts <test file>
```

### Database checks

Read [schema evolution](../architecture/schema-evolution.md) first.

```bash
pnpm --filter @daoyuan/database test:unit
pnpm --filter @daoyuan/database db:check
pnpm --filter @daoyuan/database db:verify-current-lineage
```

The ledger test rejects changes to merged migration bytes. For a new migration,
it prints the line to append to `tooling/workshop/migration-ledger.json`.

## Browser tests

| What to test | Command |
| --- | --- |
| Package capabilities, Workshop composition, then app and cross-zone flows | `pnpm test:e2e` |
| App and cross-zone flows with Playwright filters | `pnpm test:e2e:apps` |
| Browser suites owned by individual packages | `pnpm test:e2e:capabilities` |
| Workshop navigation, motion and preview | `pnpm test:e2e:workshop-navigation` |
| Workshop component composition | `pnpm test:e2e:workshop-composition` |
| Wiki pages, routing, layout, fixtures and cross-zone flows | `pnpm test:e2e:wiki-apps` |
| Wiki prefetch and response caching on a built Preview Worker | `pnpm test:e2e:wiki-built-cache` |
| Character Creator HTTP and visual checks | `pnpm test:e2e:character-creator` |
| Tavern host transport | `pnpm test:e2e:tavern-transport` |

Passing file selectors or CLI options to `pnpm test:e2e` runs only the focused
app checks. Each package keeps its own capability tests, fixtures and Playwright
configuration.

### Run a focused Wiki test

**One file.** Playwright runs only suites with matching tests. This example
selects the fixture suite. A selector that matches nothing fails.

```bash
pnpm test:e2e:wiki-apps mobile-controls.spec.ts
```

**One suite.** Each task starts the servers it needs.

```bash
pnpm exec turbo run test:wiki-pages --filter=@daoyuan/e2e
```

**An existing server.** Set `PLAYWRIGHT_BASE_URL` to the server's URL, then run

```bash
pnpm test:e2e:apps --project=chromium-mobile
```

<details>
<summary>Which servers do the five Wiki suites start?</summary>

[`wiki-suites.ts`](../../e2e/fixtures/wiki-suites.ts) assigns each spec in `e2e/` to
one of five cached tasks. The tasks run in sequence.

| Task | Zones started |
| --- | --- |
| `test:wiki-fixtures` | None |
| `test:wiki-pages` | Wiki |
| `test:wiki-routing` | Wiki |
| `test:wiki-layout` | Wiki |
| `test:wiki-cross-zone` | Wiki, Scripts and Workshop |

Playwright runs `chromium-mobile` first, then `@performance-budget` tests in
`chromium-mobile-performance` on one worker.

Each task hashes its specs, loaded sources and stylesheets, plus the launcher
when it starts a zone. Local runs include development environment files in the
cache key.

CI starts an isolated Workshop Worker without provider credentials. Wiki
generates and serves the fixture's modal manifest from `apps/wiki/.tmp/`.

</details>

<details>
<summary>Built Workers, Creator artifacts and Tavern fixtures</summary>

**Wiki response cache.** The full local checks include `pnpm test:e2e:wiki-built-cache`.
It uses a local published Catalog fixture and a built Preview Worker.

- Wiki's `test:built-cache` depends on `build:cloudflare:compile`, the same
  compilation Workers Builds uses. Turbo keys it on `CLOUDFLARE_ENV`.
- The command clears `apps/wiki/dist` before restoring cached files. This keeps
  files from the default `pnpm build` target out of the Preview Worker.

**Character Creator.** The full checks build the creator in a temporary directory.
Scripts caches the HTTP and visual suites as `test:character-creator-artifact`.

**Tavern.** Set up Tavern fixtures explicitly for Character Creator's native
opening suite and Tavern Runtime's install suites.

**Workshop navigation.** Editor, Previewer, Release Presentation and Workshop
own the navigation, motion and preview tests.

</details>

<details>
<summary>Test design, retries and benchmarks</summary>

Follow the [test writing guide](./writing-tests.md).
Find elements by role and catalog text, check one observable behavior per test
and include each browser suite in a verification gate.

- **Retries.** Full CI sets `DAOYUAN_BROWSER_RETRIES=1`. Playwright marks a pass
  on retry as flaky. The isolated Wiki interaction job and benchmarks run once
  per sample. Reproduce failures individually through the worktree slot.
- **Correctness.** Wiki tests check behavior, geometry, visible pixels and valid
  sampling. Elapsed time does not decide whether they pass.
- **Speed.** Run `pnpm benchmark` through the slot on an idle machine. It measures
  Wiki and Registry independently of Turbo and the local release checks.
  See [browser benchmarks](../operations/ci.md#browser-benchmarks) for reports.

</details>

## Local verification

| Scope | Command |
| --- | --- |
| Affected type checks and Oxlint on changed files | `pnpm check:quick` |
| Affected static checks and tests related by imports | `pnpm check:related` |
| Full suites in affected workspaces and dependents | `pnpm check:affected` |
| All static checks and unit suites | `pnpm check` |
| Type checks, lint or tests individually | `pnpm typecheck`, `pnpm lint`, `pnpm test` |
| Game versions and peer dependencies | `pnpm -s daoyuan version validate`, `pnpm peers check` |
| Complete local acceptance | `pnpm verify` or `pnpm verify:local` |

Full local acceptance includes database verification, Cloudflare builds, artifact
constraints, browser tests and a final native lint smoke test. Use `pnpm setup:solver`
or `pnpm setup:e2e` to add optional cloud toolchains.

Run `pnpm test:redis:provider` only with authorized disposable namespaces.
It exercises Auth, Redis, Registry, Applause and Sharing.

### Worktree slot

When a shared slot is configured, use it for repository-wide checks, builds,
E2E tests and database tasks.

```bash
"$(git rev-parse --git-common-dir)/daoyuan-slot" run <name> -- <command>
```

For `daoyuan verify suite`, set `DAOYUAN_SLOT` to the slot script and invoke
the suite directly. It acquires the slot only for the test step.

<details>
<summary>How does Turbo decide which tests to run?</summary>

`pnpm check:affected` runs both stages of `pnpm check` for changed workspaces
and their dependents. It includes uncommitted changes and always runs
Verification's repository-wide checks.

- **Base commit.** Use the merge base with the newer of `dev-cf` and
  `origin/dev-cf` when one descends from the other. The check fails if
  neither ref exists.
- **All workspaces.** A global input such as `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml` or `turbo.json` widens the run. So does a file hashed by
  a task that would otherwise be skipped, such as `.oxlintrc.json` or
  `tooling/verification/lint.mjs` for lint.
- **Deleted files.** External inputs count even after deletion. For example,
  CLI unit tests read `apps/wiki/daoyuan.config.ts`.
- **Other files.** Files outside workspaces that no task hashes do not widen
  the run. Turbo explains wider runs and reuses unchanged results.

`pnpm check:related` uses the same static checks, then runs `vitest related`
for tests that import changed files.

- Changes outside the import graph, such as fixtures, migrations, snapshots
  or configuration, run the whole affected suite.
- If every workspace is affected by a shared input, the command falls back
  to `pnpm check:affected`.

</details>

<details>
<summary>What do the eleven Verification tasks read?</summary>

`pnpm check`, `pnpm test` and `pnpm check:affected` run all eleven tasks.
Each cached Turbo task maps to one Vitest project in
`tooling/verification/vitest.config.ts`.

| Task | Inputs |
| --- | --- |
| `test:unit` | Verification modules and the E2E and development helpers loaded by path |
| `test:repo-config` | Workspace manifests, boundary registries, TypeScript and ESLint configuration |
| `test:repo-tasks` | Package scripts, hooks and Turbo's resolved task graph |
| `test:repo-runtime` | Node.js guards, Workers Builds starters and cloud session startup |
| `test:repo-probes` | Each owner's workerd and heap-capped suites |
| `test:repo-wiki-suites` | Wiki browser suites selected by Playwright |
| `test:repo-sources` | Import graph, lint resolution, codec scans against `frozen-fixtures.ts` and tooling scans |
| `test:repo-fixtures` | E2E cookie auth server and the Auth sources it bundles |
| `test:repo-docs` | Markdown links, anchors and pnpm scripts in current instructions |
| `test:repo-references` | Documents and headings referenced by source files |
| `test:repo-imports` | All imports reached from browser suites, Auth fixture bundles and unit test groups |

**Path inventory.** `pnpm check:test` exports a digest of repository paths as
`DAOYUAN_PATH_INVENTORY`. Adding, deleting or renaming a file changes the digest.
Editing a file only affects tasks that read its contents.

`test:repo-tasks` and `test:repo-docs` use this digest to check the task graph
and link targets. Under Turbo, both fail if the current digest is missing.

</details>

<details>
<summary>Type checking, linting and unused code</summary>

- [Native typechecking](./native-typechecking.md) uses tsrs for
  type correctness and unused TypeScript bindings. ESLint, Vue, Next.js and
  repository tooling still have access to the JavaScript `typescript` package.
- [Native linting](./native-linting.md) uses Oxlint for syntax
  and tsgolint for type-aware rules. ESLint handles the remaining custom cause
  and Vue checks. The warning limit is zero.
- `pnpm test:smoke:native-lint` runs last and serially in `pnpm verify:local`.
  Its temporary fixtures could interfere with parallel tests, so `pnpm check`
  and CI unit suites exclude it. Turbo reuses results while rules, compiler
  configuration, sources and pinned dependencies stay unchanged.
- `pnpm audit:duplicates` reports duplicated code with jscpd. This advisory check
  skips generated output, tests and immutable published manifests.

**Unused code.** `pnpm check` includes `pnpm validate:unused`. Knip flags unused
files, exports, types, dependencies and catalog entries.

1. Declare entrypoints reached only by fixture servers, esbuild, Vitest aliases
   or manual runbooks in the workspace's `knip.workspace.ts`. Keep dependency
   ignores and plugin settings there.
2. Tag intentional export aliases with `@alias` and exports referenced only by
   declaration files with `@public`.
3. Review removals from `pnpm validate:unused --fix`. Then delete declarations
   the compiler or JavaScript lint flags as unused.

`tooling/verification/code-health/knip.config.ts` owns global ignores and the
root workspace. Its `registrationFiles` names the workspace files that loaders
read by path; each is an entry wherever present.

</details>

<details>
<summary>Concurrency and timeouts</summary>

Each workspace selects an isolated Vitest pool and Node or jsdom environment.
Lower concurrency on constrained VMs to avoid oversubscribing CPU cores.

| Setting | Default | Applies to |
| --- | --- | --- |
| `DAOYUAN_CHECK_STATIC_CONCURRENCY` | `100%` | `check:static` |
| `DAOYUAN_CHECK_TEST_CONCURRENCY` | `8` | `test` and `check:test` |
| `VITEST_MAX_WORKERS` | One third of CPU cores, minimum two | Each parallel Vitest run in `check:test`, `check:affected` and `check:related` |

`pnpm test` runs `check:test`. See [profiling test time](./writing-tests.md#profiling-test-time)
to measure an individual suite.

</details>

<details>
<summary>Cache inputs and forced reruns</summary>

Set `TURBO_FORCE=true` to rerun every stage, including the native lint smoke test.

- **Shared results.** Database, resolver and local browser tasks reuse results
  across worktrees when their inputs match. Shared verification tasks exclude
  upstream tests and stylesheets from transit keys. Builds and browser suites
  track upstream styles through the `stylesheets` chain.
- **Documentation.** Tasks generally exclude `**/README.md`, `**/AGENTS.md`,
  `CLAUDE.md` and `**/.claude/**`. The two documentation checks read these files.
  Wiki's uncached `test:redis:provider` also includes `apps/wiki/README.md`
  outside `pnpm check`. Product Markdown remains an input.
- **Local environment.** App builds and the Workshop Worker preview suite hash
  ignored `.env*` files except `.env*.example`. Wiki and Workshop also hash
  `.dev.vars*`. Editing local values reruns only those tasks and their dependents.
- **Preview fixtures.** The default generated Cloudflare fixture is cached.
  Setting `DAOYUAN_WORKSHOP_CLOUDFLARE_PREVIEW_FIXTURE_PATH` selects the uncached
  task so changes to an external fixture take effect.
- **Resolver.** Cargo shares `cargo-target/` under the Git common directory.
  `CARGO_TARGET_DIR` overrides it without changing Turbo hashes. The reproducible
  WASM build keeps its explicit `solver/target` directory.

</details>

## Build targets

`pnpm build` and `pnpm build:cloudflare` build the Cloudflare target without
connecting to Redis, writing R2 or releasing CDN assets. Cloudflare is the
default for production artifacts, HTTP checks and browser verification.

### Character Creator

Build locally against the target's Workshop origin.

```bash
pnpm -s daoyuan creator build --target preview --out-dir artifacts/character-creator/preview
```

- **Output.** The ignored `artifacts/character-creator/` directory contains Regex
  JSON, compiled JS/CSS, `debug.html`, the demo Vue runtime and `authoring-notes.md`.
  Repeated builds overwrite matching files.
- **Options.** Use `--out-dir` or `--skip-debug` as needed. The default output
  sits outside public assets and needs no Scripts zone.
- **Origins.** Production requires the Production origin. E2E fixtures can use
  `pnpm build:character-creator --workshop-origin <origin>` for loopback.

See the [creator release runbook](../operations/character-creator-release.md)
for publication.

### Deployment environment

Before deploying Wiki, run `pnpm -s daoyuan verify env`. It reports variable
names and categories without exposing values.

<details>
<summary>Wiki variables and loading order</summary>

Verification follows the Production build order. It reads provider and process
variables, `.env.local` and `.env.production.local`. Only local development reads
`.env.development.local`.

```text
DAOYUAN_ENVIRONMENT=development | preview | production
DAOYUAN_AUTH_SESSION_SECRET=<standard Base64; exactly 32 decoded bytes>
DAOYUAN_AUTH_ORIGIN=<exact environment origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client ID>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
CONSUMER_SUBJECT_HMAC_SECRET=<standard Base64; at least 32 decoded bytes>
KV_REST_API_URL=<HTTPS Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

</details>

Each app configures its origins, flags and upstreams from its own template.
Scripts on Vercel also reads `VERCEL_ENV`.
