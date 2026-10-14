# ADR: Use Workers Builds and GitHub integration for Cloudflare delivery

> Status: Accepted / Frozen. Preview connected; Production unconfigured at the recorded checkpoint.
>
> Date/frozen date: 2026-08-01.
>
> Implementation evidence (2026-08-14): Wiki/Workshop Preview projects connected to `dev-cf`; Production projects and `main-cf` triggers still unconfigured. [Project structure](../architecture/project-structure.md) owns current facts.
>
> After freezing, only implementation evidence and nonsemantic corrections may be added; release behavior, permission boundaries, or branch-model changes require a new ADR.
>
> [Delivery specification](../architecture/cloudflare-git-deployment-spec.md) · [runtime architecture](../architecture/cloudflare-workers-builds-runtime.md).

## Context

Wiki/Workshop had local Cloudflare build/manual Wrangler release tooling on `dev-cf`. Wiki v1 prohibited Git integration and required upload, manual candidate smoke, and exact UUID promotion. This suited early migration but lacked commit-linked cloud builds, PR preview URLs/comments, and automatic environment delivery.

The selected control plane connects existing GitHub repository `1zumIQ/abyss-of-the-dao` to Cloudflare reproducible builds/deployment. Ordinary branches/PRs must remain isolated from Production runtime credentials/bindings.

## Decision drivers

Cloudflare builds must not depend on untracked local environments. `dev-cf` identifies Preview, `main-cf` Production; other branches get reviewable versions without active Production changes. Apps retain independent build/failure/rollback/status, environment secrets/bindings/routes/history remain isolated, and exact manual cloud builds remain possible. This does not restore GitHub Actions Quality.

## Considered options

### 1. Retain only local manual Wrangler deployment

Rejected as primary control plane; retain explicit emergency/diagnostic commands without making Git builds depend on them.

### 2. Generate all previews in one Production Worker project

Rejected: unmerged code would share Production build variables/runtime capabilities/deployment identity.

### 3. Use independent Preview and Production projects connected to the same repository

Accepted: separate variables/secrets/bindings/history/triggers; ordinary branches only in Preview, Production only `main-cf`.

### 4. Run Wrangler from GitHub Actions

Rejected: reintroduces runner/token/workflow budgets instead of native Workers Builds. Future Quality CI needs its own ADR.

## Decision

1. Use Workers Builds GitHub integration for `1zumIQ/abyss-of-the-dao`.
2. Wiki/Workshop retain independent Preview/Production projects, originally four connected projects. The later Check IP ADR adds a fifth.
3. Successful `dev-cf` builds update the respective active Preview deployments.
4. Successful `main-cf` builds update the respective active Production deployments; failures leave active deployment unchanged.
5. Other branches/PRs run only Preview-project nonproduction builds and upload independent versions/Preview URLs without changing active Preview/Production.
6. Preview nonproduction triggers explicitly exclude `main-cf` to avoid redundant builds.
7. Production projects disable ordinary nonproduction branch builds, preventing PR access to Production variables/secrets/bindings.
8. Workers Builds API owns exact manual cloud triggering; dashboard retry reruns existing builds. No Deploy Hook in v1. Manual Production accepts no branch argument: latest remote `main-cf`, or optional SHA proven reachable from it. Select one explicit `wiki`/`workshop`, no `--all`. Display Worker, exact SHA, HEAD/`--commit` source, and active version, with a second confirmation unless `--yes`. Frozen delivery specification owns identity/command/audit boundaries.
9. No additional repository-level approval for daily branch/push/PR. Direct push to `main-cf` has Production-release semantics; v1 adds no extra branch protection/required approval.
10. Retire obsolete nonmonorepo `cf-main` locally/remotely and create `main-cf` from the current monorepo baseline. Remote branch deletion/first GitHub App connection remain explicit auditable external writes.
11. Supersede [Wiki section 16](./2026-07-29-wiki-vinext-cloudflare.md) and manual UUID promotion as its only release entry. Other runtime/data/route/provider/rollback rules remain.
12. Hosted builds run only the target and workspace dependency closure's typecheck/lint/Cloudflare build/artifact validation. No tests/full local verification/database/browser/Rust/Cargo/WASM in hosted builds; pre-push retains the full local gate.
13. Cloudflare exclusively stores cloud build variables/secrets/runtime secrets/bindings. GitHub supplies source/checks/PR comments, with no Cloudflare/business secret values. Repository stores key/type/environment contracts only; local `.env.cloudflare.*` is diagnostic/emergency input, never Workers Builds input.
14. Use native build/deploy state and version rollback. Add no postdeploy smoke orchestration, automatic rollback, notifications, hook, cross-Worker atomic release, or remote drift system. Existing health/readiness retain runtime responsibilities.

## Consequences

Commit→build→version→deployment is traceable. PR previews are isolated. One monorepo commit can independently build Wiki/Workshop; architecture owns correct watch paths/shared dependency triggers. `main-cf` creates only Production builds and successful push no longer requires manual promotion.

API trigger tokens, build tokens, runtime secrets, and bindings are distinct permissions and never interchangeable/committed. Values remain in corresponding Cloudflare project/trigger scopes, not GitHub Secrets. Rebuilding an old SHA creates a new version and does not restore a historical artifact; version rollback owns exact artifact restoration. Manual operations remain one Worker at a time, without atomic-release claims.

GitHub Actions Quality stays disabled. Platform checks prove target-level gates/artifacts/deployment only, not full `pnpm verify:local`. Add recovery automation only through a later decision supported by real failures.
