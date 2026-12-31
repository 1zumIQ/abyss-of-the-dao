# Unified DaoYuan CLI for operations, deployment and acceptance

> Status: Accepted; revised on 2026-11-03 (section 2.2 and section 7.2, the
> capability model).
>
> Implementation: In progress. Section 4 marks each command **Implemented** or
> **Planned**. Planned commands are target interfaces and are not registered in
> the CLI until they are implemented.
>
> Decisions: [Unify operations, deployment and acceptance in one CLI](../../decisions/2026-11-02-workshop-cli-operator-authority.md),
> amended by [One `daoyuan` CLI for all development and agent operations](../../decisions/2026-11-03-daoyuan-cli-single-entry.md)
> and [Every `daoyuan` command is one capability](../../decisions/2026-11-03-daoyuan-cli-capabilities.md).

## 1. Goal and boundaries

Provide agents and CD with one unified CLI for deployment orchestration, post-deploy
acceptance, maintenance gate control, storage/WAF operations, and release management.
During delivery, an agent or CD pipeline operates on an exact commit and the
requested environment through deployment and acceptance without hand-assembling
provider commands, writing ad-hoc verification scripts, or clicking through browser UI.
Preview and Production are independent targets: Production delivery does not
require deploying or accepting Preview. Reuse relevant existing verification and
run the selected target's checks under the [release scope](../../operations/releases.md).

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
2. **Implementation ownership:** The CLI owns the whole command surface and every
   command's one implementation (a capability). Apps contribute a declaration (data)
   and libraries, never command code; the CLI never duplicates business logic or
   state machines. CI remains `pnpm check`; local pre-push hooks remain unchanged.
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
| `workshop` | Published and authoring package inventory, next-version creation, draft sections, native entry import, validation, submission, review decisions and publication reads. |
| `scripts` | Scripts CDN asset build, publication, Cache Rules synchronization, and edge verification. |
| `notification` | Site-wide/personal notice publication, management, and post-deploy socket/voting smoke. |
| `sentry` | Check Sentry readiness and reconcile release tracking. |
| `verify` | Local gate execution, live endpoint probing, runtime env checks, cache smoke, package parity, and acceptance suites. |
| `acceptance` | Local acceptance records: explicit candidate/target/suites, check attempts referencing CLI runs and evidence, reports, owned resources and their cleanup. |
| `tavern` | Disposable loopback Tavern fixtures for native acceptance: create, start, status, stop, clean. |
| `release` | Production release PR checks, PR merges, and end-to-end promotion orchestration. |
| `dev` | Run local App servers (`dev start`, Implemented); previews and port release (Planned). |
| `build`, `check`, `test` | Builds, static checks and test suites over Turbo, reported as one envelope (Planned). |
| `version` | Game version maintenance: card inspection/extraction, source diffs, compatibility, registration, image snapshots, summaries, generation, builds, validation and the composite `version bump`. |
| `data` | Repository-wide catalog data builds outside version maintenance (Planned). |
| `wiki` | Builtin Wiki Dataset publication to Workers KV and its status, takedowns, OG image derivatives, generation runs and the Wiki SDK reference export. |
| `validate`, `audit` | Module boundaries, unused code, duplicates, change surface and dependency audits (Planned). |

### 2.1 Agent-friendly automation contract

Every automation command must adhere to strict machine-usability rules to conserve
agent context and token budget:

- **Token budget preservation:** Standard output emits exactly one compact JSON document
  (the result envelope) summarizing step results, timing, and actionable outcomes.
  Operation output, verbose logs, full diffs, downloaded payloads, and network traces
  are saved under `.daoyuan/runs/<id>/` in the repository root. The envelope provides
  repository-relative paths (`logPath`, `outcomePath`, `diffPath`, `artifactPath`) so
  agents only read details on demand. Every string the CLI writes is passed through the
  shared redactor.
- **Persisted outcome:** `.daoyuan/runs/<id>/outcome.json` (`outcomePath`) is rewritten
  through a temporary file and a rename at every step boundary (`state: "running"`,
  completed `steps`, `currentStep`, supervisor `pid`) and finally holds the envelope
  (`state: "finished"`, or `"interrupted"` after a stop signal). A reader therefore sees
  a complete previous or current record, never a partial file; a `running` record whose
  supervisor process no longer exists is reported as interrupted. Usage errors answered
  before a run starts have no run directory. Stdout still carries exactly one envelope.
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
  concrete diagnostic reason, and a command (`debugCommand`) to inspect or retry
  that step. It can be the failed invocation, including its `--apply` flag. Usage errors are `failed` with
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
  - `3`: Review, decision or gate required (`manual_required`).
    `version bump` returns it when compatibility facts need review, catalog inputs
    must be committed, or summaries need reviewed text, with the continuation in
    `data.next`. The Planned `gate` and `release` approval steps will use it too; the
    SDK offers no helper for it.
- **Write guards:** Mutating commands default to a read-only plan or verification and
  write only with `--apply`. Without it they report what would change and pass, and
  every mutating operation reports `applied` in `data`. Two deliberate exceptions:
  `auth login/logout` write only the operator's local credential file, and
  `verify smoke-revalidation` publishes one idempotent Registry Queue refresh trigger
  as part of the check.
- **Bounded execution:** Every operation has a deadline. On expiry the CLI stops the
  operation's process group and reports the last observed steps.
- **Streaming commands:** A contract declared `execution: 'stream'` is the one
  exception to the envelope, stdin and deadline rules above. It is for
  long-running interactive work (`dev`). It runs in the CLI workspace with the
  terminal's stdin, stdout and stderr, writes no envelope, run directory or
  outcome, and has no deadline. A stop signal ends it, and the CLI then exits
  with that signal. Otherwise the exit code follows the operation's status
  (above). Usage errors, `--help` and `daoyuan schema` still answer with an
  envelope, since they never start the command. Streaming contracts are
  read-only and take no secret input.
- **Registered means implemented:** Planned commands are not registered. An unknown
  command fails like any usage error; `manual_required` is never used for missing
  features.

### 2.2 Layers

Every command is one capability: one implementation, owned by the CLI. What differs
between Apps is data in each App's declaration, plus App libraries that the
declaration points to. No command picks its code by App.

