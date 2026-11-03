# Unified DaoYuan CLI for operations, deployment and acceptance

> Status: Proposed; revised on 2026-11-02.
>
> Implementation: Not started. All commands below are target interfaces.
> This change updates the specification and ADR only.
>
> Decision: [Unify operations, deployment and acceptance in one CLI](../../decisions/2026-11-02-workshop-cli-operator-authority.md).

## 1. Goal and boundaries

Provide agents and CD with one unified CLI for deployment orchestration, post-deploy
acceptance, maintenance gate control, storage/WAF operations, and release management.
During delivery, an agent or CD pipeline must take an exact commit through Preview
verification and an authorized Production release without hand-assembling provider
commands, writing ad-hoc verification scripts, or clicking through browser UI.

The architecture follows two operational rules:

1. **Two-tier command model:** High-level composite commands provide one-step happy
   paths for agents and CD, while granular subcommands expose each atomic step for
   agent debugging, partial execution and targeted retry upon failure.
2. **Implementation ownership:** The CLI exposes existing application capabilities,
   test suites, build outputs and runbooks. It delegates to existing owners rather
   than duplicating business logic or state machines in tooling. CI remains
   `pnpm check`; local pre-push hooks remain unchanged.

## 2. Command architecture

The CLI entrypoint is `@daoyuan/cli` (`daoyuan` / `pnpm daoyuan`). It organizes
capabilities into the following primary domains:

| Domain | Purpose |
| --- | --- |
| `auth` | Manage operator bearer credentials and inspect resolved identity/permissions. |
| `deploy` | Inspect deployed Worker versions, trigger builds, coordinate wait, and roll back. |
| `db` | Database preflight, migration execution, remote schema verification, and role bootstrapping. |
| `gate` | Read and modify user admission gates, maintenance flags, and feature switches. |
| `waf` | WAF rule status, zero-drift planning, rule synchronization, and emergency stops. |
| `cache` | Invalidate edge CDN and application caches, and trigger targeted cache purges. |
| `storage` | Manage R2 bucket CORS, Script Review lifecycle rules, and Response Store retention. |
| `assets` | Verify, synchronize, and clean managed R2 image assets and fonts. |
| `creator` | Character creator artifact build, release orchestration, and granular draft/review/publish steps. |
| `scripts` | Scripts CDN asset build, publication, Cache Rules synchronization, and edge verification. |
| `notification` | Site-wide/personal notice publication, management, and post-deploy socket/voting smoke. |
| `sentry` | Check Sentry project readiness and reconcile release tracking across apps. |
| `verify` | Local gate execution, live endpoint probing, runtime env checks, cache-hit smoke, package parity, and E2E suites. |
| `release` | Production release PR checks, PR merges, and end-to-end promotion orchestration. |

### 2.1 Agent-friendly automation contract

Every automation command must adhere to strict machine-usability rules to conserve
agent context and token budget:

- **Token budget preservation:** Standard output emits exactly one compact JSON document
  summarizing step results, timing, and actionable outcomes. Verbose logs, full diffs,
  downloaded package payloads, and network traces must be saved to local files under
  `.daoyuan/runs/<id>/`. The JSON output provides relative paths (`logPath`, `diffPath`,
  `artifactPath`) so agents only read details on demand.
- **Strictly non-interactive:** Commands must never block or wait on interactive TTY
  prompts (such as readline or stdin confirmations). Missing arguments, required logins,
  or unconfirmed destructive actions must fail fast with a structured JSON error
  identifying the missing flags or prerequisites.
- **Actionable outcome and debug commands:** Results report `passed`, `failed`,
  `blocked`, or `manual_required`. On failure, the output must identify `failedStep`,
  the concrete diagnostic reason, and the exact granular subcommand (`debugCommand`)
  needed to inspect, debug, or retry that specific step.
- **Self-describing commands:** Every command provides standardized `--help`, and
  supports `daoyuan schema <subcommand>` to emit JSON Schema describing its arguments,
  allowing LLM agents to introspect flags and parameters without trial and error.
