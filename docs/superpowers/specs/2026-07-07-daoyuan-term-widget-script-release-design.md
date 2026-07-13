# Daoyuan term widget script release design

Status: locked for implementation
Date: 2026-07-07

This spec is the source of truth for publishing the Daoyuan Tavern term widget script. If implementation details conflict with this document, update the spec first or stop for product clarification.

This document supersedes the publishing URL details in `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md`. The widget product architecture from that older spec still applies: native host-page widget, native popover, and Daoyuan-owned iframe embed pages for complete detail modals.

## Background

The widget already exists as generated browser assets under the site public directory:

- public loader
- internal runtime
- generated term indexes
- local fixture

The current path family is `/widgets`, and the script is currently served as part of the main Next.js site deployment. The next publishing model must support a more durable external-user contract:

- R2 plus CDN delivery for the public script
- a `latest` channel URL suitable for Tavern userscripts
- `.min.js` entry files
- direct CDN-side updates that do not require a full website production deploy
- production website release flows that can also update the public script
- separate preview and production channels
- quick rollback to an older immutable release

## Goals

1. Move the public widget publishing path from `/widgets` to `/scripts`.
2. Publish widget assets to R2 behind `https://cdn.daoyuan.mayuworld.com`.
3. Keep a main-site mirror under `/scripts` for local development, Vercel verification, and website-release generated artifacts.
4. Support `prod` and `preview` channels with separate `latest` pointers.
5. Support immutable release URLs for rollback, reproduction, and exact debugging.
6. Support both readable `.js` and minified `.min.js` loader/runtime bundles.
7. Keep `pnpm build` free of remote side effects.
8. Provide explicit publish commands for preview, production, and promote-only rollback.
9. Keep production releases traceable to Git by default.
10. Avoid runtime origin confusion between static script assets and Daoyuan embed pages.

## Non-Goals

- Do not keep `/widgets` as a compatibility alias. This is a full migration to `/scripts`.
- Do not require a website deploy for every script-only update.
- Do not make `pnpm build` upload to R2 or purge CDN cache.
- Do not use R2/CDN as the origin for `/embed/...` pages.
- Do not make `latest` immutable.
- Do not use `latest` as the canonical data version identifier. The data version remains `sourceVersion`, such as `v52`.
- Do not require a manual `CLOUDFLARE_API_TOKEN` when local Wrangler auth can provide a token.

## Terminology

`assetOrigin` is the origin that serves static script assets and term indexes.

Example:

```text
https://cdn.daoyuan.mayuworld.com
```

`appOrigin` is the Daoyuan app origin that serves `/embed/...` pages and canonical detail pages.

Examples:

```text
https://daoyuan.mayuworld.com
https://daoyuan-git-dev-user.vercel.app
http://127.0.0.1:3000
```

`channel` is either `prod` or `preview`.

`releaseId` is an immutable release identifier in this format:

```text
YYYYMMDDHHmmss-<git-short-sha>
```

Example:

```text
20260707153022-a1b2c3d
```

## Public URL Contract

The recommended production Tavern snippet uses the CDN and the minified loader:

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

The main-site mirror also exists, but it is not the recommended external-user entry:

```js
await import('https://daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-term-widget.min.js');
```

Preview uses a stable preview channel:

```js
await import('https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/daoyuan-term-widget.min.js');
```

The public path shape is:

```text
/scripts/<channel>/latest/daoyuan-term-widget.js
/scripts/<channel>/latest/daoyuan-term-widget.min.js
/scripts/<channel>/latest/daoyuan-term-widget.runtime.js
/scripts/<channel>/latest/daoyuan-term-widget.runtime.min.js
/scripts/<channel>/latest/term-index/latest.json
/scripts/<channel>/latest/term-index/<version>.json
/scripts/<channel>/latest/manifest.json

/scripts/<channel>/releases/<release-id>/daoyuan-term-widget.js
/scripts/<channel>/releases/<release-id>/daoyuan-term-widget.min.js
/scripts/<channel>/releases/<release-id>/daoyuan-term-widget.runtime.js
/scripts/<channel>/releases/<release-id>/daoyuan-term-widget.runtime.min.js
/scripts/<channel>/releases/<release-id>/term-index/latest.json
/scripts/<channel>/releases/<release-id>/term-index/<version>.json
/scripts/<channel>/releases/<release-id>/manifest.json
```

