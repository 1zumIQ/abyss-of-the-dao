# ADR: Unify deployment, acceptance and release in one CLI

> Status: Accepted.
>
> Date: 2026-11-02.
>
> Implementation: In progress; the specification marks each command Implemented or Planned.
>
> Specification: [Unified DaoYuan CLI for operations, deployment and acceptance](../compose/spec/workshop-cli-operator-authority.md).
>
> Amended by: [One `daoyuan` CLI for all development and agent operations](./2026-11-03-daoyuan-cli-single-entry.md) (scope, operation location and the all-in-one alternative).
>
> Amends on acceptance: [GitHub check workflow](./2026-10-20-github-check-workflow.md) and [Workers Builds/GitHub delivery](./2026-08-01-cloudflare-workers-builds-github.md).

## Context

Recent production releases required nearly two hours of manual agent coordination.
The agent spent most of that time polling multiple Cloudflare deployment dashboards,
authoring ad-hoc scripts to download and verify deployed package bytes, checking
edge cache status via manual curl requests, driving browser sessions to publish
character creator updates, and looking up scattered `pnpm workshop:*`, `pnpm db:*`,
WAF, storage, and Sentry scripts across multiple apps.

Automated pipelines (CI) only run static checks and unit suites (`pnpm check`).
Post-deployment verification, edge cache-hit validation, maintenance gate control,
WAF sync/emergency toggles, Sentry release reconciliation, and release sequencing
lack a unified, repeatable execution surface. CD needs to automate repeatable
delivery without writing custom bash orchestration, and agents need concise commands
to inspect, debug, and complete the interactive segments of a release.

Furthermore, existing instructions (e.g. in `daoyuan-preview-acceptance`) explicitly
steered agents toward driving in-app browsers, logging in via Discord OAuth, and
manually running scattered `pnpm` commands, burning extensive tokens and round trips.

## Decision

1. **Focused CLI scope:** Introduce a dedicated CLI (`@daoyuan/ops-cli` in
   `tooling/daoyuan-ops-cli`, run as `daoyuan` or `pnpm -s daoyuan`) organizing deployment, operations, post-deploy acceptance,
   maintenance gates, WAF, storage, and release orchestration into cohesive primary
   domains: `auth`, `deploy`, `db`, `gate`, `waf`, `cache`, `storage`, `assets`,
   `creator`, `scripts`, `notification`, `sentry`, `verify`, and `release`. It
   replaces the operational scripts each App maintains today, domain by domain.
   Routine local development commands (`pnpm dev`, `pnpm build`, `pnpm test`,
   `pnpm check`) remain package scripts.
2. **Layered ownership:** The CLI is a delivery layer only. Every command is bound to
   one operation implementing the operation contract in `@daoyuan/cli/operation`;
   operations stay with the App or package that owns the capability and never touch
   argv, the console, env files or process exit. Target and credential resolution has
   one owner (`@daoyuan/cli/target`, `@daoyuan/cli/credentials`), and provider clients
   take an injected output sink. Each operation runs in a forked worker inside its
   owning workspace with its declared import conditions, so legacy output and process
   handling cannot corrupt the result envelope. Legacy package scripts become shims
   over the same operations until their domain is retired.
3. **Two-tier command architecture:**
   - **Composite commands** (`daoyuan deploy wait`, `daoyuan verify preview`,
     `daoyuan release`, `daoyuan creator release`, `daoyuan notification smoke`)
     provide end-to-end happy paths for CD pipelines and standard agent workflows.
   - **Granular subcommands** (`daoyuan deploy status/rollback`, `daoyuan db preflight/migrate`,
     `daoyuan gate status/set`, `daoyuan waf plan/emergency`, `daoyuan storage ...`,
     `daoyuan assets images ...`, `daoyuan cache purge`, `daoyuan verify cache-hit/package`,
     `daoyuan sentry reconcile`) expose atomic steps so agents can debug, inspect,
     and retry individual stages without authoring custom scripts.
4. **Agent-friendly automation contract:**
   - **Token budget preservation:** Output emits exactly one compact JSON document on
     stdout. Verbose logs, full diffs, and payloads are saved to `.daoyuan/runs/<id>/`
     with paths returned in the JSON.
   - **Strictly non-interactive:** Commands fail fast on missing arguments or credentials
     instead of hanging on TTY input prompts.
   - **Self-describing & actionable:** Every command supports `--help` and
     `daoyuan schema <subcommand>` (JSON Schema). Failures output `failedStep` and `debugCommand`.
   - **Deterministic exit codes:** `0` (passed), `1` (failed, including usage errors),
     `2` (blocked/auth missing), `3` (manual required).
   - **Registered means implemented:** Planned commands are not registered, so a
     missing feature never looks like a manual gate.
