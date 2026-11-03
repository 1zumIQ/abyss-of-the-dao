# Unified DaoYuan CLI for operations, deployment and acceptance

> Status: Accepted; revised on 2026-11-02.
>
> Implementation: In progress. Section 4 marks each command **Implemented** or
> **Planned**. Planned commands are target interfaces and are not registered in
> the CLI until their owner implements them.
>
> Decisions: [Unify operations, deployment and acceptance in one CLI](../../decisions/2026-11-02-workshop-cli-operator-authority.md),
> amended by [One `daoyuan` CLI for all development and agent operations](../../decisions/2026-11-03-daoyuan-cli-single-entry.md).

## 1. Goal and boundaries

Provide agents and CD with one unified CLI for deployment orchestration, post-deploy
acceptance, maintenance gate control, storage/WAF operations, and release management.
During delivery, an agent or CD pipeline must take an exact commit through Preview
verification and an authorized Production release without hand-assembling provider
commands, writing ad-hoc verification scripts, or clicking through browser UI.

The CLI is the single entry point for development and agent work. It replaces,
domain by domain, the operational scripts each App maintains today (`pnpm workshop:*`,
`db:*`, `sync:*`, WAF, storage and Sentry scripts) and then the development scripts
(`dev:*`, `build:data`, `generate:*`, `validate:*`, `audit:*`). Package scripts remain
only where something other than a person or agent calls them: per-package Turbo tasks,
the root `dev`, `build`, `test`, `check` and `verify:local` that CI and Git hooks run,
Workers Builds entrypoints, and build or test fixtures.

The architecture follows three operational rules:

1. **Two-tier command model:** High-level composite commands provide one-step happy
   paths for agents and CD, while granular subcommands expose each atomic step for
   agent debugging, partial execution and targeted retry upon failure.
2. **Implementation ownership:** The CLI owns the whole command surface: every
   command, contract and flag lives in its domains. Owners keep only thin operation
   adapters over their own libraries; the CLI never duplicates business logic or state
   machines. CI remains `pnpm check`; local pre-push hooks remain unchanged.
3. **Layering:** Every command is a registered path bound to exactly one operation of
   the layered contract in section 2.2.

## 2. Command architecture

The CLI is the `@daoyuan/ops-cli` workspace (`tooling/daoyuan-ops-cli`), run as
`pnpm -s daoyuan …` or directly through its `daoyuan` bin
(`node tooling/daoyuan-ops-cli/bin/daoyuan.mjs …`). Without `-s`, pnpm appends its own
lifecycle error line to stdout when a command exits non-zero. `@daoyuan/cli`
(`tooling/cli`) remains the shared tooling library and owns the operation and target
contracts that operations implement. It organizes capabilities into the following
primary domains:

| Domain | Purpose |
| --- | --- |
| `auth` | Manage operator bearer credentials, inspect resolved identity, and check provider CLI readiness. |
| `deploy` | Check Worker bundles, inspect deployed Worker versions, coordinate wait, and roll back. |
| `db` | Database preflight, migration execution, remote schema verification, and role bootstrapping. |
| `gate` | Read and modify user admission gates, maintenance flags, and feature switches. |
| `waf` | Zero-drift WAF planning, rule synchronization, and emergency stops. |
| `cache` | Invalidate edge CDN and application caches. |
| `storage` | Manage R2 bucket CORS, Script Review lifecycle rules, and Response Store retention. |
| `assets` | Verify, synchronize, and clean managed R2 image assets. |
| `creator` | Character creator artifact build, release orchestration, and granular draft/review/publish steps. |
| `scripts` | Scripts CDN asset build, publication, Cache Rules synchronization, and edge verification. |
| `notification` | Site-wide/personal notice publication, management, and post-deploy socket/voting smoke. |
| `sentry` | Check Sentry readiness and reconcile release tracking. |
| `verify` | Local gate execution, live endpoint probing, runtime env checks, cache smoke, package parity, and E2E suites. |
| `release` | Production release PR checks, PR merges, and end-to-end promotion orchestration. |
| `dev` | Run local App servers and previews (Planned; needs the streaming execution mode). |
| `build`, `check`, `test` | Builds, static checks and test suites over Turbo, reported as one envelope (Planned). |
| `data` | Catalog data builds, version artifacts and generated summaries (Planned). |
| `validate`, `audit` | Module boundaries, unused code, duplicates, change surface and dependency audits (Planned). |

### 2.1 Agent-friendly automation contract

Every automation command must adhere to strict machine-usability rules to conserve
agent context and token budget:

- **Token budget preservation:** Standard output emits exactly one compact JSON document
  (the result envelope) summarizing step results, timing, and actionable outcomes.
  Operation output, verbose logs, full diffs, downloaded payloads, and network traces
  are saved under `.daoyuan/runs/<id>/` in the repository root. The envelope provides
  repository-relative paths (`logPath`, `diffPath`, `artifactPath`) so agents only read
  details on demand. Every string the CLI writes is passed through the shared redactor.
- **One output format:** Output is always JSON. `--json` is accepted on every command
  for compatibility and has no effect. `--help` returns the same envelope with usage in
  `data`.
- **Strictly non-interactive:** Commands never read a TTY. Operations run with stdin
  closed; a command that takes a secret reads it only from piped stdin
  (`--token-stdin`) and refuses a TTY. Missing arguments, required logins, or
  unconfirmed destructive actions fail fast with a structured JSON error identifying the
  missing flags or prerequisites.
