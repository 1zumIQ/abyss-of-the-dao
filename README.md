# DaoYuan maintenance guide

DaoYuan is a single-lockfile pnpm monorepo orchestrated by Turborepo. English is
the development language: code diagnostics, API messages, comments, specifications
and operational documentation use English. User-facing copy is localized in
English and Chinese; Chinese source game content remains catalog data.

| Workspace | Ownership |
| --- | --- |
| `apps/wiki` | Wiki and default zone |
| `apps/workshop` | `/workshop/**`; vinext on Cloudflare, Next.js on historical Vercel |
| `apps/scripts` | `/scripts/**` test zone, Widget runtime and explicit CDN release tooling |
| `apps/check-ip` | Independent `check-ip.mayuworld.com` service; no Multi-Zone rewrite |
| `packages/catalog` | Shared catalog domain, routes and protocols |
| `packages/catalog-data` | Inputs, generators, committed generated data and server loaders |
| `packages/ui`, `packages/config` | Shared UI primitives and engineering configuration |
| `packages/i18n` | Shared English/Chinese locale and message primitives |
| `tooling/*` | Non-deployed verification and local development tools |

Important data paths:

- Exact cards: `packages/catalog-data/data/cards/<coreVersion>/source.json`; see
  [card provenance and maintenance](./packages/catalog-data/data/cards/README.md).
- Wiki series: `packages/catalog-data/data/catalog/versions/<version>/{term-summaries.json,images.json,cover.png}`.
- Shared catalog inputs: `packages/catalog-data/data/catalog/{character-overrides.json,extraction-settings.json,image-assets.json}`.
- Permanent applause identity: `packages/catalog/src/applause/domain/character-registry.json`.
- Runtime generated catalog: `packages/catalog-data/generated/catalog/<version>`.
- Public registry: `packages/catalog-data/generated/public/applause-character-registry.json`.
- Ignored Scripts assets: `apps/scripts/public/scripts/<channel>/latest`.

Apps consume data through `@daoyuan/catalog-data/server` or other explicit exports,
without importing generated files directly or another app's source.

## Architecture and contracts

- [Documentation guide: current owners, decisions and historical evidence](./docs/README.md)
- [Project structure and module boundaries](./docs/architecture/project-structure.md)
- [Schema evolution and historical readers](./docs/architecture/schema-evolution.md)
- [Wiki Cloudflare runtime](./docs/architecture/wiki-cloudflare-runtime.md)
- [Workshop Cloudflare runtime](./docs/architecture/workshop-cloudflare-runtime.md)
- [Cloudflare Git deployment](./docs/architecture/cloudflare-git-deployment-spec.md)
- [Route-owned App Router boundaries](./docs/decisions/2026-07-28-route-owned-app-router-boundaries.md)
- [Monorepo, Turborepo and Multi-Zone ADR](./docs/decisions/2026-07-16-monorepo-turborepo-multi-zone.md)
- [Historical modular-monolith ADR](./docs/decisions/2026-07-15-modular-monolith.md)
- [Discord authentication](./docs/architecture/discord-auth-spec.md)
- [Capability-driven authentication ADR](./docs/decisions/2026-07-23-capability-driven-auth-flow.md)
- [Workshop content platform](./docs/architecture/workshop-content-platform.md)
- [Local configuration preview](./docs/architecture/workshop-local-configuration-preview.md)
- [Local preview and Registry Index ADR](./docs/decisions/2026-07-20-workshop-local-preview-and-registry-index.md)
- [Applause integration](./docs/guides/daoyuan-applause.md)
- [Applause iframe Widget contract](./docs/architecture/applause-iframe-widget-spec.md)
- [Gallery ordering](./docs/architecture/gallery-ordering-architecture.md)
- [Applause contract](./docs/architecture/applause-counter-spec.md)
- [Applause operations](./docs/operations/applause-counter-operations.md)
- [Production status monitoring](./docs/operations/status-monitoring.md)

## Local development

```bash
pnpm dev                         # All Cloudflare zones; ports 3000–3003
pnpm dev:cloudflare               # Explicit Cloudflare equivalent
pnpm dev:vercel                   # All linked Vercel zones
pnpm dev:wiki                     # Wiki only
pnpm dev:workshop:cloudflare      # Workshop Cloudflare runtime
pnpm dev:workshop:vercel          # Workshop Vercel runtime
pnpm dev:scripts                  # Scripts with its zone enabled
pnpm dev:check-ip                 # Check IP only
# Optional: DAOYUAN_DEV_PORT_OFFSET=1000 shifts all dev ports/origins (all Cloudflare zones)
```