- **Deterministic exit codes:**
  - `0`: Requested scope completely passed (`passed`).
  - `1`: Operation or verification failed (`failed`).
  - `2`: Missing credentials or blocked environment (`blocked`).
  - `3`: Manual interactive decision or gate required (`manual_required`).
- **Bounded execution:** Commands wait internally with timeouts and report the last
  observed state if a deadline expires.

## 3. Operator authentication and permissions

The CLI authenticates machine requests using an environment-bound bearer token:

- `DAOYUAN_WORKSHOP_OPERATOR_TOKEN`: Secret token matching the target environment.
- `DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID`: Profile ID of an active administrator.

### CLI credential management

```sh
# Store operator token for the target environment
daoyuan auth login --target preview|production [--token-stdin]

# Inspect active authentication, administrator Profile, and effective operator permissions
daoyuan auth whoami --target preview|production [--json]

# Remove stored operator credentials
daoyuan auth logout --target preview|production

# Check provider CLI readiness (GitHub gh, Cloudflare wrangler, Sentry auth)
daoyuan auth check
```

- `login` saves credentials in a user-private configuration file outside the repository.
  CD workflows inject `DAOYUAN_WORKSHOP_OPERATOR_TOKEN` via environment secrets
  without local state.
- `whoami` queries the target server and returns the verified administrator identity,
  effective operator permissions, and target environment status.
- `logout` removes locally stored credentials.

### Server authorization

A minimal machine route adapter (`/workshop/api/operator/**`) validates the bearer token
using constant-time comparison and resolves the configured administrator Profile.
Verified machine requests gain scoped operator authority to perform cross-publisher
operations (Creator submissions/approvals, notification administration, gate/cache
management) attributed to the configured administrator with CLI audit provenance.
Infrastructure operations (Cloudflare Workers, WAF, R2 storage, Sentry) use their
respective provider credentials (e.g. Wrangler auth or API tokens) validated via `auth check`.

## 4. Complete command reference

### 4.1 Deployment domain (`deploy`)

Used by CD and agents to coordinate, verify, and recover Cloudflare Workers Builds.

- **Composite command:**
  ```sh
  # Wait until all projects (wiki, workshop, check-ip, notifications) activate matching commit
  daoyuan deploy wait --target preview|production --commit COMMIT_SHA [--timeout 600] [--json]
  ```

- **Granular subcommands:**
  ```sh
  # Inspect active deployment IDs, active commit SHAs, and versions across apps
  daoyuan deploy status --target preview|production [--app wiki|workshop|check-ip|notifications] [--json]

  # Dry-run check deployment configurations and Wrangler bundles
  daoyuan deploy check --target preview|production [--app <app>] [--json]

  # Trigger deployment build for a specific app
  daoyuan deploy trigger --target preview|production --app wiki|workshop|check-ip|notifications [--commit <sha>]

  # Roll back an app to a previously deployed Worker version UUID
  daoyuan deploy rollback --target preview|production --app wiki|workshop|check-ip|notifications --version VERSION_UUID [--dry-run] [--json]
  ```

### 4.2 Database domain (`db`)

Replaces scattered `pnpm workshop:xxx` database scripts with unified CLI operations.

```sh
# Check database connectivity, connection role, and unapplied migrations before deployment
daoyuan db preflight --target preview|production [--json]

# Execute pending forward migrations in transaction with advisory locking
daoyuan db migrate --target preview|production [--json]

# Verify remote schema equivalence against local Drizzle migration lineage
daoyuan db verify-remote --target preview|production [--json]

# Bootstrap administrator account in target environment
daoyuan db bootstrap-admin --target preview|production --subject-id DISCORD_USER_ID

# Grant administrative role to an existing publisher profile
daoyuan db grant-role --target preview|production --subject-id DISCORD_USER_ID --role admin|moderator
```

### 4.3 Admission gates and maintenance flags (`gate`)

Inspects and updates runtime access controls and maintenance modes without editing raw Cloudflare KV/Flagship settings.

