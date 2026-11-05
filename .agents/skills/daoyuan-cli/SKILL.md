---
name: daoyuan-cli
description: Use whenever a DaoYuan task runs repository tooling — deploys, verifies or accepts a Preview/Production build, releases Scripts CDN assets or the Character Creator, runs database migrations or role grants, syncs or plans WAF, R2 CORS/lifecycle or Cache Rules, retires Response Store prefixes, syncs or cleans managed images, reconciles Sentry releases, touches maintenance gates, maintains game versions (card extraction, version registration, Manifest generation, catalog builds) — or adds or changes a `daoyuan` command. Covers the single `daoyuan` CLI, its JSON envelope, failure recovery, the dry-run/--apply rule and where command code lives.
---

# DaoYuan operations CLI

The `daoyuan` CLI (`tooling/daoyuan-ops-cli`) is the single entry point for development and agent work in this repository ([decision](../../../docs/decisions/2026-11-03-daoyuan-cli-single-entry.md)). The package scripts it covers are removed; prefer it over `pnpm <script>`, `pnpm --filter`, `tsx <file>`, provider CLIs (`wrangler`, `sentry-cli`, `gh api` writes), ad-hoc fetch loops, temporary scripts and browser clicking. The [specification](../../../docs/compose/spec/workshop-cli-operator-authority.md) owns the contract; this skill is how to operate and extend it.

## Activation scope

Use this skill when the task involves any of:

- Preview or Production delivery: deploy checks, rollback, post-deploy verification, release PR promotion.
- Database preflight, migrations, remote schema verification, administrator bootstrap or role grants.
- WAF plan/sync and emergency stops; R2 CORS, Script Review lifecycle, Response Store retention.
- Managed image verify/sync/clean; Scripts CDN build/release and Cache Rules; Character Creator builds.
- Preview acceptance runs: acceptance records and reports, selected suites (`verify suite`), owned-resource cleanup, and disposable Tavern fixtures (`tavern fixture`).
- Game version maintenance: card inspection/extraction, compatibility, registration, summaries, generation, catalog builds and `version bump` (see "Game versions").
- Sentry release reconciliation; maintenance/access gates, cache purges and the applause emergency stop (no command yet: see "Planned operations without a command").
- Adding, changing or moving a `daoyuan` command or operation (see "Where command code lives").

The development domains (`dev`, `build`, `check`, `test`, `data`, `validate`, `audit`) are Planned. Until each lands, use the root script the README names for it (`pnpm dev`, `pnpm build`, `pnpm test`, `pnpm check`, `pnpm build:data`, `pnpm validate:*`); never run a tooling file with `tsx`.

## Running it

```sh
pnpm -s daoyuan                          # List every registered command
pnpm -s daoyuan schema <command…>        # Flags of one command as JSON Schema
pnpm -s daoyuan <command…> --help        # Same envelope, usage in data
```

Always pass `-s`: without it pnpm appends a lifecycle line to stdout on a non-zero exit and the output is no longer one JSON document. Run `schema` before the first use of a command instead of guessing flags; `--target` is `preview|production`, `--channel` (Scripts) is `preview|prod`. A command that is not listed is not implemented: the spec marks it **Planned**, and you use the fallback named below rather than inventing flags.

Repository-wide checks (`verify local`, builds, E2E, database work) go through the shared slot: `"$(git rev-parse --git-common-dir)/daoyuan-slot" run <name> -- pnpm -s daoyuan …`.

## Happy-path decision tree

