# ADR: Retire automatic GitHub Quality in favor of a local push gate

> Release amendment (2026-08-30): Workshop is released. The pre-launch database decision cited here is historical gate context and grants no new rebaseline authority. Follow [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> CI amendment (2026-10-20): [Run `pnpm check` on pull requests to dev-cf](./2026-10-20-github-check-workflow.md) restores a narrow GitHub check. The local pre-push gate below is unchanged.
>
> Cache amendment (2026-10-20): the gate's stages are unchanged, but its database, resolver drift and local browser stages run as Turbo tasks keyed on the sources they exercise and replay from cache when those sources already passed; `TURBO_FORCE=true` reruns them.
>
> Status: Accepted, as amended above. On 2026-07-28 the user's decision to disable automatic GitHub CI superseded this record's original secretless GitHub CI design; since then the record describes that retirement and the local push gate.
>
> Original date: 2026-07-27. Supersession date: 2026-07-28.
>
> Verification amendment: [Project structure](../architecture/project-structure.md#12-verification-and-invariants) owns the current local gate. Cloudflare verification is the default; Vercel verification is optional as described below. The original CI suspension and completed release evidence remain historical.

## Context

The repository previously ran a GitHub Quality workflow for PRs, `dev`, and `main` without business secrets. Remote runs encountered Catalog timeouts, Workshop lint/typecheck heap exhaustion, and long source-check delays on shared runners after throttling. Exact runs, failures, and cancellations belong to the living specification's `E-CI-001` evidence record.

The user suspended GitHub CI pending a separate redesign. This decision did not change the three-zone Vercel Git deployment gates or authorize deployment, migrations, provider writes, or releases. The separately authorized Workshop rollout and two exact database rebuilds completed on 2026-07-28 are owned by the [database rebaseline ADR](./2026-07-27-workshop-prelaunch-database-rebaseline.md) and living specification. They did not reinstate CI.

## Decision

1. Remove `.github/workflows/quality.yml`; PRs and pushes no longer create automatic GitHub Quality runs.
2. Remove shared-runner-only `check:ci`, `build:ci`, Workshop heap wrappers, Catalog single-worker/file serialization, and four 300-second timeouts.
3. Keep normal local `pnpm check`, `pnpm build`, and the owning database, WASM, Playwright, Next build-invariant, HTTP-semantics, and production-browser commands.
4. Root `pnpm verify:local` runs the full pre-release local gate sequentially. Husky `pre-push` enforces it before a push.
5. The gate does not install dependencies, read remote provider environments, migrate, deploy, release, or make other external writes.
6. At this historical decision, Wiki, Workshop, and Scripts retained `deploymentEnabled` with `"**": false`, the remediation branch disabled, `dev: true`, and `main: false`. Only the remediation branch was to be pushed, without triggering Vercel Git deployment. Resolve current topology from checked-in configuration.
7. This ADR did not independently replace the prerequisite that GitHub Quality pass before remote rebuilding. The user later explicitly substituted the full local gate and authorized Preview/Production rebuilds under the owning ADR.

## Local gate

`pnpm verify:local` covers:

- `pnpm check`;
- Workshop `db:check`, rebaseline, and current-lineage verification;
- Resolver WASM reproducibility and drift;
- navigation Playwright tests;
- repository `pnpm build` (Cloudflare), followed by Cloudflare HTTP and production-browser verification;
- optional Vercel build and fresh Wiki/Workshop Next artifact checks when `DAOYUAN_VERIFY_VERCEL` is exactly `true`; the shell value takes precedence over root `.env.local`, and `--assume-fresh` reads the artifacts built by that optional stage;
- desktop, 320px, 360px, no-JavaScript, forced-colors, and reduced-motion production flows.

Explicit `pnpm verify:vercel` always runs the Vercel build and artifact checks, regardless of the optional-gate preference. Checked-in package commands and the current architecture specification own the exact suite inventory.

## Consequences

Push failures are caught locally before external writes. GitHub has no required Quality check under this decision; reproducible local commands and hooks own verification. Restoring CI requires a fresh assessment of runner size, concurrency, caching, timeouts, cost, and required checks rather than restoration of the reverted temporary budgets.