`<channel>` must be `prod` or `preview`.

`<version>` must be a concrete Daoyuan data version, for example `v52`.

## Loader And Runtime Pairing

Readable and minified loaders must load matching readable and minified runtimes:

```text
daoyuan-term-widget.js     -> daoyuan-term-widget.runtime.js
daoyuan-term-widget.min.js -> daoyuan-term-widget.runtime.min.js
```

The `.js` files are for debugging and browser breakpoints.

The `.min.js` files are the recommended external-user entry points.

All four files must be part of the same release and the same `latest` package.

## Origin Model

The runtime must not assume the script origin is also the app origin.

Default behavior:

1. `assetOrigin` defaults to `new URL(import.meta.url).origin`.
2. `indexUrl` defaults to a path relative to the current loader package:
   - `/scripts/<channel>/latest/term-index/latest.json` for latest loaders.
   - `/scripts/<channel>/releases/<release-id>/term-index/latest.json` for release loaders.
3. `appOrigin` comes from the loaded term index.
4. Record `href` and `embedHref` values resolve against `appOrigin`.
5. `assetOrigin` is still used for script and index loading.
6. Local development from `http://127.0.0.1:*` or `http://localhost:*` may use the same local origin for both `assetOrigin` and `appOrigin`.

This split is required because R2/CDN serves static assets while Daoyuan embed pages are Next.js app routes.

## Term Index Schema

The term index schema must move from schema version 1 to schema version 2.

Schema version 2 adds `assetOrigin` and `appOrigin`:

```ts
type TermIndex = {
  schemaVersion: 2;
  sourceVersion: 'v49' | 'v50' | 'v51' | 'v52';
  generatedAt: string;
  canonicalOrigin: string;
  assetOrigin: string;
  appOrigin: string;
  records: TermRecord[];
};
```

For production CDN releases:

```json
{
  "schemaVersion": 2,
  "sourceVersion": "v52",
  "canonicalOrigin": "https://daoyuan.mayuworld.com",
  "assetOrigin": "https://cdn.daoyuan.mayuworld.com",
  "appOrigin": "https://daoyuan.mayuworld.com"
}
```

For preview CDN releases, `appOrigin` must be the explicit Vercel preview URL supplied at publish time.

The runtime should not fetch `manifest.json` during normal installation. The term index is the runtime's default configuration source.

## Release Manifest

Every release and latest package must include `manifest.json`.

The manifest is for publishing verification, debugging, and rollback. It is not required by runtime installation.

Schema:

```ts
type ScriptReleaseManifest = {
  schemaVersion: 1;
  channel: 'prod' | 'preview';
  releaseId: string;
  gitSha: string;
  sourceVersion: string;
  generatedAt: string;
  assetOrigin: string;
  appOrigin: string;
  cache: {
    latest: string;
    release: string;
  };
  files: {
    loader: string;
    loaderMin: string;
    runtime: string;
    runtimeMin: string;
    termIndexLatest: string;
    termIndexes: string[];
  };
};
```

Example:

```json
{
  "schemaVersion": 1,
  "channel": "prod",
  "releaseId": "20260707153022-a1b2c3d",
  "gitSha": "a1b2c3d4e5f6",
  "sourceVersion": "v52",
  "generatedAt": "2026-07-07T15:30:22.000Z",
  "assetOrigin": "https://cdn.daoyuan.mayuworld.com",
  "appOrigin": "https://daoyuan.mayuworld.com",
  "cache": {
    "latest": "public, max-age=60, s-maxage=300, stale-while-revalidate=86400",
    "release": "public, max-age=31536000, immutable"
  },
  "files": {
    "loader": "daoyuan-term-widget.js",
    "loaderMin": "daoyuan-term-widget.min.js",
    "runtime": "daoyuan-term-widget.runtime.js",
    "runtimeMin": "daoyuan-term-widget.runtime.min.js",
    "termIndexLatest": "term-index/latest.json",
    "termIndexes": ["term-index/v49.json", "term-index/v50.json", "term-index/v51.json", "term-index/v52.json"]
  }
}
```

