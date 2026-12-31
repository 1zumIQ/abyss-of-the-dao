# Workers Builds Runtime and GitHub Control Plane

## Topology and triggers

| Worker project | Branch updating its active environment | Other branch builds |
| --- | --- | --- |
| daoyuan-wiki-preview | dev-cf | disabled |
| daoyuan-workshop-preview | dev-cf | disabled |
| daoyuan-wiki | main-cf | disabled |
| daoyuan-workshop | main-cf | disabled |
| daoyuan-check-ip | main-cf | disabled; no Preview Worker |
| daoyuan-notifications-preview | dev-cf | disabled |
| daoyuan-notifications | main-cf | disabled |
| daoyuan-og-preview | dev-cf | disabled |
| daoyuan-og | main-cf | disabled |

All nine are connected. `daoyuan-og` holds a placeholder without a route until its [first `main-cf` build](./og-image-worker.md#deployment-order). `dev-cf` is the GitHub default branch and day-to-day integration trunk; task PRs target it and its matching builds update Preview. Production remains bound to `main-cf`: manually merge a `dev-cf` to `main-cf` release PR after explicit Production release authorization to trigger matching Production builds. GitHub's default branch and these deployment bindings are independent. Current provider API readback is required before changing them. Each project root is its own apps/wiki, apps/workshop, apps/check-ip, apps/notification-worker, or apps/og-worker workspace. Build uses pnpm cloudflare-builds:prepare; branch deployment uses cloudflare-builds:deploy; nonproduction Wiki/Workshop/Notification/OG Worker uses cloudflare-builds:upload. The underlying root Turbo filter includes the selected app's real dependencies; app-source sharing is prohibited.

Preview Wrangler routes use example hosts in Git. Wiki replaces the host from
`NEXT_PUBLIC_SITE_URL` and derives the Workshop object host by prepending
`workshop-objects.`. Workshop uses `PUBLIC_SITE_ORIGIN`. The notification
and OG Preview triggers use the private `DAOYUAN_PREVIEW_ORIGIN` build variable
for their routes, and the notification one for its auth origin. The three values must identify the same
origin. Use the project build commands to render the routes before deployment.
For manual bucket policy changes, substitute the configured Preview object
host for the example in the public bucket cache rule.

The notification and OG Workers' prepare step runs the checks and a Wrangler dry run, and
Wrangler bundles again at deploy or upload. Builds need no session secret:
`keep_vars` retains `DAOYUAN_AUTH_SESSION_SECRET`, or the OG Worker's Redis
variables, already stored on the Worker.

Each trigger watches its own `apps/wiki/*`, `apps/workshop/*`, `apps/check-ip/*`,
`apps/notification-worker/*` or `apps/og-worker/*` path, one `<workspace>/*` rule for every
workspace the app depends on, directly or through another workspace (any
dependency field, since a build installs and may build each with its own dev
dependencies), and the following shared build inputs:

```text
tooling/cli/**
tooling/verification/**
patches/**
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
turbo.json
tsconfig.json
eslint.config.mjs
.oxlintrc.json
```

The dependency rules come from the workspace graph
([derivation](../../tooling/daoyuan-ops-cli/src/domains/deploy/build-inputs.ts)),
and `daoyuan deploy status --target <target> --worker <worker>` reports them as
`watchPaths.expected`, with the derived inputs the active build's trigger
does not cover (`unwatched`), its excludes that can drop their files
(`excluded`) and its includes beyond them (`extra`), compared by coverage. A trigger that watched all of `packages/*`
started a new Wiki version, with an empty Response Store, for the
Workshop-only quota change of #1171, which touched `packages/domain` and
`packages/editor` and no Wiki input
([#1257](https://github.com/1zumIQ/abyss-of-the-dao/issues/1257)). With the
derived rules a change outside them builds no new version, and `deploy wait`
reports that Worker `unchanged` while the others deploy: the served version
already holds the candidate's watched sources. Excluding a path is safe only
while no build reads it. Workers Builds builds anyway for a push of 20 or more
commits or 3,000 or more files, and a dependency added to a Worker needs its
rule before the change ships; `deploy status` names it as `unwatched`.

Apply the derived list to Production and active Preview triggers. Shared CLI execution, lint rules and compiler configuration can change
without an app or lockfile edit. Runtime version is rooted in package.json
devEngines.runtime and lockfile, not retired .node-version. Changed Dashboard
bootstrap values need explicit operation; local declarations alone do not update
them. Each hosted Workers Builds entrypoint checks its running Node.js version
against the root pin before preparing, uploading or deploying an artifact.

The Wiki build downloads the [Git LFS files](../development/local-development.md#1-install-dependencies)
when it compiles, about 58 MB each time. A Turbo cache hit downloads nothing. An app that starts
to bundle LFS files needs the same step before its compiler, as in Wiki's
[`run-build.ts`](../../apps/wiki/tooling/build/platform/run-build.ts).

## Configuration planes

Build API credentials authenticate the build uploader/deployer and remain separate from application/runtime config. Shared build variables are NODE_VERSION, PNPM_VERSION and explicit DAOYUAN_ENVIRONMENT. Wiki adds strict platform selector, asset/site/canonical origins, agent toggle, and Web Analytics token. Workshop adds strict selector/zone enable/Registry trust root/public Blob/site origins and NODE_OPTIONS max-old-space-size=4096 within 8 GiB build memory for typed lint. Check IP needs no provider selector, public origin, runtime vars or bindings. The Notification Worker needs only the shared variables.

Runtime variables/bindings follow app Wrangler/environment/deploy ownership. Build variables cannot silently override runtime secrets or cross environment. Preview build/upload receives Preview-only inputs even for unrelated branches; Production config belongs only to exact production trigger. Public keys/config are distinct from secrets; credentials/HMAC/keyring never enter source/output/comment/URL/logs. Exact variable inventory comes from checked-in deployment contracts.

Workers Builds deploys preserve Dashboard-owned runtime variables with Wrangler `--keep-vars`. They do not combine that ownership model with `--strict`, because Wrangler classifies every intentionally omitted Dashboard variable as a conflict and aborts before upload. Existing target identity, artifact manifest, browser trust attestation, and generated configuration checks continue to fail closed before Wrangler runs.

All existing Wiki/Workshop triggers receive the remote-cache URL, namespace, bearer
token and shared artifact-signature key as plain build variables. Preview triggers
use the Preview namespace; `main-cf` uses the Production namespace. Target and App build
inputs remain part of each compilation hash. Only Workers Builds admit these
credentials; local development and GitHub CI retain their existing local caches.
The [cache runbook](../operations/workers-build-cache.md) owns
scope, isolation, compiled outputs, invalidation, retention and acceptance.

## Version, deployment, and branch lifecycle

An uploaded version is not an active deployment. PR and version builds cannot publish Production. Manual Builds API preview selects exact source identity without updating active environment. Manual Production explicitly selects one unit and compatible commit. Retry preserves selected build's original trigger. Rollback uses provider retained versions plus database/artifact/reader compatibility; code rollback cannot undo durable schema or latest CDN facts.

Wrangler JSONC and owned scripts are repository configuration authority; provider readback verifies actual binding/project/trigger state, not a parallel handwritten resource inventory. Branch lifecycle is dev-cf Preview and main-cf Production; neither changes historic Vercel projects/domains/environments/redirects. Scripts stays Vercel-only; explicit script release owns CDN.

Workers Builds GitHub checks/previews are deployment feedback. The [CI workflows](../operations/ci.md) own verification. Use `pnpm verify:local` to reproduce the full gate. Every remote write/push/deploy/resource change requires explicit authorization; dry-run/build/readback can proceed independently. Keep independent delivery rollback, fail-closed zone behavior and no automatic migration/CDN publishing. A Workshop build stops before `wrangler deploy` when its database lacks a table or column it reads ([order](../operations/releases.md)).

Follow the [contribution guide](../../CONTRIBUTING.md#commits-issues-and-pull-requests) for issue-linked commits, release PR summaries and automatic issue closure, and the [release guide](../operations/releases.md) for release commands.
