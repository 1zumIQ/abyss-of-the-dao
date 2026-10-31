# Workshop Workers Builds remote cache

Workshop Preview uses a self-hosted [Turborepo Remote Cache](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare)
Worker backed by the private `daoyuan-turbo-cache` R2 bucket. This is separate
from Workers Builds' pnpm dependency cache. Cloudflare's automatic framework
output cache does not support this Vinext project.

## Admission and ownership

Only the two `daoyuan-workshop-preview` Workers Builds triggers receive
`TURBO_API`, `TURBO_TEAM`, `WORKERS_BUILD_CACHE_TOKEN` and
`TURBO_REMOTE_CACHE_SIGNATURE_KEY`. The endpoint is
`https://daoyuan-turbo-cache.manyuchiq.workers.dev`.

| Build path | Namespace | Access |
| --- | --- | --- |
| `dev-cf` active Preview | `daoyuan-workshop-preview-trunk` | Read/write, dedicated signature key |
| Other branches, Preview version upload | `daoyuan-workshop-preview-branches` | Read/write, separate signature key |
| Local development/builds and GitHub CI | None | Existing local cache only |
| Production, Wiki, Check IP and Notification Worker | None | No remote-cache credentials provisioned |

The hosted entrypoint admits remote reads/writes only with `WORKERS_CI=1`,
`DAOYUAN_ENVIRONMENT=preview` and all four cache variables. Otherwise it selects
the local cache and removes remote credentials, including for cache analytics.
Do not run `turbo login`/`link` or put these credentials in local environment
files, GitHub Actions, application bindings or client configuration. API tokens
and signature keys are secret build variables; only URL and namespace are plain
build variables. The cache Worker receives its bearer token as a Worker secret.
The entrypoint maps `WORKERS_BUILD_CACHE_TOKEN` to `TURBO_TOKEN` only after
admission. Keeping the standard token out of trigger configuration prevents
older branches from automatically overwriting signed results with unsigned
artifacts. Inherited standard tokens alone do not enable this integration.

Both namespaces accept only repository-controlled builds with their respective
signature key. Branch builds share the branch namespace; they cannot produce a
valid trunk signature. Neither namespace admits Production artifacts. Turbo
checks signatures when downloading and falls back to execution for an invalid
or missing artifact.

Namespace separation protects artifact integrity, not access or availability.
Both triggers share one bearer token and `TURBO_TEAM` is a plain variable, so a
branch build can read trunk artifacts or overwrite one with an unsigned object.
Trunk then rejects that object and rebuilds. Closing this needs a separate
Worker deployment or token per namespace.

Because the namespaces are separate, a `dev-cf` build cannot reuse a compilation
artifact that a branch build of the same commit uploaded. Merging a pull request
therefore recompiles once, even when its branch build already compiled identical
inputs; that compile task took about 38 seconds on the 2026-10-30 18:05 merge.
This is accepted. Reusing branch artifacts on merge would need a trusted
promotion step, which is not implemented.

`remoteCache.signature` is repository-wide and Turbo has no per-invocation
switch for it. A build with remote credentials but no signature key still
succeeds, but neither uploads nor restores artifacts. That applies to any legacy
Vercel project with Remote Caching enabled.

The Platform/deployment tooling owner maintains the Worker, bucket, retention
and build variables. Application delivery remains owned by Workshop's existing
deployment provider. There is no GitHub or local cache-service integration.

## Cached work and invalidation

The existing filtered `typecheck` and `lint` tasks retain their full checks and
their existing source, configuration, dependency and boundary-registry inputs.
Successful results persist even when a later upload/deployment fails.

For Workers Builds of either target, the deployment provider runs
`build:cloudflare:compile` through Turbo instead of directly calling Vinext, so
Preview and Production compile under the same filtered environment. Production
has no remote cache access. The task runs the same `vinext build` and caches only raw `dist/**`, including
client/server JavaScript, assets, manifests, `BUILD_ID`, Wrangler configuration
and the source maps needed by the later Sentry preparation. Vinext does not
provide a persistent incremental compiler cache here; reuse is of a complete
compilation result. Its generated build ID stays with those exact bytes.

The task hashes application production sources/configuration, the workspace
dependency source closure through `transit`, lockfile/external dependencies,
root CLI/verification tooling, patches, TypeScript/workspace configuration,
the actual Node version/platform/architecture, Node options, and the existing
Workshop build environment inventory. That inventory includes target,
Registry trust root, Blob/site origins, Flagship ID and server/browser Sentry
configuration. A source, dependency, toolchain or browser configuration change
invalidates the result. Preview and Production inputs differ.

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
[`tooling/cli/cloudflare/turbo-cache.wrangler.jsonc`](../../tooling/cli/cloudflare/turbo-cache.wrangler.jsonc).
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
For token rotation, replace the Worker's `TURBO_TOKEN` secret and both triggers'
`WORKERS_BUILD_CACHE_TOKEN` secrets
together. Rotate each signature key independently; older signatures then miss
and rebuild. To disable the integration, remove the four variables from the
two Preview triggers. Existing builds continue correctly without the service.

## Verification

The local integration test uses a disposable HTTP cache and fresh task/output
directories to verify signed remote restoration, source invalidation, no remote
requests from local/GitHub/Production invocations, and full execution through a
503 cache failure. Existing deployment artifact and release-attribution tests
remain in place.

For live acceptance, retain exact commit/build IDs and the Turbo check and
compile hit counts/durations for a cold run and an identical retry. Confirm
that a relevant source/configuration change misses compilation, unchanged
checks can still hit, Sentry metadata names the selected commit, and branch
version uploads do not update the active Preview deployment. Dependency-cache
restoration alone is not evidence of task or compilation reuse. The original
issue baseline was 0/74 cached checks in 180.852 seconds; its remaining roughly
45 seconds covered preparation, compilation and validation together, not
compilation alone.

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
acceptance leaves active Preview unchanged. The first active `dev-cf` build
after this change merges remains the acceptance point for the separately keyed
trunk namespace; no active Preview deployment was triggered for that test.