## Cache Contract

Immutable release files:

```text
Cache-Control: public, max-age=31536000, immutable
```

Latest files:

```text
Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=86400
```

Shared script and JSON headers:

```text
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, HEAD, OPTIONS
X-Content-Type-Options: nosniff
```

Content types:

```text
*.js   -> application/javascript; charset=utf-8
*.json -> application/json; charset=utf-8
```

## Publishing Commands

`pnpm build` must remain local and side-effect free.

`build:script` is the replacement for the current `build:widget` concept. It writes a channel-shaped main-site mirror under `public/scripts`.

Build examples:

```bash
pnpm build:script
pnpm build:script --channel prod
pnpm build:script --channel preview --app-origin <preview-url>
```

Default local build behavior:

- default `channel`: `prod`
- default `assetOrigin`: `http://127.0.0.1:3000`
- default `appOrigin`: `http://127.0.0.1:3000`
- output root: `public/scripts/<channel>/latest`

Local development can override either origin with `--asset-origin` and `--app-origin`.

Vercel production website builds are still local and side-effect free, but should generate a production-ready main-site mirror:

- default `assetOrigin`: `https://cdn.daoyuan.mayuworld.com`
- default `appOrigin`: `https://daoyuan.mayuworld.com`

Production publish behavior may rebuild the prod mirror with production CDN/app origins before upload.

Preview publish behavior must receive `--app-origin <preview-url>` before it can build or publish a preview mirror.

Script publishing is explicit:

```bash
pnpm publish:script --channel preview --app-origin <preview-url>
pnpm publish:script --channel prod
```

Release convenience commands may exist:

```bash
pnpm release:script:preview --app-origin <preview-url>
pnpm release:script:prod
```

The convenience commands run:

```text
production clean-worktree preflight
pnpm build:data
pnpm build:script
pnpm publish:script ...
```

For production convenience releases, the clean-worktree requirement applies before any build step. After that preflight passes, the wrapper may invoke `publish:script --allow-dirty` because `build:data` can update tracked generated datasets. This internal handoff does not weaken direct `publish:script --channel prod`: direct production publishes still require a clean worktree unless the operator explicitly passes `--allow-dirty`.

`publish:script` uploads from the generated `public/scripts` package to R2 and updates the requested channel.

## Publish Flow

A normal publish creates a new release and promotes it to latest:

1. Validate arguments.
2. Resolve `channel`, `assetOrigin`, `appOrigin`, `releaseId`, `gitSha`, and `sourceVersion`.
3. For `prod`, require a clean Git worktree unless `--allow-dirty` is passed.
4. For `preview`, require explicit `--app-origin`.
5. Generate or read the `public/scripts` package.
6. Upload immutable release files to:
   ```text
   scripts/<channel>/releases/<release-id>/**
   ```
7. Upload release `manifest.json`.
8. Verify the release manifest exists.
9. Copy or upload the same complete package to:
   ```text
   scripts/<channel>/latest/**
   ```
10. Upload latest `manifest.json`.
11. Purge the current channel latest prefix unless `--no-purge` is passed.
12. Print the recommended import URL and release manifest URL.

The `latest` update must be treated as a complete package update. Do not intentionally support updating one latest file at a time.

## Promote-Only Rollback

Publishing must support promote-only rollback:

```bash
pnpm publish:script --channel prod --promote 20260707153022-a1b2c3d
```

Promote behavior:

1. Do not run build.
2. Do not generate a new release id.
3. Verify `scripts/<channel>/releases/<release-id>/manifest.json` exists.
4. Copy that release package to `scripts/<channel>/latest/**`.
5. Purge only the current channel latest prefix unless `--no-purge` is passed.
6. Print the restored latest import URL.

## Preview And Production Rules

Production:

- `--channel prod`
- default `appOrigin`: `https://daoyuan.mayuworld.com`
- default `assetOrigin`: `https://cdn.daoyuan.mayuworld.com`
- clean Git worktree is required by default
- dirty publish requires explicit `--allow-dirty`
- updates only `scripts/prod/latest`
- never updates `scripts/preview/latest`

Preview:

