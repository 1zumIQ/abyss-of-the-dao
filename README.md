# Abyss of the Dao

[![Wiki status](https://img.shields.io/website.svg?url=https%3A%2F%2Fdaoyuan.mayuworld.com%2Fapi%2Fhealthz&label=Wiki&up_message=online&down_message=offline)](https://daoyuan.mayuworld.com)
[![Workshop status](https://img.shields.io/website.svg?url=https%3A%2F%2Fdaoyuan.mayuworld.com%2Fworkshop%2Fapi%2Fhealthz&label=Workshop&up_message=online&down_message=offline)](https://daoyuan.mayuworld.com/workshop)
[![Check IP status](https://img.shields.io/website.svg?url=https%3A%2F%2Fcheck-ip.mayuworld.com%2F&label=Check%20IP&up_message=online&down_message=offline)](https://check-ip.mayuworld.com)
[![Wiki, Workshop, Check IP and notifications on Cloudflare Workers](https://img.shields.io/badge/site-Cloudflare%20Workers-c2410c.svg?logo=cloudflare&logoColor=white)](./docs/architecture/cloudflare-workers-builds-runtime.md)
[![Scripts on Vercel](https://img.shields.io/badge/scripts-Vercel-111111.svg?logo=vercel&logoColor=white)](./apps/scripts/vercel.json)

[![Code license: AGPL-3.0-only](https://img.shields.io/badge/code-AGPL--3.0--only-2563eb.svg)](./LICENSE)
[![Documentation license: CC BY 4.0](https://img.shields.io/badge/docs-CC%20BY%204.0-2563eb.svg)](./docs/LICENSE)

Explore characters and lore in the [Wiki](https://daoyuan.mayuworld.com),
publish and install content modules in the [Workshop](https://daoyuan.mayuworld.com/workshop),
and use **Scripts** to bring both into Tavern hosts.
The interface supports English and Chinese. Game content stays in its original language.

[Release notes](./RELEASE-CHANGELOG.md) ·
[Issues](https://github.com/1zumIQ/abyss-of-the-dao/issues) ·
[Check IP](https://check-ip.mayuworld.com)

| Task | Start here |
| --- | --- |
| Create a module | [Authoring guide](./apps/workshop/public/workshop/authoring-guide.md) · [MVU fields](./apps/workshop/public/workshop/mvu-fields.md) |
| Import entries, validate drafts or submit for review | [Workshop CLI authoring guide](./docs/operations/workshop-cli-authoring.md) for operators working with native entries and Character Scripts |
| Run the project | [Local development](#local-development) · [Cloud setup](./docs/operations/cloud-development.md) |
| Contribute a change | [Data modeling](./docs/architecture/data-modeling.md) · [Repository structure](#repository-structure) · [Checks by change](#checks-by-change) · [Contributing](./CONTRIBUTING.md) |
| Maintain or release the project | [Game versions](#game-version-maintenance) · [Releases](#contributions-and-releases) · [Operations CLI](#operations-cli) |

[Builds and validation](#builds-and-validation) · [Documentation](#documentation) · [License](#license)

## Local development

[![Node.js 24.24.0](https://img.shields.io/badge/Node.js-24.24.0-387c3b.svg?logo=nodedotjs&logoColor=white)](./package.json)
[![pnpm 11.29.1](https://img.shields.io/badge/pnpm-11.29.1-b45309.svg?logo=pnpm&logoColor=white)](./package.json)

### 1. Install dependencies

Use the pnpm version in the root `package.json`. Run this from the repository root
to install dependencies, the resolver toolchain, browsers and public Tavern fixtures.

```bash
pnpm bootstrap
```

Rerun bootstrap after branch, dependency or toolchain changes.
See [cloud development](./docs/operations/cloud-development.md) for platform setup,
caches and CI, or [third-party repositories](./docs/development/third-party.md)
for local Tavern hosts, extensions and upstream data.

<details>
<summary>Check or restore the pinned Node.js version</summary>

Root verification and Cloudflare builds check `devEngines.runtime` automatically.
CI provisions Node.js separately and uses `--no-runtime`.

If a local install skipped the runtime, compare `pnpm exec node --version` with
`devEngines.runtime.version`. Run `pnpm runtime set node <version>` with that pin
to restore the workspace runtime.

</details>

### 2. Configure the apps

Fill in the owning app's templates with development or Preview values.
Keep secrets in ignored local files or with the provider. The root template
covers build and tooling inputs only. Deployments do not inherit it.

| App | Local configuration |
| --- | --- |
| Wiki and Scripts | Copy each app's `.env.example` to its own `.env.local`. |
| Workshop | Use `.env.cloudflare.preview` for [Preview inputs](./apps/workshop/.env.cloudflare.example) and [`.env.cloudflare.development`](./apps/workshop/.env.cloudflare.development.example) for local origins. |
| Notification Worker | Use Wiki's `.env.local` locally and [`.env.cloudflare.<target>`](./apps/notification-worker/.env.cloudflare.example) for deployment. |

Workshop and Scripts require their enable flags to be exactly `true`.
Wiki requires valid upstream origins for local and historical rewrites.

When a file is missing, development reads same-named environment variables for
empty template entries. [Cloud setup](./docs/operations/cloud-development.md#full-five-zone-development)
writes the files from those variables.

### 3. Start the services

Check for existing listeners first. The `X-Daoyuan-Zone` header identifies which
zone owns a port. Reuse matching listeners.

```bash
pnpm start
pnpm services status
```

`pnpm start` launches all five zones in the background on ports 3000–3004 and
checks readiness. A single zone still uses all five local origins, so requests
to a stopped zone will fail.

| Task | Command |
| --- | --- |
| Start only Wiki in the background | `pnpm start -- --zone=wiki` (repeat `--zone` for more zones) |
| Run all Cloudflare zones in the foreground | `pnpm dev` |
| Run Workshop in the foreground | `pnpm -s daoyuan dev start --zone workshop` |
| Free the ports and clear `.next/dev` before starting | `pnpm start -- --clean` |
| Follow the managed development log | `pnpm services logs` |
| Stop this checkout's managed launcher | `pnpm services stop` |

<details>
<summary>Port offsets, Worker bindings, proxies and browsers</summary>

- Set `DAOYUAN_DEV_PORT_OFFSET=1000` to shift all local ports and origins together.
- The launcher shares `.wrangler/dev-registry` across zones. Override it with
  `CLOUDFLARE_DEV_REGISTRY_PATH`. Without a shared registry, `wrangler dev` and
  the Cloudflare Vite plugin register in different directories and Workshop
  cannot find the Notification Worker.
- Turbo passes `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` and `SSL_CERT_FILE`
  through `globalPassThroughEnv`. Never commit proxy values or credentials.
- Turbo also passes `PLAYWRIGHT_BROWSERS_PATH` so browser tasks find browsers
  installed outside Playwright's default cache.

</details>

<details>
<summary>Preview and Production origins</summary>

Loopback development needs neither Preview origin. For Preview operations,
copy [.env.preview-origins.example](./.env.preview-origins.example) to the ignored
`.env.preview-origins` at the repository root. Set the shared Wiki and Workshop
origin and the separate Scripts asset origin.

Environment variables take precedence. Export `DAOYUAN_PREVIEW_ORIGIN` for the
[Scripts release example](#scripts-cdn).

| Purpose | Preview | Production |
| --- | --- | --- |
| Wiki public/auth/canonical, Workshop `PUBLIC_SITE_ORIGIN` and Scripts public/canonical | `DAOYUAN_PREVIEW_ORIGIN` | `https://daoyuan.mayuworld.com` |
| Scripts asset upstream (Vercel) | `DAOYUAN_PREVIEW_SCRIPTS_ORIGIN` | `https://scripts.daoyuan.mayuworld.com` |
| Scripts CDN | `https://cdn.daoyuan.mayuworld.com/scripts/preview/` | `https://cdn.daoyuan.mayuworld.com/scripts/prod/` |

- Wiki uses `WORKSHOP_ZONE_ORIGIN` and `SCRIPTS_ZONE_ORIGIN` only on loopback.
- In Production, Cloudflare routes `/workshop*` directly to Workshop.
- Deployed Wikis serve no Scripts paths. Published scripts load from the CDN.
  Workshop and Scripts each enable their own flag.

</details>

## Repository structure

The repository uses pnpm workspaces, one lockfile and Turborepo. Wiki, Workshop,
Check IP and the Notification Worker run on Cloudflare Workers. Scripts runs on Vercel.

| Workspace | Responsibility |
| --- | --- |
| `apps/wiki` | Browsing, navigation, preferences, page queries, Modal assets, APIs and Auth bindings |
| `apps/workshop` | Pages and APIs under `/workshop/**`, runtime and provider bindings |
| `apps/scripts` | Widget entrypoints, artifact assembly and explicit CDN releases |
| `apps/check-ip` | Independent IP and country badge route and Worker deployment without Multi-Zone rewrites |
| `apps/notification-worker` | `/api/notifications*`, Durable Objects and the administration entrypoint, without SSR |
| `tooling/*` | Local development, verification and operator tools |

### Package ownership

Keep page-specific components, state, queries, styles and tests near the route.
Put features shared across routes in `src/features` and organize cross-feature
code by responsibility.

- Extract a package for a concrete dependency, runtime, verification or maintenance
  benefit. Consumer count alone does not justify extra layers or forwarding entries.
- Apps use `@daoyuan/data/dataset-reader` or other explicit exports. Avoid direct imports
  of generated files or another app's source. Packages never depend on app source.
- Wiki's content dependencies stay outside Domain, Rules and Card Data so changes
  to those packages do not invalidate Wiki tasks.

The [capability-package specification](./docs/architecture/capability-package-boundaries.md)
defines the boundaries. Expand a group to locate the implementation.

<details>
<summary>Game data, rules and search</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/content` | Game versions, characters, lore, fortunes, terms, permanent applause identity and content-specific models and constraints |
| `packages/data` | Game inputs, base-card source exports, content generators, committed generated data and server loaders |
| `packages/card-data` | CardManifest data, character pools and opening data derived from the base-card exports |
| `packages/domain` | Mod/DLC, CardManifest, Registry, Tavern and opening-preset models, protocols and foundational operations |
| `packages/schema` | Unicode text boundaries, RFC 8785 canonical JSON, versioned Envelope primitives and the public Discord avatar URL contract shared by Auth and Registry snapshots |
| `packages/rules` | Shared judgments, checked Tavern projection, transport verification, card-manifest integrity and opening policies |
| `packages/rule-engine` | Code-owned ordered rulesets, scoped bindings, sync/async execution and severity counts |
| `packages/search` | Query/matching/ranking, index build and restoration, search document formats, resource validation, provider cache and fallback. Data supplies game-content projections and admission |

</details>

<details>
<summary>Wiki, Tavern, publishing and notifications</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/tavern-runtime`<br>`packages/terms-widget`<br>`packages/character-creator` | Tavern host runtime, Term Widget and Vue character creator. Scripts binds and delivers them |
| `packages/applause`<br>`packages/sharing`<br>`packages/publishing` | Applause (including its HTTP handlers and the Wiki embed client), share links, landing and OG images, and Markdown/agent publishing and knowledge search. Wiki composes them |
| `packages/world-map` | World map location selector: the atlas of lands, places and distances taken from the latest lore, its artwork and the `WorldMap` UI. The Wiki's version galleries filter characters with it |
| `packages/term-popover` | Term popover element, its host mounting and the term-linking Markdown section shared by the Wiki and the Term Widget. Content keeps the term models and matching |
| `packages/notifications` | Notification contracts, Worker backend, notification center UI and notification management (HTTP adapter, page, form and client). Wiki and Workshop mount the center |
| `packages/wiki-authoring` | Reads current selections, projects Datasets and the catalog into Workers KV and retains keys. See the [Wiki Datasets design](./docs/architecture/wiki-datasets-and-workshop-publishing.md) |
| `packages/ip-badge` | IP badge request interpretation, address normalization, SVG construction and failure diagnostics. Check IP binds its route |

</details>

<details>
<summary>Workshop authoring, review and publication</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/editor` | Draft changes, read models, queries, commands and repositories. Dashboard, creation flow, editor workbench, reusable components and local checks. Workshop binds the validation catalog |
| `packages/previewer` | Workshop local configuration preview including models, Worker runtime, graph UI, the Rust/WASM resolver, and the preview session, panel and Tavern client. Workshop composes auth, Registry bytes and the configured Worker |
| `packages/validation` | Workshop validation snapshots, rules, report settlement and trusted catalog acquisition. Workshop binds the Workflow |
| `packages/review` | Workshop review contracts, diff and baseline reads, queue and submission reads, the atomic decision and publication admission, and review views. Workshop binds the validation catalog and Publication starter |
| `packages/script-review` | Advisory analysis, attempt admission, failures and private reports. The workflow runs JS-X-Ray, webcrack, classification and Agent review. Review pages display the results |
| `packages/agent-runtime` | Script Review and Wiki summaries share conversation correction, turn restarts, model retries, settings, Agent SDK publication and sandbox contracts. Workshop binds Cloudflare |
| `packages/publication` | Release models, repositories, fenced artifact and asset execution, retries, recovery, cleanup and Workflow steps. Workshop binds signing keys, Blob and image verification |
| `packages/registry` | Workshop Registry contracts and presentation, verified consumer client, materialized reads, private downloads, rankings, snapshot publication and browsing/release views. Workshop binds the configured origin and keys, Queue, CDN purge and HTTP adapters |
| `packages/release-presentation` | Registry and Review share Markdown, README views, galleries, badges, themes, script details, inventory, source pagers, labels and styles. Editor reuses opening fields and tags. Script Review reuses safe Markdown |
| `packages/assets`<br>`packages/blob` | Workshop upload/attachment/normalization/maintenance operations, and the object-storage layout, ports and R2 configuration. Workshop binds the R2 buckets |

</details>

<details>
<summary>Workshop client, access and administration</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/workshop-client` | Workshop scoped data plane, browser JSON contract, auth/embed coordination, route failure reporting, the access gate's state views and shell views receiving App navigation, search and notification slots |
| `packages/workshop-governance` | Workshop identity/RBAC, access policy and moderation, which other capabilities authorize against. It renders nothing |
| `packages/workshop-administration` | Workshop administration console including management frame and views, contracts, routes and administration server operations over Governance's policy. Workshop composes Registry, Assets and Publication operations |
| `packages/database` | Workshop PostgreSQL schema, migration history, executor/transaction mechanisms, cleanup outbox, lineage tooling and the PGlite test harness. Workshop binds the connection and operator commands |

</details>

<details>
<summary>Shared UI, embedding and browser tools</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/ui`<br>`packages/config` | Shared design tokens, UI primitives and engineering configuration. See the [design system](./docs/architecture/design-system.md) |
| `packages/i18n` | Shared English/Chinese locale and message primitives |
| `packages/modal` | Shared content-detail frame, media, portrait controls, mobile cover and the iframe frame host, status view and lifecycle bridge over Embed's protocol. Concrete routes, data and authorization remain with their owners |
| `packages/embed` | React-free iframe message and theme protocol and business-free host-embedding mechanisms. Depends on Schema alone |
| `packages/webmcp` | Progressive browser WebMCP tool registration and cleanup with owning Zod input decoding |

</details>

<details>
<summary>Authentication, networking, storage and diagnostics</summary>

| Workspace | Ownership |
| --- | --- |
| `packages/auth` | Browser contracts, coordinator, external-auth bridge and consumer-subject key. Session, principal and DPoP verification. Wiki issuer and consumer, Discord OAuth, grants, Redis repositories and Auth client |
| `packages/redis` | Redis REST configuration, Upstash clients, the shared site request quota, command contracts, Lua rendering and deadlines |
| `packages/cache` | Disposable JSON cache contracts and Cloudflare Cache API storage. Capabilities own keys, schemas, freshness and failure policy |
| `packages/http` | Delivery-neutral request mechanisms including bounded bodies, strict JSON bodies, origin parsing and browser-write attestation over the origins a delivery trusts |
| `packages/crypto` | Reusable SHA-256, Ed25519 verification and signing, and native P-256 operations with their native or fallback selection. See [compatibility](./docs/architecture/compatibility.md#cryptography-ownership) |
| `packages/cloudflare-waf` | Shared Cloudflare WAF fingerprinting, rule planning, client and phase synchronization |
| `packages/effect-kit` | Promise and callback runners preserve failure identity, spans and cancellation. Reporters flatten `Cause`. Also owns scoped DOM listeners, timed React work, `TimerPort` and virtual clocks. See [writing code with Effect](./docs/development/effect.md) |
| `packages/monitoring` | Health, readiness, Bearer checks and browser Sentry policy. Failure IDs, headers, Ray IDs, `daoyuan.*` tags, request context, tracing and failure phases. Apps read the environment |
| `packages/workshop-observability` | Workshop failure contract, sanitization, consented browser failure channel and server failure logging. Workshop binds the Sentry SDK, and Workshop Client holds the route error screen's reporting hook |
| `packages/wiki-observability` | Wiki server failure logging and request-error records, consented browser failure channel, route failure reporting and Sentry event sanitizer. Wiki binds the Sentry SDK |

</details>

<details>
<summary>Source files and generated data</summary>

| Data | Path |
| --- | --- |
| [Exact cards and provenance](./packages/data/data/cards/README.md) | `packages/data/data/cards/<coreVersion>/source.json` |
| Wiki series | `packages/data/data/catalog/versions/<version>/{term-summaries.json,images.json,cover.png}` |
| Shared catalog inputs | `packages/data/data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}` |
| Permanent applause identity | `packages/content/src/character/registry/character-registry.json` |
| Generated catalog, the source of the builtin Wiki Datasets | `packages/data/generated/catalog/<version>` |
| Public registry | `packages/data/generated/public/applause-character-registry.json` |
| Ignored Scripts assets | `apps/scripts/public/scripts/<channel>/latest` |

</details>

## Builds and validation

[Checks by change](#checks-by-change) · [Browser tests](#browser-tests) ·
[Local verification](#local-verification) · [Build targets](#build-targets)

### Checks by change

Run the narrowest matching checks before committing. Run `pnpm verify:runtime`
once before any focused package command. Use the [worktree slot](#worktree-slot)
for repository-wide commands when configured.

| Change | Run before committing |
| --- | --- |
| Markdown only (docs, READMEs, agent instructions and skills) | `pnpm --filter @daoyuan/verification test:repo-docs`. Add `test:repo-references` for heading changes under `docs/`. |
| Code inside one workspace | Run the [workspace checks](#workspace-checks) below. |
| Route wiring, barrels, runtime composition or public entries | Add `pnpm validate:module-boundaries` ([why](./CONTRIBUTING.md#workshop-import-boundaries)) |
| Added or removed exports, files or dependencies | Add `pnpm validate:unused` |
| Workspace, build, runtime or deployment boundaries | `pnpm check` and `pnpm build:cloudflare` |
| Database schema or migrations | Follow the [database checks](#database-checks) below. |
| Persisted or cross-process JSON/API contracts | Read [schema evolution](./docs/architecture/schema-evolution.md) first. Test each reader and writer. Update the owning README's [Wire lineages](./docs/architecture/schema-evolution.md#3-registered-wire-lineages) row. |
| UI in a package with capability browser suites | Add `pnpm test:e2e:capabilities` |
| Character Creator source or its Scripts build | Add `pnpm test:e2e:character-creator` |
| Workshop review, administration or shell UI | Add `pnpm test:e2e:workshop-composition` |
| Wiki pages, modals or cross-zone routing | Free ports 3000–3004, then add `pnpm test:e2e:wiki-apps`. |
| Tavern host transport | Add `pnpm test:e2e:tavern-transport` |
| Game version data | The [game version maintenance guide](./docs/operations/maintenance.md) |

The pre-commit hook checks staged files and `commit-msg` checks the subject.
Pushing starts no local checks. See [continuous integration](./docs/operations/ci.md)
for automatic checks.

#### Workspace checks

```bash
pnpm --filter <package> typecheck
pnpm --filter <package> lint
pnpm --filter <package> exec vitest run --config vitest.config.ts <test file>
```

#### Database checks

Read [schema evolution](./docs/architecture/schema-evolution.md) first.

```bash
pnpm --filter @daoyuan/database test:unit
pnpm --filter @daoyuan/database db:check
pnpm --filter @daoyuan/database db:verify-current-lineage
```

The ledger test rejects changes to merged migration bytes. For a new migration,
it prints the line to append to `tooling/workshop/migration-ledger.json`.

### Browser tests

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

#### Run a focused Wiki test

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

[`wiki-suites.ts`](./e2e/fixtures/wiki-suites.ts) assigns each spec in `e2e/` to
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

Follow the [test writing guide](./docs/development/writing-tests.md).
Find elements by role and catalog text, check one observable behavior per test
and include each browser suite in a verification gate.

- **Retries.** Full CI sets `DAOYUAN_BROWSER_RETRIES=1`. Playwright marks a pass
  on retry as flaky. The isolated Wiki interaction job and benchmarks run once
  per sample. Reproduce failures individually through the worktree slot.
- **Correctness.** Wiki tests check behavior, geometry, visible pixels and valid
  sampling. Elapsed time does not decide whether they pass.
- **Speed.** Run `pnpm benchmark` through the slot on an idle machine. It measures
  Wiki and Registry independently of Turbo and the local release checks.
  See [browser benchmarks](./docs/operations/ci.md#browser-benchmarks) for reports.

</details>

### Local verification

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

#### Worktree slot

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

- [Native typechecking](./docs/development/native-typechecking.md) uses tsrs for
  type correctness and unused TypeScript bindings. ESLint, Vue, Next.js and
  repository tooling still have access to the JavaScript `typescript` package.
- [Native linting](./docs/development/native-linting.md) uses Oxlint for syntax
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

`pnpm test` runs `check:test`. See [profiling test time](./docs/development/writing-tests.md#profiling-test-time)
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

### Build targets

`pnpm build` and `pnpm build:cloudflare` build the Cloudflare target without
connecting to Redis, writing R2 or releasing CDN assets. Cloudflare is the
default for production artifacts, HTTP checks and browser verification.

#### Character Creator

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

See the [creator release runbook](./docs/operations/character-creator-release.md)
for publication.

#### Deployment environment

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

## Agent-friendly Markdown

`DAOYUAN_ENABLE_AGENT_FRIENDLY` controls the Wiki's
[Markdown documents](./docs/architecture/wiki-cloudflare-runtime.md#markdown-documents),
content negotiation, the links pages give to their documents and agent
discovery at build time. This public flag accepts lowercase
`true` or `false` and defaults to `true`.

| Environment | Set explicitly | Result |
| --- | --- | --- |
| Preview | `false` | `/md/...`, `/sitemap.md` and `/llms.txt` return `404`. Pages stop negotiating Markdown and linking to it. |
| Production | `true` | Markdown and agent discovery are enabled. |

## Game version maintenance

Follow the [game version maintenance guide](./docs/operations/maintenance.md)
for exact card inputs, version registration, catalog data, image synchronization
and generated artifacts. Runtime and CDN publication follow the release steps below.

## Contributions and releases

Follow the [contribution guide](./CONTRIBUTING.md) for engineering rules,
Conventional Commits, PR descriptions and issue closure. Keep the originating
issue linked in issue-driven commits and release PRs.

> [!IMPORTANT]
> Get explicit authorization before pushing, releasing, deploying, using `--apply`,
> writing to remote services or running paid operations. A code change grants
> none of these permissions. Dry runs and plans are read-only.

### Choose the target

| Target | Branch workflow | Automatic builds |
| --- | --- | --- |
| Preview | Open task PRs against `dev-cf`, the default branch. | Matching Wiki, Workshop and Notification Worker changes |
| Production | Open a release PR from `dev-cf` to `main-cf`. Merge only after checks and explicit Production authorization. | Matching Wiki, Workshop, Notification Worker and Check IP changes |

Preview and Production are independent. Production does not require a Preview
release or Preview acceptance.

- Scope migrations, deployments, Scripts releases, flags and acceptance to the
  requested target. Respect migration and reader/writer ordering.
- Reuse relevant checks, verify the target configuration and confirm the deployed
  result. Report any verification limits.
- Check live provider settings against the repository. GitHub's default branch
  and Cloudflare deployment branches are independent.

Scripts' Vercel configuration allows automatic Preview builds only on `dev` and
disables automatic Production deploys on `main`. Verify live settings before acting.

### Worker deployments

See [Workers Builds](./docs/architecture/cloudflare-workers-builds-runtime.md)
for each app's build and deployment settings. For Script Review, follow the
[deployment order](./docs/compose/spec/workshop-script-security-review.md#deployment-order-and-rollback)
for Queues, migrations, the Flagship key, AI Gateways, Agent settings, the
reference snapshot and the lifecycle rule.

**Apply database migrations before you merge.** Merging into a target's branch
deploys its Workers automatically, but no build applies a migration. Workshop's
deployment stops while its database lacks a table or column the new version
reads, and names what is missing; the running version keeps serving. Apply the
migration, then retry that build. The check covers no other kind of migration.
From the pull request's checkout, review the dry run, then add `--apply` with
explicit authorization. The deployed version must keep working on the new schema.

```bash
pnpm -s daoyuan db migrate --target <preview|production>
```

After checks and release authorization, dry-run the selected Worker first.
Omitting `--worker` checks every Worker in the target.

```bash
pnpm -s daoyuan deploy check --target <preview|production> --worker <worker>
```

| Application | Dry run | Preview deploy | Production deploy |
| --- | --- | --- | --- |
| Wiki | `daoyuan deploy check --worker wiki` | `pnpm deploy:wiki:preview` | `pnpm deploy:wiki:production` |
| Workshop | `daoyuan deploy check --worker workshop` | `pnpm workshop:deploy:cloudflare:preview` | `pnpm workshop:deploy:cloudflare:production` |
| Check IP | `daoyuan deploy check --target production --worker check-ip` | No Preview environment | `pnpm deploy:check-ip` |
| Notifications | `daoyuan deploy check --worker notifications` | `pnpm deploy:notifications:preview` | `pnpm deploy:notifications:production` |

**Verify active traffic** even after a successful build. Use `status` to see
version UUIDs, traffic shares and the build behind each version. Use `wait` to
watch for a specific commit. Both commands are read-only.

```bash
pnpm -s daoyuan deploy status --target <target> [--worker <worker>]
pnpm -s daoyuan deploy wait --target <target> --commit <sha> [--worker <worker>]
```

**Plan a rollback.** Review the plan before using `--apply` with explicit authorization.

```bash
pnpm -s daoyuan deploy rollback --target <target> --worker <worker> --version <uuid>
```

<details>
<summary>Workshop Preview promotion and retry safety</summary>

The Preview dry run checks upload packaging and trigger configuration.
Apply pending legacy Durable Object migrations separately before version upload.

1. The script builds the Worker and uploads it with `wrangler versions upload`.
2. It sends 100% of traffic to the returned version ID with `wrangler versions deploy`.
3. It applies configured triggers and enqueues Registry metadata reconciliation.

If promotion or a later step fails, check active traffic before retrying.
The new version may already be serving when a trigger or Registry step fails.

</details>

### Scripts CDN

Application builds and deployments leave Scripts CDN assets unchanged.
See the [character creator runbook](./docs/operations/character-creator-release.md)
for creator publication.

1. Select one channel and complete its validation.
2. Run the matching command **without** `--apply` first. Resolve any blockers,
   such as a dirty working tree for `prod`.
3. With explicit authorization, run only the selected command below to publish.

**Production**

```bash
pnpm -s daoyuan scripts release --channel prod --apply
```

**Preview**

```bash
pnpm -s daoyuan scripts release --channel preview --app-origin "${DAOYUAN_PREVIEW_ORIGIN:?}" --apply
```

### Operations CLI

The [`daoyuan` CLI](./docs/compose/spec/workshop-cli-operator-authority.md)
is the [single entry point](./docs/decisions/2026-11-03-daoyuan-cli-single-entry.md)
for development and agent operations. Agents follow the
[`daoyuan-cli` skill](./.agents/skills/daoyuan-cli/SKILL.md) for command selection
and failure recovery.

```bash
pnpm -s daoyuan                               # List commands
pnpm -s daoyuan schema db migrate             # Inspect flags as JSON Schema
pnpm -s daoyuan waf plan --check              # Check every ruleset for drift
pnpm -s daoyuan db migrate --target preview   # Dry run
```

Agents and CD use `pnpm -s daoyuan <command>` to keep pnpm failure messages
out of stdout. Runs log to `.daoyuan/runs/<id>/` and print one JSON envelope.
`dev start` streams server output instead.

| Exit code | Meaning |
| --- | --- |
| `0` | Passed |
| `1` | Failed |
| `2` | Blocked by missing credentials or environment |
| `3` | Manual decision required |

<details>
<summary>Where CLI commands and app bindings live</summary>

- **CLI.** `tooling/daoyuan-ops-cli/src` owns the kernel, contracts and one
  implementation per command. See the [CLI design](./docs/decisions/2026-11-03-daoyuan-cli-capabilities.md).
- **Apps.** Each `daoyuan.config.ts` uses `@daoyuan/app-manifest`
  (`tooling/app-manifest`). Apps keep their libraries and depend only on the
  manifest for command declarations. The CLI loads these from disk.
- **Discovery.** The CLI reads declarations only at workspace roots under
  `apps/*` and `tooling/*`. Packages declare no commands and depend on neither
  the CLI nor the manifest.
- **Data.** `tooling/data-operations` binds `daoyuan version` and
  `daoyuan assets images` through the package entries of `@daoyuan/data` and
  `@daoyuan/card-data`.

As the CLI takes over operations and development commands, it replaces the
corresponding package scripts. Builds, Worker deploy writes and operations
outside CLI coverage retain their package scripts.

</details>

## Documentation

Start with [project structure](./docs/architecture/project-structure.md) for
workspace ownership and [schema evolution](./docs/architecture/schema-evolution.md)
for shipped contracts and historical readers.

### Architecture and contracts

<details>
<summary>Project structure and engineering decisions</summary>

- [Project structure and module boundaries](./docs/architecture/project-structure.md)
- [Compatibility matrix and verification limits](./docs/architecture/compatibility.md)
- [Schema evolution and historical readers](./docs/architecture/schema-evolution.md)
- [Route-owned App Router boundaries](./docs/decisions/2026-07-28-route-owned-app-router-boundaries.md)
- [Monorepo, Turborepo and Multi-Zone ADR](./docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
- [Historical modular-monolith ADR](./docs/decisions/2026-07-15-modular-monolith.md)
- [Effect for time, lifecycle and failure ADR](./docs/decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md) and [writing code with Effect](./docs/development/effect.md)

</details>

<details>
<summary>Runtime, identity and notifications</summary>

- [Wiki Cloudflare runtime](./docs/architecture/wiki-cloudflare-runtime.md)
- [Workshop Cloudflare runtime](./docs/architecture/workshop-cloudflare-runtime.md)
- [Workers Builds runtime](./docs/architecture/cloudflare-workers-builds-runtime.md)
- [Discord authentication](./docs/architecture/discord-auth-spec.md)
- [Capability-driven authentication ADR](./docs/decisions/2026-07-23-capability-driven-auth-flow.md)
- [Site notifications and polls](./docs/architecture/site-notifications-and-polls.md)

</details>

<details>
<summary>Wiki content and Workshop publishing</summary>

- [Unified Wiki Datasets and Workshop publishing](./docs/architecture/wiki-datasets-and-workshop-publishing.md)
- [Workshop content platform](./docs/architecture/workshop-content-platform.md)
- [Local configuration preview](./docs/architecture/workshop-local-configuration-preview.md)
- [Local preview and Registry Index ADR](./docs/decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
- [Gallery ordering](./docs/architecture/gallery-ordering-architecture.md)
- [Wiki Dataset operations](./docs/operations/wiki-datasets.md)

</details>

<details>
<summary>Applause integration and operations</summary>

- [Applause integration](./docs/guides/daoyuan-applause.md)
- [Applause iframe Widget contract](./docs/architecture/applause-iframe-widget-spec.md)
- [Applause contract](./docs/architecture/applause-counter-spec.md)
- [Applause operations](./docs/operations/applause-counter-operations.md)

</details>

<details>
<summary>Monitoring, errors and retention</summary>

- [Production status monitoring](./docs/operations/status-monitoring.md)
- [Sentry source maps for Workers Builds and Scripts releases](./docs/operations/sentry-source-maps.md)
- [Application errors and Workers logs, traces and issues](./docs/operations/observability.md)
- [Response Store retention](./docs/operations/response-store-retention.md)

</details>

### Find the current owner

| Location | Purpose |
| --- | --- |
| [Architecture](./docs/architecture) | Current system specifications and contracts |
| [Integration guides](./docs/guides) | Public API and Widget usage |
| [Operations](./docs/operations) | Release, monitoring and maintenance procedures. Recheck recorded remote state before acting |
| [Automated PR review and merge](./docs/automation/pr-review.md) | Shared workflow for parallel review and serial merging |
| [Development](./docs/development) | Repeatable local and Preview testing workflows |
| [Feature specifications](./docs/compose/spec) | Retained feature contracts and acceptance boundaries, including completed features |
| [Decisions](./docs/decisions) | Design rationale, alternatives and amendments. Read each status and successor link before applying an older decision |

- **Check the current contract.** Older specifications may still describe shipped
  behavior. Superseded decisions point to their successors.
  [Post-launch compatibility](./docs/decisions/2026-08-30-workshop-post-launch-compatibility.md)
  supersedes the pre-launch reset and reader-removal allowances.
- **Retire old checklists** once the owning document records the requirements,
  rationale and verification evidence. Keep unresolved acceptance gaps visible.
  Local checks alone cannot establish deployment or device acceptance.
- **Check moved references.** `test:repo-docs` and `test:repo-references` catch
  broken links, heading anchors and source references.

### Language and source data

Write documentation and historical explanations in English. Preserve the
original Chinese for character and lore content, MVU keys and literals, lookup
names, shipped protocol fixtures, remote business labels and `zh` interface copy.

Explain these values in English without renaming them. Keep the public URLs of
the [authoring guide](./apps/workshop/public/workshop/authoring-guide.md) and
[MVU field reference](./apps/workshop/public/workshop/mvu-fields.md) stable.

## License

The source code of Abyss of the Dao is licensed under the
[GNU AGPL-3.0-only](./LICENSE).

Technical documentation is licensed under
[CC BY 4.0](./docs/LICENSE).
