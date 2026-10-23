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
on each trigger. Configure the Production trigger, the Preview default-branch
trigger, and the Preview non-default-branch version-upload trigger. Runtime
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

Keep the existing commands:

- Build: `pnpm cloudflare-builds:prepare`
- Deploy: `pnpm cloudflare-builds:deploy`
- Non-default branch version upload: `pnpm cloudflare-builds:upload`

Preparation checks credential availability, builds hidden Vite source maps,
stages JavaScript and maps in `apps/workshop/.sentry-sourcemaps`, injects Debug
IDs, and copies the resulting JavaScript back into the shipping artifact.
Public client assets contain no `.map` files. Server maps also remain in the
private Worker artifact so Wrangler's existing source-map upload continues to
support Cloudflare stack traces. The token is removed from the
environment passed to the application compiler.

Both deploy and version-upload commands validate the selected build, upload
the private artifact bundle, and wait for Sentry processing before invoking
Wrangler. Missing credentials or failed uploads stop publication. Uploads are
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
The publisher preserves the output file or directory supplied by Workers Builds
so Cloudflare can still consume its deployment receipt and URLs.

The existing `sentry-cli` associates commits with `--auto --ignore-missing`,
finalizes the release, then records its Preview or Production deploy. Shallow
checkouts fetch their remaining history before deployment. The repository must
remain connected to the Sentry GitHub integration; confirm it with
`sentry-cli repos list` using the existing build credential. Version uploads
continue to upload source maps without claiming that the version was deployed.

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
deployment paths; Scripts and direct operator deployments retain their existing
behavior.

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
maps are uploaded. The direct `cf:*` deployment commands materialize both
variables from `.env.cloudflare.<target>` but do not upload Sentry maps.

### Wiki release tracking

Wiki server events use the Worker version (`CF_VERSION_METADATA.id`) as their
release. After a successful `pnpm cloudflare-builds:deploy` with
`DAOYUAN_WIKI_SENTRY_ENABLED=true` on the trigger, the publisher reads that
exact version from Wrangler's structured output and calls the shared
`recordSentryRelease`: it creates the release, associates commits with
`--auto --ignore-missing`, finalizes it and records a Preview or Production
deploy matching `DAOYUAN_ENVIRONMENT`. The order is unchanged: staged source
maps upload and finish processing before Wrangler runs, and registration
follows publication because Cloudflare assigns the version ID then. Shallow
checkouts fetch their remaining history first, and an output file or directory
supplied by Workers Builds is preserved.

`pnpm cloudflare-builds:upload` still uploads source maps but never registers a
release or deploy, because an uploaded version is not live. Browser events use
the Vinext build ID instead, so a browser-only trigger registers nothing.

If registration fails after Wrangler succeeds, the command fails with the
deployed version ID and the Sentry CLI cause, stating that the Worker was
already deployed. It does not roll the deployment back. Reconcile that version
instead of publishing another Worker:

```bash
git switch --detach <deployed-commit-sha>
pnpm --filter @daoyuan/wiki sentry:release:reconcile --target production --version <worker-version-id> --commit <deployed-commit-sha> --deployed-at <cloudflare-deploy-time>
```

Take the version ID, commit and deploy time from the Cloudflare Builds record
of that deployment. The command requires the local checkout to be exactly that
commit with full history, because `set-commits --auto` reads the checkout. It
then runs the same registration with the original deploy time as the release
and deploy time. Add `--dry-run` to validate the inputs and checkout without
credentials or Sentry writes. Reconciling again adds another deploy record, so
first confirm the release's `lastDeploy` is empty. Verify commit and deploy
readback on the release of a real Wiki event before considering it proven.

## Scripts CDN release

`release:script:preview` and `release:script:prod` resolve the existing
environment-specific Workshop DSN. With a DSN configured, they require the
upload credential before building. esbuild writes JavaScript and maps to the
private `apps/scripts/.sentry-sourcemaps/<channel>` directory. After Debug ID
injection, only the JavaScript is copied into public assets, before the publisher
computes file integrity and immutable release bytes.
The source-map upload finishes before `publish:script` can write to the CDN.
Use these release commands for new Sentry-enabled releases. The lower-level
`publish:script` and historical release promotion do not build or upload maps.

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

After the next authorized deployment, trigger a new error and inspect its
matching Debug ID, original source location and source context in Sentry.
Existing events are not retroactively symbolicated by a later upload. Local
artifact checks alone do not establish remote upload or production-event
symbolication.

The pinned Vinext/RSC plugins emit `SOURCEMAP_BROKEN` warnings for some generated
manifest/encryption modules. Keep these warnings visible. Check representative
application frames as well as generated frames after release; successful upload
alone does not establish the accuracy of every upstream virtual-module map.