1. **Local gate.** `daoyuan verify local` before pushing or promoting. Failure → fix the code; do not push.
2. **Is the target build deployable?** `daoyuan deploy check --target <env> --worker wiki|workshop|notifications|check-ip` (each Worker's build, artifact check and deploy dry run). Name the Worker you changed: without `--worker` the command checks every Worker in the target one after another, which takes long. Check IP has only Production, so it runs under `--target production` and is skipped under `preview`.
3. **Does the target database need forward migrations?**
   `daoyuan db preflight --target <env>` → `daoyuan db migrate --target <env>` (plan) → with authorization `… --apply` → `daoyuan db verify-remote --target <env>`.
4. **Deploy.** Workers deploy through Workers Builds on push/merge ([Workers Builds runtime](../../../docs/architecture/cloudflare-workers-builds-runtime.md)). A passing build alone does not prove the version is active: read it back with `daoyuan deploy status --target <env> [--worker <name>]` (active deployment ID, version UUIDs with traffic percentages, observation time, and the build/commit behind each version; `latestBuild.active: false` is a newer successful build that does not serve traffic) or wait for the candidate with `daoyuan deploy wait --target <env> --commit <sha> [--worker <name>] [--traffic 100] [--timeout 600]`. A version whose `source.available` is `false` has no known commit (no Workers Builds record, or the token lacks Workers CI Read); report it as unknown, never infer it from the newest build or the branch head. A failed wait reports `data.outcome` (`build-failed|timeout`) and the last observation; its `debugCommand` is `deploy status` for that Worker. `deploy trigger` is Planned. The direct deploy scripts in the README release table (`pnpm deploy:*`, `pnpm workshop:deploy:cloudflare:*`) are remote writes that bypass Workers Builds: run one only with explicit authorization for that Worker and target, never as a stand-in for `deploy trigger`. Roll any Worker back with `daoyuan deploy rollback --target <env> --worker <name> --version <uuid> [--apply]`.
5. **Scripts CDN** (separate from Workers, Preview before Production):
   `daoyuan scripts release --channel preview --app-origin https://preview.daoyuan.mayuworld.com` (plan; check `data.ready` and `data.blockers`) → `… --apply` → read `https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/manifest.json` and confirm `gitSha`. `scripts verify` is Planned; an applied `scripts release` or `scripts publish` already verifies the published `latest` package (step `latest_verify`), so a passing apply plus the manifest read is the current check. Production uses `--channel prod` from a clean tree.
6. **Edge and infrastructure drift gates** as the change requires: `daoyuan waf plan [--ruleset site|applause|artifact] --check` (every ruleset without `--ruleset`), `daoyuan scripts sync-rules --check`, `daoyuan storage cors sync --target <env> --bucket private|public`, `daoyuan storage lifecycle sync --target <env>`. A new Script Review SDK commit: `daoyuan storage review-sdk publish --target <env> --commit <sha>`, then `--apply`. Drift → plan, get authorization, `--apply`, then rerun the check for zero drift.
7. **Post-deploy acceptance.** `daoyuan verify smoke-revalidation --target <env>` for Workshop cache refresh; `daoyuan verify image-cache --origin <origin> --image-url <url>` for Wiki images; `daoyuan verify env` for the Wiki's local runtime env files. For a selected acceptance suite use `daoyuan verify suite` (below); `verify preview|endpoints|cache-hit` are Planned (published package readback is `creator publication verify`): use the repository E2E commands named by the issue (see `daoyuan-preview-acceptance`).
8. **Production promotion.** `release`, `release pr check|merge` are Planned: follow the README release section (release PR from `dev-cf` to `main-cf`) with explicit Production authorization.

Character Creator: three deliveries stay distinct. `daoyuan creator build --target <env> [--out-dir <dir>] [--skip-debug]` only builds local Regex JSON bound to the target Workshop origin (`--out-dir` is relative to the repository root; without it the artifact lands in the run directory, `artifactPath`). Scripts CDN publication is `scripts release`. The installed Creator is a published Workshop package: release it with `daoyuan creator release --target <env> --draft <draftId> --entry-id <id> --artifact <path> [--note <text>]` (plan, read `steps` and `data`, then the same command with `--apply`); `--entry-id` is the platform `entry_<UUIDv7>` id, which `creator draft get --target <env> --draft <draftId>` lists in `data.regexEntries` next to each Regex `localId`. It saves the entry, reads it back exactly, validates, submits, approves with normal admin review authority, waits for publication and verifies the downloaded signed `.dymod` against the artifact; a failing step's `debugCommand` is the granular `creator draft get|update|validate|submit`, `creator submission status|approve` or `creator publication status|wait|verify` command, and a rerun resumes from the draft's stage. It needs the operator token (`daoyuan auth whoami --target <env>` must list `workshop.actor`), and the configured active administrator may maintain the Creator package across publishers while its original ownership and quota remain unchanged; a `blocked` result names what is missing. See the [creator release runbook](../../../docs/operations/character-creator-release.md). Never automate the Workshop UI through a browser, write a one-off script, or write the database directly to submit, approve or publish.

## Acceptance runs

An acceptance run names its candidate, target and suites explicitly and keeps its evidence in a local record (`.daoyuan/acceptance/<id>/`):

```sh
pnpm -s daoyuan acceptance start --acceptance <id> --candidate <sha> --target preview --suite creator-publication
pnpm -s daoyuan verify suite --acceptance <id> --suite creator-publication --target preview --candidate <sha> \
  --draft <draftId> --entry-id <entry_…>            # plan: prerequisites run, the rest is listed
pnpm -s daoyuan verify suite … --apply               # runs the remaining checks; reruns resume
pnpm -s daoyuan acceptance record --acceptance <id> --check <name> --run <runId>   # any other command's run
pnpm -s daoyuan acceptance report --acceptance <id>  # report.md/report.json, read-only
```

- Suites: `creator-publication` (operator → `deploy wait` for the candidate → `creator build` → `creator release`) and `tavern-native` (`tavern fixture status --expect-instance` → the native install/restore E2E). A suite never starts another one or a repository-wide test. A passed check is reported as `completed` and not rerun (`--rerun <check>` forces it); an interrupted one is resumed by its own command, which reads authoritative state first, so a restart never duplicates a submission or publication.
- The candidate in the record is fixed: a different `--candidate` fails, and other commits active on the Worker are recorded as `drift` at the deployment check, not adopted. Start a new acceptance for a new candidate.
- Before continuing unfinished operations or tests with `--apply`, `verify suite` observes the deployment once again, including when its earlier check passed. A completed suite does not repeat the read. In-flight checks are linked to the suite run before work starts, so `acceptance report` identifies an interrupted check even when the child never returned an envelope.
- Reuse earlier evidence (CI, an earlier record) with `acceptance record --status passed --reused-from <source> --reused-identity <input/environment identity>`; required gates stay required.
- Owned resources: record what the run created with `acceptance resource --kind workshop-package|tavern-fixture|auth-file --resource-id … --target … [--disposition disposable|retained|audit|shared] --locator draft=<draftId>|fixture=<fixture.json>|path=<file>`; `tavern fixture create --acceptance <id>` records its fixture. `acceptance cleanup --acceptance <id>` plans; `--apply` (a remote write: needs authorization) cleans only `disposable` ones through their existing operations, reads each back, and records per-resource outcomes, so the next plan lists only what remains. Shared accounts, hosts and releases are never owned.
- Tavern fixtures for native journeys: `tavern fixture create --port <port> --dependencies <node_modules>` (new identity), `start --fixture <fixture.json>` (same identity and data), `status --fixture … --expect-instance <uuid>` before continuing a journey, `stop`, `clean [--apply]`. An occupied port or another served instance fails; never attach to or reseed another host.
- `outcomePath` (`.daoyuan/runs/<id>/outcome.json`) shows completed steps and `currentStep` while a command runs and its final envelope afterwards; a `running` record whose process is gone was interrupted.

## Game versions

Follow the [game version maintenance guide](../../../docs/operations/maintenance.md). A same-series patch is `daoyuan version bump --from <x.y.z> --to <x.y.z> --card <file>` (plan), then the same with `--apply`. Read `data.steps` (each step's command, run ID and outcome, including reused work) and `data.pending`/`data.next`. Exit `3` (`manual_required`) here is a continuation point, not a stop-and-ask: review the compatibility artifact and add reviewed bindings or rerun with `--reviewed <reviewDigest>` once the facts are reviewed; commit the listed inputs and rerun; or supply reviewed summaries with `version summaries update --reviewed <file> --apply`. Ask the user before `--llm` (paid provider), before accepting removed identities you cannot judge, and before any `assets images sync --apply`. New series and larger upgrades run the granular `version` commands with explicit `--profile`, `--inherits-from`, capability and policy flags. Never write temporary extraction or comparison scripts, hand-edit generated Manifests, loaders or pools, or overwrite `data/cards/<version>/source.json`.

## Reading the result envelope

Every command prints exactly one compact JSON document on stdout:

```json
{"command":"daoyuan db migrate","status":"failed","runId":"…","steps":[{"name":"…","status":"…"}],
 "failedStep":"…","reason":"…","debugCommand":"daoyuan …","missing":["…"],
 "logPath":".daoyuan/runs/<id>/output.log","outcomePath":".daoyuan/runs/<id>/outcome.json","artifactPath":"…","data":{…}}
```

Commands that act on each declared Worker or ruleset (`deploy check|rollback|status|wait`, `waf plan|apply|emergency`, `verify env`, `storage response-store preview`) prefix every step with its target (`wiki/build`) and report `data.targets.<name>`. A read-only run checks every target; an `--apply` run stops at the first target that does not pass. `debugCommand` reruns the failing target alone.

| Exit | `status` | Meaning | What to do |
| --- | --- | --- | --- |
| `0` | `passed` | The requested scope fully passed (a dry run passes when it could plan) | Read `data`; for a plan, check `applied`, drift counts or `ready`/`blockers` before claiming success |
| `1` | `failed` | Operation, verification, drift `--check` or argument parsing failed | Follow the SOP below |
| `2` | `blocked` | Missing credentials, env file or provider login | Supply what `missing` names (env var, `apps/<app>/.env.cloudflare.<target>`, `daoyuan auth check`), then rerun; never work around it with another credential source |
| `3` | `manual_required` | A human decision or gate is required | Stop and ask the user; do not retry. `version bump` names its continuation in `data.next` (see "Game versions") |

### Failure SOP

1. Read `failedStep`, `reason` and `missing` from the envelope. Do not open `logPath` unless the reason is insufficient, and then read only the relevant tail.
2. `failedStep: "parse-arguments"` is a usage error: run the `debugCommand` (`daoyuan schema <command>`), fix the flags, rerun.
3. Otherwise run `debugCommand` exactly as given. It is the granular, usually read-only, command that reproduces or inspects that step (for example `daoyuan db preflight`, `daoyuan waf plan --check`, `daoyuan storage cors sync`). Use `diffPath`/`artifactPath` for drift details and plans.
4. Remediate the input, configuration or conflict, then resume with the next atomic command or rerun the composite command. After a partial `--apply` failure, first rerun the plan to read the current remote state; repeat `--apply` only when the plan shows the remaining change and the owning runbook says the step is safe to repeat.
5. Report the `runId`, `failedStep` and `reason` when escalating. Never paste tokens or full provider payloads; the CLI already redacts its own output.

Do not write a replacement script, call the provider API directly, or fall back to browser automation because a CLI step failed. Browsers verify user-facing behavior during acceptance (`daoyuan-preview-acceptance`); they never perform an operational step. If no CLI command covers the step, use the package script listed under "Remaining package scripts" or the procedure listed under "Planned operations without a command", and say so; if neither covers it, stop and ask the user, as for `manual_required`.

## Dry run versus `--apply`

- Mutating commands (`mutating: true` in `daoyuan schema`) default to a read-only plan and write only with `--apply`. Every mutating result reports `data.applied`.
- Always run the plan first, read what would change, and only then rerun the identical command with `--apply`.
- `--apply` does not grant authorization. The repository rules are unchanged: remote writes, deployments, releases and pushes need explicit authorization from the user for that environment and step; a code-change request does not grant it. Production needs explicit Production authorization; Preview writes are authorized only when the user or an invoked skill (such as `daoyuan-preview-acceptance`) says so.
- Exceptions without `--apply`: `auth login|logout` write only the local credential file; `verify smoke-revalidation` publishes one idempotent Registry Queue refresh trigger as part of the check.
- Plans and receipts (`storage response-store`) are paths relative to the repository root; keep operation records outside the checkout when the runbook says so.

## Remaining package scripts

The package scripts the CLI covers no longer exist; do not look for them. They include `generate:versions`, `validate:versions`, `validate:catalog-versions` and `generate:term-summaries` (now `daoyuan version generate|validate|summaries update`), the remote `db:*` preflight/migrate/verify-remote/grant scripts, `sync:site|artifact:waf`, `set:artifact:waf-emergency`, `sync:*` CORS/lifecycle/images, every `cf:check*` and `cf:rollback:*`, `deploy:*:check*` including `deploy:check-ip:check`, `release:script:*`, `sentry:release:reconcile`, `smoke:revalidation:*`, `response-store:retention`, `publish:script`, `sync:script-review-sdk:*` and `validate:agent-friendly`. The one-off `db:rebaseline:*`, `registry:adopt-current:*`, `env:run:*`, `migrate:applause:global-limiter`, and the Vercel-only `sync:applause:waf` and `upload:fonts` are deleted, not replaced.

Package scripts remain only where no command exists yet (spec section 7, phases 10–11):

- Development: `pnpm dev`, `pnpm build`, `pnpm test`, `pnpm check`, `pnpm build:data` (which `version build` runs), the remaining `pnpm generate:*` and `pnpm validate:*`, `pnpm audit:*`, `pnpm test:e2e:*`.
- Worker deploy writes: `pnpm deploy:wiki:*`, `pnpm workshop:deploy:cloudflare:*`, `pnpm deploy:notifications:*`, `pnpm deploy:check-ip`.
- Scripts: `pnpm build:script` (the build step `scripts release` runs) and `build:character-creator` for e2e fixtures with a loopback Workshop origin. Publishing a built package or promoting a historical release is `daoyuan scripts publish`.
- Database (local only): `pnpm --filter @daoyuan/database db:generate`, and the local lineage checks `db:check`, `db:verify-rebaseline` (the retained local catalog verifier, not the deleted rebaseline operator) and `db:verify-current-lineage[:pg17]`, which `verify local` runs. They never touch a remote database; remote work is `daoyuan db`.

Workers Builds entrypoints (`cloudflare-builds:*`, defined only in each App's `package.json`) are called by Cloudflare from the App directory, not by agents.

## Planned operations without a command

These have no `daoyuan` command and no package script. Never improvise one; follow the named procedure, or stop and ask.

- **Maintenance and access gates** (`gate`, Planned). Workshop admission is the Cloudflare Flagship access policy ([access gate](../../../docs/architecture/workshop-production-access-gate.md)). Targeting and flag state are changed by the user in the provider Dashboard ([decision](../../../docs/decisions/2026-07-25-workshop-production-access-gate.md), D-019): ask the user to make the change and never handle raw Discord IDs. A Preview flag switch under `daoyuan-preview-acceptance` follows that skill. Cron, Queue and Workflow drain and database writer fencing are operator procedures from the [migration record](../../../docs/architecture/workshop-postgres-supabase-migration-spec.md); each step needs explicit authorization.
- **Cache purge** (`cache purge`, Planned). The only documented purge is the exact-tag applause rankings purge in the [applause runbook](../../../docs/operations/applause-counter-operations.md#cache-correction); it is the one direct provider API call allowed, and only with explicit authorization for that target. Any other purge: stop and ask.
- **Applause emergency stop** (Planned; `waf emergency` accepts only `--ruleset artifact`). There is no command or documented procedure: stop and ask the user.

## Where command code lives

Every command is one capability with one implementation in the CLI. Apps contribute a declaration and libraries, never command code.

| What | Where |
| --- | --- |
| Kernel: registry, flags, help/schema, declaration loading, target fan-out, supervisor, worker, envelope | `tooling/daoyuan-ops-cli/src/kernel/` |
| A domain's contracts (id = command path, flags, summary, `mutating`, deadline, `runsIn`) | `tooling/daoyuan-ops-cli/src/domains/<domain>/contract.ts` |
| Command paths bound to contracts | `tooling/daoyuan-ops-cli/src/domains/<domain>/commands.ts`, registered in `domains/index.ts` |
| Each command's one implementation | `tooling/daoyuan-ops-cli/src/domains/<command path>.ts` |
| Declaration SDK and provision interfaces | `@daoyuan/ops-cli/app` (`tooling/daoyuan-ops-cli/src/app/`) |
| What a command acts on in an App: Worker names, WAF rulesets, optional steps, provisions | `apps/<app>/daoyuan.config.ts` (and `packages/data/daoyuan.config.ts` for catalog images and versions, `packages/card-data/daoyuan.config.ts` for card versions) |
| The App library that implements a provision | `apps/<app>/tooling/<domain>/provision.ts` or `tooling/build/provision.ts`, typed `satisfies <Provision>` |
| Operation SDK, targets, credentials, failure codes | `@daoyuan/cli` (`tooling/cli`) |

`runsIn` says where a command runs: `inCli()` in the CLI workspace; `inProvision('<name>')` in the one App that provides it, with that provision's import conditions; `eachWorker()` or `eachRuleset()` once per declared Worker or ruleset, each in its own App's workspace, narrowed by `--worker` or `--ruleset`.

To add a command:

1. Declare the contract in the domain's `contract.ts`: its id is the command path joined by dots, and `runsIn` says where it runs. Never add an `--app` or `--scope` flag; name what the command acts on.
2. Bind the path in the domain's `commands.ts`. Add a new domain to `domains/index.ts`.
3. Write the implementation at `src/domains/<command path>.ts`: `export default defineOperation(contract, run)`. Steps, outcomes and envelope data live there; App-specific work is a provision method the implementation calls through `context.subject`.
4. For App-specific work, add the provision interface to `src/app/provisions.ts`, implement it in the App's library and reference it from the App's `daoyuan.config.ts`. A real difference between Apps is an optional step declared in data, or a separate command.
5. In the same change, delete the package script, root alias and `main()`/argv/direct-run guard the command replaces. Add the script to the retired list in `tooling/verification/tests/package-scripts.test.ts`.
6. Run the CLI's unit tests (every operation loads at its path, matches its contract, and `each` flags match the declared names) and the App's typecheck and tests.

Never write command code in an App or package, and never import an App from the CLI: it loads declarations by path.