| Layer | Owner | Responsibility | Must never |
| --- | --- | --- | --- |
| L1 Kernel | `@daoyuan/ops-cli` `src/kernel/` | Command registry, flag parsing, `--help`, `schema`, result envelope, run directory, exit codes, deadlines, declaration loading, target fan-out, operation worker supervision. | Contain business logic, call providers or name a domain or App. |
| L1 Capabilities | `@daoyuan/ops-cli` `src/domains/<domain>/` | `contract.ts` (each command's id, flags, summary, `mutating`, deadline and where it runs), `commands.ts` (paths bound to contracts), and the one implementation of each command at `src/domains/<command path>.ts`. | Import an App statically; branch on an App name. |
| L1 App manifest | `@daoyuan/app-manifest` (`tooling/app-manifest`): `/declaration` and `/provisions` | `defineApp`, the declaration schema, and the provision interfaces Apps implement. | Import the CLI, the kernel or a capability. |
| L2 Operation SDK | `@daoyuan/cli/operation` | Operation context (logger, step recorder, artifact writer, deadline signal, environment), result and outcome errors (`blocked`, `failed`) that App libraries may throw. Contracts and `defineOperation` are the kernel's (`src/kernel/operation.ts`). | Depend on the CLI package. |
| L2 App declarations | Each App: `apps/<app>/daoyuan.config.ts`; also `tooling/data-operations/daoyuan.config.ts` for the data packages | Data the capabilities act on (Worker names per target, WAF rulesets, optional steps, import conditions) and lazy references to the App libraries that implement provisions. | Contain command logic, declare flags, read argv or env files. |
| L3 Targets and credentials | `@daoyuan/cli/target`, `@daoyuan/cli/credentials` | Target names, App origins, environment file locations, provider credential sources and scrubbed child environments. | Validate domain meaning (owners keep their own configuration schemas). |
| L4 Libraries and providers | App libraries (`apps/<app>/tooling/<domain>/`), packages (`@daoyuan/cloudflare-waf`, `@daoyuan/workers-builds`, `@daoyuan/data`, `@daoyuan/response-store-tooling`, `@daoyuan/cli/sentry`, `pg`) | Domain logic and provider I/O with an injected output sink, returning plain values. | Know about argv, envelopes, steps or exit codes. |

Dependencies point downward only. An App depends on the App manifest, never on the
CLI, so CLI changes do not rerun App checks
([measured boundaries decision](../../decisions/2026-11-13-measured-change-surface-boundaries.md)).
The CLI depends on the manifest and reaches an App only by loading its declaration
at run time, never through a static import or a package dependency. The CLI may
depend on packages. Nothing imports the kernel.

- **Registration.** A command definition is a path bound to exactly one contract,
  whose id is the path joined by dots (`storage.cors.sync`). Its implementation is
  `src/domains/<command path>.ts`, derived from the path, so a contract names no
  module. `schema` and `--help` load only contracts, never declarations. The registry
  rejects a duplicate path and a contract with an `app` or `scope` input.
- **Where a capability runs.** A contract declares `runsIn`:
  - `cli`: the worker runs in `tooling/daoyuan-ops-cli`. Use it for repository-wide
    work and work that only calls packages.
  - `provision(<name>)`: the worker runs in the one App whose declaration provides
    `<name>`, with that provision's import conditions.
  - `each(<facet>)`: the command acts on targets that Apps declare: Workers for
    `worker`, WAF rulesets for `ruleset`. One flag of the same name narrows it to a
    single target. Each target runs in its own worker, in the declaring App's
    workspace.

  In every case the kernel loads the declarations before forking. It then forks the
  same CLI module with `cwd` set to the chosen workspace, so that workspace's tsconfig
  paths and conditions apply to the App libraries the capability loads. The worker
  re-imports the declaration and hands the capability the resolved target, never an
  App name to branch on.
- **Fan-out.** For an `each` command run without its narrowing flag, the kernel runs
  every declared target in declaration order and returns one envelope:
  - Each step is prefixed by its target (`wiki/build`). `data.targets` maps each
    target to its result.
  - A target that does not apply is skipped, for example a Worker with no Preview
    environment under `--target preview`.
  - A run that writes (`--apply`) stops at the first target that does not pass and
    skips the rest. A read-only run checks every target.
  - The status is `failed` if any target failed, else `blocked` if any is blocked.
    `debugCommand` reruns the first such target alone.
  - The contract's deadline applies to each target.
- **Execution.** The CLI runs each worker with stdin closed and stdout/stderr piped
  into the redacted run log, so legacy output, inherited child stdio and
  `process.exit` cannot corrupt the envelope. Every run checks the module against its
  registered contract. Explicit `context.log.info|warn|error` messages travel over
  the invocation's IPC channel to the supervisor, which redacts them and writes
  them immediately to stderr and the run log. Stdout remains one final JSON
  envelope. The supervisor also writes every step that did not pass, the operation's
  final failure and the stack of a bug to the run log. These transient messages belong to the supervisor and fresh worker
  of the same invocation; they are not persisted as an IPC protocol for replay.
- **Migration of legacy scripts.** Moving a script into the CLI means:
  - declaring its contract;
  - writing its one implementation under `src/domains`;
  - moving anything App-specific into an App library that the App's declaration
    provides.

  The legacy package script, its root alias and its entrypoint are then removed.
- **Transition.** Operator package scripts and root aliases that a command replaced
  are removed; the retired list in
  [`package-scripts.test.ts`](../../../tooling/verification/tests/package-scripts.test.ts)
  keeps them from returning.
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
  The CLI checks the process environment first, then the repository-root `.env`,
  then the stored token for the selected target. Within each environment it prefers
  `DAOYUAN_WORKSHOP_PREVIEW_OPERATOR_TOKEN` or `DAOYUAN_WORKSHOP_PRODUCTION_OPERATOR_TOKEN`
  according to `--target`, falling back to `DAOYUAN_WORKSHOP_OPERATOR_TOKEN` for
  single-target configurations such as CD. Worker bindings remain unchanged.
- `whoami` resolves the credential, queries `GET /workshop/api/operator/whoami` on the
  target's site origin (`TARGET_SITE_ORIGINS` in `@daoyuan/cli/target`), and reports the
  credential source and fingerprint, the verified administrator identity and the
  effective operator permissions. It fails when the server reports another environment.
  A rejected token (401), a configured Profile that is not an active administrator
  (403) and a target without the operator configuration (404) are `blocked`; an
  unreachable or failing server is `failed`.
- `logout` removes locally stored credentials and is idempotent.

### Server authorization

The operator token is a machine credential for the configured administrator Profile.
A request carrying the verified token acts as that Profile on the existing Workshop
routes. No parallel set of operator routes or services exists: draft, validation,
submission, review, publication and Registry artifact routes keep their one
implementation and their normal authority rules. Active administrators have explicit
`edit_any_mod` and `submit_any_mod` capabilities for cross-publisher authoring;
the operator uses those same capabilities. MOD ownership, content quota, and private
resource ownership remain with the original publisher. Draft, validation, submission,
and review attribution records the actual administrator Profile. Approval uses normal
administrator review authority, and frozen or published content remains immutable.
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
  publisherId, roles }, permissions } }`. `permissions` is
  `["identity.read", "workshop.actor"]`. Errors use `{ schemaVersion: 1, data: {
  code, message } }` with `401 UNAUTHORIZED`, `400 INVALID_REQUEST`,
  `403 OPERATOR_PROFILE_FORBIDDEN` or `503 SERVICE_UNAVAILABLE`.
- `workshop.actor`: the token verification
  (`@daoyuan/workshop-governance/identity/server/operator-credential`) is shared by
  every boundary that resolves a Workshop caller. The request identity resolves the
  configured Profile by id (active `admin` only; never creating a Profile or touching
  Discord identity state) for reads and mutations. A wrong Bearer token is refused
  without falling back to cookies. A verified token takes precedence over a session
  Cookie on the same request: the request is the operator's and the Cookie is not
  read. The browser-mutation CSRF guard admits a verified token without its origin
  checks only when no `Cookie` header is present, so a request carrying a Cookie
  still needs the same-origin checks. The access proxy lets a verified token past the
  session/admission gate after the zone flag. The private artifact consumer
  authenticator admits it as an `operator` principal. Other `Authorization` schemes
  (DPoP) keep their own verification.

Still Planned:

- A forward-versioned audit envelope (and migration where needed) recording CLI
  provenance for package, review and notification actions.

## 4. Complete command reference

`--target` selects `preview` or `production`. Commands marked **Implemented** are
registered; **Planned** commands are not. Until a Planned command lands, use the
fallback named in this section, the [release guide](../../operations/releases.md), or the owning
runbook. Where none is documented, stop and ask the user rather than improvising a
script, provider call or browser step. An unimplemented command is a usage error,
not a `manual_required` result.

### 4.1 Deployment domain (`deploy`)

Used by CD and agents to coordinate, verify, and recover Cloudflare Workers Builds.

- **Implemented:**
  ```sh
  # Build and dry-run deploy each declared Worker bundle (every Worker in the target without --worker)
  daoyuan deploy check --target preview|production [--worker wiki|workshop|notifications|check-ip]

  # Roll a Worker back to a previously deployed version UUID
  daoyuan deploy rollback --target preview|production --worker wiki|workshop|notifications|check-ip --version VERSION_UUID [--apply]

  # Read each Worker's active deployment: deployment ID, version UUIDs with traffic
  # percentages, observation time, the Workers Build and source commit behind each
  # version, and the newest build with whether it is active (read-only)
  daoyuan deploy status --target preview|production [--worker wiki|workshop|notifications|check-ip]

  # Wait until versions built from COMMIT_SHA serve the required share of each Worker's
  # traffic, or the Worker already serves COMMIT_SHA's watched sources (read-only;
  # never builds, deploys or fetches)
  daoyuan deploy wait --target preview|production --commit COMMIT_SHA \
    [--worker <name>] [--traffic 100] [--timeout 600] [--interval 15]
  ```

  Both read Worker deployments and script tags with the Worker's account credentials
  (`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_API_TOKEN` from the environment, else the App's
  `.env.cloudflare.<target>`; missing values are `blocked`). Workers Builds requests
  use the separate `DAOYUAN_CLOUDFLARE_BUILDS_API_TOKEN` from the process environment,
  else repository-root `.env`, resolved independently of the command's workspace.
  This must be a user-scoped token with Workers Builds read permission: the
  [Builds API does not support account-scoped tokens](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/#create-an-api-token).
  It never falls back to `CLOUDFLARE_API_TOKEN`; a missing or empty Builds token is
  `blocked` before provider requests. The active deployment is
  `GET …/workers/scripts/<worker>/deployments` (newest first); the source of each active
  version is its own Workers Builds record (`GET …/builds/builds?version_ids=…`). A
  version without a build record, or a rejected Builds token, leaves that
  version's `source` explicitly `available: false` with the reason; the commit is never
  inferred from the newest build or a branch head. The newest builds
  (`GET …/builds/workers/<tag>/builds`) are reported beside the active versions, so a
  newer successful but inactive build is visible as `latestBuild.active: false`.
  `watchPaths` compares the trigger behind the active version with the watch
  paths derived from the Worker's workspace dependencies
  ([runtime](../../architecture/cloudflare-workers-builds-runtime.md#topology-and-triggers)):
  `extra` includes start builds that deploy nothing new; derived inputs no
  include covers (`unwatched`) and excludes that can drop a derived input's
  files (`excluded`) miss changes the Worker deploys. Rules are compared by
  coverage, so `packages/*` covers `packages/content/*`. A repository whose
  workspaces cannot be read reports `available: false`.

  `deploy wait` succeeds when the candidate's versions carry at least `--traffic`
  percent (`active`). It also succeeds with `unchanged` when no build of the
  candidate exists and every active version comes from a build whose commit the
  candidate descends from, with no file changed since in that build trigger's
  watch paths. The Worker then already serves the sources its Workers Build
  would build from the candidate. Watch paths are applied as Cloudflare does: excludes first, `*` matching any
  characters including `/`, and empty includes matching every path. The
  comparison reads only the local repository and never fetches. A commit
  missing from it, or a candidate that does not descend from the served commit,
  keeps the wait open and says why in each logged observation. The wait fails as
  soon as no further observation can change the result:

  | `data.outcome` | When |
  | --- | --- |
  | `build-failed` | The candidate's newest build ended `fail`, `cancelled` or `terminated` |
  | `build-skipped` | Workers Builds skipped the candidate, so the Worker deploys no version built from it |
  | `unattributed` | The candidate's build succeeded, but a deployment made after it serves the candidate nothing and some of its traffic comes from versions without a build record |
  | `replaced` | The same, but every version of that deployment is linked to another commit |

  `unattributed` and `replaced` apply only after the build has been stopped for a
  minute, which gives Builds time to link its version. A deployment older than the
  build leaves the wait open, because the build may have only uploaded its version
  for a later promotion. So does a candidate that already serves part of the
  traffic, because a gradual rollout may still raise its share. A refused Builds
  token is `blocked`, since no version could ever be attributed. Otherwise the wait
  fails at `--timeout` (`timeout`, at most 3300 seconds per Worker; `0` observes
  once) and names the candidate's build state, or reports that no build of it is
  among the newest 20. A cancelled wait is `interrupted`. A failed wait reports
  `data.outcome`, the match (`candidatePercentage`, `unmappedPercentage`,
  `otherCommits`, `candidateBuild`), the watched-source comparison (`sources`) and
  the last observation, also written to the run directory, with `deploy status`
  for that Worker as its `debugCommand`. Without
  `--worker`, Workers are observed one after another; Check IP exists only in
  Production. Scripts CDN manifests and published Workshop packages have their own
  delivery identities and are read by their owners (`scripts release`,
  `creator publication verify`), never by `deploy`.

- **Planned:**
  ```sh
  # Trigger deployment build for a specific app
  daoyuan deploy trigger --target preview|production --worker wiki|workshop|check-ip|notifications [--commit <sha>]
  ```

  The [direct deploy scripts](../../operations/releases.md#worker-deployments) are remote writes that need explicit
  authorization per Worker and target.


### 4.2 Database domain (`db`) — Implemented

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

# Plan removal of named Workshop Wiki runs and revisions; with --apply, remove them
daoyuan db wiki-history prune --target preview|production [--run <uuid>]... [--revision <uuid>]... [--apply]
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

Until `gate` lands there is no CLI. The user changes Flagship flag state and targeting
in the provider Dashboard, as the
[access gate decision](../../decisions/2026-07-25-workshop-production-access-gate.md)
records; agents ask the user and never handle raw Discord IDs. A Preview
flag switch under the explicitly invoked
[`daoyuan-preview-acceptance` skill](../../../.agents/skills/daoyuan-preview-acceptance/SKILL.md)
follows that skill. Cron, Queue and Workflow draining and database writer fencing
follow the [migration procedure](../../architecture/workshop-postgres-supabase-migration-spec.md)
with authorization for each step.

### 4.4 WAF and security domain (`waf`) — Implemented

Plans, verifies, and syncs Cloudflare WAF rules, and provides emergency traffic stops.
WAF rules belong to the Cloudflare zone shared by Preview and Production, so `plan` and
`apply` take an optional ruleset and zone instead of a target; without `--ruleset` they
act on every ruleset the Apps declare. The zone defaults to `CLOUDFLARE_ZONE_ID`.

```sh
# Plan WAF changes; with --check, fails (exit 1) if drift exists (useful as a release gate)
daoyuan waf plan [--ruleset site|applause|artifact] [--zone-id <id>] [--check]

# Synchronize WAF rules against declared configurations (dry run without --apply)
daoyuan waf apply [--ruleset site|applause|artifact] [--zone-id <id>] [--apply]

# Toggle a ruleset's emergency stop rule for one environment (dry run without --apply)
daoyuan waf emergency --target preview|production --ruleset artifact --state on|off [--zone-id <id>] [--apply]
```

An applause emergency stop is Planned. `waf emergency` accepts only `artifact`, and there
is no documented fallback: the agent stops and asks the user.

### 4.5 Cache management domain (`cache`) — Planned

Controls edge and application cache invalidation across services.

```sh
# Purge edge CDN or internal application caches by tag or scope
daoyuan cache purge --target preview|production --cache cdn|registry|applause-rankings|all [--apply]
```

Until then the only documented purge is the exact-tag applause rankings purge in the
[applause runbook](../../operations/applause-counter-operations.md#cache-correction),
run with explicit authorization for its target. Any other purge has no fallback: the
agent stops and asks the user.

### 4.6 Storage and retention domain (`storage`) — Implemented

Manages R2 bucket policies and Response Store retention. Without `--apply`, `sync`
reports current state and drift.

```sh
# Inspect or sync bucket CORS configuration
daoyuan storage cors sync --target preview|production --bucket private|public [--apply]

# Inspect or sync Script Review 90-day artifact lifecycle policy
daoyuan storage lifecycle sync --target preview|production [--apply]

# Plan or upload one Script Review SDK commit to the private bucket
daoyuan storage review-sdk publish --target preview|production --commit <sha> [--apply]

# Plan or upload one Wiki SDK commit to the private bucket
daoyuan storage wiki-sdk publish --target preview|production --commit <sha> [--apply]

# Preview or apply Response Store retention (prefix cleanup of retired versions)
daoyuan storage response-store preview --worker wiki|workshop --target preview|production [--plan <file>] [--retain <version-id,...>] [--max-pages <n>]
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

### 4.8 Character Creator domain (`creator`) — Implemented

Releases the Creator through the existing Workshop routes with the operator token
(section 3), so no browser interaction or one-off script is needed. Three deliveries
stay distinct: `creator build` only builds local Regex JSON; Scripts CDN publication is
the `scripts` domain; installed Creator delivery is a published Workshop package that
hosts import. `creator release` never builds and never touches the CDN.

```sh
# Build the Regex artifact with the target-bound Workshop origin (local only)
daoyuan creator build --target preview|production [--out-dir <dir>] [--skip-debug]

# Composite: save -> validation -> submission -> approval -> publication -> readback
daoyuan creator release --target <env> --draft <draftId> --entry-id <id> \
  --artifact <path> [--note <text>] [--apply]

# Granular steps (use Workshop commands for shared operations)
daoyuan creator draft get --target <env> --draft <draftId> [--entry-id <id>]
daoyuan creator draft update --target <env> --draft <draftId> --entry-id <id> --artifact <path> [--apply]
daoyuan workshop draft validate --target <env> --draft <draftId> [--apply]
daoyuan workshop draft submit --target <env> --draft <draftId> --expected-revision <n> [--apply]
daoyuan creator submission status --target <env> --submission-id <id>
daoyuan creator submission approve --target <env> --submission-id <id> [--note <text>] [--apply]
daoyuan workshop publication status --target <env> --publication-id <id>
daoyuan workshop publication wait --target <env> --publication-id <id> [--timeout-seconds 300]
daoyuan creator publication verify --target <env> --package <packageId> --version <v> --artifact <path>
```

- Draft commands take the draft id because every authoring route is draft-keyed.
  `--entry-id` is the platform entry id (`entry_<UUIDv7>`); `draft get` lists the
  draft's `regexEntries` with each `entryId` and its `localId` (the Regex `id` in the
  artifact). `--artifact` is a repository-relative path to `character-creator.regex.json`.
- Mutating commands (`draft update|validate|submit`, `submission approve`, `release`)
  plan without `--apply` and report `data.applied`. `draft update` writes with the
  current `expectedRevision`, then rereads the entry and fails unless the saved Regex
  content equals the local file exactly.
- `creator release` steps: `read-artifact`, `resolve-credential`, `read-draft`,
  `update-draft`, `validate-draft`, `submit-draft`, `approve-submission`,
  `wait-publication`, `verify-release`. Each failing step's `debugCommand` is its
  granular command. It resumes from the draft's stage: an equal saved entry skips the
  write, `awaiting_review` continues at approval, an approved draft continues with its
  publication, and an existing approval is reused. A submitted draft whose saved
  content differs from the artifact fails at `read-draft`. Approval never bypasses
  review authority or writes the database directly.
- `publication verify` takes the release identity only from the server: the signed
  Registry snapshot (descriptor signature, freshness and trust domain, Index and
  ReleaseDocument hashes), the authenticated artifact `HEAD` hash/length and download
  capability, and the downloaded bytes. It checks the `.dymod` signature and signed
  contents with the shared transport verifier (`verifyWorkshopDymodRelease` in
  `@daoyuan/rules/transport/verifier`), then requires the signed Regex entry to equal
  the local artifact. The token is sent only to `/workshop/api/*`.
- Not implemented: a request id for draft updates (writes are fenced by
  `expectedRevision`) and installation inside a Tavern host, which the Tavern runtime
  verifies itself.

### 4.9 Scripts and CDN domain (`scripts`)

Manages client Widget runtime artifacts, CDN promotion, and Cloudflare Cache Rules.
Cache Rules belong to the shared CDN zone, so `sync-rules` takes a zone, not a channel.

- **Implemented:**
  ```sh
  # Build script assets for selected channel (manifest timestamps derive from catalog data)
  daoyuan scripts build --channel preview|prod

  # Build and publish script assets for the selected channel (dry run without --apply)
  daoyuan scripts release --channel preview|prod [--app-origin <origin>] [--apply]

  # Publish the already built package, or promote an existing release to latest (dry run without --apply)
  daoyuan scripts publish --channel preview|prod [--app-origin <origin>] [--promote <release-id>] [--allow-dirty] [--apply]

  # Plan or sync Cloudflare Cache Rules for the CDN edge; --check fails on drift
  daoyuan scripts sync-rules [--zone-id <id>] [--check | --apply]
  ```

  Without `--apply`, `release` reports the plan, including blockers such as a dirty tree
  for `prod` or missing Sentry credentials, and builds nothing. `release` runs the same
  publish in process; `publish` alone serves a rebuilt package and historical promotion.
  Channels release independently with their own origins, trust roots and CDN prefixes.
  `--promote` restores a release from the selected channel to that channel's `latest`;
  it does not promote Preview assets to Production. Build Production assets with the
  Production configuration.

- **Planned:**
  ```sh
  # Verify public CDN latest assets, content-types, cache headers, and trust root bytes
  daoyuan scripts verify --channel preview|prod
  ```

  Until then an applied `scripts release` or `scripts publish` already verifies the
  published `latest` package (phase `latest_verify`); read the channel's
  `latest/manifest.json` to confirm its `gitSha`.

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

  # Validate each declared Worker's locally loaded runtime environment files (format/presence,
  # no values printed); today the Wiki's, including the DAOYUAN_ENABLE_AGENT_FRIENDLY flag
  daoyuan verify env [--worker wiki]

  # Image delivery cache probe (verifies WebP delivery and CF-Cache-Status for images);
  # --warm-sha256 requires the first GET to HIT with bytes another deployment cached
  daoyuan verify image-cache --origin <origin> --image-url <url> [--warm-sha256 <digest>]

  # Smoke test SSR page revalidation and edge caching. Publishes one idempotent Registry
  # Queue refresh trigger; optionally scoped to one request and page/control pair
  daoyuan verify smoke-revalidation --target preview|production [--request <uuidv7> --page <path> --control <path>]

  # Plan one acceptance suite; with --apply, run its remaining checks and record them
  daoyuan verify suite --acceptance ID --suite creator-publication|tavern-native \
    --target preview|production --candidate COMMIT_SHA [suite inputs] [--rerun CHECK] [--apply]
  ```

  `verify suite` is a thin composition of existing commands and focused tests; it owns
  no business behavior. The acceptance record (`acceptance start`, section 4.14) names
  the candidate, target and selected suites; a different candidate or target, or a
  suite the record does not select, fails. Each suite step is the exact command an
  operator can run alone, run as its own CLI run, and recorded as a check of the
  acceptance:

  | Suite | Steps (check names prefixed by the suite) | Inputs |
  | --- | --- | --- |
  | `creator-publication` | `operator`: `auth whoami` must grant `workshop.actor`; `deployment`: `deploy wait --worker workshop --commit <candidate> --timeout 0`; `build`: `creator build`; `release`: `creator release --artifact <build artifact>` (`--apply` when the suite applies) | `--draft`, `--entry-id` |
  | `tavern-native` | `fixture`: `tavern fixture status --expect-instance`; `install-restore`: `pnpm --filter @daoyuan/tavern-runtime test:e2e:install` with the fixture and install inputs | `--fixture`, `--expect-instance`, `--install-fixture` |

  Missing inputs are `blocked` with `missing` before any step runs. Without `--apply`,
  only the cheap read-only prerequisites run; operations and tests are listed as
  `planned` with their commands. A check that already passed for this candidate is
  reported as `completed` and not rerun (`--rerun` forces it); a check whose last run
  was interrupted is resumed by rerunning its command, which reads authoritative state
  first: `creator release` resumes from the draft's stage, so a restarted suite never
  submits or publishes twice. Before continuing unfinished operations or tests with
  `--apply`, the suite observes the candidate's deployment once more, even when its
  earlier deployment check passed. A fully completed suite performs no extra reads.
  The first failing check stops the suite; later checks
  are `not-run`, and `data.nextCommand` is that check's own `debugCommand`. Candidate
  drift (other commits active) is recorded in the acceptance's `drift` and fails the
  deployment check rather than being adopted. Completing one suite never starts
  another or a repository-wide test. A test step holds the shared verification slot
  only while it runs, when `DAOYUAN_SLOT` names the slot script; waiting and read-only
  checks never hold it. Required repository gates (`verify local`, CI) stay required;
  CI or earlier evidence is reused with `acceptance record --reused-from
  --reused-identity`, keeping its original identity and coverage visible.

- **Planned:**
  ```sh
  # Complete post-deploy acceptance against active environment
  daoyuan verify preview --commit COMMIT_SHA [--wait]

  # Probe live endpoint health, zone routing headers, and version headers across all zones
  daoyuan verify endpoints --target preview|production

  # Automated Cache-Hit smoke: double-request probe measuring edge cache status
  # (CF-Cache-Status: HIT, Age, Cache-Control, ETag) across key static and API routes
  daoyuan verify cache-hit --target preview|production [--routes static|registry|api|all]

  # Single-URL edge cache probe and diagnostic
  daoyuan verify cache-probe --url <https://example.com/target-resource>

  # Further deployed suites, added when they have concrete callers
  daoyuan verify suite --suite notifications|routing …
  ```

Published package readback is implemented as `creator publication verify` (section 4.8);
a separate `verify package` is not planned.

### 4.13 Production release domain (`release`) — Planned

Automates the production promotion flow across Git, Workers, CDN, gates, and verification.
Its plan includes only the affected Production deliveries and their prerequisites;
it does not deploy, migrate, publish or change flags in Preview.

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

### 4.14 Acceptance domain (`acceptance`) — Implemented

Local acceptance evidence. A record lives at `.daoyuan/acceptance/<id>/record.json`
(`DAOYUAN_ACCEPTANCE_DIR` overrides the root) and is written through a lock file and an
atomic rename. It references evidence; Workshop draft, review, publication and
moderation state stays authoritative in Workshop.

```sh
# Create, or reopen for the same candidate and target, with selected suites and planned checks
daoyuan acceptance start --acceptance ID --candidate COMMIT_SHA --target preview|production \
  [--suite creator-publication|tavern-native …] [--check NAME …]

# Record one check attempt; --run derives the status from that run's outcome.json
daoyuan acceptance record --acceptance ID --check NAME [--status passed|failed|blocked|skipped|not_run] \
  [--run RUN_ID] [--evidence PATH …] [--detail TEXT] [--command TEXT] \
  [--reused-from SOURCE --reused-identity IDENTITY]

# Record a resource the acceptance created, retained or only used
daoyuan acceptance resource --acceptance ID --kind workshop-package|tavern-fixture|auth-file \
  --resource-id ID --target preview|production|local \
  [--disposition disposable|retained|audit|shared] [--locator key=value …] [--note TEXT]

# Render report.json and report.md from the record and its referenced runs (read-only)
daoyuan acceptance report --acceptance ID

# Plan cleanup of owned disposable resources; with --apply, clean and read back each one
daoyuan acceptance cleanup --acceptance ID [--resource kind:id …] [--apply]
```

- **Reports** distinguish `passed`, `failed`, `blocked`, `skipped` and `not_run` checks
  from each check's latest attempt; earlier failed or blocked attempts that later
  passed are listed as resolved blockers. The outcome is `passed`, `failed`,
  `blocked`, `interrupted` (the blocker's run was stopped or its supervisor died) or
  `incomplete` (checks not yet run). The report names the current blocker, the
  remaining checks and the next command (the blocker's `debugCommand`, else the next
  planned check's command), lists drift, identities and resources, and sums the
  referenced runs' durations. Rendering reads only local records: it runs no test,
  command or provider call, and the same record renders the same report.
  Before starting each check, the suite records a pending attempt linked to its own
  run; completion replaces it with the child outcome. If interrupted before the child
  returns, the report uses that suite run to identify the interrupted check without
  a manual `acceptance record` command. Existing attempts without the optional
  `pending` marker keep their recorded status.
- **Ownership** is only what the record says. Nothing is owned by name matching or an
  environment scan, and existing shared accounts, hosts and releases are never owned:
  `shared` resources are excluded, `retained` and `audit` (immutable audit or
  publication history) are kept, and only `disposable` ones are cleaned.
  `tavern fixture create --acceptance ID` records the fixture it created.
- **Cleanup** uses each resource's existing operation and reads the result back: a
  fixture through `tavern fixture clean --apply` after checking its instance, an
  unpublished Workshop package through the owner deletion
  `DELETE /workshop/api/authoring/packages/<packageRecordId>` as the operator
  (locator `draft=<draftId>`, read back through the draft editor), and a task-created
  temporary authentication file outside the repository (never the shared operator
  credential file). A package with a publication is not deleted. Each outcome is
  written to the record as it happens, so after a partial cleanup or an interruption
  the next plan lists only the remaining work and completed writes are not repeated.
  `--apply` is a remote write and needs authorization for that target.

### 4.15 Tavern fixture domain (`tavern`) — Implemented

```sh
daoyuan tavern fixture create --dependencies DIR [--port 18765] [--scenario FILE] \
  [--tavern-source DIR] [--helper-source DIR] [--ready-timeout 600] [--acceptance ID]
daoyuan tavern fixture start --fixture FILE [--ready-timeout 600]
daoyuan tavern fixture status --fixture FILE [--expect-instance UUID]
daoyuan tavern fixture stop --fixture FILE
daoyuan tavern fixture clean --fixture FILE [--apply]
```

They run the Scripts fixture library through the `tavernFixture` provision. `create`
prepares a new fixture (new instance ID and temporary data root) on the chosen
loopback port; `start` runs an existing fixture over its retained data. Each host
runs detached in its own process group, so it outlives the command's deadline and
process-group kill, and records itself in `host.json` in the fixture root. `status`
reports instance, URL, data root, host, readiness and pinned Tavern/Helper versions;
`--expect-instance` fails when the manifest or the served host is another instance.
An occupied port or a different served instance fails without attaching to,
stopping or reseeding that host. `stop` and `clean` act only on the named fixture's
recorded host and temporary root.

### 4.16 Game version domain (`version`) — Implemented

Maintains exact game cards and the Catalog/CardManifest data derived from them
([game version maintenance](../../operations/maintenance.md)). Card and catalog
logic stays with its owners: `@daoyuan/data` provides `catalogVersions` (card
files, source diffs, `VERSION_DEFINITIONS` registration, ImageIndex snapshots,
summaries, timestamp inputs) and `@daoyuan/card-data` provides `cardVersions`
(compatibility, generation, validation). Every command reports reused and
skipped work, and large diffs, provenance and reports are run artifacts.
`--apply` writes only local files; nothing in the domain pushes, deploys,
publishes, uploads to R2 or calls a summary provider unless a flag names it
(`images refresh --fetch` reads the pinned upstream revision; `summaries update
--llm` calls the paid provider and needs explicit authorization).

```sh
# Granular steps (each is also a step of version bump)
daoyuan version inspect --card <png|json>
daoyuan version extract --card <file> --version <x.y.z> [--series <vNN>] [--apply]
daoyuan version diff --from <x.y.z> (--to <x.y.z> | --card <file>)
daoyuan version compatibility check --from <x.y.z> (--to <x.y.z> | --card <file>) [--reviewed <digest>]
daoyuan version register --version <x.y.z> [--from <x.y.z>] [--series <vNN>] [--label <l>] [--formal-name <n>]
  [--aliases <n,...>] [--profile base|treasure|expanded] [--inherits-from <x.y.z>] [--character-pools true|false]
  [--opening true|false] [--keep-selection] [--publish] [--default] [--term-index-latest] [--apply]
daoyuan version images refresh --series <vNN> (--file <path> | --fetch --revision <sha>) [--revision <sha>] [--apply]
daoyuan version summaries plan --series <vNN> [--records <id,...>]
daoyuan version summaries update --series <vNN> [--records <id,...>] [--reviewed <file>] [--llm] [--apply]
daoyuan version generate [--allow-historical <x.y.z,...>] [--apply]
daoyuan version build [--apply]
daoyuan version validate [--version <x.y.z>]

# Composite patch maintenance
daoyuan version bump --from <x.y.z> --to <x.y.z> --card <file> [--series <vNN>] [--reviewed <digest>]
  [--images <file> [--images-revision <sha>]] [--apply]
```

- **Historical stability.** `extract` reuses an identical source and fails on a
  differing one; an older patch never replaces the series cover. `register`
  rewrites no existing identity and a rerun is a no-op; it renders the
  definitions in their handwritten style, so unchanged definitions keep their
  bytes. `generate` refuses to change an existing exact Manifest unless the
  version is passed to `--allow-historical`; `validate` fails when committed exact
  sources or Manifest modules differ from `HEAD`.
- **Mechanical evidence and review.** `compatibility check` fails on mechanical
  incompatibility (source contract, duplicate name, unbound source entries,
  broken character-pool or opening extraction) and passes facts that need
  judgment as `review` items with a `reviewDigest`. `--reviewed <digest>`
  accepts exactly those facts.
- **Determinism.** `build` and `summaries` read records from builds whose
  timestamp is the newest input commit time; `build` stops while timestamp inputs
  are uncommitted unless `SOURCE_DATE_EPOCH` is set. Deferred summary updates
  keep a file's bytes when no record changes.
- **Reuse.** `images refresh` reports new image source URLs separately; only then
  is `assets images sync --versions <vNN>` (an existing command, not wrapped) the
  next step. `summaries` reuse unchanged reviewed records and other series'
  identical records, and preserve locked and unrelated records.
- **Composition.** `bump` runs each step as its own registered command, in its
  owner's workspace and run directory, so later steps load the registration an
  earlier step wrote. The plan stops after the registration plan. `data.steps`
  records every step's command, run ID, log, duration and outcome. A rerun
  repeats the cheap read steps and finds completed work reused. It stops with
  `manual_required` and `data.next` for review, an input commit or reviewed
  summaries. A failed step's `debugCommand` is that step's command.

### 4.17 Workshop domain (`workshop`) — Implemented

The operator uses the existing Registry, authoring, resource-upload, validation,
review and publication HTTP routes with normal Profile authority. See the
[authoring and review runbook](../../operations/workshop-cli-authoring.md) for
its commands, bounded projections, deployment prerequisites, native import and recovery.

### 4.18 Wiki Dataset domain (`wiki`) — Implemented

Publishes the builtin Wiki Datasets of the checkout and starts the operator's
runs of the publication Workflow
([design](../../architecture/wiki-datasets-and-workshop-publishing.md),
[runbook](../../operations/wiki-datasets.md)).
Workshop provides `wikiPublication`: Dataset production from `@daoyuan/data`,
the target's `WIKI_DATASETS` namespace ID and publication Workflow name from
`apps/workshop/wrangler.jsonc`, the database selection operations and the
selection fingerprint of `@daoyuan/wiki-authoring`, the Workflow's run
parameters and the Workshop Cloudflare credentials. The CLI makes the KV and
Workflows REST calls.

```sh
daoyuan wiki publish --target preview|production [--apply]
daoyuan wiki status --target preview|production
daoyuan wiki takedown --target preview|production --package <packageId> --entry <entryId> [--apply]
```

The [runbook](../../operations/wiki-datasets.md) owns the plan, apply, outcome,
status, takedown and target rules of these commands, and documents the other
`wiki` commands (`images`, `generate` and `export-references`).

## 5. Agent failure recovery pattern

When a composite command fails, agents follow a structured debugging path without
resorting to temporary script creation:

1. **Inspect structured error:** Read `failedStep` and `debugCommand` from the JSON
   output, and `logPath` only when the reason is insufficient.
2. **Inspect the suggested command:** `debugCommand` can be a granular diagnostic
   or a retry of the failed invocation, including `--apply`. Check its effects
   before running it; use the plan or artifacts to inspect drift and partial writes.
3. **Remediate and resume:** Correct the input or conflict and resume either by
   calling the next atomic subcommand or re-running the composite command with
   existing operation/request IDs for idempotent replay.

## 6. Dedicated Agent Skill (`daoyuan-cli`)

The [`daoyuan-cli` skill](../../../.agents/skills/daoyuan-cli/SKILL.md) helps agents
discover and operate the CLI, interpret its envelope and recover from failures. It
also points CLI development to the capability contracts in this specification.
See the [release guide](../../operations/releases.md) and
[verification guide](../../development/verification.md) for delivery requirements.
Creator publication belongs in its
[release runbook](../../operations/character-creator-release.md), game version work
in the [maintenance guide](../../operations/maintenance.md), and Preview acceptance
in its [skill](../../../.agents/skills/daoyuan-preview-acceptance/SKILL.md). This
specification owns command behavior and the documented fallbacks for planned commands.

## 7. Implementation phases

The CLI foundation, the existing capabilities as operations, the operator route,
legacy script retirement and the single-package command surface are implemented.
Remaining planned work:

- **Operator route:** the CLI provenance audit envelope.
- **Deploy and gate primitives:** `deploy trigger` and `gate status/get/set/evaluate`.
- **Verify, cache and notification primitives:** `verify endpoints/cache-hit/cache-probe`,
  `cache purge` and `notification *`.
- **Release orchestration:** `scripts verify`, `sentry check`, `release pr check/merge`,
  the composite `release` pipeline and `verify preview`.
- **CD integration:** GitHub Actions release workflows invoke `daoyuan release`
  non-interactively using secret injection.
- **Development domains:** the remaining phases of section 7.3.
- **Remaining operational scripts:** Worker deploy writes, `creator build` with a
  loopback origin, and retirement of the historical Vercel scripts.
- **One implementation per concern:** env file, credential and argv handling
  collapse into the SDK (section 7.1 records why `@daoyuan/cli` stays its own package).
- **Documentation sweep:** runbooks, READMEs and skills name `daoyuan` commands only;
  superseded decisions are marked.

### 7.1 Tooling layout cleanup (Implemented)

**Target layout.** Every `apps/<app>/tooling/` has only these top-level kinds:

| Directory | Holds | Must never |
| --- | --- | --- |
| `<domain>/` | Libraries the App's declaration provides (`database`, `firewall`, `storage`, …) | Have a `main()`, read argv or run as a package script |
| `build/` | Vite plugins, code generation, Workers Builds and wrangler hooks | — |
| `testing/` | Vitest setup, browser fixtures and specs, e2e entries | Be imported by non-test code |

A file that fits none of these becomes a CLI command, moves to a package, or is
deleted. Runtime code with a persisted or cross-process contract belongs to a
package. `database/node-database.ts` stays, as recorded in
[Capability ownership](../../architecture/capability-package-boundaries.md).

**Fold not pursued.** `@daoyuan/cli` was to fold into the CLI package once no
owner library imports it. Workers Builds hooks, Vite configs, the Workshop deploy
provider and the Scripts release import `@daoyuan/cli/command|failure|sentry`.
Folding would make build tooling depend on the operator executable, so the SDK
stays its own package.

### 7.2 One capability per command (Implemented)

The [CLI capabilities decision](../../decisions/2026-11-03-daoyuan-cli-capabilities.md)
records this change; section 2.2 states its rules.

**Why a TypeScript file at the App root.** Each App's declaration,
`apps/<app>/daoyuan.config.ts`, sits beside `package.json`, `wrangler.jsonc` and
`vite.config.ts`, so the workspace is its directory and needs
no path field. The App's own typecheck checks each `load` against the App
manifest's provision interfaces (`DeployProvision`, `WafRuleset` and the
others). Each `load` is a lazy import, so loading a declaration runs no App code.

The alternatives each lose something:
- A `package.json` field cannot type-check its references.
- A registry inside the CLI would make the CLI know every App, and would bring
  back the owner list.

**Differences between the merged implementations.** Each is decided explicitly, and
nothing else in provider behavior changes.

| Difference today | Decision |
| --- | --- |
| Artifact path containment. Workshop rejects an empty path and any `..`-prefixed name; `@daoyuan/workers-builds` rejects only real escapes (`..`, `../…`, absolute). | One rule in `@daoyuan/workers-builds`: reject real escapes **and** an empty path, since a `main` or asset directory equal to its boundary root is never valid. Workshop's provider uses it. Workshop now accepts inside names such as `..cache`; Wiki and Check IP now reject an empty path. |
| Invalid deployment input. Workshop is `blocked` with the variable names; Wiki and Notifications are `failed` with the names in `reason`. | `blocked` with `missing` naming the variables, for every Worker. The capability parses the shared `Invalid Cloudflare … deployment input:` format, and messages never carry values. |
| Build inputs. Wiki builds in an isolated env; Workshop prepares its Cloudflare source; Check IP runs `vinext build`; Notifications has no build, because Wrangler bundles it. | Unchanged. Each stays the App's `build` provision, and Notifications declares none. |
| Built-artifact check. Only Check IP asserts it in `deploy check`; Workshop asserts inside its provider; Wiki validates only while materializing. | The `verify-artifact` step runs the shared assertion for Workers that declare `artifact`, which is Wiki and Check IP. Workshop keeps its stricter provider assertion, and Notifications has no artifact. |
| Dry-run call. Wiki and Check IP run `versions upload --dry-run` (Wiki with a materialized config, Check IP with `--keep-vars`); Notifications runs `deploy --dry-run --outdir`; Workshop runs its provider's publish dry run. | Unchanged: each is the App's `dryRun` provision, because their config materialization differs. |
| Target selection. Check IP takes no `--target` and has only Production. | `deploy check` always takes `--target`. Check IP declares only `production`: it is skipped under `--target preview`, and `--worker check-ip --target preview` fails in `resolve-targets`. |
| Rollback. Only Wiki has it, through a built bundle's materialized config. | One `wrangler rollback --name` for all four Workers. It needs no build, and the dry run reports the Worker and version. This is a deliberate provider change: Wiki no longer requires `dist/server/wrangler.json`. |
| Envelope data. Today it is `data.app` plus fields; the operation ids are `wiki.deploy.check` and similar. | `each` commands return `data.targets.<name>`, and ids are the command paths. Run metadata changes the same way. The Response Store plan file keeps its persisted `app` field and `schemaVersion: 1`. |

### 7.3 Development domains (In progress)

The domains of decision 5 land in this order. Each phase is one change that
adds its commands, retires what they replace (decision 6) and updates the
documents naming the retired scripts.

**Rules every phase keeps.**

- Scripts that something other than a person or agent calls stay: Turbo
  tasks in each package, root `dev`, `build`, `test`, `check`, `check:affected`
  and `verify:local` (Git hooks and CI), Workers Builds entrypoints and
  fixtures. A root script that only `verify:local` or `check:affected` calls
  stays until that gate calls the underlying Turbo task or `daoyuan` command
  directly; the phase that retires it changes the gate in the same change.
- Finite commands are ordinary operations in the CLI workspace (`inCli()`).
  Turbo output goes to the run log, and the envelope reports the first failing
  task as `failedStep` and its focused rerun as `debugCommand`.
- A command names what it acts on with flags (`--zone`, `--package`); it never
  selects code by App.

**Phases.**

| Phase | Commands | Retires (root scripts) | Depends on |
| --- | --- | --- | --- |
| 1 | Streaming mode; `dev start [--zone …] [--clean]` | `dev:cloudflare`, `dev:wiki`, `dev:workshop:cloudflare`, `dev:scripts`, `dev:check-ip`, `dev:clean`; root `dev` calls `daoyuan dev start` | — |
| 1b | `dev preview`, `dev error-pages`, `dev workshop-auth-preview`, `dev release-ports [--zone …]` | `preview`, `preview:error-pages`, `preview:workshop:vinext-auth`, `kill` | 1 |
| 2 | `build [--package …]`, `build character-creator`, `build script-assets` | `build:cloudflare` (root `build` calls the command), `build:script`, `build:character-creator` | — |
| 3 | `check [--affected]`, `check static`, `check test` | `check:static`, `check:test`, `typecheck`, `lint`, `typecheck:root`, `lint:root`, `check:root` once root `check`, `check:affected` and `verify:local` call the command | 2 (shares the Turbo envelope helper) |
| 4 | `test [--package …] [--file …]`, `test e2e <suite>`, `test provider <redis\|term-summaries>`, `test smoke native-lint` | the `test:e2e:*` aliases, `test:redis:provider`, `test:term-summaries:provider`, `test:smoke:native-lint`, `test:watch` once `verify:local` calls the commands | 3 |
| 5 | `data build`, `data redis-scripts [--check]` | `build:data`, `generate:redis-scripts`, `validate:redis-scripts` | 2 |
| 6 | `validate boundaries`, `validate unused [--fix]`, `validate peers`, `validate change-surface` | `validate:module-boundaries`, `validate:unused`, `report:change-surface` once `check:affected` calls the commands | 3 |
| 7 | `audit duplicates`, `audit production` | `audit:duplicates`, `audit:prod` once `verify:local` calls the command | 3 |

Phases 2–7 share one Turbo runner in `src/domains/` (task list, filters,
first failing task, focused rerun), which phase 2 introduces.

**Phase 1 (Implemented).** The kernel runs a contract declared
`execution: 'stream'` without a run directory or deadline. It forks the worker
in the CLI workspace with inherited stdio, in the terminal's process group, so
the terminal's Ctrl-C reaches the worker and every server it started. The
supervisor forwards SIGTERM, SIGHUP and SIGQUIT and waits for the worker to
exit. `dev start` runs the development launcher
`tooling/dev/run-development.ts` as a child process in that process group and
relays the stop signals to it with the same kernel rule the supervisor uses.
The CLI imports no launcher code: the launcher stays the one owner of zone
ports, origins and the zone-to-App map, and keeps its argument parsing because
the CLI is its caller (decision 1).
The launcher runs Turbo's `dev:cloudflare` for every zone, or with one
`--filter` per zone that `--zone` names. The CLI's zone list is checked at
compile time against `DevelopmentZone` (`@daoyuan/config/development-ports`).
Origins always point at all five local zones, so a Wiki started alone still
rewrites `/workshop` to the local Workshop port. `--clean` frees the zone
ports and removes the `.next/dev` caches first, after the environment
validates.

## References

- [Operations CLI](../../operations/releases.md#operations-cli) and [verification](../../development/verification.md).
- [Capability ownership](../../architecture/capability-package-boundaries.md).
- [Current GitHub check workflow decision](../../decisions/2026-10-20-github-check-workflow.md).
- [Creator build and release](../../operations/character-creator-release.md).
- [Notifications and polls](../../architecture/site-notifications-and-polls.md).
- [Workers Builds triggers and ownership](../../architecture/cloudflare-workers-builds-runtime.md).