- **Actionable outcome and debug commands:** Results report `passed`, `failed`,
  `blocked`, or `manual_required`. On failure, the output identifies `failedStep`, the
  concrete diagnostic reason, and the exact granular subcommand (`debugCommand`) needed
  to inspect, debug, or retry that step. Usage errors are `failed` with
  `failedStep: "parse-arguments"`, the offending flags in `missing`, and
  `debugCommand: "daoyuan schema <command>"`.
- **Self-describing commands:** Every command provides `--help`, and
  `daoyuan schema <command…>` emits JSON Schema describing its flags, allowing LLM
  agents to introspect parameters without trial and error. `daoyuan schema` without a
  command lists every registered command.
- **Deterministic exit codes:**
  - `0`: Requested scope completely passed (`passed`).
  - `1`: Operation, verification or argument parsing failed (`failed`).
  - `2`: Missing credentials or blocked environment (`blocked`).
  - `3`: Manual interactive decision or gate required (`manual_required`). The
    status and exit code are reserved for the Planned `gate` and `release` approval
    steps; no registered operation returns it yet, and the SDK offers no helper for it
    until one does.
- **Write guards:** Mutating commands default to a read-only plan or verification and
  write only with `--apply`. Without it they report what would change and pass, and
  every mutating operation reports `applied` in `data`. Two deliberate exceptions:
  `auth login/logout` write only the operator's local credential file, and
  `verify smoke-revalidation` publishes one idempotent Registry Queue refresh trigger
  as part of the check.
- **Bounded execution:** Every operation has a deadline. On expiry the CLI stops the
  operation's process group and reports the last observed steps.
- **Registered means implemented:** Planned commands are not registered. An unknown
  command fails like any usage error; `manual_required` is never used for missing
  features.

### 2.2 Layers