5. **Machine operator authentication:** Authenticate machine requests via an
   environment-bound operator bearer token (`DAOYUAN_WORKSHOP_OPERATOR_TOKEN`)
   mapped to an existing active administrator Profile. CLI commands read stored
   tokens or process secrets; the server enforces scoped operator permissions for
   Creator publication, notification administration, and gate/cache management
   with CLI audit provenance. Infrastructure commands use target-validated provider
   tokens checked via `daoyuan auth check`.
6. **Safety and write guards:** Default all operational commands to read-only plans
   or verifications; require an explicit `--apply` flag for mutating operations
   (such as database migrations, WAF application, R2 image uploads/cleanups, and
   Response Store retention). Disambiguate Cache Rules synchronization (`scripts sync-rules`)
   from cache invalidation (`cache purge`).
7. **Automated post-deploy parity and cache verification:** Standardize artifact download,
   Ed25519 signature checks, unbundling, and byte-level Regex comparison into
   `daoyuan verify package`. Standardize edge cache validation (checking `CF-Cache-Status: HIT`,
   `Age`, and `Cache-Control`) into `daoyuan verify cache-hit`, eliminating manual curl probes.
8. **Runtime gate, WAF, and maintenance control:** Expose `daoyuan gate status/set/evaluate`
   and `daoyuan waf plan/apply/emergency` to safely toggle admission gates and emergency
   traffic stops before and after database migrations or during maintenance windows.
9. **Emergency recovery and observability:** Provide `daoyuan deploy rollback` for
   immediate Worker version rollbacks upon failed acceptance, and `daoyuan sentry reconcile`
   to recover release tracking across apps when deployment succeeds but tracking failed.
10. **Dedicated Agent Skill (`daoyuan-cli`):** Provide a standardized skill in
   `.agents/skills/daoyuan-cli/SKILL.md` that automatically activates during delivery,
   giving LLMs the decision trees, playbook, and debugging SOP to operate the CLI
   cleanly. It supersedes legacy instructions that told agents to manually control browsers.
11. **CD and Agent symmetry:** CD workflows invoke the exact same CLI commands
    non-interactively with secret injection. If an automated CD step fails, the
    agent uses the corresponding granular CLI command to debug the exact failure point.
12. **Preserve CI and local hooks:** CI remains `pnpm check`. Local pre-push hooks
    are preserved. Deployment coordination and deployed acceptance are owned by CD
    and the unified CLI.

## Consequences

- Releases become predictable and reproducible: CD handles automated Workers Builds
  synchronization, database preflight/migrations, edge cache verification, WAF checks,
  and post-deploy checks, while agents use single-command workflows for remaining
  manual steps (such as Creator publication).
- Failure recovery is deterministic: failed composite commands output structured
  diagnostics and the exact granular subcommand (`debugCommand`) needed to debug or retry the failure.
- No ad-hoc scripts, manual curl probes, or browser sessions are required during delivery.
- LLM agents operate with minimal context pollution and token consumption due to
  compact JSON summaries, external log paths, and dedicated skill guidance.
- Machine authority is bound to an active administrator Profile and audited;
  infrastructure and database credentials remain separated.

## Alternatives Considered

- **All-in-one general CLI:** Wrapping all development scripts (`dev`, `build`, `data`)
  adds maintenance surface without addressing the release bottlenecks. Operational
  scripts are replaced; development commands are not.
- **Wrapping scripts as subprocesses:** Spawning each App's package script keeps
  today's text output and flags, so the CLI could only scrape results and every
  script would keep its own argv, env and credential handling.
- **In-process operations:** Importing operations into the CLI process would let
  inherited child output and `process.exit` corrupt stdout, and one process cannot
  apply each workspace's TypeScript paths and import conditions.
- **Composite-only CLI:** Providing only high-level workflow commands forces agents
  to write ad-hoc scripts whenever a composite command fails midway.
- **CD-only custom bash scripts:** Duplicating verification logic in GitHub Actions
  YAML prevents agents from replaying and debugging failures locally.
- **Browser-driven automation for Creator:** Scripting browser sessions via
  Playwright for releases is brittle and prone to session expiry. Exposing minimal
  machine API adapters is significantly faster and more reliable.
- **Relying solely on AGENTS.md instead of a dedicated Skill:** Bloats general agent
  instructions for routine coding tasks; a skill allows modular, on-demand activation
  specifically when release or deployment tasks occur.