```sh
# Inspect all admission flags (workshop-production-access, workshop-script-review, etc.)
daoyuan gate status --target preview|production [--json]

# Read specific flag state and evaluation fallback
daoyuan gate get --target preview|production --key workshop-production-access|workshop-script-review [--json]

# Enable or disable an admission gate (e.g. pause user access before migration)
daoyuan gate set --target preview|production --key workshop-production-access --state on|off [--json]

# Simulate access evaluation for a given Discord user ID
daoyuan gate evaluate --target preview|production --key workshop-production-access --user-id DISCORD_USER_ID [--json]
```

### 4.4 WAF and security domain (`waf`)

Plans, verifies, and syncs Cloudflare WAF rules, and provides emergency traffic stops.

```sh
# Inspect current WAF rule statuses and fingerprints across surfaces
daoyuan waf status --target preview|production [--scope site|applause|artifact] [--json]

# Plan WAF changes; with --check, exits non-zero if drift exists (useful as a release gate)
daoyuan waf plan --target preview|production [--scope site|applause|artifact] [--check] [--json]

# Synchronize WAF rules against declared configurations
daoyuan waf apply --target preview|production [--scope site|applause|artifact] [--json]

# Toggle emergency WAF stop rule (e.g. stop abusive applause or artifact traffic)
daoyuan waf emergency --target preview|production --scope applause|artifact --state on|off [--apply] [--json]
```

### 4.5 Cache management domain (`cache`)

Controls edge and application cache invalidation across services.

```sh
# Purge edge CDN or internal application caches by tag or scope
daoyuan cache purge --target preview|production --scope cdn|registry|applause-rankings|all [--json]
```

### 4.6 Storage and retention domain (`storage`)

Manages R2 bucket policies and database/KV retention.

```sh
# Inspect or sync bucket CORS configuration
daoyuan storage cors status --target preview|production --scope private|public [--json]
daoyuan storage cors sync --target preview|production --scope private|public [--apply] [--json]

# Inspect or sync Script Review 90-day artifact lifecycle policy
daoyuan storage lifecycle status --target preview|production [--json]
daoyuan storage lifecycle sync --target preview|production [--apply] [--json]

# Preview or apply Response Store retention (prefix cleanup of retired versions)
daoyuan storage response-store preview --app wiki|workshop --target preview|production [--plan <file>] [--json]
daoyuan storage response-store apply --plan <file> [--json]
```

### 4.7 Managed assets domain (`assets`)

Verifies, synchronizes, and cleans R2 image and font assets.

```sh
# Verify consistency between catalog definitions and R2 image assets (dry-run by default)
daoyuan assets images verify --versions <version>|[--all] [--json]

# Upload missing image assets to R2 and update catalog manifest (requires --apply)
daoyuan assets images sync --versions <version>|[--all] [--force] [--apply] [--json]

# Clean unreferenced images from R2 (dry-run by default; requires --apply to delete)
daoyuan assets images clean [--directory <prefix>] [--apply] [--json]

# Upload font assets to storage
daoyuan assets font upload --target preview|production [--apply] [--json]
```

### 4.8 Character Creator domain (`creator`)

Eliminates manual browser interactions for creator releases while providing step-by-step
debugging subcommands.

- **Artifact build:**
  ```sh
  # Build creator Regex artifact with target-bound workshop origin automatically injected
  daoyuan creator build --target preview|production [--out-dir <dir>] [--skip-debug]
  ```

- **Composite release command:**
  ```sh
  # End-to-end: draft update, validation, submission, approval, wait, and artifact verification
  daoyuan creator release \
    --target preview|production \
    --package PACKAGE_ID \
    --entry-id ENTRY_ID \
    --version NEXT_VERSION \
    --artifact /path/to/character-creator.regex.json \
    --approve --wait [--json]
  ```

