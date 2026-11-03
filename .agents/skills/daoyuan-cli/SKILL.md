---
name: daoyuan-cli
description: Use whenever a DaoYuan task deploys, verifies or accepts a Preview/Production build, releases Scripts CDN assets or the Character Creator, runs database migrations or role grants, syncs or plans WAF, R2 CORS/lifecycle or Cache Rules, retires Response Store prefixes, syncs or cleans managed images, reconciles Sentry releases, or touches maintenance gates. Covers the unified `daoyuan` operations CLI, its JSON envelope, failure recovery and the dry-run/--apply rule.
---

# DaoYuan operations CLI

The `daoyuan` CLI (`tooling/daoyuan-ops-cli`) is the single entrypoint for deployment, acceptance and remote operations. The operator package scripts it covers are removed; prefer it over provider CLIs (`wrangler`, `sentry-cli`, `gh api` writes), ad-hoc fetch loops, temporary scripts and browser clicking. The [specification](../../../docs/compose/spec/workshop-cli-operator-authority.md) owns the contract; this skill is how to operate it.

## Activation scope

Use this skill when the task involves any of:

- Preview or Production delivery: deploy checks, rollback, post-deploy verification, release PR promotion.
- Database preflight, migrations, remote schema verification, administrator bootstrap or role grants.
- WAF plan/sync and emergency stops; R2 CORS, Script Review lifecycle, Response Store retention.
- Managed image verify/sync/clean; Scripts CDN build/release and Cache Rules; Character Creator builds.
- Sentry release reconciliation; maintenance gates and cache purges (Planned: see below).

Routine development commands (`pnpm dev`, `pnpm build`, `pnpm test`, `pnpm check`) stay package scripts and are not part of this skill.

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
2. **Is the target build deployable?** `daoyuan deploy check --target <env> --app wiki|workshop|notifications` (a full build plus `wrangler deploy --dry-run`).
3. **Does the target database need forward migrations?**
   `daoyuan db preflight --target <env>` → `daoyuan db migrate --target <env>` (plan) → with authorization `… --apply` → `daoyuan db verify-remote --target <env>`.
4. **Deploy.** Workers deploy through Workers Builds on push/merge. `deploy status|wait|trigger` are Planned: until then confirm the active version with the app's documented readback (README release table and [Workers Builds runtime](../../../docs/architecture/cloudflare-workers-builds-runtime.md)). Roll the Wiki back with `daoyuan deploy rollback --target <env> --app wiki --version <uuid> [--apply]`.
5. **Scripts CDN** (separate from Workers, Preview before Production):
   `daoyuan scripts release --channel preview --app-origin https://preview.daoyuan.mayuworld.com` (plan; check `data.ready` and `data.blockers`) → `… --apply` → read `https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/manifest.json` and confirm `gitSha` (`scripts verify` is Planned). Production uses `--channel prod` from a clean tree.
6. **Edge and infrastructure drift gates** as the change requires: `daoyuan waf plan --scope site|applause|artifact --check`, `daoyuan scripts sync-rules --check`, `daoyuan storage cors sync --target <env> --scope private|public`, `daoyuan storage lifecycle sync --target <env>`. Drift → plan, get authorization, `--apply`, then rerun the check for zero drift.
7. **Post-deploy acceptance.** `daoyuan verify smoke-revalidation --target <env>` for Workshop cache refresh; `daoyuan verify image-cache --origin <origin> --image-url <url>` for Wiki images; `daoyuan verify env --app wiki` for local runtime env files. `verify preview|endpoints|cache-hit|package|suite` are Planned: use the repository E2E commands named by the issue (see `daoyuan-preview-acceptance`).
8. **Production promotion.** `release`, `release pr check|merge` are Planned: follow the README release section (release PR from `dev-cf` to `main-cf`) with explicit Production authorization.

Character Creator: `daoyuan creator build --target <env> [--out-dir <dir>] [--skip-debug]` binds the target Workshop origin; `--out-dir` is relative to the repository root, and without it the artifact lands in the run directory (`artifactPath`). The granular `creator draft|submission|publication` commands and `creator release` are Planned (they need the operator route). Until then follow the [creator release runbook](../../../docs/operations/character-creator-release.md); never automate the Workshop UI through a browser or write a one-off script to submit, approve or publish.

