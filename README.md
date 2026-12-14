# Abyss of the Dao

Abyss of the Dao combines a character and lore Wiki, a Workshop for publishing and
installing content modules, and scripts that connect those resources to Tavern
hosts. The interface supports English and Chinese; authored game content keeps
its original language.

[Wiki](https://daoyuan.mayuworld.com) ·
[Workshop](https://daoyuan.mayuworld.com/workshop) ·
[Check IP](https://check-ip.mayuworld.com)

Use the [Workshop CLI authoring guide](./docs/operations/workshop-cli-authoring.md)
to create packages, import native entries (including Character Scripts),
validate drafts and submit them for review as an operator.

The repository uses pnpm workspaces, one lockfile and Turborepo. Wiki, Workshop,
Check IP and the Notification Worker build, run and are verified on Cloudflare
Workers. Scripts is the one remaining Vercel project.

## Repository structure

| Workspace | Ownership |
| --- | --- |
| `apps/wiki` | Complete Wiki browsing, preference and navigation features, page-local views and queries, client data and Modal assets, page/API delivery and configured runtime/Auth bindings |
| `apps/workshop` | Workshop page/API/runtime delivery at `/workshop/**` and configured runtime/provider bindings |
| `apps/scripts` | Configured Widget entrypoints, artifact assembly and explicit CDN release tooling |
| `apps/check-ip` | Configured badge route and Worker deployment of the independent IP/country badge service; no Multi-Zone rewrite |
| `packages/content` | Game versions, characters, lore, fortunes, terms, permanent applause identity and content-specific models and constraints |
| `packages/domain` | Mod/DLC, CardManifest, Registry, Tavern and opening-preset models, protocols and foundational operations |
| `packages/schema` | Unicode text boundaries, RFC 8785 canonical JSON, versioned Envelope primitives and the public Discord avatar URL contract shared by Auth and Registry snapshots |
| `packages/rules` | Shared judgments, checked Tavern projection, transport verification, card-manifest integrity and opening policies |
| `packages/rule-engine` | Code-owned ordered rulesets, scoped bindings, sync/async execution and severity counts |
| `packages/data` | Game inputs, base-card source exports, content generators, committed generated data and server loaders |
| `packages/card-data` | CardManifest data, character pools and opening data derived from the base-card exports |
| `packages/tavern-runtime`, `packages/terms-widget`, `packages/character-creator` | Tavern host runtime, Term Widget and Vue character creator; Scripts binds and delivers them |
| `packages/applause`, `packages/sharing`, `packages/publishing` | Applause (including its HTTP handlers and the Wiki embed client), share links, landing and OG images, and Markdown/agent publishing and knowledge search; Wiki composes them |
| `packages/webmcp` | Progressive browser WebMCP tool registration and cleanup with owning Zod input decoding |
| `packages/redis` | Redis REST configuration, Upstash clients, the shared site request quota, command contracts, Lua rendering and deadlines |
| `packages/auth` | Browser-safe auth contracts and coordinator, the external-auth host bridge, the shared consumer-subject key, server session/principal/DPoP verifier primitives, and the Wiki issuer and consumer with Discord OAuth, grants, Redis repositories and the Auth client |
| `packages/cache` | Disposable JSON cache contracts and Cloudflare Cache API storage; capabilities own keys, schemas, freshness and failure policy |
| `packages/previewer` | Workshop local configuration preview: models, Worker runtime, graph UI, the Rust/WASM resolver, and the preview session, panel and Tavern client; Workshop composes auth, Registry bytes and the configured Worker |
| `packages/publication` | Workshop release publication lifecycle: models, publication repositories, fenced artifact and asset execution, manual retry, recovery, cleanup and Workflow steps; Workshop binds the signing keys, Blob and image verification |
| `packages/editor` | Workshop content authoring: the draft change model and contracts, authoring read models, queries, commands and Draft repositories, the dashboard, create and editor workbench, local entry checks and reusable editor components; Workshop binds the validation catalog |
| `packages/modal` | Shared content-detail frame, media, portrait controls, mobile cover and the iframe frame host, status view and lifecycle bridge over Embed's protocol; concrete routes, data and authorization remain with their owners |
| `packages/embed` | React-free iframe message and theme protocol and business-free host-embedding mechanisms; depends on Schema alone |
| `packages/term-popover` | Term popover element, its host mounting and the term-linking Markdown section shared by the Wiki and the Term Widget; Content keeps the term models and matching |
| `packages/search` | Query/matching/ranking, index build and restoration, search document formats, resource validation, provider cache and fallback; Data supplies game-content projections and admission |
| `packages/ui`, `packages/config` | Shared design tokens, UI primitives and engineering configuration; see the [design system](./docs/architecture/design-system.md) |
| `packages/i18n` | Shared English/Chinese locale and message primitives |
| `packages/ip-badge` | IP badge request interpretation, address normalization, SVG construction and failure diagnostics; Check IP binds its route |
| `packages/workshop-observability` | Workshop failure contract, sanitization, consented browser failure channel and server failure logging; Workshop binds the Sentry SDK, and Workshop Client holds the route error screen's reporting hook |
| `packages/wiki-observability` | Wiki server failure logging and request-error records, consented browser failure channel, route failure reporting and Sentry event sanitizer; Wiki binds the Sentry SDK |
| `packages/monitoring` | Neutral server health/readiness responses and Bearer semantics, browser-safe Sentry destination policy, the shared failure reference (ID, header, Ray ID and `daoyuan.*` tags) and request-lifetime facts, and shared operation tracing and failure-phase diagnostics; Apps supply the environment reader |
| `packages/http` | Delivery-neutral request mechanisms: bounded bodies, strict JSON bodies, origin parsing and browser-write attestation over the origins a delivery trusts |
| `packages/effect-kit` | The boundaries between Effect and other code: Promise and callback runners that keep failure identity, span names and abort semantics, `Cause` flattening for reporters, scoped DOM listeners, the React hook for timed work, the `TimerPort` seam for Effect-free entries and virtual-clock test runners; see [writing code with Effect](./docs/development/effect.md) |
| `packages/crypto` | Reusable SHA-256, Ed25519 verification and signing, and native P-256 operations with their native or fallback selection; see [compatibility](./docs/architecture/compatibility.md#cryptography-ownership) |
| `apps/notification-worker` | Notification Worker at `/api/notifications*`: registers the Durable Objects and administration entrypoint; no SSR |
| `packages/notifications` | Notification contracts, Worker backend, notification center UI and notification management (HTTP adapter, page, form and client); Wiki and Workshop mount the center |
| `packages/database` | Workshop PostgreSQL schema, migration history, executor/transaction mechanisms, cleanup outbox, lineage tooling and the PGlite test harness; Workshop binds the connection and operator commands |
| `packages/workshop-client` | Workshop scoped data plane, browser JSON contract, auth/embed coordination, route failure reporting, the access gate's state views and shell views receiving App navigation, search and notification slots |
| `packages/workshop-governance` | Workshop identity/RBAC, access policy and moderation, which other capabilities authorize against; it renders nothing |
| `packages/workshop-administration` | Workshop administration console: management frame and views, contracts, routes and administration server operations over Governance's policy; Workshop composes Registry, Assets and Publication operations |
| `packages/validation` | Workshop validation snapshots, rules, report settlement and trusted catalog acquisition; Workshop binds the Workflow |
| `packages/cloudflare-waf` | Shared Cloudflare WAF fingerprinting, rule planning, client and phase synchronization |
| `packages/agent-runtime` | Agent pieces shared by Script Review and Wiki summaries: the conversation runner with answer correction and turn restart, model retry, the settings policy, the Agent SDK definition and publication, and the workspace and sandbox contracts; Workshop binds Cloudflare |
| `packages/wiki-authoring` | Wiki publication for the Workshop: reads current selections, projects Datasets and the catalog into Workers KV and retains keys; see the [Wiki Datasets design](./docs/architecture/wiki-datasets-and-workshop-publishing.md) |
| `packages/registry` | Workshop Registry contracts and presentation, verified consumer client, materialized reads, private downloads, rankings, snapshot publication and browsing/release views; Workshop binds the configured origin and keys, Queue, CDN purge and HTTP adapters |
| `packages/release-presentation` | Workshop release-content presentation shared by Registry's release pages and Review's submission views: safe Markdown and README rendering, image gallery and lightbox, package type badge and theme tags, script entry details, opening-preset values, inventory and source pagers, package-tag and opening-field labels, their messages and the release-content and Workshop modal stylesheets; Editor uses its opening-preset fields, values and package tags, and Script Review its safe Markdown |
| `packages/review` | Workshop review contracts, diff and baseline reads, queue and submission reads, the atomic decision and publication admission, and review views; Workshop binds the validation catalog and Publication starter |
| `packages/script-review` | Advisory script analysis: attempt, failure and report contracts, attempt admission and private report storage, the analysis Workflow core and its JS-X-Ray, webcrack, classification and Agent review stages, and the report and review-page analysis views |
| `packages/assets`, `packages/blob` | Workshop upload/attachment/normalization/maintenance operations, and the object-storage layout, ports and R2 configuration; Workshop binds the R2 buckets |
| `tooling/*` | Non-deployed verification, local development and operator tools |

Important data paths:

- Exact cards: `packages/data/data/cards/<coreVersion>/source.json`; see
  [card provenance](./packages/data/data/cards/README.md).
- Wiki series: `packages/data/data/catalog/versions/<version>/{term-summaries.json,images.json,cover.png}`.
- Shared catalog inputs: `packages/data/data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}`.
- Permanent applause identity: `packages/content/src/character/registry/character-registry.json`.
- Runtime generated catalog: `packages/data/generated/catalog/<version>`.
- Public registry: `packages/data/generated/public/applause-character-registry.json`.
- Ignored Scripts assets: `apps/scripts/public/scripts/<channel>/latest`.

Apps consume data through `@daoyuan/data/server` or other explicit exports,
without importing generated files directly or another app's source.

Apps may completely own their dedicated pages and features. Components, state,
queries, styles and tests stay cohesive: page-local implementation lives near the
route, features shared across routes live in `src/features`, and cross-feature
code is organized by responsibility. Packages own shared capabilities or boundaries
with concrete dependency, runtime, verification or maintenance benefits; consumer
count alone does not decide ownership. Do not mechanically package pages or add
uniform layers and forwarding entries. Packages never depend on App source. The
[capability-package specification](./docs/architecture/capability-package-boundaries.md)
defines the responsibilities and dependencies; the inventory above describes the
current implementation. Wiki's content dependencies stay outside
Domain, Rules and Card Data, so changes to those capabilities do not invalidate
Wiki's tasks.

## Local development

Use the pnpm version in root `package.json`; `devEngines.runtime` pins the Node.js
runtime. Bootstrap the declared dependencies, resolver toolchain, browsers and
public Tavern test fixtures from the repository root:

```bash
pnpm bootstrap
```

Rerun bootstrap after branch, dependency or toolchain changes. For cloud
bootstrap, platform setup, caches and CI, follow the
[cloud development runbook](./docs/operations/cloud-development.md).

`pnpm exec node --version` reports the Node.js version used by workspace scripts.
CI uses `--no-runtime` after provisioning that version separately. If a local
install skipped the runtime and `pnpm exec node --version` reports a different
version, run `pnpm runtime set node <version>` with the pin in
`devEngines.runtime.version` to restore the workspace runtime.

Root verification and Cloudflare build commands check the runtime automatically.

For local Tavern hosts, extensions and upstream data checkouts, see
[third-party repositories and worktree initialization](./docs/development/third-party.md).

Configure the owning app's local environment from its checked-in examples before
starting services. Wiki and Scripts use their `.env.example` templates. Workshop
Cloudflare development uses `.env.cloudflare.preview` plus
[`.env.cloudflare.development`](./apps/workshop/.env.cloudflare.development.example)
for local origins; [its Cloudflare template](./apps/workshop/.env.cloudflare.example)
describes the Preview inputs. The Notification Worker's local development reads
Wiki's `.env.local`; its deployments read
[`.env.cloudflare.<target>`](./apps/notification-worker/.env.cloudflare.example).
Example files contain placeholders that must be filled with development/Preview
values. Where one of these files is missing, development reads the template's
empty names from same-named environment variables; cloud setup writes the files
from them (see [cloud development](./docs/operations/cloud-development.md#full-five-zone-development)).
The launcher gives every zone one local Worker registry, `.wrangler/dev-registry`
in the checkout (or `CLOUDFLARE_DEV_REGISTRY_PATH` when set): `wrangler dev` and
the Cloudflare Vite plugin otherwise register in different directories, and
Workshop's service binding would not find the Notification Worker.

```bash
pnpm start                                  # Background: all zones plus readiness; ports 3000–3004
pnpm start -- --zone=wiki                   # Background: Wiki only (repeat --zone for several)
pnpm dev                                    # Foreground: all Cloudflare zones
pnpm -s daoyuan dev start --zone workshop   # Foreground: Workshop Cloudflare runtime
pnpm start -- --clean                       # Free the ports and clear .next/dev first
pnpm services status                        # Launcher and zone readiness
pnpm services logs                          # Tail the managed development log
pnpm services stop                          # Stop only this checkout's managed launcher
# Optional: DAOYUAN_DEV_PORT_OFFSET=1000 shifts all dev ports/origins (all Cloudflare zones)
```

Reuse matching listeners before startup; `X-Daoyuan-Zone` identifies zone/port
ownership. `dev start` streams the
servers' output instead of writing a JSON envelope. A single zone still gets the
local origins of all five, so its rewrites to zones that are not running fail.

Turbo passes the standard proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`,
`ALL_PROXY`, `NO_PROXY`, `SSL_CERT_FILE`) through `globalPassThroughEnv`; never
commit proxy values or credentials. It also passes `PLAYWRIGHT_BROWSERS_PATH`, so
browser tasks find browsers that an environment installed outside Playwright's
default cache.

Workshop and Scripts fail closed unless their flags are exactly `true`. Wiki
also needs valid upstream origins to register local/historical rewrites. App
`.env.example` templates belong in the respective app's untracked `.env.local`.
The root template registers root build/tooling inputs; deployments do not inherit
it implicitly. Wiki, Workshop, Check IP and the Notification Worker run on
Workers; Scripts remains Vercel-only.
Secrets belong to the owning provider or ignored local files.

| Purpose | Preview | Production |
| --- | --- | --- |
| Wiki public/auth/canonical | `DAOYUAN_PREVIEW_ORIGIN` | `https://daoyuan.mayuworld.com` |
| Workshop `PUBLIC_SITE_ORIGIN` | `DAOYUAN_PREVIEW_ORIGIN` | `https://daoyuan.mayuworld.com` |
| Scripts public/canonical | `DAOYUAN_PREVIEW_ORIGIN` | `https://daoyuan.mayuworld.com` |
| Scripts asset upstream (Vercel) | `DAOYUAN_PREVIEW_SCRIPTS_ORIGIN` | `https://scripts.daoyuan.mayuworld.com` |
| Scripts CDN | `https://cdn.daoyuan.mayuworld.com/scripts/preview/` | `https://cdn.daoyuan.mayuworld.com/scripts/prod/` |

For Preview operations, copy [.env.preview-origins.example](./.env.preview-origins.example)
to the ignored `.env.preview-origins` at the repository root. Set the Wiki
origin shared with Workshop and the separate Scripts asset origin. Environment
variables take precedence. Export `DAOYUAN_PREVIEW_ORIGIN` for the shell
example below. Local development on loopback needs neither value.

Cloudflare Production ingress routes `/workshop*` directly to Workshop. Wiki has
no Production `WORKSHOP_ZONE_ORIGIN`; that variable is for loopback
composition. Wiki composes Scripts the same way: only a
loopback `SCRIPTS_ZONE_ORIGIN` in local development, so deployed Wikis serve no
Scripts paths and published scripts load from the Scripts CDN. Each deployed
Workshop/Scripts unit enables its own flag.

## Builds and validation

Build the opening creator for a target; the CLI binds that target's Workshop
origin (e2e fixtures use `pnpm build:character-creator --workshop-origin <origin>`
for an arbitrary loopback origin):

```bash
pnpm -s daoyuan creator build --target preview --out-dir artifacts/character-creator/preview
```

Ignored `artifacts/character-creator/` contains importable Regex JSON, compiled
JS/CSS, `debug.html`, demo Vue runtime and `authoring-notes.md`. Repeated builds
overwrite matching files. Production requires the Production origin. Use
`--out-dir` or `--skip-debug` as needed; the default directory is outside public
assets and requires no Scripts zone. The command only builds locally. See the
[creator release runbook](./docs/operations/character-creator-release.md).

`pnpm build` and `pnpm build:cloudflare` build the Cloudflare target. They do
not connect Redis, write R2 or release CDN assets.

Before actual Wiki deployment, run `pnpm -s daoyuan verify env`. It follows
Production-build loading order, without `.env.development.local`; local dev can
use that file. Provider/process variables, `.env.local` and
`.env.production.local` supply deployment validation. It reports names/categories,
never values:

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

The Scripts build on Vercel reads `VERCEL_ENV`. Each app additionally configures public/
canonical origins, flags and upstreams from its own template. The explicitly
opt-in `pnpm test:redis:provider` runs the Auth, Redis, Registry, Applause and Sharing
provider suites using authorized disposable namespaces.
Core checks include:

```bash
pnpm check
pnpm typecheck
pnpm lint
pnpm test
pnpm build:cloudflare
pnpm validate:module-boundaries
pnpm validate:unused
pnpm -s daoyuan version validate
pnpm peers check
```

The existing `typecheck` commands use the native tsrs checker. The JavaScript
`typescript` package remains available to ESLint, Vue, Next.js and repository
tooling. See
[native typechecking](./docs/development/native-typechecking.md) for the
compatibility choices.

The existing `lint` commands use Oxlint for syntax rules and its tsgolint backend
for type-aware rules, followed by the residual custom cause and Vue ESLint checks.
tsrs owns type correctness and unused TypeScript bindings. File targets and the
zero-warning threshold remain in place; see
[native linting](./docs/development/native-linting.md) for the rule split.

Verification's suites run as eleven cached Turbo tasks, one Vitest project each,
grouped in `tooling/verification/vitest.config.ts` by what they read:
`test:unit` (its own modules and the E2E and development helpers it loads by
path), `test:repo-config` (workspace manifests, boundary registries and
TypeScript and ESLint configuration), `test:repo-tasks` (package scripts, hooks
and Turbo's resolved task graph), `test:repo-runtime` (the Node.js runtime
guards, the Workers Builds starters and the agent command hook),
`test:repo-probes` (the workerd and heap-capped suites in each probe owner's
tests), `test:repo-wiki-suites` (the Wiki browser suites Playwright selects),
`test:repo-sources` (non-test sources: the import graph, lint resolution, codec
scans against each workspace's `frozen-fixtures.ts` and tooling scans),
`test:repo-fixtures` (the E2E cookie auth server and the Auth sources it
bundles), `test:repo-docs` (every Markdown link and heading anchor and the
`pnpm` scripts that current instructions name), `test:repo-references` (the
documents and headings that sources name) and `test:repo-imports` (the import
closures of the browser suites, the Auth fixture bundles and the unit test
groups, which read every source those suites load). Each task's inputs name exactly
those files, so an edit to a package's source or tests reruns only the tasks
that read it. Turbo's task graph and Markdown link targets depend on which
paths exist, not on what the files say, so `test:repo-tasks` and
`test:repo-docs` hash a digest of the repository's path list instead of every
file. `pnpm check:test` exports it as `DAOYUAN_PATH_INVENTORY`: adding,
deleting or renaming a file reruns them, editing one does not. Under Turbo
without the current digest they fail rather than cache a pass under the wrong
key. `pnpm check`, `pnpm test` and `pnpm check:affected` run all eleven.

`pnpm verify` runs the complete local acceptance gate, also available as
`pnpm verify:local`. `pnpm test:smoke:native-lint` checks the installed lint and
compiler tools. It runs serially at the end of that gate, after
the other checks and tests have finished. `pnpm check` and the CI unit suites
exclude this smoke test so its temporary source fixtures cannot interfere with
parallel tests.
The smoke command uses Turbo to reuse a successful result while its lint rules,
compiler configuration, application sources and pinned dependencies are unchanged.
It remains the final serial stage; `TURBO_FORCE=true` reruns it too.

Capability browser suites run through `pnpm test:e2e:capabilities`; their tests,
fixtures and Playwright configurations live in the owning packages.
`pnpm test:e2e:workshop-navigation` runs navigation, motion and preview coverage
through their Editor, Previewer, Release Presentation and Workshop owners, and
`pnpm test:e2e:workshop-composition` runs Workshop component compositions.
`pnpm test:e2e:wiki-built-cache` runs the Wiki prefetch suite's response-cache
cases against the built Preview Worker with a local published Catalog fixture.
It is one Turbo run: Wiki's `test:built-cache` depends on
`build:cloudflare:compile`, the compilation Workers Builds runs, keyed by
`CLOUDFLARE_ENV`, so an unchanged Worker and suite replay from cache. It first
clears `apps/wiki/dist`, because a cache hit restores files without removing
others and `pnpm build` writes the default-target Worker there.
The full gate runs this without an opt-in flag.
`pnpm test:e2e:wiki-apps` runs the Wiki suite in `e2e/`, Playwright's
`chromium-mobile` project and then its `@performance-budget` tests in
`chromium-mobile-performance` on one worker, as five cached E2E tasks, one
after another. [`wiki-suites.ts`](./e2e/fixtures/wiki-suites.ts) assigns every
spec to one task. `test:wiki-fixtures` starts no zone. `test:wiki-pages`,
`test:wiki-routing` and `test:wiki-layout` each start the Wiki.
`test:wiki-cross-zone` starts the Wiki, Scripts and Workshop.
Each hashes its own specs, the sources and stylesheets it loads,
and, when it starts zones, the launcher, so an unchanged branch replays it from
cache and a change replays only the suites it reaches. Arguments after the
command reach Playwright in each suite where they select a test, so
`pnpm test:e2e:wiki-apps mobile-controls.spec.ts` runs only the fixture suite;
arguments that select no test fail. Run one whole suite with
`pnpm exec turbo run test:wiki-pages --filter=@daoyuan/e2e`.
Each task always starts its own servers; to test another server, run
`pnpm test:e2e:apps --project=chromium-mobile` with `PLAYWRIGHT_BASE_URL`.
The local suite includes development environment files in its cache key.
These projects check behavior, geometry, visible pixels and valid sampling.
Elapsed milliseconds do not decide correctness. To measure speed, use
`pnpm benchmark` through the verification slot on an idle machine. It measures
both Wiki and Registry independently of Turbo and the local release gate.
See [browser benchmarks](./docs/operations/ci.md#browser-benchmarks) for comparisons and reports.
CI starts an isolated Workshop Worker for this suite without provider credentials. Its Wiki
generates and serves the fixture's modal manifest from the ignored `apps/wiki/.tmp/` directory.
Root `pnpm test:e2e` runs the capability and Workshop composition suites, then
App acceptance and cross-zone flows;
`pnpm test:e2e:apps` runs just the latter with normal Playwright filters.
Passing file selectors or CLI options to `pnpm test:e2e` keeps that focused App run.
`pnpm test:e2e:character-creator` builds the creator into a temporary
directory and runs its HTTP and visual suites as Scripts' cached
`test:character-creator-artifact` task. The full gate runs it.
Character Creator's native opening suite and Tavern Runtime's install
suites keep their explicit Tavern fixture setup.

Write tests by [these rules](./docs/development/writing-tests.md): find
elements by role and catalog text, assert outcomes rather than wiring, one
behaviour per test, and keep every browser suite in a gate.

Vitest configurations choose isolated pools and Node/jsdom environments per
workspace.

`pnpm validate:unused` runs Knip across the workspace graph and fails on unused
files, exports, types, dependencies and catalog entries; `pnpm check` runs it
with the other static checks.
A workspace declares the entries only fixture servers, esbuild builds, Vitest
aliases or manual runbooks reach, and its own dependency ignores and plugin
settings, in a `knip.workspace.ts` at its root; extend it rather than ignoring
a finding. `tooling/verification/code-health/knip.config.ts` keeps the
repository-wide policy: global ignores, the root workspace, and the
registration files (`module-boundaries.ts`, `frozen-fixtures.ts`,
`daoyuan.config.ts`, `knip.workspace.ts`) it makes entries of every workspace
that has them. Tag an intentional second name for an
export `@alias`, and an export only a declaration file names `@public`.
`pnpm validate:unused --fix` removes unused exports and dependency declarations
for review; then delete the declarations the compiler or JavaScript lint reports as unused.
`pnpm audit:duplicates` reports copy-pasted code with jscpd; it is advisory and
skips generated output, tests and immutable published manifests.

### Checks by change

Run the narrowest row that matches, then let the hooks run: `commit-msg` checks
the subject format and pre-commit checks staged files. Run `pnpm check:quick`
for affected typechecks and changed-file Oxlint. Push starts no local gate.
See [continuous integration](./docs/operations/ci.md) for automatic checks.
Run repository-wide
commands through the worktree slot when one is configured (below).

Before a focused package command, run `pnpm verify:runtime` once.

| Change | Run before committing |
| --- | --- |
| Code inside one workspace | `pnpm --filter <package> typecheck`, `pnpm --filter <package> lint` and focused tests: `pnpm --filter <package> exec vitest run --config vitest.config.ts <test file>` |
| Route wiring, barrels, runtime composition or public entries | Add `pnpm validate:module-boundaries` ([why](./CONTRIBUTING.md#workshop-import-boundaries)) |
| Added or removed exports, files or dependencies | Add `pnpm validate:unused` |
| Workspace, build, runtime or deployment boundaries | `pnpm check` and `pnpm build:cloudflare` |
| Database schema or migrations | `pnpm --filter @daoyuan/database test:unit` (its ledger test fails when a merged migration's bytes change, and prints the line a new migration appends to `tooling/workshop/migration-ledger.json`), `pnpm --filter @daoyuan/database db:check` and `pnpm --filter @daoyuan/database db:verify-current-lineage`; read [schema evolution](./docs/architecture/schema-evolution.md) first |
| Persisted or cross-process JSON/API contracts | The focused tests of every reader and writer; read [schema evolution](./docs/architecture/schema-evolution.md) first and update the lineage row under "Wire lineages" in the owning workspace's `README.md` ([index](./docs/architecture/schema-evolution.md#3-registered-wire-lineages)) |
| UI in a package with capability browser suites | Add `pnpm test:e2e:capabilities` |
| Character Creator source or its Scripts build | Add `pnpm test:e2e:character-creator` |
| Workshop review, administration or shell UI | Add `pnpm test:e2e:workshop-composition` |
| Wiki pages, modals or cross-zone routing | Add `pnpm test:e2e:wiki-apps` (starts the Wiki, Scripts and Workshop zones; free ports 3000–3004 first) |
| Tavern host transport | Add `pnpm test:e2e:tavern-transport` |
| Game version data | The [game version maintenance guide](./docs/operations/maintenance.md) |
| Markdown only (`docs/`, any `README.md` or `AGENTS.md`, skills) | `pnpm --filter @daoyuan/verification test:repo-docs`, plus `test:repo-references` when a heading under `docs/` changes. Every other task's inputs exclude `**/README.md`, `**/AGENTS.md` and `**/.claude/**`. The one exception, `apps/wiki/README.md` among the default inputs of the uncached Wiki `test:redis:provider` task, is outside `pnpm check` |

Run the narrowest relevant checks first. Cloudflare is the current default for
production artifacts, HTTP and browser verification. Changes crossing workspace,
build, runtime or deployment boundaries require `pnpm check` and
`pnpm build:cloudflare` (also root `pnpm build`). Report verification limits.
When a shared worktree slot is configured, run repository-wide checks, builds,
E2E and database tasks through it:
`"$(git rev-parse --git-common-dir)/daoyuan-slot" run <name> -- <command>`.
For `daoyuan verify suite`, set `DAOYUAN_SLOT` to the slot script instead of
wrapping the suite: it acquires the slot only for its test step.
Use `pnpm setup:solver` or `pnpm setup:e2e` to add optional cloud toolchains.
`check:affected` runs both `pnpm check` stages on the workspaces changed since
the newest trunk commit the branch contains, uncommitted changes included, and
their dependents. That commit is the merge base with the local `dev-cf` or with
`origin/dev-cf`, whichever descends from the other; the gate fails when neither
exists. It
always includes Verification, whose module-boundary, unused-code and repository
tasks read every workspace and replay from cache unless their inputs changed.
It runs every workspace instead, and prints why, when a changed file is in
every task's cache key (the root `package.json`, `pnpm-lock.yaml`,
`pnpm-workspace.yaml`, `turbo.json` or a Turbo global input) or in the cache
key of a task the filter would skip, such as `.oxlintrc.json` or
`tooling/verification/lint.mjs`, which every workspace's `lint` hashes. A file
outside the workspaces that no task hashes, such as documentation, widens
nothing. A deleted file counts when a task's declared
inputs outside its workspace match it, such as `apps/wiki/daoyuan.config.ts`
for the CLI's unit tests. Unaffected tasks still replay from cache.
`check:related` runs the same static stage, then only the test files whose
imports reach a changed file (`vitest related`). It runs a suite whole when the change includes a
file of that workspace the import graph cannot follow (a fixture, a migration,
a snapshot, its configuration) and falls back to all of `check:affected` when
the change widens the gate to every workspace. Use `pnpm check:affected` to run whole suites locally.
The complete `pnpm verify:local` command includes database verification,
Cloudflare builds, artifact constraints, browser suites and native lint smoke.
The gate is built to fail only on real faults. `check:static` defaults to
`DAOYUAN_CHECK_STATIC_CONCURRENCY=100%`; `test` and `check:test` default to
`DAOYUAN_CHECK_TEST_CONCURRENCY=8`. Set these to smaller values on constrained
VMs without changing the checks. `pnpm test` runs `check:test`, which caps each
of its parallel Vitest runs at a third of the cores and at least two
(`VITEST_MAX_WORKERS`, which a caller may set), since one worker per core each
oversubscribed the machine until 30 s tests timed out. `check:affected` and
`check:related` use the same cap. To measure a suite's time, see
[profiling test time](./docs/development/writing-tests.md#profiling-test-time).
Full CI sets `DAOYUAN_BROWSER_RETRIES=1` for ordinary browser tests. Playwright
reports a test that passes on retry as flaky. The isolated Wiki interaction
job and benchmarks run once per sample without retries. Reproduce failures
individually through the slot.
The database, resolver and local browser stages are Turbo tasks keyed on the
sources they exercise, so a stage replays from the shared worktree cache when
those sources already passed. Shared verification transit keys exclude upstream
tests and stylesheets; builds and browser suites hash upstream stylesheets
through the `stylesheets` chain. Task inputs exclude README files and agent
instructions (`AGENTS.md`, `CLAUDE.md`, `.claude/`), except those of
`test:repo-docs` and `test:repo-references`; product Markdown remains an input. App builds, and the Workshop Cloudflare preview suite that builds its
Worker, hash their App's ignored env files, which their build tools load:
`.env*` except the checked-in `.env*.example` templates, plus `.dev.vars*` for
the Wiki and Workshop Workers. The shared worktree cache therefore never replays
an artifact built from another worktree's local values, and editing such a file
reruns only those tasks and the suites that depend on them.
The root Cloudflare preview command caches its generated default fixture.
Setting `DAOYUAN_WORKSHOP_CLOUDFLARE_PREVIEW_FIXTURE_PATH` selects the uncached
external-fixture task, including when that file changes in place. Set
`TURBO_FORCE=true` to rerun every stage.

Resolver Cargo commands default to `cargo-target/` under the repository's Git
common directory, sharing native compilation across linked worktrees. An explicit
`CARGO_TARGET_DIR` takes precedence and passes through Turbo without entering
task hashes. The reproducible WASM build retains its explicit `solver/target`
output directory.

Pushes, releases, remote writes and paid operations require explicit
authorization.

## Agent-friendly Markdown

Build-time `DAOYUAN_ENABLE_AGENT_FRIENDLY` controls character/lore Markdown,
content negotiation and agent discovery. It accepts lowercase `true`/`false`,
defaulting to `true`; explicitly use `false` in Preview and `true` in Production.
When disabled, `/md/...`, `/sitemap.md` and `/llms.txt` return `404` and detail
URLs stop negotiating Markdown. This is not a secret.

## Game version maintenance

Follow the [game version maintenance guide](./docs/operations/maintenance.md)
when adding or updating a game version: exact card inputs, version registration,
catalog data, image synchronization and generated artifacts. Runtime and CDN
publication follow the release guidance below.

## Contributions and releases

Follow the [contribution guide](./CONTRIBUTING.md) for engineering rules,
Conventional Commits, issue references and PR descriptions. Issue-driven commits
and release PRs keep the originating issue linked; the guide owns the closure
rules.

Preview and Production are independent deployment targets. Run deployments,
migrations, Scripts releases, feature-flag changes and acceptance only for the
requested environment. A Production release does not require a Preview release
or Preview acceptance. Reuse relevant existing verification; validate the
selected target's configuration and deployed result. Within that target, keep
the migration and reader/writer ordering required by the affected contracts.

Application builds and deployments do not publish Scripts CDN assets. Use the
[Workers Builds runtime](./docs/architecture/cloudflare-workers-builds-runtime.md)
for app-specific build/deploy ownership and target configuration. The
[character creator runbook](./docs/operations/character-creator-release.md) owns
creator publication, and the Script Review
[deployment order](./docs/compose/spec/workshop-script-security-review.md#deployment-order-and-rollback)
owns its Queues, migrations, Flagship key, AI Gateways, Agent settings, reference
snapshot and lifecycle rule.

After the required checks and explicit release authorization, select the
affected application and target. Check a deployment first with
`pnpm -s daoyuan deploy check --target <preview|production> --worker <worker>`, which
builds the bundle and dry-runs its deploy (every Worker in the target without
`--worker`). Manual deploys use the package scripts:

| Application | Dry run | Preview deploy | Production deploy |
| --- | --- | --- | --- |
| Wiki | `daoyuan deploy check --worker wiki` | `pnpm deploy:wiki:preview` | `pnpm deploy:wiki:production` |
| Workshop | `daoyuan deploy check --worker workshop` | `pnpm workshop:deploy:cloudflare:preview` | `pnpm workshop:deploy:cloudflare:production` |
| Check IP | `daoyuan deploy check --target production --worker check-ip` | No Preview environment | `pnpm deploy:check-ip` |
| Notifications | `daoyuan deploy check --worker notifications` | `pnpm deploy:notifications:preview` | `pnpm deploy:notifications:production` |

The Workshop Preview script builds the Worker and uploads its version with
`wrangler versions upload`. It then runs `wrangler versions deploy` with the
returned version ID at 100% traffic, applies the configured triggers, and
enqueues Registry metadata reconciliation. The Preview dry run checks upload
packaging and trigger configuration. Apply any pending legacy Durable Object
migrations separately before using version upload. If the manual deploy fails
during or after promotion, read back active traffic before retrying. Trigger or
Registry errors can occur after the uploaded version has started serving.

A successful Workers Build alone does not prove a version serves traffic. Read the
active deployment back with
`pnpm -s daoyuan deploy status --target <target> [--worker <worker>]` (version UUIDs,
traffic percentages and the build/commit behind each version), or wait for a candidate
with `pnpm -s daoyuan deploy wait --target <target> --commit <sha> [--worker <worker>]`;
both are read-only. Roll a Worker back with
`pnpm -s daoyuan deploy rollback --target <target> --worker <worker> --version <uuid>`,
which plans until `--apply`.

For Scripts CDN publication, select one channel and complete the relevant
validation. Run that release as a plan first; it reports blockers such as a
dirty tree for `prod`. Repeat the selected command with `--apply` to build and
publish. The commands below are alternatives:

```bash
# Production
pnpm -s daoyuan scripts release --channel prod --apply

# Preview
pnpm -s daoyuan scripts release --channel preview --app-origin "${DAOYUAN_PREVIEW_ORIGIN:?}" --apply
```

Dry runs and plans are read-only. Every `--apply`, deploy write, release command
and push requires explicit authorization; a code-change request does not grant
it.

### Operations CLI

The [`daoyuan` CLI](./docs/compose/spec/workshop-cli-operator-authority.md) is the
single entry point for development and agent work
([decision](./docs/decisions/2026-11-03-daoyuan-cli-single-entry.md)). It replaces
these operational scripts and then the development scripts domain by domain. Its
kernel, every command contract and every command's one implementation live in
`tooling/daoyuan-ops-cli/src`
([decision](./docs/decisions/2026-11-03-daoyuan-cli-capabilities.md)). Each App
declares what the commands act on in its `daoyuan.config.ts`, written against
the App manifest contract `@daoyuan/app-manifest` (`tooling/app-manifest`), and
keeps the libraries the declaration points to. Apps depend on the manifest,
never on the CLI, which loads their declarations from disk. Packages hold no
declaration and depend on neither: `tooling/data-operations` declares the
`daoyuan version` and `daoyuan assets images` bindings for `@daoyuan/data` and
`@daoyuan/card-data` and reaches both through their package entries. The CLI
discovers declarations at the root of `apps/*` and `tooling/*` workspaces only.
Agents and CD run it as
`pnpm -s daoyuan <command>` (without `-s`, pnpm appends a line to stdout on
failure); each run prints one JSON envelope and keeps its log under
`.daoyuan/runs/<id>/`:

```bash
pnpm -s daoyuan                                   # List commands
pnpm -s daoyuan schema db migrate                 # Flags as JSON Schema
pnpm -s daoyuan waf plan --check                  # Read-only drift gate over every ruleset
pnpm -s daoyuan db migrate --target preview       # Dry run; --apply writes
```

Exit codes are `0` passed, `1` failed, `2` blocked (missing credentials or
environment) and `3` manual decision required. Mutating commands write only with
`--apply`, and the same authorization rules apply as for the scripts they
replaced. The operator package scripts these commands cover are removed; the
remaining package scripts are builds, Worker deploy writes and the commands the
CLI does not cover yet. Agents follow the
[`daoyuan-cli` skill](./.agents/skills/daoyuan-cli/SKILL.md) for command
selection and failure recovery.

`dev-cf` is the GitHub default branch and day-to-day integration trunk. Task PRs
target `dev-cf`; its configured Wiki/Workshop Workers Builds update Preview.
For Production, create a release PR from `dev-cf` to `main-cf` for review.
Merge it after the required checks and explicit Production release authorization.
The merge triggers the existing Wiki, Workshop and Check IP Production builds
according to their watch paths. GitHub's default branch and Cloudflare's
deployment branches are configured independently.

Resolve live deployment topology from checked-in architecture/configuration
and provider readback before acting. Scripts' retained Vercel configuration
allows only `dev` automatic Preview builds and disables `main` automatic
Production deployment; this does not establish live branch or deployment state.

## Documentation

Start with [project structure](./docs/architecture/project-structure.md) for current
workspace, runtime, deployment and verification ownership, and
[schema evolution](./docs/architecture/schema-evolution.md) for shipped contracts and
historical readers.

### Architecture and contracts

- [Project structure and module boundaries](./docs/architecture/project-structure.md)
- [Compatibility matrix and verification limits](./docs/architecture/compatibility.md)
- [Schema evolution and historical readers](./docs/architecture/schema-evolution.md)
- [Wiki Cloudflare runtime](./docs/architecture/wiki-cloudflare-runtime.md)
- [Unified Wiki Datasets and Workshop publishing](./docs/architecture/wiki-datasets-and-workshop-publishing.md)
- [Workshop Cloudflare runtime](./docs/architecture/workshop-cloudflare-runtime.md)
- [Workers Builds runtime](./docs/architecture/cloudflare-workers-builds-runtime.md)
- [Route-owned App Router boundaries](./docs/decisions/2026-07-28-route-owned-app-router-boundaries.md)
- [Monorepo, Turborepo and Multi-Zone ADR](./docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
- [Historical modular-monolith ADR](./docs/decisions/2026-07-15-modular-monolith.md)
- [Discord authentication](./docs/architecture/discord-auth-spec.md)
- [Capability-driven authentication ADR](./docs/decisions/2026-07-23-capability-driven-auth-flow.md)
- [Workshop content platform](./docs/architecture/workshop-content-platform.md)
- [Local configuration preview](./docs/architecture/workshop-local-configuration-preview.md)
- [Local preview and Registry Index ADR](./docs/decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
- [Site notifications and polls](./docs/architecture/site-notifications-and-polls.md)
- [Applause integration](./docs/guides/daoyuan-applause.md)
- [Applause iframe Widget contract](./docs/architecture/applause-iframe-widget-spec.md)
- [Gallery ordering](./docs/architecture/gallery-ordering-architecture.md)
- [Applause contract](./docs/architecture/applause-counter-spec.md)
- [Applause operations](./docs/operations/applause-counter-operations.md)
- [Production status monitoring](./docs/operations/status-monitoring.md)
- [Sentry source maps for Workers Builds and Scripts releases](./docs/operations/sentry-source-maps.md)
- [Application errors and Workers logs, traces and issues](./docs/operations/observability.md)
- [Effect for time, lifecycle and failure ADR](./docs/decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md) and [writing code with Effect](./docs/development/effect.md)
- [Response Store retention](./docs/operations/response-store-retention.md)
- [Wiki Dataset operations](./docs/operations/wiki-datasets.md)

### Find the current owner

| Location | Purpose |
| --- | --- |
| [Architecture](./docs/architecture) | Current system specifications and contracts |
| [Integration guides](./docs/guides) | Public API and Widget usage |
| [Operations](./docs/operations) | Release, monitoring and maintenance procedures; recorded remote state must be rechecked before acting |
| [Automated PR review and merge](./docs/automation/pr-review.md) | Shared workflow for parallel review and serial merging |
| [Development](./docs/development) | Repeatable local and Preview testing workflows |
| [Feature specifications](./docs/compose/spec) | Retained feature contracts and acceptance boundaries, including completed features |
| [Decisions](./docs/decisions) | Design rationale, alternatives and amendments; read each status and successor link before applying an older decision |

A completed implementation does not make its contract obsolete. Older filenames
may still own current behavior or shipped compatibility. Superseded ADRs retain
useful rationale in place and point to their current owner. In particular,
[post-launch compatibility](./docs/decisions/2026-08-30-workshop-post-launch-compatibility.md)
supersedes earlier pre-launch reset and reader-removal allowances.

Remove obsolete task checklists and execution records once their useful
requirements, rationale and verification evidence live with the current owner.
`test:repo-docs` and `test:repo-references` fail on a link, heading anchor or
source reference that a removed or moved document leaves behind. Preserve unresolved
acceptance gaps; a local test or build does not establish deployment or device
acceptance.

### Language and source data

Documentation and retained historical explanations use English. Chinese remains
where it is the actual data being documented: character/lore content, MVU field
keys and literal values, exact lookup names, shipped protocol fixtures, remote
business labels and the `zh` translation of interface copy. Explain these values
in English without renaming them.

The public [authoring guide](./apps/workshop/public/workshop/authoring-guide.md)
and [MVU field reference](./apps/workshop/public/workshop/mvu-fields.md) follow
that distinction. Their public URLs remain stable.

## License

The source code of Abyss of the Dao is licensed under the
[GNU AGPL-3.0-only](./LICENSE).

Technical documentation is licensed under
[CC BY 4.0](./docs/LICENSE).
