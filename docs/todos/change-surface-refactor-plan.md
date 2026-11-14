# Change-surface refactor plan

> Status: In progress. Date: 2026-11-13. See [progress](#progress).
> The [capability package boundaries](../architecture/capability-package-boundaries.md)
> specification owns target ownership and completion criteria. This document
> owns only the order of work, the measurements that justify each step and the
> evidence each step must record. The amendments listed under
> [specification amendments](#specification-amendments) are accepted in the
> [measured boundaries ADR](../decisions/2026-11-13-measured-change-surface-boundaries.md).
> Delete this document when the last phase closes and its facts live with their
> owners.

## Goals and how they are measured

| Goal | Measure |
| --- | --- |
| Concurrent work conflicts less | Hotspot files and area pairs in `pnpm report:change-surface --hotspots` |
| One owner per schema, constant and rule | Restated literals, limits and re-validation sites (Phase 4 inventory) |
| Turbo replays more of CI and the hooks | Workspaces whose `transit` hash a pull request changes, raw and weighted by test files (Phase 0) |
| Lower maintenance cost | Production workspaces and registration files per pull request |

A step is accepted only when a representative edit, replayed before and after,
shows the expected change in these numbers. Cache gains must come from correct
boundaries, never from omitted inputs, disabled checks or lost integration
coverage. This is the same evidence rule the boundary specification already
requires for each extraction.

## Baseline

Window: whole days 2026-10-26 to 2026-11-13 of `origin/dev-cf` at `252a1b395`,
the period since workspaces own their boundary registries (#283, merged on the
first day). 465 non-merge commits, 211 merged pull requests, 56 workspaces.
Pull request numbers come from replaying each first-parent merge (merge base to
second parent) against the workspace graph and `transit` inputs of `252a1b395`,
the before values of:

```sh
pnpm report:change-surface --replay 2026-10-26 --until 2026-11-13 --ref 252a1b395 \
  --graph-rev 252a1b395
```

`typecheck`, `lint` and `test:unit` depend on `transit`, which depends on
`^transit`, so a workspace's tasks rerun whenever it changes or a transitive
dependency changes one of its `transit` inputs. Tests, READMEs and
`module-boundaries.ts` are not inputs, so editing them reruns only their owner.
A workspace's test weight is its test-file count, at least 1.

| Per merged pull request | Median | p75 | p90 |
| --- | ---: | ---: | ---: |
| Files | 16 | 43 | 82 |
| Workspaces touched | 3 | 5 | 8 |
| Production workspaces | 2 | 4 | 7 |
| Production areas | 3 | 7 | 14 |
| Registration files | 0 | 2 | 5 |
| Workspaces invalidated (of 56) | 24 | 30 | 37 |
| Test-weighted invalidation | 1,151 | 1,288 | 1,431 |

- 81 of 211 pull requests invalidate at least half of the workspaces. In total
  the pull requests invalidate 4,025 workspaces, 178,213 weighted by test files.
- 96 have production files in three or more workspaces; 72 edit a registration
  file (a `module-boundaries.ts` or a package entry map).
- 90 edit `apps/workshop` directly and 71 edit `apps/wiki`. Those two suites
  hold 216 and 232 test files, the largest in the repository, and rerun on
  every direct edit, whatever the dependency graph says.

Invalidation cost by package (pull requests that change its `transit` inputs ×
its transitive dependents):

| Package | Transit edits in PRs | Transitive dependents | Product |
| --- | ---: | ---: | ---: |
| `packages/ui` | 30 | 36 | 1,080 |
| `packages/content` | 28 | 28 | 784 |
| `packages/domain` | 27 | 26 | 702 |
| `packages/data` | 24 | 20 | 480 |
| `tooling/daoyuan-ops-cli` | 18 | 23 | 414 |
| `packages/modal` | 13 | 29 | 377 |
| `packages/rules` | 14 | 24 | 336 |

These figures follow the `transit` inputs since [Phase 2 item 6](#phase-2-scope-turbo-tasks-and-hooks).
Before it, the replay let every changed file reach its owner's dependents. That
overstated the totals by 51 workspaces and 2,843 test-weighted (4,076 and
181,056), and it counted against Content, Data and Modal 1, 2 and 1 pull
requests that changed only files outside their `transit` inputs. The
distribution and the 81 wide pull requests are unchanged. The Phase 1 gains
and the Progress rows up to 2.5 were measured with the earlier model.

Concurrency hotspots (non-merge commits in the window):
`docs/architecture/schema-evolution.md` 48 (10%),
`docs/architecture/project-structure.md` 38, `pnpm-lock.yaml` 55,
`apps/workshop/package.json` 24, `tooling/verification/tests/schema-frozen-fixtures.test.ts` 22,
`apps/workshop/wrangler.jsonc` 16, `tooling/verification/code-health/knip.config.ts` 14,
`turbo.json` 14, `tooling/verification/tests/package-scripts.test.ts` 13,
`apps/workshop/src/app/cloudflare-worker.ts` 13.

### What the replay ruled out

Moving code into a new workspace without removing a dependency edge does not
measurably reduce invalidation. Replayed against the same 211 pull requests
on the graph after Phase 1:

- Extracting `content/src/wiki-dataset` into its own package raises raw
  invalidations by 33, because Data consumes it and Data has 20 dependents. The
  test-weighted total falls by only 0.5%.
- Extracting `domain/src/tavern` raises them by 67; its 10 consumers already
  sit in Domain's closure. The test-weighted total falls by only 0.3%.
- Splitting UI's shell components (topbar, mobile shell, account settings,
  diagnostics, toast) would not help either: each has 6 to 10 consumers, nearly
  the same set as UI itself.

These splits are not part of the plan. Gains come from cutting edges from
frequently edited producers, from narrowing task inputs, and from making fewer
pull requests edit the two App suites.

## Phase 0: make the criterion executable

One pull request in `tooling/verification/change-surface`:

1. Add an invalidation section to the change report: the workspaces whose
   `transit` closure the change reaches in the head revision's graph, raw and
   weighted by test-file count. CI's job summary then shows it for every pull
   request.
2. Add `--replay <since>` (with `--until` and `--ref`), which replays merged
   pull requests against the working tree's graph. `--graph-rev <rev>` replays
   against a revision's graph as the baseline, and `--edits <file>` applies a
   proposed edit list (created workspaces, added and removed dependency edges,
   relocated historical paths, and paths that invalidate only their owner until
   [Phase 2 item 6](#phase-2-scope-turbo-tasks-and-hooks) read them from the
   `transit` inputs); with either, the report prints before, after and the
   change. This turns the scratch simulation behind the tables above into a
   tested command, so each later step records its numbers the same way.

Acceptance: the command under [Baseline](#baseline) reproduces the baseline
table.

## Phase 1: cut the wide edges

The steps are independent; 1.1 and 1.2 both edit `apps/wiki/package.json`, so
land them in sequence.

| Step | Change | Replayed gain (raw / test-weighted) |
| --- | --- | --- |
| 1.1 | Move `@daoyuan/ops-cli/app` (`defineApp`, the declaration schema and provision types) into `tooling/app-manifest` (`@daoyuan/app-manifest`, entries `/declaration` and `/provisions`). The five Apps, Card Data and Data depend on it instead of the CLI; the CLI depends on it and keeps reading `apps/*/daoyuan.config.ts` from disk, as `kernel/declarations.ts` already does. The `readWranglerWorkerNames` re-export goes: declarations import it from `@daoyuan/workers-builds/wrangler-source`, which their Apps already depend on. The manifest depends only on what its types reference: CLI (`Target`, account credentials) and Cloudflare WAF (the ruleset and emergency types). | −273 / −6,191; PRs invalidating at least half: 81 → 61 |
| 1.2 | Wiki leaves Domain. Move `domain/src/dymod/release-asset-pathname.ts` into Content as `@daoyuan/content/workshop-identity/release-object-pathname`, a leaf of the entry that already owns the Workshop ID grammar for Wiki; as a leaf it keeps `semver`, `zod` and `content/images` out of the schema-free main entry. Domain, Rules, Assets, Blob and Publication import it there; no forwarding entry. Fold in the other copies of the grammar (Phase 4.5). | −9 / −3,168 after 1.1; with 1.1, −282 / −9,359. Before 1.1, Wiki reached Domain and Rules through the CLI, so the move alone measured +2 / +34: edits to the moved file then reach Content's dependents. |
| 1.3 | Move `module-boundaries/graph` with the `module-boundaries/resolver` it imports, `static-chunk-closure` and `client-syntax-baseline`, with their tests, out of `@daoyuan/verification` into `tooling/build-analysis` (`@daoyuan/build-analysis`: `/import-graph`, `/module-resolver`, `/static-chunk-closure`, `/client-syntax-baseline`); Verification depends on it. Wiki and Workshop depend on that instead. E2E imports only `android-modal/display-analysis`, the pixel analysis of its Android modal runner and paint-stability spec, which moves into E2E (`e2e/android/modal-display-analysis.ts`); E2E leaves Verification too, and no workspace depends on Verification. Wiki and Workshop typecheck still run Verification's `run-parallel.ts` by path, so their `typecheck` inputs name it. Verification changed in 53 commits in the window, and each one reran both App suites. | −11 / −3,085; −12 / −3,152 if E2E leaves too (on the baseline graph); after 1.1 and 1.2, −19 / −4,583 |
| 1.4 | Remove stylesheets (`src/**/*.css`, CSS modules included) from `transit` inputs. No typecheck, lint or unit test reads a stylesheet's contents: TypeScript types them through ambient wildcard declarations, no lint rule reads CSS, and Vitest replaces each with an empty module or a class-name proxy keyed by file name. The contrast helper and the fixture CSS compiler in `packages/config/testing` serve only browser suites. A no-op `stylesheets` chain (`^stylesheets`) carries them to `build:cloudflare:compile` and to every browser suite whose fixtures load stylesheets; scriptless `^build` nodes already hash them for App builds. Graph validation fails on an imported stylesheet that does not exist, since dependents' Vite and esbuild runs still resolve it. | −187 / −5,514; after 1.1 to 1.3, −181 / −5,508 |

All four, as built (`--graph-rev 252a1b395` against the current graph and
`transit` inputs, relocating the paths 1.1 to 1.3 moved): −530 raw (−13%) and
−19,494 test-weighted (−11%), 4,025 → 3,495 and 178,213 → 158,719; 53 instead
of 81 pull requests invalidate at least half of the workspaces. The median pull
request invalidates 15 instead of 24 workspaces, and the weighted median falls
from 1,151 to 874 (−24%); p90 barely moves (37 → 36, 1,431 → 1,430) because
the largest pull requests edit the Apps directly (Phase 3). The step gains
above, and the earlier model's total of −480 / −19,190 with 56 wide pull
requests and a weighted median of 881, let every changed file reach
dependents.

1.2 adds a graph check: Wiki's workspace closure excludes Domain, Rules, Card
Data, Publication and Script Review. The specification stated this, but nothing
enforced it, and it was violated until 1.2 landed. The workspace boundary test
(`tooling/verification/tests/workspace-boundaries.test.ts`) now fails with the
dependency path that reaches an excluded workspace. Since 1.3 it also fails when
any workspace depends on Verification.

## Phase 2: scope Turbo tasks and hooks

Independent of Phase 1.

1. **Split `verification#test:unit`.** Its inputs were `apps/**`, `packages/**`,
   `e2e/**` and `tooling/**`, so it reran on every pull request, including an
   import-graph build (`runtime-boundaries.test.ts`), type-aware ESLint child
   processes (`eslint-error-causes.test.ts`) and nested `turbo run --dry=json`
   calls (`package-scripts.test.ts`). Group the suites into Vitest projects by
   the repository files they read, one cached task each:
   - `test:unit`: Verification's own modules, and the E2E and development
     helpers it loads by path. `module-boundaries.test.ts` builds only
     temporary fixture projects, so it belongs here.
   - `test:repo-config`: workspace manifests, boundary registries and the
     TypeScript and ESLint configuration: the workspace-boundary,
     workspace-entrypoint and ESLint configuration suites.
   - `test:repo-tasks`: `package-scripts.test.ts`. Its dry runs observe which
     paths enter each task's inputs, so adding a file anywhere can change the
     result, and its inputs stay every workspace file.
   - `test:repo-sources`: non-test sources: the runtime-boundary import graph,
     ESLint-boundary resolution, the versioned-codec inventory
     (`schema-frozen-fixtures.test.ts`, which scans test-support sources and
     hidden directories as well), the tooling layout and the cookie-auth
     fixture bundle.

   Register all four in `pnpm check`, `pnpm check:affected` and `pnpm test`.
2. **Close the pre-commit gap.** `check:affected` selects workspaces by package
   graph. No product workspace reaches Verification, so a commit that changes
   `packages/schema` skips `validate:module-boundaries`, `validate:unused` and
   the three repository suites from 2.1, and CI is first to fail. Always run
   Verification's tasks; their input hashes already make an unrelated commit a
   cache hit. Turbo intersects `--affected` with `--filter`, so the gate runs
   `check:static` and `check:test` with the equivalent `--filter="...[<base>]"`
   plus `--filter=@daoyuan/verification`. The base is the merge base with
   `dev-cf`, or `origin/dev-cf` when the local ref is missing; with neither the
   gate fails and says so.
3. **Fix stale-cache inputs.** Hash every file a task reads, and widen the
   pre-commit gate when its filter would skip a task whose cache key changed.
   - `validate:unused`: Knip reads `.agents/hooks/*.cjs` (a root entry, the
     only files it reads under `.agents`), `.github/workflows/*.{yml,yaml}`
     and `.github/**/action.{yml,yaml}` (its GitHub Actions plugin) and the
     root `.gitignore`; none was hashed.
   - `db:check` needs no change: `drizzle-kit check` loads only its
     configuration and the migration snapshots, never the schema, and the
     migration contract check reads only the migrations; the inputs already
     cover both closures, and those of the two `db:verify-*` tasks.
   - The CLI's `test:unit` imports every `apps/*` and `packages/*`
     declaration, and the App declarations read their `wrangler.jsonc`.
     Its scan for `defineOperation(` read every non-test source in the
     repository; it now scans the CLI, and Verification's tooling-layout
     suite, whose inputs are those sources, keeps every other workspace from
     importing the CLI.
   - `check:affected` filters by the workspaces that contain changed files,
     but a task also hashes `$TURBO_ROOT$` inputs, such as every `lint`
     hashing `tooling/verification/lint.mjs`. The gate now runs unfiltered
     when a changed file lies outside every workspace or, by Turbo's dry run
     of both stages, is in the cache key of a task the filter skips.
4. **Make pre-push replay.** `test:e2e:wiki-built-cache` called
   `pnpm --filter @daoyuan/wiki build:cloudflare` directly, bypassing Turbo, so
   every push rebuilt Wiki. Wiki's `test:built-cache` becomes a cached Turbo
   task that depends on `build:cloudflare:compile`, the compilation Workers
   Builds already caches (`dist/**`, keyed by `CLOUDFLARE_ENV`), and hashes
   its runner, its fixture and the root Playwright spec and configuration.
   Both Wiki builds also hash the App's `.env*` files, which Vinext loads. The
   other `verify:local` stages already run through Turbo or must stay uncached:
   `audit:prod` queries the registry, the resolver drift check reads the Git
   working tree after a cached build, and the optional Vercel stage is legacy.
5. **Hash the env files builds load.** The Turbo cache is shared across
   worktrees, so a build that loads ignored App env files without hashing them
   can replay another worktree's artifact built from other values. Step 4
   found Workshop's `build` and `build:cloudflare:compile` (Vinext loads
   `.env`, `.env.local` and `.env.production[.local]`, and the deployment
   tooling blanks every name they define) and Check IP's `build`
   (`next build`) unhashed; so was Scripts' `build:script` (`@next/env` in the
   channel's mode), and no Cloudflare Vite build hashed `.dev.vars*`, which the
   plugin copies into `dist/server/.dev.vars`. Every App build, script build
   and Cloudflare compilation, and the Workshop Cloudflare preview suites that
   build its Worker, hash `.env*` except the `.env*.example` templates no build
   reads, plus `.dev.vars*` in Wiki and Workshop. The loaders pick file names
   by build mode and `CLOUDFLARE_ENV`, so the glob also covers the
   deployment and database files those Apps keep beside them. Each App
   declares the files in its own `turbo.json`: the root `build` also defines
   every package's build node, and none loads env files. Verification's
   repository suites, which hash every workspace file except `.env*`, stop
   hashing `.dev.vars*` as well. Typecheck, lint and unit tests stay as they
   are: Vitest exposes only `VITE_` variables, which no source reads, and
   Wiki's `vinext typegen` writes route types from the App directory alone.
6. **Follow `transit` inputs in the report.** The change report let every
   changed file reach its owner's dependents, but `transit` leaves out tests,
   READMEs, `module-boundaries.ts` and, since 1.4, stylesheets, so Turbo reruns
   only the owner for those edits and the CI measure overstated invalidation.
   The report reads the `transit` inputs from the root and workspace
   `turbo.json` files at the graph's revision (`$TURBO_EXTENDS$` overrides,
   `$TURBO_DEFAULT$` as the workspace's Git files, `!` negations, and `*` and
   `**` matched as Turbo matches them, dotfiles included). A changed file
   reaches its owner's dependents only when it is one of the owner's inputs,
   and the cost table counts only those edits. The edits file loses `local`: a
   step or proposal that changes `transit` inputs edits `turbo.json` and
   replays with `--graph-rev HEAD`. An input the report would misread, such as
   a `$TURBO_ROOT$` path or a brace pattern, fails it. Inputs other tasks name
   through `$TURBO_ROOT$`, such as `packages/config/testing/**` in every
   `test:unit`, stay outside the model.

Acceptance:
- A commit that changes only one package's source replays the verification
  tasks from cache, except the ones whose declared inputs it touches.
- `pnpm check` still covers the same suites.

## Phase 3: thin the App hubs

The App suites rerun on 43% (Workshop) and 34% (Wiki) of pull requests because
those pull requests edit App files. Each step below moves behavior that changes
with a capability into that capability, so the next change stays in the package
and leaves the App unchanged. The co-change numbers come from git history in the
window.

1. **Script Review Agent.** `platform/providers/cloudflare/script-review-agent.ts`
   (216 lines: tools, delegation, retries, answer gating) changed in 12 of Script
   Review's commits, `workflows/script-review.ts` in 7 and
   `platform/script-review/analysis.ts` in 5.
   - Move the Agent class and its tools into `@daoyuan/script-review/agent`,
     the AI Gateway classifier into `/agent/classifier`, and the stage
     composition, Agent ports and step adapter of the Workflow into the
     analysis-port factory `/agent/analysis`.
   - Move the shared `WorkshopAttemptAgent` base, also used by Wiki Authoring's
     summary Agent, into `@daoyuan/agent-runtime/attempt-agent`, with the model
     adapter (`/model`) and published-SDK reads (`/published-sdk`) it uses, and
     the summary Agent into `@daoyuan/wiki-authoring/agent/summary-agent`.
   - The App keeps a thin subclass per Agent with its delivery (binding names,
     telemetry name, model access, SDK prefix, bucket, sandbox namespace,
     failure reporting), the class exports, the Workflow classes, secrets and
     model-access configuration.
2. **Workflow step tables.** Publication's steps were listed in both
   `workflows/publication-steps.ts` (the operation table) and
   `workflows/publication.ts` (the step names), and the Registry Queue consumer
   `registry-metadata-consumer.ts` co-changed with Registry 4 times.
   - Publication's orchestration names each step and the operation it runs;
     `/workflow/operations` returns the operation table under those names and
     holds the step retry policy. The App binds one `run` to the Workflow step
     and the loopback step entrypoint, plus the Registry Queue handoff.
   - Registry owns the consumer's message handling
     (`/server/publication/metadata-queue-consumer`); the App routes its
     environment's queue to it and binds the refresh failure projection.
   - `workflow-recovery.ts`, the other file that co-changed with Registry 4
     times, was replaced inside the window by `1ad54405f`, which moved its
     Publication and Registry recovery rules into
     `@daoyuan/publication/server/workflow-reconciliation` and the Registry
     Queue. The remaining `workflow-reconciliation.ts` reads each unsettled
     execution's Cloudflare Workflow status and calls the owning capability's
     listing, settlement and start; no later window commit changed it, and it
     stays in the App. Its one capability rule, settling a validation run past
     its deadline before reading status, belongs to Validation.
3. **Provider entry registrations.** Workshop named each provider twice: in
   29 `#workshop/provider/*` keys of `apps/workshop/package.json` and in the 39
   entry files of `workshop.providers.server`; 8 window commits edited one or
   both.
   - One pattern key, `#workshop/provider/*` onto
     `./src/platform/providers/cloudflare/*.ts`, replaces the 24 plain keys.
     Exact keys remain where no pattern reaches: the two client leaves in
     `platform/providers/client/cloudflare` and the three condition-selected
     leaves (`cloudflare-development` Queues, `workshop-node` database). Vite
     aliases the pattern as a regular expression after the exact keys.
   - Both Apps' provider areas take their entries from the `imports` map
     (`entriesFromImports`), so there is no second list. A pattern key
     registers the pattern; graph validation expands it into the area's
     sources, which need no import from outside the area. Wiki keeps its exact
     keys, because its Cloudflare/Vercel pairs and Cloudflare-only providers
     have no common pattern.
   - `@daoyuan/workers-builds/worker-classes` compares each Worker's
     `wrangler.jsonc` with its entry module in both directions, per
     environment; Workshop and the Notification Worker test it. This catches
     mismatches early but does not remove the edit itself.
4. **Zone URL space.** Wiki's `proxy.ts` and `zone-proxy.ts` each listed
   `/workshop`, `/workshop-static`, `/scripts` and `/scripts-static`; the
   Wiki's development proxy and Workshop links, Workshop's development asset
   base, Content's package page path and Domain's Modal embed path restated
   the Workshop base path.
   - `@daoyuan/content/zones`, a dependency-free entry beside
     `workshop-identity`, owns each zone's base path and asset prefix and the
     zone a path belongs to; those uses derive from it. The literals Next and
     Cloudflare must read (the Wiki Proxy matcher and Workshop rewrites,
     Workshop's Worker routes, asset prefix, image path and `_headers`, Scripts'
     asset prefix and matcher) are compared with it in tests.
   - `workshopPackagePagePath` and the route-segment decoder have one entry,
     `workshop-identity`; `wiki-dataset/routes` and Domain's `entry-index` no
     longer forward them.
   - Workshop's `_lib/wiki-package-publication.ts` stays in the App: Workshop's
     API handler writes it and Workshop's package page reads it, the Wiki never
     does, and it decodes package IDs with Domain's schema, which Content
     cannot import.
   - Wiki and the Workshop route tree changed together in 14 window commits,
     but they are feature work across both Apps: only `c8e44f313` edited a
     zone prefix, when it moved the package page path into Content. This step
     removes restatements without reducing them.
5. **Authoring section tables.** Workshop listed each Draft section command (16
   specs in `api/authoring/_lib/section-mutation-handlers.ts`, the relations save
   in `relations-mutation-handler.ts`) and read (9 in `section-read-handlers.ts`)
   with its body, locator and command schemas, operation name, byte budget
   (`mutation-http.ts`) and Editor operation; `error-presentation.ts` held each
   Editor error code's status and message, and `_lib/authoring-editor-page.ts`
   chose each page's selection and re-derived the authoring-mode redirect. 7 of
   the window's Editor commits edited these files 15 times.
   - Editor owns the tables: `/authoring/server/section-commands`
     (`createWorkshopDraftSectionCommands`, keyed by command, with the script
     availability and deployment environment Workshop binds once),
     `/authoring/server/relation-command` (apart, so that only the relations
     route reads the Registry catalog) and `/authoring/server/section-reads`
     (keyed by section). The Draft, entry and style route locators (7, 2 and 2
     copies before) and the error presentation join the contracts in
     `/domain/contracts`, the ordinary command budget joins `/domain/section-size`,
     and the editor page query returns `redirectSection` and builds the page
     request from its selection.
   - Workshop's route handlers bind the HTTP method (and 201 for entry creation)
     to a table entry and run it through one executor and one section reader,
     which keep request identity, zone and browser-mutation checks, parameter
     decoding, environment, envelope encoding and failure reporting. The
     executor's body type no longer restates Editor's body versions. The
     entry-source read stays an App composition (it binds the Blob read
     provider), and the package version, deletion and reset commands keep their
     specs beside their cleanup responders.
   - `dashboard-read-handler.ts` stays: its 3 window co-changes added the paged
     endpoint, removed the legacy one and renamed a Governance import, each an
     edit of that endpoint's delivery.
6. **Leftovers of 3.2 and 3.3.** The reconciliation loop still held
   Validation's deadline rule, provider modules forwarded names that another
   module owns, and only Workshop and the Notification Worker tested their
   Worker classes.
   - Validation's reconciler (`/server/workflow-start`) settles a run past its
     deadline before its Workflow status is read (`settleExpired`). Workshop's
     loop takes each capability's operations by name, calls that settlement
     first and otherwise only reads the Workflow status and calls settlement
     and start.
   - No provider module forwards another module's names. Workshop's
     `observability.ts` (forwarding `observability-server.ts`), `blob-config.ts`
     (Blob's R2 configuration under renamed aliases) and
     `runtime-environment.ts` (Schema's Workshop runtime environment) go;
     `blob.ts` and `workflows/publication.ts` stop re-exporting, and both of
     Wiki's `catalog-search` variants stop forwarding the shared
     `rejectDirectCatalogSearchAssetRequest`, which selects no provider. Every
     consumer imports the owning module or package entry under the owner's
     names; the `#workshop/provider/*` pattern needs no change, and the
     Cloudflare/Vercel `#wiki/provider/catalog-search` selection still chooses
     the loaders.
   - Wiki and Check IP test their Worker classes too; Wiki shares its Response
     Store adapter between `vite.config.ts` and the test, as Workshop does.

Acceptance: replay a representative Script Review change and a Publication step
change; neither touches `apps/workshop` beyond configuration.

## Phase 4: one owner per vocabulary and limit

From a read of the code. Each item makes the named owner the only definition,
derives the other uses from it, and deletes re-validation that follows a decoded
boundary. Items marked "drift" have copies whose values already disagree; the
step decides which value is correct and records the decision.

| # | Vocabulary or limit | Owner | Notes |
| --- | --- | --- | --- |
| 4.1 | Package type `'mod' \| 'dlc'` (131 restating lines in non-test source: unions and lists, schemas, namespace checks, filters) and the `dlc:`/`mod:` namespace of package IDs | `WORKSHOP_PACKAGE_TYPES`, `WorkshopPackageType` and `workshopPackageTypeOf` in `content/workshop-identity`; Domain's `packageTypeSchemaV1` in `domain/mod-content` derives from the list | Done with deviation. Drift resolved: Previewer and Publication mapped any non-`dlc:` ID to `mod`, while `registry/.../card-manifest-drift.ts` threw. Decoded IDs now classify with no fallback; Publication review access denies an ID that names no type (stored IDs always name one); the Previewer still shows a Tavern host ID that names none as a MOD, because the snapshot schema does not apply the grammar. The classifier reads only the namespace, so every versioned schema keeps its accepted set. |
| 4.2 | Entry kinds `worldbook\|character\|regex\|script` (4 derivable copies; the other lists are frozen Database enums and shapes, kind-behavior tables, message catalogs or other vocabularies with the same words) | `domain/entry-content/kinds` | Database enums stay frozen; add an equality test. `domain/tavern/contracts.ts:494` omits `script` on purpose: snapshot V1 identities carry the entry-content 1 kinds, and scripts have their own collection. |
| 4.3 | Wiki kinds `character\|lore` | `content/wiki-dataset/identity.ts` (`WIKI_ENTRY_KINDS`) | Copies in Governance, Terms (Content's term index and resolution, Terms Widget), Data and Wiki Authoring, and also in Content's Workshop routes, Publishing and the Wiki. No database enum stores the kinds; the Wiki's route directories, which Next reads as literals, are compared with the owner in a test. |
| 4.4 | Canonical Base64URL and padded Base64 encode-and-compare (about 8 copies; 16 found, plus 6 fixed-length patterns and 3 padded-Base64 secret checks) | `@daoyuan/schema/base64`; the readiness secret format in `@daoyuan/monitoring/production-readiness-secret` | A business-independent primitive, which is Schema's responsibility. Both alphabets share one entry. Monitoring's browser-safe entry gives the readiness secret one definition for its routes and Wiki's deploy tooling. |
| 4.5 | Release-object pathname grammar (UUIDv7, semver, file name; 5 copies) | `content/workshop-identity/release-object-pathname` | Folded into 1.2, including Blob's release-version schema. |
| 4.6 | Tavern limits in Tavern Runtime (`silly-tavern.ts:374-385`, `character-links.ts`, read evidence, identity lengths, Sentry focus), Editor (`tavern-json-import.ts:33-39`) and Previewer (local entry cap, Worker snapshot IDs) | `domain/tavern`; the local Tavern JSON entry cap joins the local JSON budget in `domain/mod-content`; host identity lengths and the control-entry budget, used only by Tavern Runtime, live in its `durable-state.ts` | Drift inside Domain: `snapshotBytes` was 160 MiB in `read-limits.ts:10` and 16 MiB in `host-primitives.ts:33`. The 16 MiB value bounded no snapshot: it was the shipped V1-V4 writer ceiling, now private to their fixture writers, and the control-entry `extra` budget, now with the control-entry codecs. |
| 4.7 | Image and artifact byte schemas restated in Workshop handlers, Registry, Publication, Review, Assets, Editor and Previewer | `domain/assets`, `domain/dymod` | Drift: Registry, Review and Editor image descriptors omitted the normalized edge and byte caps; they take the owner's. Remove the second size and shape checks after decoded boundaries in `review/src/server/asset-preview.ts:50-56`, the Assets preview operations and both Workshop preview handlers, which the specification forbids as fallback validation; stored preview rows decode once with the owner schema. Domain's own frozen `.dymod`, ReleaseDocument and submission schemas still restated image fields (step 4.14). |
| 4.8 | README preview cap | `registry/domain`: `MAX_README_PREVIEW_BYTES` and `createReadmePreview` | Drift: Review used 32 KiB, Registry 64 KiB. Both bound the same rendered preview, the README Markdown that Registry's `SafeReadme` renders for a Review submission and for a public release. Review now calls Registry's projection (`createReadmePreview`, renamed from `createPublicReleaseReadmePreview`), a dependency it already declares, and drops its own 32 KiB cap and blank-line cut. 64 KiB is what public previews of published releases have shown since launch, and 32 KiB would cut them. Review's private, current-only README section changes only for READMEs over 32 KiB or over the 2,000-node Markdown budget: up to 64 KiB within the node budget it is now whole, and otherwise it ends at the last whole block within both budgets, without the trailing blank line. A reviewer sees what the public page will show. The section's shape and version are unchanged. The node budget is `SafeMarkdown`'s cap on all untrusted Markdown, so it is renamed `MAX_SAFE_MARKDOWN_AST_NODES` in the same module. Other README bounds measure other quantities and keep their names: the stored README (Domain's `DYMOD_MAX_README_BYTES` and Editor's section budget, 2 MiB), Registry's raw README continuation page (`CONSUMER_RELEASE_TEXT_PAGE_BYTES`) and Domain's Markdown parse segment (`MARKDOWN_SEGMENT_TARGET_LENGTH`). |
| 4.9 | Failure cause-chain depth (4, 5 and 8) and 16 KiB text caps | `@daoyuan/monitoring/failure-limits` | Not one restated value. `REPORTED_FAILURE_LIMITS` owns the causes a report covers beyond the reported error (5, Sentry LinkedErrors), the serialization depth (8) and each reported string (16 KiB). Fact lookups that stopped at five errors (Monitoring, Tavern) or four (Workshop authoring check), and the Term Widget's three-cause Preview line, now cover the error and five causes. The Workshop failure record's projection depth 4 and record length 16 KiB (v1, rejected rather than truncated) keep their owner under distinct names, as do classifiers that decide a response or retry (Wiki 8, Agent Runtime 4). |
| 4.10 | Package local-name grammar and 64-character cap, and the composition, split and checks of package IDs | `WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN`, `WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH` and the package ID functions in `content/workshop-identity`; Domain's `packageLocalNameSchema` and `newPackageLocalNameSchema` in `domain/mod-content` derive from them | Done. Drift resolved: 64 is a creation cap. No stored or published ID has a longer local name: the database checked 1 to 64 characters from its baseline until `20261105101157_contract_codec_validation`, and Editor has capped creation since its first package. The ID patterns stay uncapped, because shipped versioned schemas (Manifest, ReleaseDocument, Registry Index and publication sources) never bounded the name; only the Editor create command and form and the CLI apply the cap, and Editor's read projections use the uncapped schema. The owner composes (`workshopDlcPackageId`, `workshopModPackageId`), splits (`workshopPackageNameOf`, `workshopPublisherIdOf`, moved from Domain) and checks (`isWorkshopPackageIdOfPublisher`, `isDerivedWorkshopPackageIdentity`) package IDs. Review, Governance, Publication, Registry and Domain's Registry Index reuse Domain's `packageIdSchemaV1` instead of 8 rebuilt `dlc`/`mod` ID unions. The database's generated `package_id` stays a frozen duplicate, tested equal to the owner in Editor. |
| 4.11 | Applause batch caps restated in client and server | `applause/domain` | Stays inside Applause. No drift: the client, HTTP parser, Redis command schema and Lua all used 50 characters and 100 delta. The per-increment 100 is the batch delta cap, which already bounds each increment, so it gets no constant of its own. Applause entries stop forwarding each other's names (Protocol and Build forwarded Domain, UI forwarded Rank Badge, the client store forwarded its contract and quota, the ranking cache forwarded Application). Importers in Applause and Wiki use the owning entry. Domain has one entry, `@daoyuan/applause/domain`; its `/contracts`, `/periods` and `/ranking` sub-entries are gone. |
| 4.12 | Paths that cross zone or capability boundaries: the Registry discovery path and object prefix `workshop-static/registry/v1/` (Blob, both Registry clients, Registry's publisher and signer, Workshop's access proxy, the CLI and Workshop's test tooling); the Workshop pages other zones request (`/workshop/embed/opening-presets` and the embed status paths, in Character Creator, Registry, Terms Widget and Workshop); release-page URLs, which Character Creator built by hand | `domain/registry/authority` for Registry object pathnames; `content/workshop-identity` for Workshop page paths | Every consumer already depends on its owner, so no workspace edge is added. `workshopExactReleasePagePath` and `workshopModalEntryEmbedPath` move from Domain's `entry-index` beside `workshopPackagePagePath` and no longer re-validate decoded IDs. Next's route tree and Cloudflare's cache rule keep their literals, compared with Domain in a Workshop test. |
| 4.13 | The kind vocabularies 4.2 and 4.3 left: base-card source types, the entity pair `worldbook\|character`, the resource pair `regex\|script`, the Tavern collections `worldbook\|regex\|script` and the Workshop-kind to Wiki-kind mapping | Source types: `CARD_SOURCE_TYPES` in `domain/card-manifest`. Subsets and mapping: facts `entity`, `resource` and `wikiKind` in `domain/entry-content/kinds`, read through `workshopEntityEntryKindsAt`/`workshopEntityEntryKindSchemaAt`, `isWorkshopEntityEntryKind`, `WORKSHOP_ENTRY_RESOURCE_KINDS`, `workshopEntryWikiKind` and `WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS`. Tavern collections are the order groups (`WorkshopEntryOrderGroup`) | Card Data and Previewer take source types from Card Manifest; base-card entry kinds are Card Manifest's `ManagedEntryDefinitionV1['kind']`, and Card Data's frozen registry schema V2 is compared with it in a test. The mapping lives in Domain, which already depends on Content, so Wiki Authoring and the Terms Widget gain no workspace edge and Wiki's closure is unchanged. Different vocabularies stay: Tavern host read endpoints `settings\|character\|worldbook`, Tavern Runtime's host workload scopes over the host's own Regex and Tavern Helper script arrays, Rules' projection-supported kinds, and kind-behavior tables, message catalogs and count shapes. |
| 4.14 | Image field and Blob identity copies 4.7 left: Domain's `.dymod` Manifest and ReleaseDocument, Registry's ReleaseDocument, thumbnail and Index projection, Mod Content's Manifest v1, the validation snapshot, the Workshop Modal image and the content compiler; outside Domain, Validation's stored-row `'image/webp'` check, Rules' Blob ID checks and Publication's `requireIdentity` guard | `domain/normalized-image` (media type, edge and byte caps, placeholder schema, Blob ID rule), below both `domain/dymod` and `domain/assets`; `domain/mod-content/primitives` for SHA-256, Blob ID, asset ID and asset path | The image primitives move out of `domain/assets` (which imports `dymod`) into a new Domain area both import; `WORKSHOP_DYMOD_LIMITS` drops its per-image fields and Domain's `.dymod` copies of the SHA-256, Blob ID and asset ID schemas go. Content's image contracts are the Wiki image index, not this format. Accepted sets unchanged: Manifest blobs stay without the Blob ID refinement and Mod Content's Manifest v1 blob index without caps; the Tavern and Registry artifact identities keep an uncapped byte length because ReleaseDocument, Index, Tavern snapshot and artifact-download versions embed them. Validation decodes the stored private image row once with the owner schema; Rules derives its Blob ID judgment from the owner; Publication's `requireIdentity` re-checked identities that ledgers, plans and cleanup items had decoded, so it goes, and the identity type pairs the two public URLs. No workspace edge is added. |
| 4.16 | Forwarding re-exports in Previewer, Validation, Editor, Review and Assets entries (50 statements: Previewer 25, Validation 10, Editor 9, Review 3, Assets 2), and Domain Assets' aliases of Dymod-owned values | The module that defines each name; for aliases `domain/dymod/contracts` (`WORKSHOP_DYMOD_IMAGE_NORMALIZER_VERSION`, `WORKSHOP_DYMOD_LIMITS`) and `domain/dymod/release-root-policy` (`WORKSHOP_DYMOD_COVER_ASSET_PATH`) | Each aggregating index keeps one public path per name, chosen by importer count. Previewer's `./domain` keeps its sub-entries (about 100 importers): the index now aggregates only its non-entry files (diff, historical relation diagnostics, package release marker), and its 30 importers use the sub-entries; the `./domain/resolver` index and `./workshop/client/session-runtime`, which only forwarded, are gone. Validation's and Review's `./domain` and Editor's `./authoring/domain` indexes keep their names: `./domain/contracts` (Validation, Review) and Editor's six `authoring/domain` sub-entries are gone. Validation's `./server` and `./resolution/server` and Editor's `./drafts`, which only forwarded entries (and Rules' `submission`), are gone. Review's content-diff index stops forwarding `drizzle-baseline`, which stays an entry because Editor imports and mocks it. Entries stop forwarding names of other packages: Domain's `isWorkshopTavernApplyPhaseDismissible` (Previewer session), Publication's `releasePublicationStatusSchema` (Review contracts), and Editor's kinds `DraftEntryIdentityFactory` (entry mutations). Domain Assets drops `WORKSHOP_IMAGE_NORMALIZER_VERSION`, `WORKSHOP_COVER_ASSET_PATH`, `WORKSHOP_RELEASE_MAX_IMAGE_COUNT` and `WORKSHOP_RELEASE_MAX_IMAGE_BYTES`, and the begun-upload `allowedMediaTypes` tuple derives from `WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES`. No workspace edge is added. |
| 4.15 | Forwarding re-exports in Registry and Publication entries: 54 statements in entry files (Registry 37, Publication 17) and 4 more that reach an entry through an internal file | The module that defines each name; one public path per name | Done. Index entries keep only their internal files, and names that have their own entry are imported through it, which most consumers already did: Registry's `domain` keeps cursors, bounded relations and download rankings, `server/publication` the composer, publisher, governance producers and persistence port, Publication's `domain` and `server` their internal modules. `@daoyuan/registry/server` is deleted: every name it forwarded has an entry, and the private artifact fact stays in `server/artifact-download-runtime`, which no longer forwards five other entries. Cross-package forwards are gone: Dymod media types, `packageReleaseIdSchema`, the authoring snapshot codec and the Registry snapshot failure come from Domain, and `publicationCanonicalHash`, an alias of Schema's `canonicalJsonSha256`, is replaced by the owner's name. Within a package, `SafeReadme`, the server failure classifier, the image verifier and the consumer client no longer forward `SafeMarkdown`, `publication-error`, `image-verifier-error` or Domain names. 133 importer files repointed (Registry 47, Workshop 34, Publication 32, Editor 10, Review 9, Validation 1); no workspace dependency changed. |
| 4.17 | Forwarding re-exports in Domain, Content, Workshop Governance, Card Data, Workshop Observability, Auth, Data, Blob, Database, Modal, Sharing, Script Review, Workshop Client and Tavern Runtime (entry files and the internal files they re-export through); the package ID schema's three definitions (Domain's `packageIdSchemaV1`, `workshopDymodPackageIdSchemaV1` and Card Manifest's `externalResolverNodeIdSchema`); Rules' transport re-checks after the ReleaseDocument decode; the exported value aliases left in those packages and Domain's two entry ID schemas | The module that defines each name; `packageIdSchemaV1` with its `dlcPackageIdSchemaV1` and `modPackageIdSchemaV1` members, and `entryIdSchema`, in `domain/mod-content/primitives`, below both `mod-content/manifest` and `dymod`; the ReleaseDocument schema in `domain/dymod/contracts` | Done with deviation. Every importer uses the owner and the re-export goes. An index that re-exported entries keeps one public path per name: the index stays and its sub-entries go where consumers used the index and nothing needed the narrower entry (`content/versioning/{registry,policy,normalization}`, `domain/assets/contracts`, `workshop-governance/identity/domain/{authorization,contracts}`, `workshop-governance/access/server/{policy,provider}`); the sub-entries stay and the index stops re-exporting them where a sub-entry is a lower layer or a lighter runtime (`domain/mod-content/*`, which `dymod` and `entry-content` import below the index; `domain/resolution/{contracts,graph}`; `domain/resource-references/{contracts,draft}`; `content/wiki-dataset/identity`; `content/images/limits`; `workshop-observability/failure/contract`, because the failure index carries browser and Sentry code that Database cannot compile; `workshop-observability/server/reporter`; `workshop-governance/identity/server/{config,request-actor,publisher-administration/drizzle-persistence}`). `blob/workshop/server` only forwarded its errors entry and goes. Aliased forwards are replaced by the owner's names (`labelSchema` → `workshopNormalizedLabelSchema`, `WORKSHOP_ENTRY_TEXT_MAX_LENGTH` → `WORKSHOP_CONTENT_NAME_MAX_LENGTH`, `WorkshopModal` → `Dialog` and the other overlay roots, `WORKSHOP_IMAGE_*_MAX_LENGTH` → Content's `IMAGE_*_MAX_LENGTH`), and Domain's `workshopNormalizedTextSchema` alias of Schema's `normalizedTextSchema` goes. Two re-exports stay on purpose: Tavern Runtime's `./sentry` composes the deferred `daoyuan-workshop-sentry.js` asset, whose exports are what the controller loads; Domain's `entry-content/facts` re-exports the kind types because `entry-content/kinds` is an exclusive entry-family target that areas outside per-kind behavior may not import. Package ID: the schema has one definition, and Governance's Wiki entry commands and Wiki Authoring's two workflow inputs use it instead of the whole-ID pattern; Content's Wiki dataset (Content may not depend on Domain) and the CLI's takedown contract (its schema generates the flag JSON Schema) keep the pattern. The union of the two type patterns accepts the same set everywhere, so every versioned schema keeps its accepted set. Rules: the rules already took the decoded `WorkshopReleaseDocument`, and the verifier, their only caller, decodes before them; no test fed the rules undecoded documents (fixtures are serialized and decoded by the verifier). The per-image edge and byte caps, the image count and the ReleaseDocument asset Blob ID re-checks go, since the ReleaseDocument schema establishes them in every version; the release total bytes and the Manifest blob Blob ID stay, because no schema bounds the total and shipped Manifest blobs are unrefined. A verifier test now pins that an over-cap or foreign-Blob-ID image is rejected at decode. Aliases: 13 exported value aliases of another module's value and one type alias go, and their users take the owner's name: Auth's `authEnvironmentSchema` (Schema's `runtimeEnvironmentSchema`), Card Data's `publishedCardCoreVersions` (Content's `CARD_MANIFEST_CORE_VERSIONS`), Content's `WORKSHOP_SEARCH_SCOPES` and `WorkshopSearchScope` (`WIKI_ENTRY_SEARCH_SCOPES`, `WikiEntrySearchScope`), and in Domain `workshopImageNormalizerVersionSchema`, `manifestPayloadSchemaV2`–`V4`, `registryAssetPathnameSchemaV1`/`V2`, `cardComponentIdSchemaV1`, `cardCoreVersionSchemaV1`, and `WORKSHOP_DYMOD_ENTITY_DISPLAY_NAME_MAX_LENGTH` and `OPENING_PRESET_DISPLAY_NAME_MAX_LENGTH` (both Content's `IMAGE_NAME_MAX_LENGTH`; the Dymod entity display-name schema documents why it shares the image name cap). `workshopDymodEntryIdSchemaV1` restated `entryIdSchema` (the same release entry ID pattern); `entryIdSchema` in `mod-content/primitives`, which `dymod` already imports, is the one definition, and the entry ID test moves beside the package ID test. Accepted sets unchanged. |

Intentional duplicates stay as they are:
- Database's frozen PostgreSQL bounds in `schema/blobs.ts` and
  `validation-limits.ts`.
- Database's frozen entry-kind and order-group enums (`schema/enums.ts`) and
  release-entry CHECKs (`schema/publication.ts`), which Workshop's
  storage-agreement test compares with Domain's `entry-content/kinds`.
- Editor's documented section budget.
- Database's frozen `workshop_registry_objects` check constraints in
  `schema/registry.ts`, which restate the Registry object prefix; Database
  does not depend on Domain, and Registry's integration suites insert the
  pathnames Domain builds.
- The App manifest's `WorkshopAuthoringProvision` names the entity kinds
  (conversion target) and resource kinds (import resources) as literals: the
  manifest is a dependency of every deployed App, Wiki included, and may not
  depend on Domain. Workshop's provision test requires both types to equal
  Domain's `WorkshopEntityEntryKind` and `WorkshopEntryResourceKind`.
- Re-decoding at genuine trust boundaries: the Tavern host in
  `character-links.ts:40` and browser Registry bytes in `previewer/.../session.ts:73`.
- Workshop's `registry-build-trust-root.mjs`, which restates the Dymod public
  key registry schema with its canonical 32-byte Base64URL pattern. Next loads
  it from `next.config.mjs` as plain Node ESM before any TypeScript transform,
  so it cannot import Domain or Schema; the build trust root it inlines is
  decoded again by Registry's `trust-root.ts` with Domain's codec.

Each item is a small pull request inside one owner and its consumers. Run them
in parallel by vocabulary.

## Phase 5: concurrency hotspots in shared files

1. **Schema evolution registry.** §3 of `schema-evolution.md` lists every
   lineage of every capability. It changed in 10% of commits, together with
   Workshop (20), Verification (15), Domain (13) and five other workspaces. Move
   each capability's lineage table next to its codecs, in the README at the
   root of the workspace whose codec owns the lineage (Apps included); the
   central document keeps the lifecycle policy and links to them. A row that
   covers codecs of two workspaces stays whole with the owner of most of them,
   else of the first named. `project-structure.md` gets the same treatment for its workspace
   inventory, the §6 package table: each row's owned capability and entry
   examples move into the package README, and §6 keeps a link per package.
2. **Frozen-fixture registrations.** `schema-frozen-fixtures.test.ts` lists
   every workspace's fixtures. Let each workspace declare its own, discovered by
   glob, following the pattern of the
   [workspace-owned boundary registries](../decisions/2026-10-25-workspace-owned-boundary-registries.md)
   decision.
3. **Knip workspaces.** Move per-workspace entries out of the central
   `knip.config.ts` into each workspace's own Knip configuration. Knip reads
   only the root configuration, so each workspace declares its settings in a
   `knip.workspace.ts` at its root, found through the pnpm-workspace.yaml
   listing as `module-boundaries.ts` is. The central file keeps the global
   ignores, the root workspace and the registration files every workspace
   gets as entries; Verification's JS lint plugins come from the root
   `.oxlintrc.json` through Knip's Oxlint plugin instead of a list.
4. **Root `turbo.json`.** Move workspace-specific task overrides into the
   per-workspace `turbo.json` files that already `extends` it, without
   changing any resolved task. Every root task is also a scriptless node in
   each other workspace, so only tasks that one workspace runs can leave the
   root unchanged: Scripts' `build:script` and Wiki's `test:redis:provider`.
   The App-specific names in the `build`, `dev:cloudflare` and `dev:vercel`
   `passThroughEnv` lists stay: every App that runs those tasks receives the
   whole list, and narrowing it per App would change what each process sees.

`pnpm-lock.yaml`, `wrangler.jsonc` and `worker-configuration.d.ts` change
because the things they record change; they are not targets.

## Specification amendments

Accepted in the [measured boundaries ADR](../decisions/2026-11-13-measured-change-surface-boundaries.md):

1. **When a new package is justified.** It must remove a dependency edge from a
   frequently edited producer to its consumers, or isolate a concurrency
   hotspot, and show this in a `--replay`. Moving code without cutting an edge
   does not qualify. This refines "evidence of a useful dependency or
   independent-change boundary" in [Change surface](../architecture/capability-package-boundaries.md#change-surface).
2. **Domain stays one workspace.** Wiki Dataset stays in Content, and Tavern
   contracts stay in Domain. Revisit only if their consumer sets shrink, for
   example if Data stops consuming Wiki Dataset.
3. **Monitoring owns failure-chain serialization limits.**
4. **Operator tooling is never a dependency of a deployed App.** Apps depend
   only on the App manifest contract.
5. **The invalidation section of the change report is the CI measure** for the
   Turbo goal.

## Order and parallelism

```text
Phase 0 ──┬─ Phase 1 (1.1 → 1.2; 1.3 and 1.4 in parallel)
          ├─ Phase 2 (all four in parallel)
          ├─ Phase 3 (one pull request per capability, in parallel)
          ├─ Phase 4 (one pull request per vocabulary; 4.5 with 1.2)
          └─ Phase 5 (in parallel)
```

Phase 0 comes first so that every later pull request records its numbers with
the same tool. Repository-wide checks and pushes run one at a time through the
shared worktree slot.

## Progress

Each step lands as one commit on one branch. The commit records the step's
replayed before/after numbers in its body and in this table, measured before
the commit against the same history:

```sh
pnpm report:change-surface --replay 2026-10-26 --until 2026-11-13 --ref 252a1b395 \
  --graph-rev HEAD [--edits <file>]
```

The edits file relocates the historical paths a step moved; a step that changes
`transit` inputs changes `turbo.json`, which the replay reads from the working
tree. `--help` documents the format.

| Step | Status | Evidence |
| --- | --- | --- |
| Plan and ADR | Done | — |
| Phase 0 | Done with deviation | `--replay`, `--graph-rev`, `--edits` and the change report's invalidation section. The scratch simulation's window (`--replay 2026-10-26T09:39` in Pacific time, 209 PRs) and its 1.1 edits reproduce exactly: median 24 / p75 30 / p90 37, 79 at half, 3,983 / 178,097, weighted median 1,144; 1.1 −340 / −8,001. Corrected: a bare date now covers the whole day, which adds #282 and #283 (211 PRs, 81 at half, 4,076 / 181,056, weighted median 1,151); 1.1 adds the Card Data, Data and manifest edges the simulation omitted; 1.3 relocates the real module paths; registration counts include entry maps. |
| 1.1 | Done with deviation | `--graph-rev HEAD`, relocating `tooling/daoyuan-ops-cli/src/app/**` to `tooling/app-manifest`: −273 / −6,191 (4,076 → 3,803, 181,056 → 174,865), 81 → 61 at half, weighted median 1,151 → 1,143, `tooling/daoyuan-ops-cli` dependents 23 → 0. Deviation: dropping the `readWranglerWorkerNames` re-export removes the manifest's Workers Builds edge (−19 / −635 beyond the plan's −254 / −5,556). Dropping Cloudflare WAF too measured no change in the window; dropping CLI saves only the manifest's own 14 reruns, because every consumer depends on CLI directly, and would restate `Target`, so both stay. Two subpath entries instead of one, since export maps register only `./` subpaths. |
| 1.2 | Done with deviation | `--graph-rev HEAD`, relocating `packages/domain/src/dymod/release-asset-pathname*` to `packages/content`: −9 / −3,168 (3,725 → 3,716, 172,498 → 169,330; HEAD's graph counts the 1.1 paths against the CLI, hence below 1.1's 3,803), weighted median 1,110 → 939, `packages/domain` dependents 21 → 20; with 1.1 (`--graph-rev f463ff7d7`, both relocations): −282 / −9,359 (4,076 → 3,794, 181,056 → 171,697), 81 → 62 at half, as predicted; all four with the 1.3 and 1.4 edits still −479 / −19,112, weighted median 881. Wiki's closure is checked in `workspace-boundaries.test.ts`. Deviation: the module is a dedicated leaf, `@daoyuan/content/workshop-identity/release-object-pathname`, so the schema-free main entry stays free of SemVer, Zod and images; it exports the ReleaseDocument and artifact patterns and the release-version schema, which also replace Blob's identical copy (Blob drops `semver`), and takes its UUIDv7 from the main entry's entry-ID grammar. Accepted strings are unchanged over a 6,092-string corpus. |
| 1.3 | Done with deviation | `--graph-rev HEAD`, relocating the moved graph, resolver, chunk-closure and syntax-baseline modules and their tests to `tooling/build-analysis` and `tooling/verification/android-modal/**` to `e2e`: −19 / −4,583 (3,711 → 3,692, 169,229 → 164,646); variants against the same graph: E2E kept on Verification −15 / −4,471, display analysis in Build Analysis with E2E depending on it −18 / −4,592. With 1.1 and 1.2 (`--graph-rev f463ff7d7`, all relocations): −299 / −13,682 (4,076 → 3,777, 181,056 → 167,374), 81 → 62 at half, weighted median 939; all four with the 1.4 edits −480 / −19,190, weighted median 881. The gain exceeds the plan's −12 / −3,152 because after 1.1 and 1.2 fewer of the same pull requests already rerun the App suites through the CLI or Domain. Deviation: the display analysis moves into E2E, its only consumer, not into Build Analysis, which would rerun Wiki and Workshop on its edits; its unit test stays in Verification, which already tests E2E helpers by path, because E2E has no unit runner. The pure import-graph tests in `module-boundaries.test.ts` move with the builder; the Vue test asserts the transitive `server-only` edge instead of rerunning Verification's poisoning rule, which `module-boundaries.test.ts` covers. Wiki and Workshop `typecheck` inputs name `tooling/verification/run-parallel.ts`, which they run by path. |
| 1.4 | Done with deviation | `--graph-rev HEAD`, marking `packages/*/src/**/*.css` local: −181 / −5,508 (3,691 → 3,510, 164,643 → 159,135), weighted median 939 → 798, invalidated median 21 → 12, 49 → 43 at half; all four (`--graph-rev f463ff7d7`, all relocations and the local stylesheets): −480 / −19,190 (4,076 → 3,596, 181,056 → 161,866), 81 → 56 at half, weighted median 1,151 → 881, as predicted. Turbo `--dry=json` for an edit to `packages/ui/src/styles/tokens.css`: `typecheck` 36 → 1, `lint` 36 → 1 and `test:unit` 36 → 2 (UI and Verification) reruns; the 3 App builds that bundle UI, both Cloudflare compiles, all 7 `test:e2e`, 4 `test:e2e:navigation`, Workshop composition and default Cloudflare preview, and the E2E DPoP and Workshop runtime suites still rerun, while the Tavern transport, cookie flow, native-lint smoke and Workflow suites, which load no stylesheet, no longer do. Compared task by task, every task that still follows `stylesheets` hashes all the files it hashed before, and the others lose only upstream stylesheets. Deviation: a `stylesheets` chain instead of explicit per-task inputs, so each task hashes exactly its dependency closure's stylesheets; and the `missing-stylesheet` graph check, because dependents' suites still resolve the stylesheets they import. |
| 2.1 | Done with deviation | Turbo `--dry=json` over Verification's test tasks, one scratch edit at a time. Before, the single `test:unit` (7,711 hashed files) reran for all three. After: an edit to `packages/schema/src/text.ts` reruns `test:repo-sources` (6,051 files) and `test:repo-tasks` (7,712) while `test:unit` (78) and `test:repo-config` (244) replay; an edit to `packages/schema/src/text.test.ts` reruns only `test:repo-tasks`; a new script in `packages/schema/package.json` reruns `test:repo-config`, `test:repo-sources` and `test:repo-tasks`, and `test:unit` replays. 558 tests in 21 files before and after, with identical test names (`test:unit` 167 in 9, `test:repo-config` 266 in 6, `test:repo-tasks` 21 in 1, `test:repo-sources` 104 in 5); locally 6.6 s in one run before, 1.9, 4.5, 1.8 and 2.9 s after. `--affected` selection is unchanged: Schema and its 44 dependents select no Verification task, before or after (2.2). Deviation: four different groups. `package-scripts.test.ts` resolves Turbo's task graph, whose input lists depend on every workspace path, so it cannot have manifest-only inputs; `schema-frozen-fixtures.test.ts` scans sources rather than fixtures, so it joins the source suites; the workspace-boundary suite reads only manifests and registries, and `module-boundaries.test.ts` only temporary fixtures. Verification's Vitest configuration fails unless every suite belongs to exactly one project. |
| 2.2 | Done with deviation | Turbo `--dry=json`, one scratch edit at a time. Before, an edit to `packages/schema/src/text.ts` selected Schema and its 44 dependents and no Verification task, and a docs edit selected nothing. After, the Schema edit also selects Verification: `validate:module-boundaries`, `validate:unused`, `test:repo-sources` and `test:repo-tasks` rerun because their hashes change, while `test:repo-config`, `test:unit`, `lint` and `typecheck` replay; a docs edit, and the docs-only commit `c7c951a61` replayed as `...[c7c951a61^...c7c951a61]`, select only Verification's 8 tasks, every hash unchanged and a cache hit; the Search-only commit `25dcb1a72` selects Search, its 27 dependents and Verification. `pnpm check:affected` on this branch (base `252a1b395`): 118 static tasks (114 cached, 5.0 s) and 61 test tasks (53 cached, 21.5 s) pass. `affected-base.test.ts` covers the local trunk, the `origin/dev-cf` fallback and the failure without either. Deviation: Turbo 2.10 intersects `--affected` with `--filter` (the Schema edit selected nothing), so the gate uses `--filter="...[$base]"`, which selects the same 195 static tasks with the same hashes as `--affected`, and reuses `check:static` and `check:test` instead of restating their task lists. Verification's own `typecheck`, `lint` and `test:unit` run on every commit too, as cache hits unless their inputs change; `typecheck` reads every `module-boundaries.ts`, so an App registry edit now rechecks it. The trunk rule moves from the change-surface CLI to `trunk` in `change-surface/git.ts`, which the report and the gate share. Still open: workspace tasks whose root inputs lie outside their dependency closure, such as every `lint` hashing `tooling/verification/lint.mjs` and `.oxlintrc.json`, are not selected when only those files change. |
| 2.3 | Done with deviation | Turbo `--dry=json`, one scratch edit at a time. `validate:unused` (7,713 → 7,717 hashed files) now changes hash for edits to `.agents/hooks/prevent.cjs`, `.agents/hooks/prevent.test.cjs`, `.github/workflows/check.yml` and `.gitignore`, and still not for `.agents/skills/improve/SKILL.md`; the CLI's `test:unit` (220 → 226) for `packages/data/daoyuan.config.ts`, `packages/card-data/daoyuan.config.ts` and `apps/wiki/wrangler.jsonc`, and not for an App provision module or App source, which its tests do not load; before, edits to `prevent.cjs`, `check.yml`, `.gitignore`, `packages/data/daoyuan.config.ts` and `apps/wiki/wrangler.jsonc` changed neither hash. Gate selection for an edit to `.oxlintrc.json`: before, Verification's 8 tasks while 60 hashes changed, 57 of them every other workspace's `lint`; after, every workspace (179 tasks, "lies outside every workspace"). `tooling/verification/lint.mjs` (57 skipped `lint` before), `tooling/verification/run-parallel.ts` (Wiki and Workshop `typecheck`), `tooling/build-analysis/src/module-resolver.ts` and `apps/wiki/daoyuan.config.ts` (CLI `test:unit`) now run unfiltered, while Schema (145 tasks), Data (74) and Config (179) edits keep the filter. The decision's four dry runs take 2.6 s side by side and are skipped when a root file changed. `pnpm check`: 118 static (112 cached) and 61 test tasks (52 cached) pass. Deviations: `db:check` and both `db:verify-*` tasks already hash their closures (`drizzle-kit check` never loads the schema), so the plan's schema input is dropped; Knip also reads the GitHub workflows and `.gitignore`; the CLI's repository-wide `defineOperation(` scan, which no input covered, now scans the CLI, and Verification's tooling-layout suite forbids imports of the CLI from other workspaces, because lint and graph validation accept them from App tooling; the gate derives skipped cache keys from Turbo's own dry run rather than from parsed `$TURBO_ROOT$` globs, so inheritance, negations, dotfiles and dependency tasks match Turbo exactly. Checked without change: E2E `test:auth-cookie-flow`, `test:auth-dpop-flow` and `test:workshop-runtime` (static closures and the fixture entries their servers bundle by path), Tavern Runtime `test:e2e:transport`, the four `test:e2e:navigation` overrides (closures and Tailwind `@source` globs), Previewer `build:resolver-wasm` and `test:resolver-wasm`, `validate:module-boundaries`, and the scriptless `stylesheets` and `boundaries` carriers. |
| 2.4 | Done with deviation | `pnpm test:e2e:wiki-built-cache` through the slot: the first run misses both tasks in 18.2 s (compile 12.9 s, suite 5.1 s), which every push paid before; the second replays both, `2 cached, 2 total`, 249 ms `>>> FULL TURBO`; with `apps/wiki/dist` cleared first, as the script now does, 665 ms (restore 463 ms). Turbo `--dry=json`, one scratch edit at a time, reverted: edits to `apps/wiki/src/features/modal/ModalEntryFrame.tsx`, `packages/content/src/wiki-dataset/identity.ts` and `packages/ui/src/styles/tokens.css` miss both tasks; the Playwright spec and the suite's runner miss only the suite; a Wiki unit test replays both; `CLOUDFLARE_ENV` unset, empty or `production` gives other compile and suite hashes than `preview`. The Wiki compilation hashes 563 → 566 files (`.env.local` and the two deployment env files). Deviations: the script clears `apps/wiki/dist` before the run, because a cache hit restores files without removing others (a probe file survived a restore), and `pnpm build` writes the default-target Worker there just before, whose chunk names embed its random build ID; Wiki's `build:cloudflare:compile` pins the Cloudflare provider, so the duplicate `build:cloudflare` script goes; both Wiki builds hash `.env*` (Scripts already did), because Vinext loads `.env.local` into them. Still open: Workshop's builds and Check IP's `build` also load App `.env*` files without hashing them. |
| 2.5 | Done | Turbo `--dry=json` over 706 tasks (28 task names, every workspace), one scratch change at a time: a key appended to each App's existing `.env.local` and truncated back (Notification Worker's created and deleted), then a new `.dev.vars` created and deleted; all 24 App env files had the same SHA-256 afterwards and the final dry run matched the baseline. Before, `.env.local` changed Wiki's `build`, `build:cloudflare:compile` and `test:built-cache`, only the two Cloudflare preview suites in Workshop, only `build` in Scripts and nothing in Check IP; `.dev.vars` changed no build, only Verification's `test:repo-sources`, `test:repo-tasks` and `validate:unused`, in every App. After, `.env.local` changes Wiki's three tasks, Workshop's `build`, `build:cloudflare:compile` and both preview suites, Scripts' `build` and `build:script` and Check IP's `build`, and nothing else; `.dev.vars` changes the same Wiki and Workshop tasks and nothing in Scripts, Check IP, the Notification Worker or Verification. The Notification Worker has no build task, and its probes change nothing before or after. Hashed env files: Wiki's builds 5 → 3 (the two templates leave), Workshop's builds 6 templates → 6 local files, its preview suites 12 → 6, Scripts' `build` 3 → 2, `build:script` 1 template → 2 local files, Check IP's `build` 0 → 1. Task outputs are unchanged. `package-scripts.test.ts` derives every App build, script build and Cloudflare compilation from the manifests and Turbo's resolved graph and fails when Check IP's inputs or a Workshop preview suite's `.dev.vars*` are removed. |
| 2.6 | Done | Turbo `--dry=json`: the report's `transit` inputs equal Turbo's for all 58 workspaces (5,695 files). Scratch edits, one at a time, reverted, against `turbo run typecheck --dry=json`: `packages/schema/src/text.ts` and `packages/config/testing/vitest-setup.ts` change their 44 and 57 dependents' `transit` and `typecheck` hashes, exactly the workspaces the report invalidates; `packages/schema/src/text.test.ts`, `packages/ui/src/styles/tokens.css` and `packages/ui/turbo.json` change only their owner's `typecheck`, `packages/data/data/cards/README.md` and `packages/previewer/solver/crates/bindgen/src/main.rs` (Previewer's `!solver/**`) change none, `packages/ui/module-boundaries.ts` changes no `transit` hash, only Verification's `typecheck`, and `packages/config/testing/text-contrast.ts` only Config's own, E2E's and Previewer's; Verification, E2E and Previewer name those files through `$TURBO_ROOT$` inputs, which the report does not follow; untracked dot-named test and stylesheet files in `packages/schema/src`, and ones in a dot directory there, stay out of Schema's `transit` while other dot paths enter it. The report agrees on every "reaches dependents?", and `change-surface.test.ts` holds the same expectations on synthetic configs. Corrected baseline (`--graph-rev 252a1b395`): 4,025 / 178,213 instead of 4,076 / 181,056 (−51 / −2,843), median 24 / p75 30 / p90 37, weighted 1,151 / 1,288 / 1,431 and 81 at half unchanged; Content 812 → 784, Data 520 → 480, Modal 406 → 377. Current graph (`--graph-rev HEAD`, 58 workspaces): median 12 / p75 27 / p90 36, weighted 759 / 1,272 / 1,430, 3,409 / 155,988, 40 of 211 at half (29 of 58; 52 at the baseline's 28). Phase 1 as built, relocating the 1.1 to 1.3 paths: −530 / −19,494 (4,025 → 3,495, 178,213 → 158,719), 81 → 53 at half, weighted median 1,151 → 874; the earlier model measured −480 / −19,190, 56 and 881. Ruled-out splits on the current graph: Wiki Dataset +33 / −0.5%, Tavern contracts +67 / −0.3%. The CI report reads the 20 `turbo.json` files in the `git cat-file` batches that already read the manifests and takes 1.9 s for this branch. |
| 3.1 | Done with deviation | `--graph-rev HEAD`, relocating the moved Agent, model adapter, SDK loader (and their predecessors `script-review-agent-model.ts`, `script-review-references.ts`), classifier, Wiki summary Agent, their Workers suites and the Agents SDK shells to Agent Runtime, Script Review and Wiki Authoring: +11 / +282 (3,409 → 3,420, 155,988 → 156,270), weighted p75 1,272 → 1,274, 96 → 97 PRs with production files in three or more workspaces, 40 at half unchanged; as expected, since Workshop depends on all three, their edits now also rerun the packages. The gain is change surface. Of the window's 39 Script Review commits (those touching `packages/script-review` or scoped `script-review`), per path, App files 362 → 317 (median 3 → 2) and commits touching `apps/workshop` 29 → 27, counting an Agent-file edit that changed binding, telemetry, classifier or reporting lines as still editing the App's class and the partly moved Workflow, its test, `analysis.ts` and `script-review-agent-runtime.ts` as App files; for the nine Agent maintenance commits after the feature landed, 36 → 16 per path and 9 by hunk, and `fix(script-review)` `preserve review evidence`, `continue lost agent replies`, `gate agent answers` and `retry failed model calls` touch no App file. Co-change `script-review.workflow` ↔ `workshop.providers.server` 12 → 8 (7 by hunk); the rest are the Workflow's Sandbox and settings wiring and the feature-creation commits. Deviations: the model adapter and SDK loader move too, because the base calls them and stream-delta batching is shared Agent behavior; the Wiki summary Agent moves in the same step, because it has the same shape and all 3 window commits that touched it or its suite also changed `wiki-authoring/agent`; the base splits its configuration into the task's `task` (storage prefix, work) and the App's `delivery`; the Agents SDK Node shells and one set of attempt-Agent doubles move to Agent Runtime's test-support entries, which the five Agent and Workflow suites share; the three packages type-check against `@cloudflare/workers-types` beside DOM, as Workshop does, because the Agent closure reaches Domain and Monitoring code that needs DOM types, and runtime boundary cases G6, G12, G13 and G14 now name the moved files. The Workers runtime needs only the export, so the App classes stay in `platform/providers/cloudflare` and `cloudflare-worker.ts` is unchanged; the bundle keeps one copy of Think and Agents. |
| 3.2 | Done with deviation | Change surface, per path with the report's classifier and areas: of the window's 76 Publication and Registry commits (those touching `packages/publication` or `packages/registry` or scoped `publication` or `registry`), App files 505 → 494 (production 183 → 178) and commits touching `apps/workshop` 47 → 46, as `fix(registry)` `wait out blocked metadata queue heads` now edits only Registry; over all 13 window commits that edited the consumer, its test or the two Publication Workflow files, 206 → 187 App files and 13 → 12 commits. By hunk, the step split in `1c547e46b` and the operation-table edit in `1ad54405f` now land only in Publication; the Workflow class's other edits (refresh target in `39d8b9be4` and `70a76bd1c`, Queue handoff and input decoding in `1ad54405f`, Wiki start in `8a704c4b5`) changed its bindings and still edit the App, as does `1ad54405f`'s edit of the Queue routing. Co-change `publication.server` ↔ `registry.server` 13 → 13 and `apps/workshop/src/app` ↔ `workshop.providers.server` 21 → 21, because every commit in that pair that edited the consumer also edited other provider files; `registry.server` ↔ `workshop.providers.server` 11 → 13 and `apps/workshop/src/app` ↔ `registry.server` 12 → 15, because the consumer edits in `8a704c4b5`, `4ce90fc6f` and `1df7bf5f7` now count in Registry while those commits still changed App bindings. Replay `--graph-rev HEAD`, relocating the consumer and its test to Registry: raw 3,409 unchanged, test-weighted 156,181 → 156,270 (+89, +0.1%), `packages/registry` transit edits 39 → 40; neutral as expected, since Workshop depends on Registry. The orchestration test now fixes the persisted step names, and five consumer behavior tests move to Registry; the App keeps its Workflow suite, Queue routing and the refresh-failure projection binding. Deviations: Publication names each step where its orchestration runs it, with `/workflow/operations` returning the operation table under those names, rather than exporting a separate table; the App keeps the loopback step-result transport and its mapping onto `NonRetryableError`, as Wiki generation maps its input error; the consumer receives the refresh-failure projection as a binding, because the maintenance request that fails is the App's. `workflow-recovery.ts` no longer exists (see item 2), so the reconciliation loop stays in the App. |
| 3.3 | Done with deviation | Registration: Workshop `imports` 31 → 8 entries (provider keys 29 → 6, 42 → 19 lines), the two Workshop provider areas 41 listed files → 0 (`module-boundaries.ts` 180 → 139 lines) and Wiki's 14 → 0 (129 → 116); 16 insertions and 93 deletions across the three files. Replayed by `git log -p`: 8 window commits edited the Workshop provider keys (5: `8a704c4b5`, `1ad54405f`, `4ce90fc6f`, `b9c27978a`, `c9a1125b4`) or provider areas (6: also `dbf903712`, `8ca97c646`, `6d70c5743`), each adding, renaming or removing a `platform/providers/cloudflare/**` module, so none of these 11 file edits is needed now; Wiki's one provider-area edit (`b003a87b1`) goes too, while its 3 key edits remain. Strictness, over the production and tooling graphs: 0 issues before and after (5,271 sources) and the same verdict for all 18,760 import edges; runtime kinds and area roots are unchanged. The Node, TypeScript and graph resolution of all 31 old specifiers is the same under 12 condition sets (372 resolutions), and Vite aliases them to the same files with and without `cloudflare-development`. Replay `--graph-rev HEAD`: raw 3,409 unchanged, test-weighted 156,305 → 156,518 (+213, +0.1%) from the three new test files. Deviations: the expanded entry set is a superset, 134 → 155 App entry files with none removed, not equal: a pattern exposes every source of its directory (20 more Workshop modules, the 2 development Queue leaves among them), and the old lists were incomplete inventories that omitted 8 files imported from outside their area, of which `release-image-og`, `artifact-ingress` and Wiki's `page-cache` are now entries; since App imports are decided by App ownership, entries grant nothing and no verdict changes. Pattern entries are expanded against the import graph rather than by listing directories when the registry loads, so registries stay a function of manifests and `module-boundaries.ts`, as the `boundaries` and `test:repo-config` inputs assume; the sources a pattern exposes are exempt from the unused-entry check, like package exports, while exact keys stay checked. With the targets no longer Knip entries, Knip found 4 dead exports, now removed: two Blob configuration re-exports in `blob.ts`, the unused error-class alias in `blob-config.ts` and `createWikiDatasetStore`. The Worker class check lives in Workers Builds, beside `wrangler-source`, rather than in each App; it counts entrypoints the Worker reaches through `ctx.exports` as bound, and Workshop derives the Response Store adapter's appended exports from the adapter, now one module that `vite.config.ts` and the test share. Wiki and Check IP have the same structure but are not yet tested. |
| 3.4 | Done with deviation | Inventory of the zone prefixes outside in-zone routes: 12 definitions now derive from `@daoyuan/content/zones` (the Wiki Proxy's zone pattern, the Cloudflare zone proxy's Workshop and Scripts predicates, the Vite development proxy, the Wiki's 4 links to the Workshop, Workshop's development asset base and page pattern, `workshopPackagePagePath` and Domain's Modal embed root), and 11 literals Next, Cloudflare or i18n must keep are compared with it in tests: the Wiki Proxy matcher (each prefix and a dotted path below it) and Cloudflare Workshop rewrites; Workshop's Worker routes on both hosts, `assetPrefix`, image path, `_headers` rules and 2 route roots; Scripts' `assetPrefix`, Proxy matcher and route root; and i18n's `basePath` type. Change surface: of the 14 window commits in the `apps/wiki` ↔ `apps/workshop/src/app` pair, 0 now touch only Content or one App. Only `b80946408` touched `proxy.ts` (its page matcher, not a zone prefix), none touched `zone-proxy.ts`, and the 3 that touched the codec (`8a704c4b5`, `c8e44f313`, `e4167432a`) also changed its Workshop handler or client and Wiki features; the one window commit that edited a zone-prefix line, `c8e44f313`, moved `workshopPackagePagePath` into Content. Replay `--graph-rev HEAD`, nothing relocated: raw 3,409 unchanged and Content's dependents 26 unchanged, test-weighted 156,518 → 156,805 (+287, +0.2%) from the three new test files. Deviations: a `zones` entry beside `workshop-identity` rather than inside it, since Scripts' prefixes are not Workshop identity; the codec stays in Workshop, whose handler writes it and whose package page reads it, and which decodes package IDs with Domain's schema; Auth's three Workshop return-path checks keep `/workshop`, because an Auth → Content edge measured +143 / +3,314 and 40 → 66 pull requests at half; neither `wiki-dataset/routes` nor Domain's `entry-index` forwards `workshopPackagePagePath` or `decodeCanonicalWorkshopRouteSegment` any more, so Wiki, Publishing, Editor, Registry and Workshop import them from `workshop-identity`, their tests move to Content, and Registry declares Content, already in its closure through Domain. Unchanged: routes inside a zone (Workshop's pages, APIs and Proxy matcher, and the Editor, Review, Registry, Previewer and Workshop Client routes); the Registry object pathnames below `workshop-static/registry/v1/`, a Registry snapshot contract whose discovery path is restated in Blob, both Registry clients, Workshop's access proxy and the CLI; the Workshop routes other zones request, restated in Character Creator, Registry and Terms Widget (`/workshop/embed/opening-presets`, release pages, embed error pages); `/api/notifications`, owned by Notifications' `NOTIFICATION_PATHS`; and the Vercel-only Scripts rewrites. |
| 3.5 | Done with deviation | Change surface, per path: the 7 window Editor commits that edited the moved App files (`175475880`, `c40917efc`, `2edb0fc9d`, `59284a2c7`, `9fc813edc`, `1975b0cdb`, `4e382af46`) made 15 edits of them; by hunk, 7 are still App edits: `175475880`'s versioned-envelope response (reader and `http.ts`), `2edb0fc9d`'s `PATCH` method and entry-source read, the port each of `59284a2c7` and `9fc813edc` introduced (in `section-commands.ts`) and `4e382af46`'s dashboard helper removal, while the schema, spec, budget, body-version, error-code and redirect edits land in Editor (with `4c14020a5`'s identity edit, 16 → 8); each commit still touches `apps/workshop` through other files. A new section, replayed for opening presets (`443358ca5`): Workshop production files 5 → 2 (route and page; 6 → 3 with the page title now in `application-messages.ts`), and a section whose page selects an item no longer edits `authoring-editor-page.ts`. Removed copies: the Draft locator 7 → 1, entry and style locators 2 → 1 each, the per-section budget constants 5 → 0. `--graph-rev HEAD`, relocating the two deleted handler files to `packages/editor`: raw 3,409 unchanged, test-weighted 156,805 → 156,896 (+91, +0.1%), weighted median 763 → 764, neutral as expected since Workshop depends on Editor. Tests moved with the rules: the authoring-mode sections and error statuses into Editor unit tests, the redirect into Editor's integration tests; Workshop keeps executor, reader, route and redirect-following tests. Deviations: done now rather than on the next section change; the error presentation moved, since Editor's client already relies on each code's status; the HTTP method stays in each route binding rather than in the tables. |
| 3.6 | Done | Behavior out of the App: `workflow-reconciliation.ts` loses the deadline branch and the `deadlineAt` field (added in `1ad54405f`, unchanged since in the window) and takes each capability's `settleBeforeStatus`, `settleTerminal` and `start` by name; the rule is `settleExpired` in `@daoyuan/validation/server/workflow-start`. No App test covered the branch, so the tests are new: 3 Validation unit tests (before the deadline no database operation; at it and 60 s past it one settlement under the `deadline_at <= statement_timestamp()` fence, decided even when the run changed meanwhile; passing the other reason or comparing with `>=` fails them) and an App test that a run its deadline decided reads no Workflow status. Forwarding removed: 7 statements forwarding 17 names, 3 modules deleted. Workshop: `blob.ts` 1, `observability.ts` 4, `blob-config.ts` 2 aliases, `runtime-environment.ts` 5, `workflows/publication.ts` 3; Wiki: 1 in each `catalog-search` variant. Consumers now import the owner: 9 files and 1 mock `@daoyuan/blob/workshop/server/r2-runtime-config` under its own names (`resolveWorkshopR2RuntimeConfig`, `isAuthenticWorkshopR2ConfigurationError`), 18 files and 1 mock `@daoyuan/schema/workshop-runtime-environment` (two Workers-suite mocks that only mapped the provider specifier to its file go), 10 files and 1 mock `observability-server`, 3 files `publication-steps` (the Worker entry exports the step entrypoint from it), and Wiki's Worker entry and provider test `catalog-search-assets`. Workshop already declares Blob and Schema, App imports need no edge, and no exact `imports` key named the deleted modules. The provider test of Schema's runtime-environment parsing moves to Schema. Worker class check added for Wiki (2 Durable Object classes, 9 declared exports besides `default`, 3 retired, and the Response Store adapter's appended exports; dropping `WikiPageRefresh` from `wrangler.jsonc` fails it in both environments) and Check IP (no classes; its test runner and test TypeScript project now include `tooling/**/*.test.ts`). Module boundaries pass for 5,272 production sources (2 fewer), Knip finds nothing. Replay `--graph-rev HEAD`, nothing relocated: raw 3,409 unchanged, test-weighted 156,896 → 157,137 (+241, +0.2%) from the four new test files, weighted median 764 → 765. |
| 4.1 | Done with deviation | Inventory of non-test source in `apps`, `packages` and `tooling`: 131 lines restated the vocabulary (53 TS unions and lists, 22 schemas: 21 `z.enum` and the database enum, 34 namespace checks: 16 `startsWith('dlc:')`/`('mod:')` sites and 18 type-matches-ID `` startsWith(`${type}:`) `` refinements, 22 filter and option lists) and 5 remain: the database enum, frozen with its migrations; Workshop Client's `packageTypeBadgeVariant` union, since that package depends on no business package and the compiler checks every `WorkshopPackageType` argument against it; the Registry directory's type options, which list DLC first, now one copy checked against its filter type; and the classifier itself. One list, one type, one classifier (33 call sites) and two schemas derived from the list: Domain's `packageTypeSchemaV1` (61 references, replacing Editor's deleted `workshopPackageTypeSchema` and 20 other `z.enum` copies) and Tavern's marker schema, which cannot import Mod Content. Deviations: the owner of the list and classifier is Content, not Mod Content; the classifier is `workshopPackageTypeOf` and reads only the namespace, as the Tavern entry identity v1 accepts any bounded identifier with one; Previewer, Review and Validation now declare Content, already a transitive dependency through Domain, and `--graph-rev HEAD` replays unchanged (3,409 / 157,137). New tests: the classifier, the Previewer's MOD fallback for a Tavern host ID and Publication's denial; two Review tests now expect `allowedPackageTypes` in the list's order, which only feeds SQL `IN`, and Review's invalidation keys follow it. |
| 4.8 | Done with deviation | Same rendered preview (README Markdown in Registry's `SafeReadme`), so Registry's domain owns the one 64 KiB budget `MAX_README_PREVIEW_BYTES` and the projection `createReadmePreview`, which cuts at whole blocks within the node budget (renamed from `MAX_PUBLIC_RELEASE_README_PREVIEW_BYTES` / `createPublicReleaseReadmePreview`). Review's server projection calls it; Review's 32 KiB `WORKSHOP_REVIEW_README_PREVIEW_MAX_BYTES` and its blank-line cut are removed. `SafeMarkdown`'s node cap on all untrusted Markdown is renamed `MAX_SAFE_MARKDOWN_AST_NODES`. 64 KiB is what published releases' public previews have shown since launch. Review's private, current-only section keeps its shape and version, and its preview changes only for READMEs over 32 KiB or 2,000 nodes. Review already declares Registry, so there is no workspace edge and no replay; only Review's `domain` and `server` areas gain `registry.domain`. Tests: Registry +2 cut-rule cases (whole at the budget with the crossing block dropped; oversized first block omitted); Review asserts block cuts (2 MiB, over 32 KiB whole, node budget, missing). Deviation: the projection and node cap are unified and renamed too, beyond the plan's constant. |
| 4.2 | Done | Inventory of the kind vocabulary in non-test source: 4 restatements now derive from `@daoyuan/domain/entry-content` (Tavern snapshot V1 managed identity → `workshopEntryKindSchemaAt(1)`; PackageRelease v1–v3 order group → `workshopEntryOrderGroupSchemaAt(1)`; Previewer apply-evidence kinds and interaction kinds → current installable kinds; the evidence copy listed `regex` before `character`, only as enum membership, so no bytes change). `tavern/contracts.ts:494` omits `script` on purpose: snapshot V1 identities carry entry-content 1 kinds, and scripts are captured in their own collection with `kind: 'script'`. Database's kind and order-group enums stay frozen; Workshop's storage-agreement test now requires the Drizzle declarations and the migrated labels to equal `WORKSHOP_ENTRY_KINDS`/`WORKSHOP_ENTRY_ORDER_GROUPS` in order (a reordered enum fails it). Left as is: kind-behavior tables, message catalogs, the frozen Registry consumer counts v1, Database CHECKs, and vocabularies that reuse the words (card-manifest kinds and source types, entity pairs `worldbook\|character`, resource kinds `regex\|script`, Tavern collections). No workspace dependency changed, so no replay. |
| 4.3 | Done with deviation | Owner `WIKI_ENTRY_KINDS` (ordered tuple) in `@daoyuan/content/wiki-dataset/identity`, with `WikiEntryKind` and `wikiEntryKindSchema` derived from it. 26 copies removed and 3 exported aliases deleted (`WorkshopEntryRouteKind`, `TermResolutionKind`, `WikiDocumentKind`): Content 4 (Workshop route kind, term resolution kind, term index `z.enum`, Markdown term `linkKind`), Data 3 (term summary record `z.enum` and two unions), Governance 2 (editor kind `z.enum`, the Wiki link's kind-to-segment ternary, now `workshopEntryPath`), Terms Widget 4 (painted-range type, the sync and dispose enumerations, the kind ternary), Wiki Authoring 6 (summary and source Agent `z.enum`s, `WikiDocumentKind`, the reference path's directory alternatives and two directory-to-kind ternaries), Publishing 2 (Markdown sitemap link unions), Wiki 5 (sitemap array, edition API kind check, pending Modal target, Vercel analytics kind, page refresh list paths). Tests added: the owner's persisted order, the Governance Wiki link for both kinds, and a Wiki route test resolving every list, detail, embed, Markdown and edition path Content builds per kind against the route directories Next reads (the Modal transport check now iterates the owner). No database enum stores the kinds, so no frozen copy stays; no package.json or workspace edge changes, so the replay is unchanged by construction; six area edges to `content.wiki-dataset` registered (four in Content, Data, Terms Widget), one unused edge dropped. Deviation: copies were also in Content's own terms and routes, Publishing and the Wiki, beyond the plan's list; the ops CLI and Wiki Proxy have none (the Proxy's `characters\|lore\|fortunes` are builtin catalog sections). Unchanged as other vocabularies: the SDK reference tree's directory names, Wiki route sections, catalog search and agent-knowledge scopes, and the Workshop-entry-kind to Wiki-kind mappings in Wiki Authoring and the Terms Widget. |
| 4.12 | Done | Owners `@daoyuan/domain/registry/authority` (Registry object prefix `workshop-static/registry/v1/`, current pointer, discovery path, Index and opening-directory pathnames, from which its two pathname schemas now derive) and `@daoyuan/content/workshop-identity` (package and release pages, entry and opening-preset embeds, embed status paths); every consumer already depended on its owner, so no package.json edge changed and the `--graph-rev HEAD` replay is unchanged. 26 non-test source copies removed: Registry paths 14 (Blob's current pointer, both Registry clients, Workshop's access proxy and its exported `WORKSHOP_REGISTRY_DISCOVERY_PATH`, the CLI's exported `REGISTRY_DISCOVERY_PATH`, Domain's 2 regexes, opening-directory check, locator and V3 expansion, Registry's snapshot persistence ×2, object publisher and signer); Workshop pages 11 (Character Creator's bridge ×2, Registry's preview, Workshop's embed access gate, proxy shell matcher, error page ×2 and not-found page, Terms Widget's status check ×2, Registry's preview API path rewritten from the embed path); Character Creator's hand-built release URL 1. 8 test-tooling copies removed (Workshop's public-route fixture ×2, CPU profile, auth preview fixture, HTTP route verification, opening-directory browser fixture ×2, Registry's Index bench). `workshopExactReleasePagePath` and `workshopModalEntryEmbedPath` moved from Domain's `entry-index` with their test and no longer re-validate decoded IDs; Domain's entry index drops its Content edges and Registry its `domain.entry-index` edges. Kept and compared in the new `apps/workshop/tooling/storage/registry-object-paths.test.ts`: Next's discovery route directory and Cloudflare's public bucket cache rule; kept as an intentional duplicate: Database's frozen `workshop_registry_objects` check constraints. Contract tests assert the shipped literals in Domain, Content and Registry. |
| 4.9 | Done with deviation | `--graph-rev HEAD`, nothing relocated: raw 3,409 unchanged, test-weighted 157,137 → 157,252 (+115, +0.1%) from the new Tavern Runtime test file; Character Creator and Term Widget declare Monitoring, already in their closure through Tavern Runtime, so no invalidation set changes. `REPORTED_FAILURE_LIMITS` in `@daoyuan/monitoring/failure-limits` (causes 5, depth 8, text 16 KiB) replaces 17 definitions and literals: depth in `/sentry`, Workers Logs serialization and the Tavern Sentry client; text length there and in the Preview Worker exception; causes in the ExtraErrorData adapter, Preview Worker exception, CLI stderr, migration report, Character Creator, Term Widget, Workshop authoring check, Monitoring's fact chain and Tavern's two host-fact lookups. Every Sentry client passes LinkedErrors `limit` explicitly. Deviation: the plan's 4, 5 and 8 were not one restated value. 8 is serialization depth. Fact lookups counted five errors including the reported one (Monitoring, Tavern), four (Workshop authoring check), and the Term Widget line kept three causes; all now cover the error and five causes, with tests in Monitoring, Tavern Runtime, Term Widget and Workshop, and Workshop Observability's bound test follows. Workshop Observability's projection depth 4 and record length 16 KiB (v1, rejected rather than truncated) are renamed `MAX_PROJECTION_CAUSE_DEPTH` and `MAX_FAILURE_RECORD_LENGTH` and keep their values. Wiki unavailability (8), Agent lost reply (4), the PostgreSQL constraint search and Tavern's complete presentation chain are classifier or presentation rules and stay. No Monitoring README exists yet, so ownership is stated in capability-package-boundaries.md, project-structure.md and observability.md. |
| 4.7 | Done with deviation | Inventory of image and artifact byte schemas in non-test source of Workshop, Registry, Publication, Review, Assets, Editor and Previewer: 15 schema and constant copies and 17 `'image/webp'` type literals and row checks now derive from `@daoyuan/domain/assets` and `@daoyuan/domain/dymod` (new `dymodArtifactByteLengthSchema` replaces 4 artifact `byteLength` schemas; `PUBLICATION_ASSET_CONTENT_TYPE` deleted, 8 files take `WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE`; Registry public asset and thumbnail, Review preview transport and Editor asset descriptor take the owner's `mimeType`/`width`/`height`/`byteLength`, `refineNormalizedImageBlobId` and the public URL cap; Registry's consumer asset copy reuses its public schema; Workshop draft-asset route parameters, the owner's `contentVersion`, the Cloudflare LQIP prefix, Previewer's evidence digest). 4 re-validations removed: Review `asset-preview.ts` (input decoded upstream by the submission and storage-row owner schemas), Assets `openVerifiedImagePreview` (stored rows now decoded once with the owner schema in `projectPrivateAssetPreview` and Editor's release-lineage read), Workshop's review preview result schema and the asset preview handler's size and stream re-check (ETag header check kept). Drift: Registry, Review and Editor descriptors lacked the edge and byte caps and now take the owner's. Tests: 4 added (Registry, Review, Editor cap rejection; `projectPrivateAssetPreview` decode). No workspace dependency added; replay `--graph-rev HEAD`: raw 3,409 unchanged, test-weighted 157,137 → 157,246 (+109, +0.1%) from the new Assets test file; module boundaries pass for 5,272 sources; Knip clean. Domain-internal copies (frozen `.dymod`, ReleaseDocument, submission schemas) remain for a follow-up. |
| 4.11 | Done | Domain owns `APPLAUSE_MAX_BATCH_CHARACTERS` (50) beside `APPLAUSE_MAX_BATCH_DELTA` (100, which also bounds each increment). 10 restated caps removed (client 2, HTTP parser 2, Redis command schema 4, Lua 2). 3 redundant per-character client clauses and 3 post-decode HTTP re-checks deleted. 9 forwarding re-exports between Applause entries deleted (Protocol and Build of Domain, UI of Rank Badge, client store of its contract and quota, store contract and ranking cache of Domain and Application, two test-support files). The 3 duplicate Domain sub-entries are gone, so `@daoyuan/applause/domain` is each Domain name's only public path. Importers in Applause, Wiki and E2E use the owners. 4 cap tests added, and they pass against the old code too. No drift. |
| 4.6 | Done with deviation | Drift: `WORKSHOP_TAVERN_READ_LIMITS.snapshotBytes` (160 MiB) bounds the current snapshot on encode, transfer and decode; `WORKSHOP_TAVERN_PROTOCOL_LIMITS.snapshotBytes` (16 MiB) bounded no snapshot, only the shipped V1-V4 fixture writers (now private `SHIPPED_V1_TO_V4_SNAPSHOT_MAX_BYTES`) and Tavern Runtime's control-entry `extra` budget (now with its codecs in `durable-state.ts`); both keep 16 MiB, so nothing is accepted or rejected anew. 21 restated limits removed from non-test source: Tavern Runtime 17 (character-link cards ×3 from `WORKSHOP_TAVERN_MAINTENANCE_LIMITS.linkingCards`, the host's request re-decode kept; owned host request rows ×2 from `WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT`; managed Regex order IDs and Sentry focus IDs ×3 from `PROTOCOL_LIMITS.identifier`, the focus's 128 for 256-unit Regex IDs widened; 8 character ID and Worldbook name lengths into the Runtime-only `WORKSHOP_TAVERN_HOST_IDENTITY_LIMITS`, beside one `workshopTavernCharacterIdSchema` and one `workshopTavernWorldbookNameSchema` that replace the adapter's copies, the Binding's `boundedCharacterIdSchema` and the host's `persistedWorldbookNameSchema`), Editor 1 and Previewer 1 (4,096 local entries into Domain's `WORKSHOP_LOCAL_JSON_MAX_ENTRIES` beside the local JSON budget), Previewer 2 (Worker snapshot IDs from Domain's snapshot schema); Editor's `WORKSHOP_TAVERN_JSON_IMPORT_MAX_BYTES`/`_MAX_ENTRIES` aliases deleted and 9 numbers in import diagnostics derived (a stale "1 MiB" entry limit now reads 3 MiB). Tests: V4 fixture writer rejects above 16 MiB while v5 crosses it; Bindings record character IDs up to the host identity limit. No workspace dependency changed, so no replay. Deviation: owners beyond `domain/tavern` (Domain `mod-content` for the local entry cap; Tavern Runtime for limits only it uses). Left: Character Creator's own opening-target caps and localized "16 MiB" copy in Editor and Previewer catalogs. |
| 4.10 | Done | Inventory of non-test source: 20 sites restated the package local-name grammar or package ID composition (2 local-name regexes and 2 64-character caps in Editor and the CLI, 2 ID compositions in Editor's create-form preview, 6 identity checks in Rules' manifest semantics and release-closure rules, 8 `mod:${publisherId}.` publisher bindings in Domain's and Registry's Registry schemas). All 20 now derive from the owner, and none remains outside it. Owner additions in `content/workshop-identity`: `WORKSHOP_PACKAGE_LOCAL_NAME_PATTERN`, `WORKSHOP_NEW_PACKAGE_LOCAL_NAME_MAX_LENGTH`, `workshopDlcPackageId`/`workshopModPackageId`, `workshopPackageNameOf`/`workshopPublisherIdOf` (moved from Domain `mod-content`, 6 consumer files) and the predicates `isWorkshopPackageIdOfPublisher` and `isDerivedWorkshopPackageIdentity`. Domain's `newPackageLocalNameSchema` replaces Editor's `workshopPackageSlugSchema` and the CLI's inline schema; `packageLocalNameSchema` serves Editor's read projections. 8 rebuilt `dlc`/`mod` package ID unions (Review transport and lineage, Publication's `publicationPackageIdSchema`, Governance's `workshopModerationPackageIdSchema`, Registry's publication source, 3 in Domain's Registry Index) are deleted for Domain's `packageIdSchemaV1`, the same union, so the accepted sets are unchanged. Cap decision: 64 is a creation-input cap, because no stored or published local name is longer (database CHECK 1 to 64 from baseline until `20261105101157`; Editor cap since its first package) while the shipped versioned schemas never bounded it, so the ID patterns stay uncapped. The database's generated `package_id` stays a frozen duplicate, with an Editor PGlite test proving it equal to the owner's composition. New tests: 5 in Content, 2 in Domain (including a Manifest v1 that accepts a 65-character local name), Editor's create-command cap and the DB equality test. No workspace dependency changes (Rules adds only module-boundary area edges), so the replay is unchanged. |
| 4.4 | Done with deviation | Owner `@daoyuan/schema/base64` (browser-safe atob/btoa, both RFC 4648 alphabets in one entry): `encodeBase64Url`, `decodeCanonicalBase64Url`, `decodeCanonicalBase64` (bytes or null: one accepted encoding per byte string, padding exactly as the alphabet requires, no other alphabet, whitespace, impossible length or nonzero unused bits; `''` is no bytes) and the builders `canonicalBase64UrlBytesSchema` / `canonicalBase64BytesSchema(byteLength, message?)`, whose Base64URL regex equals the frozen `{42}[AEIMQUYcgkosw048]` and `{85}[AQgw]` patterns. Removed from non-test source: 13 decode-and-compare copies (Domain snapshot descriptor and manifest verifier, Registry cursor and readiness trust root, Rules transport, Publishing search continuation, Auth DPoP proof key, Monitoring and Wiki deploy readiness secret, Workshop review cursor; padded-Base64 secrets of Auth session, Auth consumer subject, Governance identity keys), 6 hand-rolled encoders or lenient decoders (Auth DPoP key and grant codecs, Registry build trust root, Review queue cursor, Sharing share ID, Wiki migration code with its Buffer fallback) and 6 restated fixed-length patterns (Dymod public key ×2, signature ×2, Registry signature, Workshop signing seed); 7 test files use Schema's encoder instead of their own. The readiness secret has one definition in the new browser-safe `@daoyuan/monitoring/production-readiness-secret`, used by Monitoring's routes and Wiki's deploy tooling (which cannot import the `server-only` entry). Governance's operator token now is canonical Base64URL of at least 32 bytes, as documented (before: `z.base64url()`, aliases accepted). No package.json edge; 15 module-boundary edges and the Schema entry-family target added. Decisions: canonical-only is correct everywhere and every encoder produced canonical text, so valid inputs are unchanged; Wiki migration codes, DPoP grant metadata and the operator token now reject aliases; Registry and Publishing cursors of length 4n+1 throw their own TypeError instead of atob's DOMException; derived pattern messages unchanged. Tests: 54 Schema cases (RFC 4648 vectors, alphabets, Buffer parity across chunk sizes, round trips, 37 rejections including the Registry and Publishing cursor cases and the padding edge cases, final-character exhaustiveness, schema/decoder agreement for both alphabets, frozen patterns); new Auth consumer-subject test; Auth session, Governance identity and operator token, Monitoring, Wiki deploy, Wiki migration and Auth grant tests pin alias rejection. Replay `--graph-rev HEAD`: raw 3,409 unchanged, test-weighted 157,137 → 157,183 (+46). Deviation: the plan named only Base64URL; the padded-Base64 secrets, the readiness secret and the operator token were the same rule restated and are folded in, and the Phase 4 row now says so. `registry-build-trust-root.mjs` is listed under the intentional duplicates. |
| 5.2 | Done | Registrations: 83 (82 codec owners and 1 same-build exception) moved from `schema-frozen-fixtures.test.ts` (235 → 118 lines, policy only) into the `frozen-fixtures.ts` of 23 workspaces, loaded through the `pnpm-workspace.yaml` listing that loads `module-boundaries.ts`; the test adds a once-per-file, owning-workspace and non-empty check. Window by `git log`: 22 of 465 commits edited the central file, all of them registrations, for 16 workspaces' codecs (Script Review 6, Registry 4, Wiki, Content and Workshop 3, Domain, Editor, Publication, Review, Workshop Governance, Scripts and Wiki Authoring 2, Publishing, Tavern Runtime, Applause and Workflow Dispatch 1); 11 touched Verification only through it. Turbo `--dry=json` over 346 check and build tasks, one scratch edit at a time: the central file changes 7 Verification tasks before and after; `packages/auth/frozen-fixtures.ts` changes 4 (Verification `typecheck`, `test:repo-sources`, `test:repo-tasks`, `validate:unused`) and no Auth or dependent task, 119 without the `!frozen-fixtures.ts` exclusions. |
| 4.13 | Done | Owners: facts `entity`, `resource`, `wikiKind` in `@daoyuan/domain/entry-content/kinds`, read through `WorkshopEntityEntryKind`, `workshopEntityEntryKindsAt`/`SchemaAt`, `isWorkshopEntityEntryKind`, `WORKSHOP_ENTRY_RESOURCE_KINDS` (no longer a literal), `workshopEntryWikiKind` and `WORKSHOP_WIKI_DOCUMENTED_ENTRY_KINDS`; order groups documented as the Tavern collections; `CARD_SOURCE_TYPES` in `domain/card-manifest`. Copies removed: entity pair 45 (Rules 12, Editor 11 incl. the `EditorEntityKind` alias, Tavern Runtime 10, ops CLI 4, Domain 3, Previewer 2, Workshop 1, Wiki Authoring 1, Registry's Wiki set) plus 4 in the owner's facts, resource pair 5 (Editor 2, ops CLI 1, Workshop backfill SQL 2), Tavern collections 3 (Previewer sources, now built from the order groups), card source types 16 (Card Data 11, Previewer 5) and 2 base-card kind unions, Wiki mapping 2 (Wiki Authoring's table and helpers, Terms Widget's ternary). Frozen command V1 schemas pin entry-content 1, current-only codecs use the current version; membership, bytes and order unchanged. Intentional duplicate: the App manifest provision literals (no Domain edge allowed), checked by a Workshop type-equality test; Card Data's frozen registry schema V2 compared with CardManifest kinds and source types. Left as other vocabularies: Tavern host read endpoints, Tavern Runtime host workload scopes, Rules' projection-supported kinds, kind-behavior tables, message catalogs and count shapes. Tests: 7 added. No package.json change, so no replay. |
| 4.14 | Done | New owner `@daoyuan/domain/normalized-image` (media type, edge/byte caps, placeholder schema, field schemas, Blob ID rule) below `dymod` and `assets`; `assets` stops defining them and 38 consumers import the owner; `WORKSHOP_DYMOD_LIMITS` drops `imageMaxEdge`/`imageBytes`/`imageBlurDataURLChars`. Copies removed in Domain: `dymod/contracts` media type ×2, edge/byte fields ×2, placeholder regex, Blob ID check, SHA-256/Blob ID/asset ID/asset path schemas; Registry ReleaseDocument fields and Blob ID check, thumbnail locator fields, Index projection media type; Mod Content Manifest v1 media type; validation snapshot Blob ID check; Workshop Modal edge schema; compiler Blob ID check; `assets` field triples ×3. Outside: Validation's stored-row media/null/version checks become one owner decode; Rules' 3 Blob ID checks call the owner rule; Publication's `requireIdentity` removed (fallback over decoded identities; the type now pairs public URLs). Kept accepted sets: Manifest blobs unrefined, Mod Content Manifest v1 uncapped, Tavern/Registry artifact identities uncapped (embedded in versioned ReleaseDocument, Index, Tavern snapshot, artifact-download). Test added: `normalized-image/index.test.ts`. No workspace edge; replay `--graph-rev HEAD`: raw 3,409 unchanged, test-weighted 157,520 → 157,605 (+85). |
| 5.4 | Done with deviation | Root `turbo.json` 481 → 438 lines: Scripts' `build:script` (dependsOn, inputs, env, outputs) moves to `apps/scripts/turbo.json` and Wiki's `test:redis:provider` (`cache: false`) to `apps/wiki/turbo.json`, the only root tasks a single workspace runs. Turbo `--dry=json` over all 35 task names, before and after: 890 → 776 nodes. The 114 removed nodes are scriptless `build:script`/`test:redis:provider` nodes in the other 57 workspaces, with no dependents. The 776 remaining nodes have identical resolved definitions, outputs, env, dependencies and input files apart from `turbo.json`, and all 31 hash changes come from a changed `turbo.json` input. Window: 14 commits edited the root file. 3 removed single-workspace tasks (now workspace-local), 5 edited App-specific names in the shared `build`/`dev:*` `passThroughEnv` lists, and 6 were shared. Deviation: those lists stay in the root, because every App that runs the task receives the whole list and narrowing it would change each process's environment. |
| 5.3 | Done with deviation | Knip settings of 17 workspaces moved from `tooling/verification/code-health/knip.config.ts` into a `knip.workspace.ts` at each root (Knip reads only the root configuration), found through the `pnpm-workspace.yaml` listing; the central config keeps global ignores, the root workspace and the registration files it makes entries of every workspace that has them, and Verification's two Oxlint plugin entries come from the root `.oxlintrc.json` through Knip's Oxlint plugin. Resolved per-workspace configuration is unchanged for the other 57 keys; `pnpm validate:unused` is empty before and after, and scratch probes still fail it (unused export and file in Editor, E2E's declaration removed: 8 files and 4 dependencies, Oxlint setting removed). Window by `git log` on `origin/dev-cf`: 14 of 476 commits edited the central file, for 21 workspaces (Workshop 6, Ops CLI 4, Notification Worker, Scripts, Wiki and Response Store 3, Check IP, Data and Previewer 2, 12 others 1); 12 changed only workspace settings. Turbo `--dry=json` over 346 check and build tasks, one scratch edit at a time: a per-workspace edit to the central file changed 9 Verification tasks; `packages/editor/knip.workspace.ts` now changes 5 (Editor `lint`, Verification `typecheck`, `test:repo-sources`, `test:repo-tasks`, `validate:unused`), `e2e/knip.workspace.ts` 4, `apps/workshop/knip.workspace.ts` 6 (with Workshop `test:workflow:cloudflare`, which hashes every root file), and no dependent task. |
| 4.16 | Done | 50 forwarding re-exports removed from Previewer (25), Validation (10), Editor (9), Review (3) and Assets (2) entries; 13 entries deleted (Previewer `domain/resolver`, `workshop/client/session-runtime`; Validation `domain/contracts`, `server`, `resolution/server`; Editor six `authoring/domain` sub-entries and `drafts`; Review `domain/contracts`); about 130 import declarations in 118 files repointed to owners. Domain Assets' 4 aliases of Dymod values deleted (34 files use the owners) and the begun-upload media-type tuple derives from `WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES`. No workspace edge added. |
| 4.15 | Done | Registry and Publication forward nothing: 54 entry-level forwarding statements (Registry 37, Publication 17) and 4 reached through internal files removed, `@daoyuan/registry/server` deleted, `publicationCanonicalHash` alias replaced by Schema's `canonicalJsonSha256`, 133 importer files repointed (Registry 47, Workshop 34, Publication 32, Editor 10, Review 9, Validation 1); no workspace dependency changed, so the change-surface graph is unchanged |
| 5.1 | Done with deviation | 121 lineage rows and 14 policy paragraphs move from `schema-evolution.md` §3 into the "Wire lineages" section of 25 workspace READMEs (Wiki, Workshop, Scripts, 22 packages), split by codec owner; the 38 §6 package rows of `project-structure.md` move into their package READMEs; §3 and §6 keep the rules and one link per workspace. Workspaces with a root README 2 → 43. Window by `git log` on `origin/dev-cf`: 42 of 476 commits edited §3 rows (Domain 15, Script Review 9, Registry 6, Publication 5) and 21 the §6 table (Script Review 10); of the 51 that touched either, 37 edited one workspace's rows. Turbo `--dry=json` over 660 tasks: README edits in nine workspaces change no hash except Wiki's uncached `test:redis:provider`; a `frozen-fixtures.ts` control edit changes 4. Deviation: five rows spanning two workspaces' codecs stay whole with one owner; Apps own READMEs too; §4.2's Workshop capability bullets stay central. |
| 4.17 | Done with deviation | Forwarding in the step's 14 packages: 57 of 59 entry-level re-export statements and 14 re-exports through internal files removed (2 kept on purpose: Tavern Runtime's `./sentry` bundle and Domain `entry-content/facts` kind types behind the exclusive `entry-content/kinds` family); 437 names now have one public path, including 16 aliased names consumers now import by the owner's name, and Domain's `workshopNormalizedTextSchema` alias removed. 9 entries deleted (`content/versioning/{registry,policy,normalization}`, `domain/assets/contracts`, `workshop-governance/identity/domain/{authorization,contracts}`, `workshop-governance/access/server/{policy,provider}`, `blob/workshop/server`), 2 files deleted (Blob's server index, Card Data's `version-policy.ts`), about 680 importer files repointed; boundary edges +61 owner edges, −15 edges only the forwards used; Registry drops its `@daoyuan/workshop-governance` devDependency. Aliases: 13 exported value aliases and 1 type alias removed (users take the owner's name). Package ID: 1 definition in `domain/mod-content/primitives` instead of 3 (`workshopDymodPackageIdSchemaV1` and `externalResolverNodeIdSchema` deleted; 177 references in 57 files use it), plus 3 pattern-built copies in Governance and Wiki Authoring; entry ID: 1 definition (`entryIdSchema` in `mod-content/primitives`) instead of 2 (`workshopDymodEntryIdSchemaV1` deleted); accepted sets unchanged. Rules: 5 post-decode re-checks deleted (edge ×2, bytes, count, ReleaseDocument asset Blob ID), total bytes and Manifest blob Blob ID kept; 1 verifier test (3 cases) added; package and entry ID tests moved to `mod-content/contracts.test.ts`. Replay `--graph-rev HEAD`: raw 3,409, test-weighted 157,736, unchanged. |
