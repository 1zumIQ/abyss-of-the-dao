# Workers Builds remote cache

Wiki and Workshop use a self-hosted [Turborepo Remote Cache](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare)
Worker backed by the private `daoyuan-turbo-cache` R2 bucket. This is separate
from Workers Builds' pnpm dependency cache. Cloudflare's automatic framework
output cache does not support this Vinext project.

## Admission and ownership

Wiki and Workshop Workers Builds use the same cache service. The `dev-cf`
Preview builds share a namespace and signature key with trusted CI. Production
uses its own namespace and credentials. [CI cache access](./ci.md#remote-cache) uses the same service. PR jobs cannot publish into the shared team.

| Build path | Namespace | Access |
| --- | --- | --- |
| Wiki/Workshop `dev-cf` | `daoyuan-ci` | Read/write, CI team signing key |
| Wiki/Workshop `main-cf` | `daoyuan-workers-production` | Read/write, Production signing key |
| GitHub Actions | `daoyuan-ci` | Write on trusted pushes, daily warmups and merge groups, read on pull requests |
| Verified PR jobs | `daoyuan-ci-pr-N` | Private uploads and fallback reads for this PR only |
| Local and cloud agent Turbo tasks | `daoyuan-ci` | Read only with explicit configuration |
| Check IP and Notification Worker | None | No remote-cache credentials provisioned |

All existing Wiki/Workshop build triggers receive `TURBO_API`, `TURBO_TEAM`,
`WORKERS_BUILD_CACHE_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY`. The endpoint
is `https://daoyuan-turbo-cache.manyuchiq.workers.dev`. The Worker retains its original `TURBO_TOKEN`
for Production. Preview triggers keep the writer and signing key in encrypted build variables. The [authorization patch](../../tooling/turbo-cache/README.md)
limits the reader and writer to the shared team. A separate Worker secret signs short-lived PR credentials.

The shared `@daoyuan/workers-builds/cache` entrypoint enables remote access only
with `WORKERS_CI=1` and all four cache variables. Each App's build entrypoint
already validates the explicit `preview|production` target. The helper maps
`WORKERS_BUILD_CACHE_TOKEN` to `TURBO_TOKEN` for Turbo only.
Other invocations use the existing local cache and remove remote credentials.
Turbo verifies artifact signatures on download. Keep Production build credentials out of
local files, GitHub Actions, application bindings and client configuration.

The Platform/deployment tooling owner maintains the Worker, bucket, retention
and build variables. Application delivery remains owned by the existing App
build entrypoints. Root Turbo commands can use the shared cache independently of this wrapper.

## Cached work and invalidation

The existing filtered `typecheck` and `lint` tasks retain their full checks and
their existing source, configuration, dependency and boundary-registry inputs.
Successful results persist even when a later upload/deployment fails.

For Wiki and Workshop Workers Builds of either target, the build entrypoint runs
`build:cloudflare:compile` through Turbo instead of directly calling Vinext, so
each App compiles under its filtered build environment. The task runs the same
Vinext build and caches only raw `dist/**`, including
client/server JavaScript, assets, manifests, `BUILD_ID`, Wrangler configuration
and the source maps needed by the later Sentry preparation. Vinext does not
provide a persistent incremental compiler cache here; reuse is of a complete
compilation result. Its generated build ID stays with those exact bytes.
The local `pnpm test:e2e:wiki-built-cache` runs the same Wiki task
with `CLOUDFLARE_ENV=preview` before its built-cache suite. Local commands
use disk caching by default and can opt into remote reads.

The task hashes application production sources/configuration, the workspace
dependency source closure through `transit` and its stylesheets through
`stylesheets`, lockfile/external dependencies, root CLI/verification tooling,
patches, TypeScript/workspace configuration,
the actual Node version/platform/architecture, Node options, and the existing
App build environment inventory. That inventory includes target, public and
canonical origins, Registry trust root, Blob origin, Flagship ID, analytics and
server/browser Sentry configuration. A source, dependency, toolchain or browser
configuration change invalidates the result. Preview and Production inputs differ.
Each App's task also hashes the App's local env files: `.env*`, whose names
Vinext and the Cloudflare Vite plugin select by build mode and
`CLOUDFLARE_ENV`, and `.dev.vars*`, which the plugin copies into the Worker's
preview variables. It excludes the checked-in `.env*.example` templates, which
no build reads. Workers Builds checkouts have none of these files; locally, a
worktree with other env values never replays another worktree's compilation.

Build UUID, branch and current commit SHA are not compilation inputs. After
every cache hit or miss, the provider still validates the Worker/container and
browser artifacts, prepares/injects Sentry Debug IDs, writes Sentry metadata for
the **current source commit**, and writes the deployment configuration manifest.
The cache excludes `.sentry-sourcemaps` and the deployment manifest created by
that post-processing. Source-map upload, release tracking, Registry handoff,
container image publication, version upload and deployment stay outside the
cached task. Those steps never receive the cache credentials. A hit reuses
`BUILD_ID`, so a browser Sentry release that already exists keeps the commit
that first compiled it; each deployment still records its own deploy and Worker
version release.

Missing cache configuration uses the full local execution path. Connection,
authentication, signature and cache-service failures are Turbo cache misses or
warnings, not a reason to skip validation or to accept partial output. The
client's remote request timeout is 30 seconds, because it also bounds the whole
artifact download; Turbo retains its normal retry/upload behavior. Never catch a failed lint/typecheck/compile as a cache
failure or publish its partial outputs.

## Service deployment and retention

The deployed upstream revision is
[`fdbf76b8eedb1575aea7abd56e74b6568218212b`](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare/tree/fdbf76b8eedb1575aea7abd56e74b6568218212b)
(API 5.1.0). The repository records the deployment overrides in
[`tooling/turbo-cache/wrangler.jsonc`](../../tooling/turbo-cache/wrangler.jsonc).
Follow the [patched build instructions](../../tooling/turbo-cache/README.md#rebuild-and-verify)
to preserve CI authorization and existing variables during deployment. The upstream generates
the final Worker entrypoint, asset bindings and daily cleanup cron. No D1
dashboard-statistics database is provisioned.

Artifacts expire after seven days. The Worker runs upstream expiration at
03:00 UTC daily with `BUCKET_OBJECT_EXPIRATION_HOURS=168`; an independent R2
lifecycle rule also expires objects after seven days and abandons incomplete
multipart uploads after one day. R2 lifecycle deletion is asynchronous.
The repository's seven-day/10-GB settings continue to govern local Turbo disk
caches; that local size limit is not an R2 bucket quota.

The bucket has no public domain. Requests to the artifact API require the
bearer secret; the upstream static dashboard shell is public but no statistics
database is bound. Keep the service independent of application deployments.
Rotate each Worker credential with just its authorized consumers. Keep the
signature key in step within each team. Rotating it makes older signatures
miss and rebuild.
To disable the integration, remove the four variables from the affected triggers.
Existing builds continue correctly without the service.

## Build machine limits

Measured on a Workers Builds machine on 2026-11-11, after builds that had
passed began to fail:

- A process may hold 1,024 open files (soft and hard `nofile`). tsx 4.22.4 on
  Node 24 keeps one file of its transform cache open for every module it
  loads, so a script that imports more modules than that fails with `EMFILE`.
  The Wiki's former modal asset generator imported about 2,000 generated JSON
  modules and ran with `TSX_DISABLE_CACHE=1` for this reason; any script that
  imports the generated catalog wholesale needs the same. Reproduce with
  `docker run --ulimit nofile=1024:1024` on the `node:24.24.0-bookworm-slim`
  image.
- No container can start: mounting `/proc` for a build step or `docker run` is
  refused. A deployment therefore cannot build a container image. Workshop
  deploys its published Script Review Sandbox image by digest
  ([Script Review](../compose/spec/workshop-script-security-review.md)).

## Verification

The local integration test uses a disposable HTTP cache and fresh task/output
directories to verify signed remote restoration and full execution through a 503
cache failure. Pure unit tests check hosted Preview/Production admission and local
fallback without spawning Turbo. The existing real task-graph test checks the
Apps' resolved compilation inputs, inherited environment and cached outputs.
Wiki and Workshop deployment tests retain artifact validation, private source maps
and current-source release attribution after a cache restore.

For live acceptance, retain exact commit/build IDs and the Turbo check and
compile hit counts/durations for a cold run and an identical retry. Confirm
that a relevant source/configuration change misses compilation, unchanged
checks can still hit, Sentry metadata names the selected commit, and branch
version uploads do not update the active Preview deployment. Dependency-cache
restoration alone is not evidence of task or compilation reuse.
