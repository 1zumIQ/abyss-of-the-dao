# Sentry source maps

The existing Workshop, Wiki browser and Tavern error reporters use the `mayuworld` organization.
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

## Wiki remote build

The Wiki browser reporter shares the Workshop projects. Its existing Workers
Builds commands upload browser source maps only when the trigger enables the
reporter with `NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED=true` and a valid
`NEXT_PUBLIC_SENTRY_DSN`. Preparation then requires `SENTRY_AUTH_TOKEN`, builds
hidden client maps, stages them in `apps/wiki/.sentry-sourcemaps/client` and
injects Debug IDs; deploy and version upload send them to Sentry before invoking
Wrangler. The token stays out of the application compiler, and public client
assets contain no `.map` files. With the reporter disabled the build is unchanged.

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