- **Granular subcommands (debugging and manual stepping):**
  ```sh
  # Inspect current draft state, revision, and entry metadata
  daoyuan creator draft get --target <env> --package <id> [--json]

  # Update entry draft with local Regex artifact bytes without touching unrelated entries
  daoyuan creator draft update \
    --target <env> --package <id> --entry-id <id> \
    --artifact <path> [--request-id <uuid>] [--json]

  # Validate current draft revision against active ruleset and catalog
  daoyuan creator draft validate --target <env> --package <id> [--json]

  # Submit validated draft revision into submission queue
  daoyuan creator draft submit --target <env> --package <id> --expected-revision <rev> [--json]

  # Read submission details, validation report, and current review status
  daoyuan creator submission status --target <env> --submission-id <id> [--json]

  # Approve pending submission with operator authority
  daoyuan creator submission approve --target <env> --submission-id <id> [--note <text>] [--json]

  # Inspect publication progress and workflow state
  daoyuan creator publication status --target <env> --publication-id <id> [--json]

  # Wait for publication workflow to reach terminal state
  daoyuan creator publication wait --target <env> --publication-id <id> [--timeout 300] [--json]

  # Download signed .dymod, unbundle, and verify byte-for-byte equality with local artifact
  daoyuan creator publication verify --target <env> --package <id> --artifact <path> [--json]
  ```

### 4.9 Scripts and CDN domain (`scripts`)

Manages client Widget runtime artifacts, CDN promotion, and Cloudflare Cache Rules.

```sh
# Build script assets for selected channel (reproducible with SOURCE_DATE_EPOCH)
daoyuan scripts build --channel preview|prod

# Publish script assets to CDN bucket (Preview-before-Production order)
daoyuan scripts release --channel preview|prod [--json]

# Plan or sync Cloudflare Cache Rules for the CDN edge
daoyuan scripts sync-rules --channel preview|prod [--apply] [--json]

# Verify public CDN latest assets, content-types, cache headers, and trust root bytes
daoyuan scripts verify --channel preview|prod [--json]
```

### 4.10 Notification domain (`notification`)

Manages administrative notices and automated post-deployment socket smoke tests.

```sh
# List active site-wide and personal notifications
daoyuan notification list --target preview|production [--json]

# Read notification detail and current revision
daoyuan notification get --target preview|production --id NOTICE_UUID [--json]

# Publish site-wide or personal notification
daoyuan notification publish \
  --target preview|production \
  --audience site|personal \
  --title "Notice Title" \
  --body "Notice body markdown" \
  [--recipient DISCORD_USER_ID] [--poll <path/to/poll.json>] [--json]

# Remove notification idempotently using expected content revision
daoyuan notification remove --target preview|production --id NOTICE_UUID --expected-revision <rev> [--json]

# Post-deploy socket & ballot smoke: test private notice delivery, voting, isolation, and cleanup
daoyuan notification smoke --target preview|production [--cleanup] [--json]
```

### 4.11 Sentry tracking domain (`sentry`)

Ensures release tracking and source maps are consistent across builds and deployments.

```sh
# Verify Sentry authentication, project access, and release pipeline readiness
daoyuan sentry check --target preview|production [--json]

# Reconcile deployment release metadata after a deployment succeeds but Sentry recording failed
daoyuan sentry reconcile \
  --target preview|production \
  --app wiki|workshop|scripts \
  --version VERSION_ID \
  --commit COMMIT_SHA \
  --deployed-at ISO_TIMESTAMP \
  [--apply] [--json]
```

### 4.12 Verification domain (`verify`)

Standardizes all pre-deploy and post-deploy checks so agents never need to write custom verification scripts.

- **Composite commands:**
  ```sh
  # Run full local pre-push verification gate (pnpm verify:local wrapper)
  daoyuan verify local [--json]

  # Complete post-deploy acceptance against active environment
  daoyuan verify preview --commit COMMIT_SHA [--wait] [--json]
  ```