| Layer | Owner | Responsibility | Must never |
| --- | --- | --- | --- |
| L1 Kernel | `@daoyuan/ops-cli` `src/kernel/` | Command registry, flag parsing, `--help`, `schema`, result envelope, run directory, exit codes, deadlines, operation worker supervision. | Contain business logic, call providers or name a domain. |
| L1 Domains | `@daoyuan/ops-cli` `src/domains/<domain>/` | `contract.ts` (every operation's id, flags, summary, `mutating`, deadline and implementing module), `commands.ts` (paths bound to contracts), CLI-owned operations; `index.ts` is the registry and `owners.ts` the owner list. | Import an owner workspace. |
| L2 Operation SDK | `@daoyuan/cli/operation` | `defineOperation`, operation context (logger, step recorder, artifact writer, deadline signal, command runner, target and credential resolvers), result and outcome errors. | Depend on the CLI package. |
| L2 Operation adapters | The owner: `<workspace>/tooling/ops/<command path>.ts` for Apps, `<workspace>/src/ops/<command path>.ts` for packages | `run(input, context)` over the owner's libraries, returning a structured result. | Declare contracts or flags, print to the console, read argv or env files, call `process.exit`, or read `process.cwd()`. |
| L3 Targets and credentials | `@daoyuan/cli/target`, `@daoyuan/cli/credentials` | Target names, App origins, environment file locations, provider credential sources and scrubbed child environments. | Validate domain meaning (owners keep their own configuration schemas). |
| L4 Providers | Existing owners (`@daoyuan/cloudflare-waf`, `@daoyuan/cli/sentry`, App Cloudflare/R2 clients, `pg`) | Provider I/O with an injected output sink. | Know about argv, envelopes or exit codes. |

Dependencies point downward only. Owner adapters import their contracts from
`@daoyuan/ops-cli/contracts/<domain>`; the CLI imports no owner, and nothing imports
the kernel.

- **Registration.** A command definition is a path bound to one contract, or, for a
  selector command (`--app`, `--scope`), to several. A contract's runtime names the
  owner workspace and the module implementing it, built by `implementedBy(owner, path)`
  so the module mirrors the command path. `schema` and `--help` load only contracts.
  The CLI's tests require every registered module to sit at its command path, load
  under its runtime and match its contract; the registry rejects two operations
  sharing a module.
- **Execution.** Each operation declares its runtime: the owning workspace, its module
  and the Node import conditions it needs. The CLI runs it in a forked worker whose
  working directory is that workspace, so the owner's tsconfig paths apply, with stdin
  closed and stdout/stderr piped into the redacted run log, so legacy output, inherited
  child stdio and `process.exit` cannot corrupt the envelope.
- **Migration of legacy scripts.** Moving a script into the CLI means declaring its
  contract in the domain, moving its logic into an owner adapter (or a CLI-owned
  operation for repository-wide work) and registering the command. The legacy package
  script, its root alias and its entrypoint (`main()`, argv parsing and the
  direct-invocation guard) are then removed; the owner's tooling file stays a library
  the operation imports.
- **Transition.** The operator entrypoints for
  `db preflight|migrate|verify-remote|bootstrap-admin|grant-role`,
  `waf plan|apply|emergency` (Workshop artifact, Wiki site; Cloudflare applause),
  `storage cors sync|lifecycle sync|response-store`, `deploy check` (all Apps) and
  `deploy rollback --app wiki`, `sentry reconcile`, `verify image-cache|smoke-revalidation`,
  `assets images sync|clean` and `scripts sync-rules|release` are removed: their
  package scripts (`db:preflight|migrate|verify-remote:*`, `db:bootstrap-admin`,
  `db:grant-*`, `sync:artifact:waf`, `set:artifact:waf-emergency`, `sync:site:waf`,
  `sync:*-cors:*`, `sync:script-review-lifecycle:*`, `retention`, `deploy:check:cloudflare:*`, `cf:check:*`, Check IP `cf:check` and root `deploy:check-ip:check`, `cf:rollback:*`, `sentry:release:reconcile`,
  `smoke:revalidation:*`, `sync:images:r2`, `sync:image:clean`, `sync:script:cdn-cache`,
  `release:script:*`) and their root aliases no longer exist.
  An operation may still call owner functions that log through an injected sink; the
  worker keeps that output in the run log. What remains as package scripts has no CLI
  command yet: builds and Worker deploy writes (`cf:build|upload|deploy:*`,
  `deploy:*cloudflare:*`, Workers Builds entrypoints) and `build:character-creator`
  for e2e fixtures that need an arbitrary loopback Workshop origin (`creator build`
  binds a deployment target). `publish:script`, `sync:script-review-sdk:*` and
  `validate:agent-friendly` became `scripts publish`, `storage review-sdk publish`
  and part of `verify env --app wiki`. The one-off rebaseline, Registry adoption and
  applause limiter migrations and the Vercel-only applause firewall and font upload
  scripts are deleted.
- **Shared helpers.** Zone, target environment file and Cloudflare account resolution
  belong to `@daoyuan/cli/target`; drift outcomes and artifact writing to
  `@daoyuan/cli/operation`; sanitized failure codes to `@daoyuan/cli/failure`. Owners
  do not re-implement them.

## 3. Operator authentication and permissions

The CLI authenticates machine requests using an environment-bound bearer token:

- `DAOYUAN_WORKSHOP_OPERATOR_TOKEN`: Secret token matching the target environment.
- `DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID`: Profile ID of an active administrator
  (server-side configuration).

### CLI credential management

```sh
# Implemented. Store operator token for the target environment (piped stdin only)
daoyuan auth login --target preview|production --token-stdin

# Implemented. Inspect the resolved credential and the server-verified operator identity
daoyuan auth whoami --target preview|production

# Implemented. Remove stored operator credentials
daoyuan auth logout --target preview|production

# Implemented. Check provider CLI readiness (GitHub gh, Cloudflare wrangler, Sentry auth)
daoyuan auth check
```

- `login` saves credentials in `$XDG_CONFIG_HOME/daoyuan/credentials.json`
  (default `~/.config/daoyuan/credentials.json`), created with mode 0600 inside a
  0700 directory, keyed by target. A file readable by group or others is refused.
  `DAOYUAN_WORKSHOP_OPERATOR_TOKEN` always takes precedence, so CD injects it via
  environment secrets without local state.
- `whoami` resolves the credential, queries `GET /workshop/api/operator/whoami` on the
  target's site origin (`TARGET_SITE_ORIGINS` in `@daoyuan/cli/target`), and reports the
  credential source and fingerprint, the verified administrator identity and the
  effective operator permissions. It fails when the server reports another environment.
  A rejected token (401), a configured Profile that is not an active administrator
  (403) and a target without the operator configuration (404) are `blocked`; an
  unreachable or failing server is `failed`.
- `logout` removes locally stored credentials and is idempotent.

### Server authorization

A minimal machine route adapter (`/workshop/api/operator/**`) validates the bearer token
using constant-time comparison and resolves the configured administrator Profile.
Verified machine requests gain scoped operator authority to perform cross-publisher
operations (Creator submissions/approvals, notification administration, gate/cache
management) attributed to the configured administrator with CLI audit provenance.
Infrastructure operations (Cloudflare Workers, WAF, R2 storage, Sentry) use their
respective provider credentials (e.g. Wrangler auth or API tokens) validated via `auth check`.

Implemented in Workshop:

- An `operator-machine` request class in the Workshop access proxy
  (`apps/workshop/src/platform/access/proxy.ts`) for `/workshop/api/operator` and its
  descendants. Like the maintenance routes it bypasses the session and admission gate
  but keeps the zone flag, so `gate set` can recover a closed gate. The adapter never
  reads cookies.
- One shared constant-time secret comparison, `@daoyuan/crypto/secret` (SHA-256
  digests compared with `timingSafeEqual`, plus exact `Bearer` parsing), used by the
  operator, maintenance and Production readiness transports.
- Server configuration `DAOYUAN_WORKSHOP_OPERATOR_TOKEN` (canonical Base64URL of at
  least 32 random bytes, distinct from every other machine secret) and
  `DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID` (a Profile UUID), parsed with Zod. Both are
  optional deployment variables; without a valid pair the adapter answers `404`.
- A Profile lookup by `profileId`
  (`@daoyuan/workshop-governance/identity/server/operator-profile`) that rereads the
  Profile and its role grants in a read-only transaction on every request and grants
  authority only to an active Profile with the `admin` role.
- `GET /workshop/api/operator/whoami`, a bodyless request without query parameters,
  returns `{ schemaVersion: 1, data: { environment, operator: { profileId,
  publisherId, roles }, permissions } }`. `permissions` is `["identity.read"]` until
  later operator routes add capabilities. Errors use `{ schemaVersion: 1, data: {
  code, message } }` with `401 UNAUTHORIZED`, `400 INVALID_REQUEST`,
  `403 OPERATOR_PROFILE_FORBIDDEN` or `503 SERVICE_UNAVAILABLE`.

Still Planned:

- An explicit, audited operator capability for cross-publisher MOD draft writes;
  today MOD draft mutation is bound to the package owner even for administrators.
- A forward-versioned audit envelope (and migration where needed) recording CLI
  provenance for package, review and notification actions.

## 4. Complete command reference

`--target` selects `preview` or `production`. Commands marked **Implemented** are
registered; **Planned** commands are not.

### 4.1 Deployment domain (`deploy`)

Used by CD and agents to coordinate, verify, and recover Cloudflare Workers Builds.

- **Implemented:**
  ```sh
  # Build and dry-run deploy an app's Worker bundle (a full prepare/build)
  daoyuan deploy check --target preview|production --app wiki|workshop|notifications

  # Roll back the Wiki Worker to a previously deployed version UUID
  daoyuan deploy rollback --target preview|production --app wiki --version VERSION_UUID [--apply]
  ```

- **Planned:**
  ```sh
  # Wait until all projects (wiki, workshop, check-ip, notifications) activate matching commit
  daoyuan deploy wait --target preview|production --commit COMMIT_SHA [--timeout 600]

  # Inspect active deployment IDs, active commit SHAs, and versions across apps
  daoyuan deploy status --target preview|production [--app wiki|workshop|check-ip|notifications]

  # Trigger deployment build for a specific app
  daoyuan deploy trigger --target preview|production --app wiki|workshop|check-ip|notifications [--commit <sha>]
  ```

  Rollback for the other Workers is Planned.

### 4.2 Database domain (`db`) — Implemented

Replaces the removed `db:preflight|migrate|verify-remote:*` and role-grant scripts.
The one-off `db:rebaseline:*` and `registry:adopt-current:*` operators and their
`env:run:*` wrapper are deleted.

```sh
# Check database connectivity, connection role, and unapplied migrations before deployment
daoyuan db preflight --target preview|production

# Report pending forward migrations; with --apply, run them in a transaction with advisory locking
daoyuan db migrate --target preview|production [--apply]

# Verify remote schema equivalence against local Drizzle migration lineage
daoyuan db verify-remote --target preview|production

# Bootstrap the first administrator from an existing publisher (dry run without --apply)
daoyuan db bootstrap-admin --target preview|production --publisher-id PUBLISHER_ID [--apply]

# Grant a role to an existing publisher (dry run without --apply)
daoyuan db grant-role --target preview|production --publisher-id PUBLISHER_ID --role admin|moderator [--apply]
```

Publishers are addressed by publisher ID; Workshop stores Discord subjects only as keyed
digests, so the CLI cannot address them by Discord user ID.

### 4.3 Admission gates and maintenance flags (`gate`) — Planned

Inspects and updates runtime access controls and maintenance modes through the Cloudflare
Flagship API with a provider credential; App code only evaluates flags.

```sh
# Inspect all admission flags (workshop-production-access, workshop-script-review, etc.)
daoyuan gate status --target preview|production

# Read specific flag state and evaluation fallback
daoyuan gate get --target preview|production --key workshop-production-access|workshop-script-review

# Enable or disable an admission gate (e.g. pause user access before migration)
daoyuan gate set --target preview|production --key workshop-production-access --state on|off [--apply]

# Simulate access evaluation for a given Discord user ID
daoyuan gate evaluate --target preview|production --key workshop-production-access --user-id DISCORD_USER_ID
```

### 4.4 WAF and security domain (`waf`) — Implemented

Plans, verifies, and syncs Cloudflare WAF rules, and provides emergency traffic stops.
WAF rules belong to the Cloudflare zone shared by Preview and Production, so `plan` and
`apply` take a scope and an optional zone instead of a target. The zone defaults to
`CLOUDFLARE_ZONE_ID`.

```sh
# Plan WAF changes; with --check, fails (exit 1) if drift exists (useful as a release gate)
daoyuan waf plan --scope site|applause|artifact [--zone-id <id>] [--check]

# Synchronize WAF rules against declared configurations (dry run without --apply)
daoyuan waf apply --scope site|applause|artifact [--zone-id <id>] [--apply]

# Toggle the environment's artifact emergency stop rule (dry run without --apply)
daoyuan waf emergency --target preview|production --scope artifact --state on|off [--zone-id <id>] [--apply]
```

An applause emergency stop is Planned.

### 4.5 Cache management domain (`cache`) — Planned

Controls edge and application cache invalidation across services.

```sh
# Purge edge CDN or internal application caches by tag or scope
daoyuan cache purge --target preview|production --scope cdn|registry|applause-rankings|all [--apply]
```

### 4.6 Storage and retention domain (`storage`) — Implemented

Manages R2 bucket policies and Response Store retention. Without `--apply`, `sync`
reports current state and drift.

```sh
# Inspect or sync bucket CORS configuration
daoyuan storage cors sync --target preview|production --scope private|public [--apply]

# Inspect or sync Script Review 90-day artifact lifecycle policy
daoyuan storage lifecycle sync --target preview|production [--apply]

# Plan or upload one Script Review SDK commit to the private bucket
daoyuan storage review-sdk publish --target preview|production --commit <sha> [--apply]

# Preview or apply Response Store retention (prefix cleanup of retired versions)
daoyuan storage response-store preview --app wiki|workshop --target preview|production [--plan <file>] [--retain <version-id,...>] [--max-pages <n>]
daoyuan storage response-store apply --plan <file> [--receipt <file>] [--apply]
```

Without `--plan`, `preview` writes the plan into the run directory and returns its path;
plan and receipt paths are relative to the repository root. Without `--apply`, `apply`
re-checks the plan against current deployments and reports what would be retired; it
fails when a planned version is no longer retired.

### 4.7 Managed assets domain (`assets`) — Implemented

Verifies, synchronizes, and cleans the R2 image assets referenced by the game catalog.
Images live in one bucket shared by every environment, so these commands take no target.

```sh
# Verify catalog image definitions against R2 objects and content (read-only)
daoyuan assets images verify (--versions <version,...> | --all)

# Upload missing image assets to R2 and update the catalog manifest (dry run without --apply)
daoyuan assets images sync (--versions <version,...> | --all) [--force] [--apply]

# Clean unreferenced images from R2 (dry run without --apply)
daoyuan assets images clean [--directory <prefix>] [--apply]
```

`verify` checks object content and therefore reads every selected image. `clean` uses
the shared `daoyuan` bucket and reads the account from `CLOUDFLARE_ACCOUNT_ID` or a
single-account Wrangler login.

### 4.8 Character Creator domain (`creator`)

Eliminates manual browser interactions for creator releases while providing step-by-step
debugging subcommands.

- **Implemented — artifact build:**
  ```sh
  # Build creator Regex artifact with target-bound workshop origin automatically injected
  daoyuan creator build --target preview|production [--out-dir <dir>] [--skip-debug]
  ```

- **Planned — composite release command:**
  ```sh
  # End-to-end: draft update, validation, submission, approval, wait, and artifact verification
  daoyuan creator release \
    --target preview|production \
    --package PACKAGE_ID \
    --entry-id ENTRY_ID \
    --version NEXT_VERSION \
    --artifact /path/to/character-creator.regex.json \
    --approve --wait
  ```

- **Planned — granular subcommands (require the operator route in section 3):**
  ```sh
  # Inspect current draft state, revision, and entry metadata
  daoyuan creator draft get --target <env> --package <id>

  # Update entry draft with local Regex artifact bytes without touching unrelated entries
  daoyuan creator draft update \
    --target <env> --package <id> --entry-id <id> \
    --artifact <path> [--request-id <uuid>]

  # Validate current draft revision against active ruleset and catalog
  daoyuan creator draft validate --target <env> --package <id>

  # Submit validated draft revision into submission queue
  daoyuan creator draft submit --target <env> --package <id> --expected-revision <rev>

  # Read submission details, validation report, and current review status
  daoyuan creator submission status --target <env> --submission-id <id>

  # Approve pending submission with operator authority
  daoyuan creator submission approve --target <env> --submission-id <id> [--note <text>]

  # Inspect publication progress and workflow state
  daoyuan creator publication status --target <env> --publication-id <id>

  # Wait for publication workflow to reach terminal state
  daoyuan creator publication wait --target <env> --publication-id <id> [--timeout 300]

  # Download signed .dymod, unbundle, and verify byte-for-byte equality with local artifact
  daoyuan creator publication verify --target <env> --package <id> --artifact <path>
  ```

### 4.9 Scripts and CDN domain (`scripts`)

Manages client Widget runtime artifacts, CDN promotion, and Cloudflare Cache Rules.
Cache Rules belong to the shared CDN zone, so `sync-rules` takes a zone, not a channel.

- **Implemented:**
  ```sh
  # Build script assets for selected channel (manifest timestamps derive from catalog data)
  daoyuan scripts build --channel preview|prod

  # Build and publish script assets to the CDN bucket (Preview-before-Production order; dry run without --apply)
  daoyuan scripts release --channel preview|prod [--app-origin <origin>] [--apply]

  # Publish the already built package, or promote an existing release to latest (dry run without --apply)
  daoyuan scripts publish --channel preview|prod [--app-origin <origin>] [--promote <release-id>] [--allow-dirty] [--apply]

  # Plan or sync Cloudflare Cache Rules for the CDN edge; --check fails on drift
  daoyuan scripts sync-rules [--zone-id <id>] [--check | --apply]
  ```

  Without `--apply`, `release` reports the plan, including blockers such as a dirty tree
  for `prod` or missing Sentry credentials, and builds nothing. `release` runs the same
  publish in process; `publish` alone serves a rebuilt package and historical promotion.

- **Planned:**
  ```sh
  # Verify public CDN latest assets, content-types, cache headers, and trust root bytes
  daoyuan scripts verify --channel preview|prod
  ```

### 4.10 Notification domain (`notification`) — Planned

Manages administrative notices and automated post-deployment socket smoke tests. Requires
the operator route in section 3.

```sh
# List active site-wide and personal notifications
daoyuan notification list --target preview|production

# Read notification detail and current revision
daoyuan notification get --target preview|production --id NOTICE_UUID

# Publish site-wide or personal notification
daoyuan notification publish \
  --target preview|production \
  --audience site|personal \
  --title "Notice Title" \
  --body "Notice body markdown" \
  [--recipient DISCORD_USER_ID] [--poll <path/to/poll.json>]

# Remove notification idempotently using expected content revision
daoyuan notification remove --target preview|production --id NOTICE_UUID --expected-revision <rev>

# Post-deploy socket & ballot smoke: test private notice delivery, voting, isolation, and cleanup
daoyuan notification smoke --target preview|production [--cleanup]
```

### 4.11 Sentry tracking domain (`sentry`)

Ensures release tracking is consistent across builds and deployments. Each target has one
Sentry project shared by its Apps.

- **Implemented:**
  ```sh
  # Reconcile release metadata after a deployment succeeded but Sentry recording failed (dry run without --apply)
  # VERSION_ID is a Worker version UUID or a Scripts release ID
  daoyuan sentry reconcile \
    --target preview|production \
    --version VERSION_ID \
    --commit COMMIT_SHA \
    --deployed-at ISO_TIMESTAMP \
    [--apply]
  ```

- **Planned:**
  ```sh
  # Verify Sentry authentication, project access, and release pipeline readiness
  daoyuan sentry check --target preview|production
  ```

### 4.12 Verification domain (`verify`)

Standardizes all pre-deploy and post-deploy checks so agents never need to write custom
verification scripts.

- **Implemented:**
  ```sh
  # Run full local pre-push verification gate (pnpm verify:local wrapper)
  daoyuan verify local

  # Validate the Wiki's locally loaded runtime environment files (format/presence, no values printed),
  # including the DAOYUAN_ENABLE_AGENT_FRIENDLY flag
  daoyuan verify env --app wiki

  # Image delivery cache probe (verifies WebP delivery and CF-Cache-Status for images)
  daoyuan verify image-cache --origin <origin> --image-url <url>

  # Smoke test SSR page revalidation and edge caching. Publishes one idempotent Registry
  # Queue refresh trigger; optionally scoped to one request and page/control pair
  daoyuan verify smoke-revalidation --target preview|production [--request <uuidv7> --page <path> --control <path>]
  ```

- **Planned:**
  ```sh
  # Complete post-deploy acceptance against active environment
  daoyuan verify preview --commit COMMIT_SHA [--wait]

  # Probe live endpoint health, zone routing headers, and version headers across all zones
  daoyuan verify endpoints --target preview|production

  # Automated Cache-Hit smoke: double-request probe measuring edge cache status
  # (CF-Cache-Status: HIT, Age, Cache-Control, ETag) across key static and API routes
  daoyuan verify cache-hit --target preview|production [--scope static|registry|api|all]

  # Single-URL edge cache probe and diagnostic
  daoyuan verify cache-probe --url <https://example.com/target-resource>

  # Download deployed package, verify Ed25519 signature, unbundle .dymod, and compare
  # internal Regex/Manifest bytes against local built artifact
  daoyuan verify package \
    --target preview|production \
    --package PACKAGE_ID \
    --artifact /path/to/character-creator.regex.json

  # Run a specific deployed post-deploy E2E suite against read-back active origins
  daoyuan verify suite \
    --target preview|production \
    --suite notifications|routing|creator
  ```

### 4.13 Production release domain (`release`) — Planned

Automates the production promotion flow across Git, Workers, CDN, gates, and verification.

- **Composite release command:**
  ```sh
  # End-to-end: check prerequisites, merge release PR, wait for workers, release scripts, and verify
  daoyuan release --pr RELEASE_PR_NUMBER --expected-head COMMIT_SHA --wait
  ```

- **Granular subcommands:**
  ```sh
  # Inspect release PR status, mergeability, and matching CI check runs
  daoyuan release pr check --pr RELEASE_PR_NUMBER [--expected-head <sha>]

  # Execute atomic merge of approved release PR from dev-cf to main-cf
  daoyuan release pr merge --pr RELEASE_PR_NUMBER --expected-head COMMIT_SHA [--apply]
  ```

## 5. Agent failure recovery pattern

When a composite command fails, agents follow a structured debugging path without
resorting to temporary script creation:

1. **Inspect structured error:** Read `failedStep` and `debugCommand` from the JSON
   output, and `logPath` only when the reason is insufficient.
2. **Execute granular command:** Run the specific diagnostic subcommand (e.g.,
   `daoyuan db preflight`, `daoyuan waf plan --check`, or `daoyuan storage cors sync`)
   to inspect the raw rejection, drift, or diff.
3. **Remediate and resume:** Correct the input or conflict and resume either by
   calling the next atomic subcommand or re-running the composite command with
   existing operation/request IDs for idempotent replay.

## 6. Dedicated Agent Skill (`daoyuan-cli`)

To ensure any AI agent can operate this CLI effectively without trial-and-error,
a dedicated skill (`.agents/skills/daoyuan-cli/SKILL.md`) is maintained as part of
the delivery tooling:

- **Automatic activation:** Loads whenever a task involves deployment, acceptance,
  release orchestration, Creator publishing, WAF sync, or maintenance gates.
- **Operating playbooks:**
  - Happy-path decision tree for routine delivery (`verify local` → `verify preview` → `release`).
  - Creator release procedure: instructions to use `daoyuan creator build` and
    `daoyuan creator release`, explicitly forbidding browser automation or manual script creation.
  - JSON output handling: how to parse `failedStep` and run `debugCommand` on failures.
- **Supersedes legacy guidelines:** Replaces outdated instructions in
  `daoyuan-preview-acceptance` that instructed agents to manually use in-app browsers,
  write custom fetch loops, or manually execute scattered `pnpm` scripts.

## 7. Implementation phases

1. **Layering and CLI foundation (Implemented):** L2/L3 contracts in `@daoyuan/cli`,
   the `@daoyuan/ops-cli` executable (registry, parsing, `--help`, `schema`, envelope,
   run directory, worker supervision), and `auth login/logout/whoami/check`.
2. **Existing capabilities as operations (Implemented):** Move the existing scripts for
   `db`, `waf`, `storage`, `assets images`, `scripts build/release/sync-rules`,
   `creator build`, `deploy check/rollback`, `sentry reconcile` and
   `verify local/env/image-cache/smoke-revalidation` into owner operations.
3. **Operator route (Implemented):** Workshop `/workshop/api/operator/**` (section 3) and
   the server-backed `auth whoami`. The audited cross-publisher MOD draft capability
   and the CLI audit envelope remain Planned.
4. **Deploy and gate primitives:** `deploy status/wait/trigger`, rollback for every
   Worker, and `gate status/get/set/evaluate`.
5. **Verify, cache and notification primitives:** `verify endpoints/cache-hit/cache-probe/package/suite`,
   `cache purge`, and `notification *`.
6. **Creator and release orchestration:** Granular Creator commands, `creator release`,
   `scripts verify`, `sentry check`, `release pr check/merge`, the composite `release`
   pipeline, and `verify preview`.
7. **Skill and CD integration:** Create `.agents/skills/daoyuan-cli/SKILL.md`
   (Implemented, with the runbooks and `daoyuan-preview-acceptance` pointing at the
   CLI) and wire GitHub Actions release workflows to invoke `daoyuan release`
   non-interactively using secret injection (Planned).
8. **Legacy script retirement (Implemented):** The operator package scripts, root
   aliases and entrypoints covered by registered commands are deleted (section 2.2,
   Transition).
9. **Single-package command surface (Implemented):** Kernel and domains layout;
   contracts move from owners into `src/domains/<domain>/contract.ts`; adapters sit at
   their command path under each owner's ops root; owners drop their `./ops/*` exports
   and the CLI drops its dependencies on owners; `deploy check --app check-ip`.
10. **Development domains:** the streaming execution mode, then `dev`, `build`,
    `check`, `test`, `data`, `validate` and `audit`, each retiring the root and package
    scripts it replaces. Root `dev`, `build`, `test` and `check` stay for CI and hooks.
11. **Remaining operational scripts:** `scripts publish` (with `--promote`) and an
    in-process `scripts release` build, `creator build` with a loopback origin,
    `db rebaseline`, `registry adopt`, the Script Review SDK upload, Worker deploy
    writes, and retirement of one-off migrations and historical Vercel scripts.
12. **One implementation per concern:** env file, credential and argv handling
    collapse into the SDK; legacy `main()` entrypoints are removed; `@daoyuan/cli`
    folds into the CLI package once no owner library imports it.
13. **Documentation sweep:** runbooks, READMEs and skills name `daoyuan` commands only;
    superseded decisions are marked.

### 7.1 Tooling layout cleanup (Implemented)

The kernel, domains and adapters (L1–L2) are in place, but `apps/*/tooling` still
mixes operation libraries, build hooks, test fixtures, one-off scripts and a few
runtime modules, with no rule for what goes where. Deploy and WAF helpers are
duplicated across Apps, and the import checks do not cover `tooling/**`. This
cleanup gives each App's tooling a fixed layout and one implementation per concern.
It runs alongside phases 11 and 12.

**Target layout.** Every `apps/<app>/tooling/` has only these top-level kinds:

| Directory | Holds | Must never |
| --- | --- | --- |
| `ops/` | Operation adapters at their command path | Contain logic beyond wiring the owner's libraries |
| `<domain>/` | Libraries `ops/` calls (`database`, `firewall`, `storage`, …) | Have a `main()`, read argv or run as a package script |
| `build/` | Vite plugins, code generation, Workers Builds and wrangler hooks | Be imported by `ops/` other than deploy hooks |
| `testing/` | Vitest setup, browser fixtures and specs, e2e entries | Be imported by non-test code |

A file that fits none of these becomes a CLI command, moves to a package, or is
deleted. Runtime code with a persisted or cross-process contract belongs to a
package. `database/node-database.ts` stays, as recorded in
[Capability ownership](../../architecture/capability-package-boundaries.md).

**Steps.** All eight steps ship with the single-entry branch, in one commit each for
steps 1–4, 5–6 and 7–8.

1. **Naming and dead code (Implemented).**
   - The `cdn` → `scripts` rename is complete: operation ids, contract exports and
     test names.
   - An operation id is its owner followed by its command path, for example
     `workshop.storage.cors.sync` for `storage cors sync`. The registry test enforces
     this. User-facing selector values such as `--app notifications` are unchanged.
   - The Turborepo remote cache overrides moved from the CLI library to
     `tooling/turbo-cache/wrangler.jsonc`.
   - [Project structure](../../architecture/project-structure.md) lists
     `daoyuan-ops-cli`.

   No change was needed for the rest:
   - The kernel already redacts every envelope string.
   - The `tooling/{e2e,…}/**` Turbo exclusions are package-relative and still match
     App tooling.
   - `http/registry-query-cost.bench.ts` is a maintained manual benchmark.
2. **Retire the remaining duplicate scripts (Implemented).** `validate:runtime-env`
   duplicated `verify env --app wiki`, so it is gone:
   - its Wiki script, root alias, Turbo task and `main()` are removed;
   - it is on the retired list in `tooling/verification/tests/package-scripts.test.ts`.

   `build:script` stays. It is a Turbo task, a step `scripts release` runs, and a
   command preserved by the
   [multi-zone decision](../../decisions/2026-07-16-monorepo-turborepo-multi-zone.md).
3. **One implementation per deploy concern.**
   - **WAF (not pursued).** The shared part of the two `waf/sync.ts` adapters is
     about a dozen lines, and it returns operation results. Moving it into
     `@daoyuan/cloudflare-waf` would make an L4 provider depend on the SDK, so each
     App keeps its own adapter.
   - **Workers Builds (Implemented).** `@daoyuan/workers-builds` (`tooling/workers-builds`)
     is the one implementation of:
     - the generated `dist/server/wrangler.json` read;
     - artifact path containment and the built-artifact assertion;
     - the deploy and upload arguments;
     - the application-variable scrub;
     - the isolated Wrangler build and publish environments.

     Wiki and Check IP Workers Builds and the Notification Worker check environment
     use it. `deploy check --app check-ip` now asserts the built artifact before its
     dry run. This resolves PROGRESS D3.
   - **Not shared.** The two `run-wrangler.ts` copies, the Workshop Cloudflare provider
     and the four `deploy check` adapters stay separate. Their build inputs, target
     selection and verification differ. Workshop's artifact containment has its own
     semantics: it rejects an empty path and any `..`-prefixed name.
4. **Apply the target layout (Implemented).** Each move also updated every
   reference to the old path:
   - verification tests and `knip.config.ts`;
   - Vitest includes, Turbo inputs and Playwright configs;
   - e2e specs and docs.

   The import policy's separate browser-fixture rule is gone, because
   `tooling/testing/` covers it.
   - **Scripts (Implemented):** the flat files are split into:
     - `build/`: asset, zone and Creator builds, the loader variant and the zod shim;
     - `release/`: release, publish, outcome, manifest codec and release UI;
     - `cdn/`: cache rules, delivery and Cloudflare auth;
     - `env/`: tooling and release environment loading.
   - **Wiki (Implemented):**
     - `platform`, `performance`, `vinext`, `catalog` and the Workers Builds hook
       moved to `build/`;
     - `browser-fixtures` moved to `testing/`.
   - **Workshop (Implemented):**
     - the build boundaries plugin and the Workers Builds hook moved to `build/`;
     - `browser-fixtures`, `browser-tests`, `e2e` and `http` moved to `testing/`.

     `environment/` stays whole: its development runtime shares the environment
     reader that operations and deployment use. The `performance/` profiling
     scripts wait for step 6.
5. **Runtime code out of tooling (not pursued).** `script-release-manifest.ts` is not
   runtime code. Only the Scripts build, publish and CDN tooling and the Scripts
   streaming e2e harness read it, so it stays a `release/` library. The frozen-schema
   test pins its versions where it is.
6. **Remaining scripts become commands (Implemented).**
   - `publish:script` became `scripts publish` (with `--promote`). `scripts release`
     now runs the same publish in process rather than through a child `pnpm`.
   - `sync:script-review-sdk:*` became `storage review-sdk publish`.
   - `validate:agent-friendly` is now a `verify env --app wiki` issue.
   - These were deleted after use or with their Vercel target:
     - the rebaseline operators, their PostgreSQL 17 verifier and the `env:run:*`
       wrapper;
     - Registry history adoption and the Registry modules only it used;
     - the applause global-limiter migration;
     - the Vercel applause firewall sync;
     - the Vercel Blob font upload.

     The applause fence check in `@daoyuan/applause` stays.
   - The remaining entry files moved:
     - Workers Builds, `run-wrangler`, deployment, Cloudflare source and development
       launchers to `build/`;
     - the Workshop profilers and the Redis provider test runner to `testing/`.

   No `<domain>/` library keeps a `main()`.
7. **Enforce the layout (Implemented).**
   - `tooling/verification/tests/tooling-layout.test.ts` pins each App's top-level
     tooling directories to `ops`, `build`, `testing` and its registered domain
     libraries, and rejects a `main()` or `process.argv` in a domain library. It also
     checks imports across `apps/*` and `tooling/**`:
     - Only an App's own operations and tests import its `tooling/ops/**`.
     - App operations import only their App's tooling, `@daoyuan/cli` and their
       contract. Of the operations, only deploy operations and the commands that
       build reach `build/`.
     - Only tests import `tooling/testing/**`. The error-page dev preview is the one
       exception, because it serves those fixtures for manual review.
     - `src/domains` imports only the CLI package, `@daoyuan/cli` and Zod.
   - Workshop and Wiki WAF sync and the migration plan moved behind their App
     libraries, so no operation imports a provider package directly.
   - `daoyuan-ops-cli` and `response-store` gain `module-boundaries.ts` and join the
     boundary graph. The CLI exports one entry per contract that owners import,
     instead of a `./contracts/*` wildcard. Its domains import those contracts by
     their package names.
   - `tooling/{cli,daoyuan-ops-cli,response-store,workers-builds}` join type-aware
     lint.
   - Every run now compares the implementation with the registered contract (input
     schema and `mutating`) and refuses to start on a mismatch. Before, only the
     probe made that comparison.
8. **SDK consolidation (phase 12, partly implemented).**
   - The `cac` parser and `@daoyuan/cli/parse` are removed. The two remaining
     build-time generators use `node:util` `parseArgs`.
   - `manual_required` stays a reserved status with exit code 3 for the Planned
     `gate` and `release` approval steps. The unused `manualRequired()` helper is
     removed until a command needs it.
   - **Fold not pursued.** Phase 12 folds `@daoyuan/cli` into the CLI package only
     once no owner library imports it. Workers Builds hooks, Vite configs, the
     Workshop deploy provider and the Scripts release import
     `@daoyuan/cli/command|failure|sentry`. Folding would make build tooling depend
     on the operator executable, so the SDK stays its own package.

## References

- [Current commands and verification](../../../README.md).
- [Capability ownership](../../architecture/capability-package-boundaries.md).
- [Current GitHub check workflow decision](../../decisions/2026-10-20-github-check-workflow.md).
- [Creator build and release](../../operations/character-creator-release.md).
- [Notifications and polls](../../architecture/site-notifications-and-polls.md).
- [Workers Builds triggers and ownership](../../architecture/cloudflare-workers-builds-runtime.md).