Reuse matching listeners before startup; `X-Daoyuan-Zone` identifies zone/port
ownership. `dev:vercel` uses each app's linked Project and `vercel dev`. See the
[remote development runbook](./docs/operations/codex-cloud-development.md) for
Codex Cloud/Dot tooling and Preview configuration.

Workshop and Scripts fail closed unless their flags are exactly `true`. Wiki
also needs valid upstream origins to register local/historical rewrites. App
`.env.example` templates belong in the respective app's untracked `.env.local`.
The root template registers root build/tooling inputs; deployments do not inherit
it implicitly. Wiki/Workshop currently use Workers; Scripts remains Vercel-only.
Secrets belong to the owning provider or ignored local files.

| Purpose | Preview | Production |
| --- | --- | --- |
| Wiki public/auth/canonical | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| Workshop `PUBLIC_SITE_ORIGIN` | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| Historical Vercel `WORKSHOP_ZONE_ORIGIN` | `https://preview.workshop.daoyuan.mayuworld.com` | `https://workshop.daoyuan.mayuworld.com` |
| Scripts public/canonical | `https://preview.daoyuan.mayuworld.com` | `https://daoyuan.mayuworld.com` |
| Wiki/Scripts asset upstream | `https://preview.scripts.daoyuan.mayuworld.com` | `https://scripts.daoyuan.mayuworld.com` |

Cloudflare Production ingress routes `/workshop*` directly to Workshop. Wiki has
no Production `WORKSHOP_ZONE_ORIGIN`; that variable is for loopback composition
and historical Vercel. Enable/configure `SCRIPTS_ZONE_ORIGIN` only when proxying
Scripts. Each deployed Workshop/Scripts unit enables its own flag.

## Builds and validation

Build the opening creator from the root with an explicit Workshop origin:

```bash
pnpm build:character-creator --workshop-origin https://preview.daoyuan.mayuworld.com
```

Ignored `artifacts/character-creator/` contains importable Regex JSON, compiled
JS/CSS, `debug.html`, demo Vue runtime and `authoring-notes.md`. Repeated builds
overwrite matching files. Production requires the Production origin. Use
`--out-dir` or `--skip-debug` as needed; the default directory is outside public
assets and requires no Scripts zone. The command only builds locally. See the
[creator release runbook](./docs/operations/character-creator-release.md).

`pnpm build` and `pnpm build:cloudflare` build the Cloudflare target;
`pnpm build:vercel` builds its counterpart. They do not connect Redis, write R2
or release CDN assets. Vercel Wiki requires explicit nonempty
`NEXT_PUBLIC_ASSET_CDN_BASE_URL`, including each Preview/Production Project.