- **Granular subcommands:**
  ```sh
  # 1. Preflight runtime environment variables (verifies format/presence without leaking values)
  daoyuan verify env --target preview|production [--app wiki|workshop] [--json]

  # 2. Probe live endpoint health, zone routing headers, and version headers across all zones
  daoyuan verify endpoints --target preview|production [--json]

  # 3. Automated Cache-Hit smoke: double-request probe measuring edge cache status
  #    (CF-Cache-Status: HIT, Age, Cache-Control, ETag) across key static and API routes
  daoyuan verify cache-hit --target preview|production [--scope static|registry|api|all] [--json]

  # 4. Single-URL edge cache probe and diagnostic
  daoyuan verify cache-probe --url <https://example.com/target-resource> [--json]

  # 5. Image delivery cache probe (verifies WebP delivery and CF-Cache-Status for images)
  daoyuan verify image-cache --origin <origin> --image-url <url> [--json]

  # 6. Download deployed package, verify Ed25519 signature, unbundle .dymod, and compare
  #    internal Regex/Manifest bytes against local built artifact
  daoyuan verify package \
    --target preview|production \
    --package PACKAGE_ID \
    --artifact /path/to/character-creator.regex.json [--json]

  # 7. Run a specific deployed post-deploy E2E suite against read-back active origins
  daoyuan verify suite \
    --target preview|production \
    --suite notifications|routing|creator [--json]

  # 8. Smoke test SSR page revalidation and edge caching
  daoyuan verify smoke-revalidation --target preview|production [--json]
  ```

### 4.13 Production release domain (`release`)

Automates the production promotion flow across Git, Workers, CDN, gates, and verification.

- **Composite release command:**
  ```sh
  # End-to-end: check prerequisites, merge release PR, wait for workers, release scripts, and verify
  daoyuan release --pr RELEASE_PR_NUMBER --expected-head COMMIT_SHA --wait [--json]
  ```

- **Granular subcommands:**
  ```sh
  # Inspect release PR status, mergeability, and matching CI check runs
  daoyuan release pr check --pr RELEASE_PR_NUMBER [--expected-head <sha>] [--json]

  # Execute atomic merge of approved release PR from dev-cf to main-cf
  daoyuan release pr merge --pr RELEASE_PR_NUMBER --expected-head COMMIT_SHA [--json]
  ```

## 5. Agent failure recovery pattern

When a composite command fails, agents follow a structured debugging path without
resorting to temporary script creation:

1. **Inspect structured error:** Read `failedStep` and `debugCommand` from the JSON
   output.
2. **Execute granular command:** Run the specific diagnostic subcommand (e.g.,
   `daoyuan creator draft validate`, `daoyuan waf plan --check`, or `daoyuan verify package`)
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

1. **CLI foundation & Auth:** Implement `@daoyuan/cli` executable, `auth login/whoami/check`,
   and server-side operator bearer authentication.
2. **Deploy, DB & Gate primitives:** Implement `deploy status/wait/rollback`, `db preflight/migrate`,
   and `gate status/set`.
3. **WAF & Storage primitives:** Implement `waf status/plan/apply/emergency`, `storage cors/lifecycle/response-store`,
   and `assets images verify/sync/clean`.
4. **Verify, Cache & Notification primitives:** Implement `verify env/endpoints/cache-hit/package/suite`,
   `cache purge`, and `notification publish/smoke`.
5. **Creator & Scripts automation:** Implement granular Creator commands, `creator release`,
   and `scripts release/sync-rules`.
6. **Release & Sentry orchestration:** Implement `sentry reconcile`, `release pr check/merge`,
   and the composite `release` pipeline.
7. **Skill & CD integration:** Create `.agents/skills/daoyuan-cli/SKILL.md` and wire GitHub
   Actions release workflows to invoke `daoyuan release` non-interactively using secret injection.

## References

- [Current commands and verification](../../../README.md).
- [Capability ownership](../../architecture/capability-package-boundaries.md).
- [Current GitHub check workflow decision](../../decisions/2026-10-20-github-check-workflow.md).
- [Creator build and release](../../operations/character-creator-release.md).
- [Notifications and polls](../../architecture/site-notifications-and-polls.md).
- [Workers Builds triggers and ownership](../../architecture/cloudflare-workers-builds-runtime.md).