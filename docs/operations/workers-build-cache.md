# Workers Builds remote cache

Wiki and Workshop use a self-hosted [Turborepo Remote Cache](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare)
Worker backed by the private `daoyuan-turbo-cache` R2 bucket. This is separate
from Workers Builds' pnpm dependency cache. Cloudflare's automatic framework
output cache does not support this Vinext project.

## Admission and ownership

Wiki and Workshop Workers Builds use the same cache service. The `dev-cf`
Preview builds share a namespace and signature key; Production uses its own
namespace. No artifact promotion service or branch-specific cache is needed.

| Build path | Namespace | Access |
| --- | --- | --- |
| Wiki/Workshop `dev-cf` | `daoyuan-workers-preview` | Read/write, shared signature key |
| Wiki/Workshop `main-cf` | `daoyuan-workers-production` | Read/write, same signature key |
| Local development/builds and GitHub CI | None | Existing local cache only |
| Check IP and Notification Worker | None | No remote-cache credentials provisioned |

All existing Wiki/Workshop build triggers receive `TURBO_API`, `TURBO_TEAM`,
`WORKERS_BUILD_CACHE_TOKEN` and `TURBO_REMOTE_CACHE_SIGNATURE_KEY`. The endpoint
is `https://daoyuan-turbo-cache.manyuchiq.workers.dev`. These are plain build
variables. The cache Worker also receives its `TURBO_TOKEN` as a plain variable.

The shared `@daoyuan/workers-builds/cache` entrypoint enables remote access only
with `WORKERS_CI=1` and all four cache variables. Each App's build entrypoint
already validates the explicit `preview|production` target. The helper maps
`WORKERS_BUILD_CACHE_TOKEN` to `TURBO_TOKEN` for Turbo only.
Other invocations use the existing local cache and remove remote credentials.
Turbo verifies artifact signatures on download. Do not put cache credentials in
local env files, GitHub Actions, application bindings or client configuration.

The Platform/deployment tooling owner maintains the Worker, bucket, retention
and build variables. Application delivery remains owned by the existing App
build entrypoints. GitHub CI and local builds keep their existing disk caches.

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
Locally, the pre-push `pnpm test:e2e:wiki-built-cache` runs the same Wiki task
with `CLOUDFLARE_ENV=preview` before its built-cache suite, with the local
cache only.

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
Use that file as the upstream `apps/api/wrangler.jsonc`, install its frozen
lockfile, build, then run its API deployment command. The upstream generates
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
For token rotation, replace the Worker's `TURBO_TOKEN` variable and every existing
Wiki/Workshop trigger's `WORKERS_BUILD_CACHE_TOKEN` together. Keep the shared
signature key in step across those triggers; rotating it makes older signatures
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
  `docker run --ulimit nofile=1024:1024` on the `node:24.15.0-bookworm-slim`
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
restoration alone is not evidence of task or compilation reuse. The original
issue baseline was 0/74 cached checks in 180.852 seconds; its remaining roughly
45 seconds covered preparation, compilation and validation together, not
compilation alone.

### Credential rotation and cache reset, 2026-11-04

Rotated the cache Worker bearer token and the shared artifact-signature key.
The Worker token and both cache credentials were verified as matching plain
variables on five Wiki/Workshop triggers. During the operation, the owner
disabled the Wiki Preview and Notification Preview other-branch triggers. The
final readback found four Wiki/Workshop triggers, each with matching plain
variables. Cleared all 5,797 objects from
`daoyuan-turbo-cache`, including retired namespaces, and verified the bucket was
empty immediately afterward. Subsequent builds may repopulate it.

### Shared cache configuration, 2026-11-03

Cloudflare API readback verified the cache endpoint, target, namespace and hidden
bearer/signature variables on all six existing Wiki/Workshop build triggers:
four Preview triggers share `daoyuan-workers-preview`; the two Production
triggers use `daoyuan-workers-production`. The cache service and those triggers
received one common bearer token, and all triggers received one common signing
key. No application build or release was triggered by this configuration update.

The real Turbo task graphs preserve compilation hashes when only branch,
commit SHA or build UUID changes, and invalidate both Apps when target, public
origin or Node toolchain changes. The integration suites cover signed remote
restoration, Production reuse and fresh source-map/release preparation.
Provider readback verifies configuration; live hit counts for the expanded
build paths still need to be measured after the code reaches those paths.
The new namespaces start cold and populate on their first successful builds.

### Recorded acceptance, 2026-10-30

The final implementation was exercised on the existing other-branch Preview
version-upload trigger, with source commit
`f0296142cc77360abb3e15b391e69a88f386f38a`. These are Turbo stage timings,
including cache transfer/restoration, rather than whole Builds timings:

| Run | Lint/typecheck hits | Check time | Compilation hits | Compile task time |
| --- | ---: | ---: | ---: | ---: |
| [Pre-change baseline](https://dash.cloudflare.com/b6b67d619b10f984642b2391e7e15d3e/workers/services/view/daoyuan-workshop-preview/production/builds/eab86dac-5c29-407e-83d4-075d2093435c), `ba0498fea` | 0/74 | 223.329 s | Direct Vinext call | Not measured separately |
| [Final source/configuration change](https://dash.cloudflare.com/b6b67d619b10f984642b2391e7e15d3e/workers/services/view/daoyuan-workshop-preview/production/builds/4c0793d5-5a43-45eb-8e52-7ec3a13ea1fe), `f0296142c` | 66/74 | 146.903 s | 0/1 | 82.730 s |
| [Same-commit retry](https://dash.cloudflare.com/b6b67d619b10f984642b2391e7e15d3e/workers/services/view/daoyuan-workshop-preview/production/builds/82ce32b4-eec2-4415-8678-a6ffd50eb297), `f0296142c` | 74/74 | 1.901 s | 1/1 | 3.479 s |
| [Retry after upload failure](https://dash.cloudflare.com/b6b67d619b10f984642b2391e7e15d3e/workers/services/view/daoyuan-workshop-preview/production/builds/51e88e2c-424f-4161-9ba7-0ac704ad0c56), `f0296142c` | 74/74 | 1.739 s | 1/1 | 3.125 s |

The retry restored compilation hash `343c1379cf19a387`; its Vinext console
output is replayed cache output, not a second compilation. Both runs completed
the prepare command, including fresh artifact validation and source-map
preparation after compilation restoration. Version upload still performs
source-map upload and container/version publication independently of Turbo.
The first warm run subsequently failed while uploading a container layer to
Cloudflare Registry (response-header timeout). The next same-commit build
retained all check and compilation hits, directly exercising persistence across
a deployment-only failure.

Actual task-graph dry runs also verified that application source, dependency
source, public browser origin, target and Node toolchain changes produce
different compilation hashes. Changing only the build UUID/commit/branch, or
adding ignored dependency-cache/task-log files, preserves the compilation hash.
The deployment integration test restores a raw compilation with old private
release metadata and verifies that the provider regenerates metadata for the
current Git commit, preserves the cached `BUILD_ID`, moves browser maps to
private storage, and retains the required server maps.

Both Preview triggers' configuration was read back with hidden bearer/signature
secrets, separate namespaces and no standard `TURBO_TOKEN` variable. Production,
Wiki and Check IP trigger readback found no cache variables. The branch-upload
acceptance leaves active Preview unchanged. That acceptance predates the shared
Preview namespace and Wiki/Production expansion; it does not validate those later
changes. No active Preview deployment was triggered for that original test.