Before actual Wiki deployment, run `pnpm validate:runtime-env`. It follows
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
APPLAUSE_IP_HMAC_SECRET=<standard Base64; at least 32 decoded bytes>
KV_REST_API_URL=<HTTPS Redis REST URL>
KV_REST_API_TOKEN=<Redis REST token>
```

Historical Vercel uses `VERCEL_ENV`. Each app additionally configures public/
canonical origins, flags and upstreams from its own template. The explicitly
opt-in `pnpm test:redis:provider` uses an authorized disposable namespace.
Core checks include:

```bash
pnpm check
pnpm typecheck
pnpm lint
pnpm test
pnpm build:cloudflare
pnpm validate:module-boundaries
pnpm validate:catalog-versions
pnpm peers check
```

Run the narrowest relevant checks first. Husky pre-commit owns
`pnpm check:affected`; pre-push owns `pnpm verify:local`. The default gate runs
common checks, Cloudflare builds and artifact constraints, and Cloudflare HTTP
and production browser regressions. Wait for final exit status.

Vercel build and artifact checks are opt-in. Set `DAOYUAN_VERIFY_VERCEL=true`
in the repository root `.env.local` to append them to local verification;
missing values and values other than `true` leave them disabled. Shell values
override the file, including `false`. Only this switch is read from the root
file; unrelated variables are not exported to application commands.

```bash
pnpm verify:local                          # Common and Cloudflare verification
DAOYUAN_VERIFY_VERCEL=true pnpm verify:local # Also verify Vercel artifacts
pnpm verify:vercel                         # Explicit Vercel build/artifact checks
pnpm build:vercel                          # Explicit Vercel build only
```

Explicit Vercel commands always run regardless of the switch. Enable Vercel
verification when validating that target or preparing a Vercel release. This
local preference does not change remote deployment configuration. Pushes,
releases, remote writes and paid operations require explicit authorization.

## Agent-friendly Markdown

Build-time `DAOYUAN_ENABLE_AGENT_FRIENDLY` controls character/lore Markdown,
content negotiation and agent discovery. It accepts lowercase `true`/`false`,
defaulting to `true`; explicitly use `false` in Preview and `true` in Production.
When disabled, `/md/...`, `/sitemap.md` and `/llms.txt` return `404` and detail
URLs stop negotiating Markdown. This is not a secret.

## Adding a game version

The example uses `5.3.0` / `v53`. `VERSION_DEFINITIONS` in
`packages/catalog/src/versioning/definitions.ts` is the single version source:
`catalog` selects each Wiki series input, `catalogPolicy` owns publication/default/
latest-term policy, and `cards` owns exact identities and capabilities.

1. Save the complete exact card at `data/cards/5.3.0/source.json` and create series
   inputs `data/catalog/versions/v53/{term-summaries.json,images.json,cover.png}`
   under `packages/catalog-data`. Overrides, extraction settings and image
   sidecars remain shared catalog inputs.
2. Register exact SemVer cards oldest first, with names/aliases, series, reviewed
   Manifest profile/ancestry and character-pool/opening capabilities. Existing
   capabilities require no consumer version arrays or manual loader edits.
   New protocols/content differences still need implementation and review.
   Preserve old exact inputs/identities. Same-series patches retain the series key;
   update only its selected `coreVersion` (v54 currently selects 5.4.2).
3. Run `pnpm generate:versions` to generate Manifest/lazy imports/pools/opening
   projections, then `pnpm build:data` and `pnpm validate:catalog-versions`.
   Runtime uses `@daoyuan/catalog-data/server`; do not restore public datasets or
   `/api/datasets` compatibility paths. Review opening support per exact card.
4. Refresh `images.json` from the registered upstream snapshot (v53 uses
   `https://raw.githubusercontent.com/YttriumCarbide/Daoyuan/main/images.json`).
   Preserve its complete ImageIndex v2. Catalog projects character images into
   Character artifacts and sect images into exact-title Lore artifacts through
   the shared managed-image manifest. Required replaced images go in
   `$historyImages.<version>.<portraitType>.<character>` in overrides, after current
   images, ordered/deduplicated. Synchronize images and regenerate data.

```bash
pnpm sync:images:r2 --versions v53 --dry-run
pnpm sync:images:r2 --versions v53 --dry-run --verify-content
pnpm sync:images:r2 --versions v53
```

Dry-run reads/verifies target CDN objects without uploading or writing manifests.
Actual sync updates `image-assets.json`; `--force` re-encodes. Profile migrations
must inspect all registered versions and authorize actual R2 writes separately:

```bash
pnpm sync:images:r2 --all --dry-run
pnpm sync:images:r2 --all --dry-run --verify-content
pnpm sync:images:r2 --all
```

CDN sources verify their public reference closure with HEAD by default;
`--verify-content` downloads source/main/OG and verifies full SHA-256. Actual sync
and `sync:image:clean --apply` are distinct external writes. No build, CI or
deployment runs them automatically.

5. Generate/review summaries with `pnpm generate:term-summaries --version v53 --no-llm`
   or the explicitly authorized external-LLM variant without `--no-llm`.
   Output belongs to the series `term-summaries.json`; reviewed entries can be locked.
6. When publication is intended, add the series to `catalogPolicy.published` and
   run `pnpm validate:versions`. Change `default` or `termIndexLatest` only when
   explicitly required; both are independent and must be registered/published.
7. `pnpm build:script` generates only published version term indexes; latest uses
   `termIndexLatest`. Never commit `apps/scripts/public/scripts/*/latest/`.
8. Complete data/version/type/lint/test/script/site validation before authorized
   Preview and then Production releases:

```bash
pnpm release:script:preview --app-origin https://preview.daoyuan.mayuworld.com
pnpm release:script:prod
```

Cloudflare branch ownership is `dev-cf`→Preview and `main-cf`→Production. At the
recorded topology update, only Wiki/Workshop Preview Workers Builds projects
were connected to `dev-cf`; Production projects/triggers were not configured.
Resolve live deployment topology from checked-in architecture/configuration
before acting. Historical Vercel auto-builds only `dev`; all three app configs
disable `main` automatic Production deployment without stopping existing releases.