## Reading the result envelope

Every command prints exactly one compact JSON document on stdout:

```json
{"command":"daoyuan db migrate","status":"failed","runId":"…","steps":[{"name":"…","status":"…"}],
 "failedStep":"…","reason":"…","debugCommand":"daoyuan …","missing":["…"],
 "logPath":".daoyuan/runs/<id>/output.log","artifactPath":"…","data":{…}}
```

| Exit | `status` | Meaning | What to do |
| --- | --- | --- | --- |
| `0` | `passed` | The requested scope fully passed (a dry run passes when it could plan) | Read `data`; for a plan, check `applied`, drift counts or `ready`/`blockers` before claiming success |
| `1` | `failed` | Operation, verification, drift `--check` or argument parsing failed | Follow the SOP below |
| `2` | `blocked` | Missing credentials, env file or provider login | Supply what `missing` names (env var, `apps/<app>/.env.cloudflare.<target>`, `daoyuan auth check`), then rerun; never work around it with another credential source |
| `3` | `manual_required` | A human decision or gate is required | Stop and ask the user; do not retry |

### Failure SOP

1. Read `failedStep`, `reason` and `missing` from the envelope. Do not open `logPath` unless the reason is insufficient, and then read only the relevant tail.
2. `failedStep: "parse-arguments"` is a usage error: run the `debugCommand` (`daoyuan schema <command>`), fix the flags, rerun.
3. Otherwise run `debugCommand` exactly as given. It is the granular, usually read-only, command that reproduces or inspects that step (for example `daoyuan db preflight`, `daoyuan waf plan --check`, `daoyuan storage cors sync`). Use `diffPath`/`artifactPath` for drift details and plans.
4. Remediate the input, configuration or conflict, then resume with the next atomic command or rerun the composite command. After a partial `--apply` failure, first rerun the plan to read the current remote state; repeat `--apply` only when the plan shows the remaining change and the owning runbook says the step is safe to repeat.
5. Report the `runId`, `failedStep` and `reason` when escalating. Never paste tokens or full provider payloads; the CLI already redacts its own output.

Do not write a replacement script, call the provider API directly, or fall back to browser automation because a CLI step failed. If no CLI command covers the step, use the package script named in the owning runbook and say so.

## Dry run versus `--apply`

- Mutating commands (`mutating: true` in `daoyuan schema`) default to a read-only plan and write only with `--apply`. Every mutating result reports `data.applied`.
- Always run the plan first, read what would change, and only then rerun the identical command with `--apply`.
- `--apply` does not grant authorization. The repository rules are unchanged: remote writes, deployments, releases and pushes need explicit authorization from the user for that environment and step; a code-change request does not grant it. Production needs explicit Production authorization; Preview writes are authorized only when the user or an invoked skill (such as `daoyuan-preview-acceptance`) says so.
- Exceptions without `--apply`: `auth login|logout` write only the local credential file; `verify smoke-revalidation` publishes one idempotent Registry Queue refresh trigger as part of the check.
- Plans and receipts (`storage response-store`) are paths relative to the repository root; keep operation records outside the checkout when the runbook says so.

## Remaining package scripts

The operator package scripts the CLI covers (`db:*` preflight/migrate/verify-remote/grants, `sync:site|artifact:waf`, `set:artifact:waf-emergency`, `sync:*` CORS/lifecycle/images, `cf:check|rollback:*`, `deploy:*check*`, `release:script:*`, `sentry:release:reconcile`, `smoke:revalidation:*`, `response-store:retention`) no longer exist; do not look for them. Package scripts remain only where no CLI command exists yet: Worker deploy writes (`pnpm deploy:wiki:*`, `pnpm workshop:deploy:cloudflare:*`, `pnpm deploy:notifications:*`), `pnpm publish:script --promote` for historical Scripts releases, `env:run:*` database rebaseline and Registry adoption, historical Vercel `sync:applause:waf`, `build:character-creator` for e2e fixtures with a loopback Workshop origin, and font upload.
