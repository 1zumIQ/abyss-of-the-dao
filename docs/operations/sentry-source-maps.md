# Sentry source maps

The existing Workshop, Wiki and Tavern error reporters use the `mayuworld` organization.
Preview builds upload to `daoyuan-workshop-preview`; Production builds upload to
`daoyuan-workshop`. The project mapping and build credential reader belong to
`@daoyuan/cli/sentry`.

## Credentials

Use an organization auth token with `org:ci` upload permission. Local release
commands read `SENTRY_AUTH_TOKEN` from their process environment, or from the
ignored repository-root `.env.sentry-build-plugin`. An explicitly empty process
value is an error, not permission to use a different credential. The checked-in
`.env.sentry-build-plugin.example` contains only an empty template.

Workers Builds uses a plain **build environment variable**, `SENTRY_AUTH_TOKEN`,
on each trigger. Configure the Production and Preview default-branch triggers.
Runtime
Worker secrets and local env files do not provide credentials to a remote build.
Managing these build variables through Cloudflare's Builds API requires a
user-scoped token with Workers Builds Configuration Edit permission; account
tokens are unsupported even when they remain valid for Worker deployment.
See the [Builds API authentication guide](https://developers.cloudflare.com/workers/ci-cd/builds/api-reference/).
Do not put the upload token in `NEXT_PUBLIC_*`, Wrangler bindings, client code,
or the runtime deployment env files.

The Sentry DSNs and the server/browser enable flags are separate public build
inputs. Configure both `DAOYUAN_WORKSHOP_SENTRY_ENABLED` and
`NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED`, plus `SENTRY_DSN` and
`NEXT_PUBLIC_SENTRY_DSN`, on each remote trigger. Keep the destinations aligned
with its deployment environment. Browser and Tavern reporting still require
the user's existing opt-in.

## Workers remote build

Keep the existing Workers Builds commands. Cloudflare runs them from the
project root `apps/workshop`; they are defined only in the App's `package.json`
and are not operator or agent commands:

- Build: the `cloudflare-builds:prepare` script
- Deploy: the `cloudflare-builds:deploy` script
- Non-default branch version upload: the `cloudflare-builds:upload` script

Preparation checks credential availability, builds hidden Vite source maps,
stages JavaScript and maps in `apps/workshop/.sentry-sourcemaps`, injects Debug
IDs, and copies the resulting JavaScript back into the shipping artifact.
Public client assets contain no `.map` files. Sentry retains full server source content.
The Worker copy omits only `sourcesContent` to stay within Cloudflare's 15 MiB
gzip limit while preserving stack locations and Debug IDs. The token is removed from the
environment passed to the application compiler.

Both deploy and version-upload commands validate the selected build, upload
the private artifact bundle, and wait up to ten minutes for Sentry processing
before invoking Wrangler. Missing credentials or failed uploads stop publication. Uploads are
outside cached build tasks, so a cache hit cannot silently skip delivery.
Include `tooling/cli/**` in each trigger's watched paths.

### Workshop release tracking

After a successful Workshop Workers Builds **deploy**, the publisher reads the
version ID from Wrangler's structured output and creates or updates that exact
Sentry release. This preserves the SDK's existing `CF_VERSION_METADATA.id`
release name. Source maps still upload before Wrangler publishes the Worker;
commit and deploy metadata follow publication because Cloudflare assigns the
version ID during that operation.
Release tracking and the Registry Queue handoff run independently after
Wrangler succeeds. The command waits for both and reports either or both
failures, so a failed handoff cannot skip Sentry release registration.
Under Workers Builds the publisher leaves Wrangler's output destination alone
and reads back only what Wrangler wrote there. Cloudflare links the deployed
version to its build from the file Wrangler names itself in
`WRANGLER_OUTPUT_FILE_DIRECTORY`. A file the publisher names, even in that
directory, leaves the version without a build, so `daoyuan deploy status` and
`deploy wait` cannot map it to its commit. Only a deploy outside Workers Builds
gets a temporary output file.

Preparation retains the actual `dist/server/BUILD_ID`, browser-reporter enablement
and source revision in `.sentry-sourcemaps/release.json`. Publication verifies
that metadata against the selected build before registering its Worker UUID
and enabled browser build ID. The browser define reuses Vinext's server build
ID, including when Vinext leaves its default client define empty.
Source cleanliness is captured before building. Dirty builds remain publishable,
with a null commit and an explicit warning that commit association was omitted.

The `sentry` CLI (the `sentry` package, 4.x) associates the explicit
repository revision with `--commit 1zumIQ/abyss-of-the-dao@<sha>`, finalizes the
release, then records its Preview or Production deploy. It never substitutes
the publication checkout's HEAD for the built source. It runs with the build
credential even beside a stored `sentry auth login` (`SENTRY_FORCE_ENV_TOKEN`),
and with its usage telemetry and update check off. The repository must remain
connected to the Sentry GitHub integration; confirm it with `sentry repo list`
using the existing build credential. Version uploads continue to upload source maps without
claiming that the version was deployed.

Use the actual Sentry short ID in a fixing commit and preserve it in the PR's
merge message, for example `Fixes DAOYUAN-WORKSHOP-6`. Keep a GitHub closing
reference such as `Fixes #55` alongside it. Sentry can then resolve the issue
when a release containing the fixing commit is registered. Only use `Fixes`
for remediated issues; use `Refs` for related diagnostic work.

If release tracking fails after Wrangler succeeds, the command explicitly
reports that the Worker was already deployed. Do not infer a deployment
rollback. After Sentry recovers, reconcile the existing version's release,
commits and deploy, rather than publishing another Worker only to repair
tracking. Verify a real deployed event against that release before considering
the integration proven. This hook covers the Workshop and Wiki hosted
deployment paths. Scripts records its CDN producer after publication as described
below. Direct operator deployments can use the same bounded reconciliation
command once the actual deployed identity, source and time are established.

## Wiki remote build

The Wiki browser and server reporters share the Workshop projects. Its existing
Workers Builds commands upload source maps only for the reporters the trigger
enables:

- Browser: `NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED=true` with a valid
  `NEXT_PUBLIC_SENTRY_DSN` builds hidden client maps and stages them in
  `apps/wiki/.sentry-sourcemaps/client`. Public client assets contain no `.map`
  files.
- Server: `DAOYUAN_WIKI_SENTRY_ENABLED=true` stages the Worker's JavaScript and
  maps from `dist/server` in `apps/wiki/.sentry-sourcemaps/server`. The maps
  stay in the private Worker artifact so Wrangler's own source-map upload keeps
  serving Workers Logs and Issues.

Either one makes preparation require `SENTRY_AUTH_TOKEN` and inject Debug IDs.
Deploy and version upload then send the staged artifacts to Sentry before
invoking Wrangler. The token stays out of the application compiler. With both
reporters disabled the build is unchanged.

The server reporter itself reads Worker variables, not build inputs. Set
`DAOYUAN_WIKI_SENTRY_ENABLED=true` and `SENTRY_DSN` (the Workshop server's DSN)
on the `daoyuan-wiki` and `daoyuan-wiki-preview` Workers, where `keep_vars`
preserves them across deployments. Set the same flag on each trigger so its
maps are uploaded. The direct deployment scripts
(`pnpm deploy:wiki:preview|production`) materialize both variables from
`.env.cloudflare.<target>` but do not upload Sentry maps.

### Wiki release tracking

Wiki server events use the Worker version (`CF_VERSION_METADATA.id`) and browser
events use the actual Vinext `BUILD_ID`. Preparation retains the same private
build metadata as Workshop. After a successful Workers Builds
`cloudflare-builds:deploy` (run by Cloudflare in `apps/wiki`), the publisher
registers each enabled producer's exact identity with the source commit
retained by that build. A browser-only trigger therefore registers its
browser release without inventing a Worker event release.

The publication order, version-upload behavior, preserved Wrangler output and
post-deployment failure handling follow the Workshop rules above.

### Reconcile an already-published producer

The existing reconciliation command accepts a Worker UUID, browser build UUID,
or immutable Scripts CDN release ID. Supply the source revision and original
publication time from the deployment record and its matching build artifacts:

```bash
pnpm -s daoyuan sentry reconcile --target production --version <event-release-id> --commit <deployed-commit-sha> --deployed-at <original-publication-time>
```

Add `--apply` only for an explicitly authorized metadata write. The exact
commit is sent to Sentry, so no checkout switch or shallow-history repair is
needed. The original publication time is required. Without `--apply` the
command validates inputs and resolves the Sentry credential without writing, so
a passing plan means the write can authenticate; a missing credential reports
`blocked`. Reconciliation adds a deploy record without
republishing, so first check that the matching environment/publication record
is absent. Reconcile each missing producer identity separately.

### Resolution and old releases

The Preview and Production projects contain several producers, and Sentry
releases are organization-wide. A Wiki Worker release does not prove that a
Workshop browser or Tavern fix shipped. Use the affected event's `daoyuan.app`,
`daoyuan.runtime`, environment and exact release to identify its fixing commit
and publication. Use an explicit fixing release when Sentry supports that
binding; otherwise record the operator's producer-specific disposition instead
of relying on an unqualified “next release”.

For previously resolved groups, read back the affected producer's commits and
deploys and reconcile the recorded disposition before claiming Production
resolution. Cached pages and Scripts may continue emitting older release IDs;
keep those events visible and distinguish them from failures on or after the
fixing producer release. GitHub's integration-based issue closure policy remains
unchanged; Production delivery belongs to the release record. No local check
establishes this remote reconciliation or real-event acceptance.

## Scripts CDN release

`daoyuan scripts release --channel preview|prod` (Preview also takes
`--app-origin "$DAOYUAN_PREVIEW_ORIGIN"`) resolves the existing
environment-specific Workshop DSN. With a DSN configured, it requires the
upload credential before building. esbuild writes JavaScript and maps to the
private `apps/scripts/.sentry-sourcemaps/<channel>` directory. After Debug ID
injection, only the JavaScript is copied into public assets, before the publisher
computes file integrity and immutable release bytes.
The source-map upload finishes before the publish step can write to the CDN.
After publication, purge and public-byte verification, the release command
registers the existing CDN release ID, build commit and target environment,
using the dirty-source policy above. A metadata failure states that publication
already succeeded and directs the operator to reconciliation. No-DSN releases
retain their existing behavior.
Use this release command for new Sentry-enabled releases. The lower-level
`daoyuan scripts publish` and historical release promotion do not build or upload maps.

Ordinary builds and development do not upload source maps. Sentry artifact
staging and browser source-map generation use the explicit release-build input
`DAOYUAN_SENTRY_SOURCE_MAPS`. Cloudflare server builds always generate private
maps for Workers Logs and Issues; Wrangler uploads them during deployment.
Scripts caches retain both the final JavaScript and its private maps.

## Verification

Before publishing, check the focused build/release and error-privacy tests,
`pnpm check`, and `pnpm build:cloudflare`. A remote-build preparation can be run
locally with the same public build inputs and a local upload credential; it
builds and injects artifacts without deploying or uploading them to Sentry.
`pnpm -s daoyuan auth check` reports whether the Sentry credential, Wrangler
login and GitHub CLI are available before a release.

After the next authorized deployment, trigger a new error from each enabled
producer and inspect its exact event release, matching commit and environment
deploy, Debug ID, original source location and source context in Sentry.
Existing events are not retroactively symbolicated by a later upload. Local
artifact checks alone do not establish remote upload or production-event
symbolication.

The pinned Vinext/RSC plugins emit `SOURCEMAP_BROKEN` warnings for some generated
manifest/encryption modules. Keep these warnings visible. Check representative
application frames as well as generated frames after release; successful upload
alone does not establish the accuracy of every upstream virtual-module map.