- `--channel preview`
- `--app-origin <preview-url>` is required
- default `assetOrigin`: `https://cdn.daoyuan.mayuworld.com`
- dirty Git worktree is allowed
- updates only `scripts/preview/latest`
- never updates `scripts/prod/latest`

The preview CDN path is stable:

```text
/scripts/preview/latest/...
```

The Vercel preview URL belongs in `manifest.json` and term-index `appOrigin`; it should not be encoded into the CDN path.

## CDN Purge

Publish and promote should purge the current channel latest prefix by default:

```text
https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/*
https://cdn.daoyuan.mayuworld.com/scripts/preview/latest/*
```

The purge implementation should use local Wrangler auth to obtain a Cloudflare API bearer token, then call the Cloudflare cache purge API. Do not require a manually configured `CLOUDFLARE_API_TOKEN` for the default local workflow.

Escape hatch:

```bash
pnpm publish:script --channel prod --no-purge
```

## Main-Site Mirror

The main site should serve the same generated package under `/scripts`.

The mirror is useful for:

- local development
- Vercel preview and production self-checks
- verifying headers through Next.js config
- generating the package that the R2 publish script uploads

The mirror is not the recommended external-user entry. Real Tavern users should use the CDN URL.

The main-site mirror may be behind the latest website deployment and is not the direct CDN bypass update mechanism.

## Migration From Widgets

This is a full migration:

- remove `/widgets` from the public contract
- emit generated assets under `public/scripts`
- update examples and tests to `/scripts`
- do not add a compatibility alias unless the product decision changes later

The old `/widgets` path should be treated as an implementation detail that is being retired.

## Expected Package Files

A generated package must contain:

```text
daoyuan-term-widget.js
daoyuan-term-widget.min.js
daoyuan-term-widget.runtime.js
daoyuan-term-widget.runtime.min.js
term-index/latest.json
term-index/v49.json
term-index/v50.json
term-index/v51.json
term-index/v52.json
manifest.json
```

The package may also include local-only fixture files under the main-site mirror, but fixture files must not be part of the recommended CDN latest package.

## Testing Requirements

Unit tests:

1. `build:script` writes `public/scripts/<channel>/latest` assets with both `.js` and `.min.js` bundles.
2. The readable loader points to the readable runtime.
3. The minified loader points to the minified runtime.
4. Term indexes use schema version 2 and include `assetOrigin` and `appOrigin`.
5. Runtime URL resolution uses term-index `appOrigin` for record `href` and `embedHref`.
6. `/scripts` headers include CORS, content safety, short latest cache, and immutable release cache.
7. No `/widgets` public header or doc snippet remains in the new script publishing surface.
8. `publish:script --channel preview` rejects missing `--app-origin`.
9. `publish:script --channel prod` rejects a dirty worktree unless `--allow-dirty` is passed.
10. Promote-only rollback does not build and copies a release package to latest.
11. CDN purge is called for the current channel latest prefix by default and skipped with `--no-purge`.

Browser smoke tests:

1. Import the local main-site mirror from `/scripts/prod/latest/daoyuan-term-widget.min.js`.
2. Confirm auto-install still highlights eligible Tavern assistant messages.
3. Confirm clicking detail opens an iframe from `appOrigin`, not the CDN asset origin.
4. Import the CDN preview latest URL in a Tavern-like fixture and verify it fetches preview term index plus preview app embed URLs.

Operational smoke tests:

1. Dry-run publish prints the exact upload plan without remote writes.
2. Preview publish writes only `scripts/preview/**`.
3. Production publish writes only `scripts/prod/**`.
4. A promoted old release updates latest without changing the immutable release tree.
5. `latest/manifest.json` and `releases/<release-id>/manifest.json` agree on `releaseId`, `gitSha`, `sourceVersion`, `assetOrigin`, and `appOrigin`.

## Acceptance Criteria

- Tavern users have a stable CDN import URL under `/scripts/prod/latest`.
- Preview and production channels cannot update each other accidentally.
- `latest` is quick to update and quick to purge.
- Immutable releases are cacheable for one year and can be promoted back to latest.
- Production releases are Git-traceable by default.
- The runtime can load static assets from CDN while opening embed pages from the Daoyuan app origin.
- The website build remains local and free of remote publishing side effects.
- The main-site mirror and CDN package use the same generated source files.
