# Workers Builds Runtime and GitHub Control Plane

## Topology and triggers

| Worker project | Branch updating its active environment | Other branch builds |
| --- | --- | --- |
| daoyuan-wiki-preview | dev-cf | upload preview version only |
| daoyuan-workshop-preview | dev-cf | upload preview version only |
| daoyuan-wiki | main-cf | disabled |
| daoyuan-workshop | main-cf | disabled |
| daoyuan-check-ip | main-cf | disabled; no Preview Worker |
| daoyuan-notifications-preview | dev-cf | not yet connected; deploy-only |
| daoyuan-notifications | main-cf | not yet connected; deploy-only |

The first five projects are connected; the notification Workers need creating and connecting, an external write that requires authorization. `dev-cf` is the GitHub default branch and day-to-day integration trunk; task PRs target it and its matching builds update Preview. Production remains bound to `main-cf`: manually merge a `dev-cf` to `main-cf` release PR after explicit Production release authorization to trigger matching Production builds. GitHub's default branch and these deployment bindings are independent. Current provider API readback is required before changing them. Each project root is its own apps/wiki, apps/workshop, or apps/check-ip workspace. Build uses pnpm cloudflare-builds:prepare; branch deployment uses cloudflare-builds:deploy; nonproduction Wiki/Workshop uses cloudflare-builds:upload. The underlying root Turbo filter includes the selected app's real dependencies; app-source sharing is prohibited.

The notification Workers have no prepare step, because Wrangler bundles them at deploy.
Their project root is `apps/notification-worker`, and the deploy command is
`pnpm cf:deploy:preview` or `pnpm cf:deploy:production`.

Each trigger includes its own `apps/wiki/*`, `apps/workshop/*`, `apps/check-ip/*` or
`apps/notification-worker/*` path and the following shared build inputs:

```text
packages/*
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

Apply the shared list to Production, active Preview and other-branch upload
triggers. Shared CLI execution, lint rules and compiler configuration can change
without an app or lockfile edit. Runtime version is rooted in package.json
devEngines.runtime and lockfile, not retired .node-version. Changed Dashboard
bootstrap values need explicit operation; local declarations alone do not update
them.

## Configuration planes

Build API credentials authenticate the build uploader/deployer and remain separate from application/runtime config. Shared build variables are NODE_VERSION, PNPM_VERSION and explicit DAOYUAN_ENVIRONMENT. Wiki adds strict platform selector, asset/site/canonical origins, agent toggle, and Web Analytics token. Workshop adds strict selector/zone enable/Registry trust root/public Blob/site origins and NODE_OPTIONS max-old-space-size=4096 within 8 GiB build memory for typed lint. Check IP needs no provider selector, public origin, runtime vars or bindings.

Runtime variables/bindings follow app Wrangler/environment/deploy ownership. Build variables cannot silently override runtime secrets or cross environment. Preview build/upload receives Preview-only inputs even for unrelated branches; Production config belongs only to exact production trigger. Public keys/config are distinct from secrets; credentials/HMAC/keyring never enter source/output/comment/URL/logs. Exact variable inventory comes from checked-in deployment contracts.

Workshop Preview's two triggers additionally receive the remote-cache URL,
namespace, bearer secret and artifact-signature secret. Only Workers Builds
admit these credentials; local development and GitHub CI retain their existing
local caches. The [cache runbook](../operations/workers-build-cache.md) owns
scope, isolation, compiled outputs, invalidation, retention and acceptance.

## Version, deployment, and branch lifecycle

An uploaded version is not an active deployment. Manual Builds API preview selects exact source identity without updating active environment. Manual Production explicitly selects one unit and compatible commit. Retry preserves selected build's original trigger. Rollback uses provider retained versions plus database/artifact/reader compatibility; code rollback cannot undo durable schema or latest CDN facts.

Wrangler JSONC and owned scripts are repository configuration authority; provider readback verifies actual binding/project/trigger state, not a parallel handwritten resource inventory. Branch lifecycle is dev-cf Preview and main-cf Production; neither changes historic Vercel projects/domains/environments/redirects. Scripts stays Vercel-only; explicit script release owns CDN.

Workers Builds GitHub checks/previews are deployment feedback. They do not restore disabled automatic GitHub Quality or replace full local pre-push verify:local. Every remote write/push/deploy/resource change requires explicit authorization; dry-run/build/readback can proceed independently. Keep independent delivery rollback, fail-closed zone behavior and no automatic migration/CDN publishing.
