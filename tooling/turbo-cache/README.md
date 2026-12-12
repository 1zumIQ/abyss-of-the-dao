# Turbo cache authorization

The [Workers Builds cache](../../docs/operations/workers-build-cache.md)
and CI share the `daoyuan-turbo-cache` Worker and its private R2 bucket.
[The patch](./ci-access.patch) changes only the upstream auth middleware
and adds its regression tests. Keep the existing Worker name, storage binding,
seven-day retention, dashboard and daily cleanup schedule.

| Worker binding | Allowed access |
| --- | --- |
| `TURBO_TOKEN` | Legacy Workers Builds namespaces and maintenance. Cannot read or write CI artifacts. |
| `TURBO_RW_TOKEN` | Trusted CI and Preview Builds read and upload tagged artifacts in `daoyuan-ci` only. |
| `TURBO_RO_TOKEN` | Read artifacts and metadata in `daoyuan-ci` only. |

Use independent credentials. CI requests supply exactly one team selector,
normally `slug=daoyuan-ci`. Both CI roles can use Turbo's read-only batch
metadata query during planning. The Worker discards their analytics events.
Neither role can invoke bucket cleanup. Turbo clients verify artifact
signatures using a key shared with Preview. Set Preview's `TURBO_TEAM` to
`daoyuan-ci` and configure its `WORKERS_BUILD_CACHE_TOKEN` and
`TURBO_REMOTE_CACHE_SIGNATURE_KEY` for that team. Keep Production's signing
key and access token out of CI, workstations and cloud sessions.

## Rebuild and verify

Start from a fresh checkout of
[upstream API 5.1.0](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare/tree/fdbf76b8eedb1575aea7abd56e74b6568218212b).
From the DaoYuan root with `UPSTREAM` set to that checkout's absolute path, run
the following in a clean build environment without provider credentials.

```bash
patch -d "$UPSTREAM" -p1 < tooling/turbo-cache/ci-access.patch
cp tooling/turbo-cache/wrangler.jsonc "$UPSTREAM/apps/api/wrangler.jsonc"
corepack pnpm@12.14.0 --dir "$UPSTREAM" install --frozen-lockfile
corepack pnpm@12.14.0 --dir "$UPSTREAM" --filter @turborepo-remote-cache/dashboard run build
corepack pnpm@12.14.0 --dir "$UPSTREAM" --filter @turborepo-remote-cache/api exec vitest run
corepack pnpm@12.14.0 --dir "$UPSTREAM" --filter @turborepo-remote-cache/api run typecheck
corepack pnpm@12.14.0 --dir "$UPSTREAM" --filter @turborepo-remote-cache/api run build
pnpm --filter @daoyuan/wiki exec wrangler deploy --dry-run --keep-vars \
  --config "$UPSTREAM/apps/api/.output/server/wrangler.json"
```

Use the generated config for an authorized deployment. Preserve existing
dashboard variables with `--keep-vars`, including the legacy credential.
Provision the two CI bindings as Worker secrets. Confirm signed restoration
from a fresh cache, denied read-only uploads, isolation from the legacy
namespaces and unchanged Production access before enabling CI consumers.

## Wire lineages

| Boundary | Producer and reader | Storage and compatibility |
| --- | --- | --- |
| Turbo v8 artifacts | Turbo clients and upstream API 5.1.0 | Opaque bytes and upstream metadata at `<team>/<hash>` in R2 expire after seven days. CI adds a team and an authorization policy. Existing bytes and format stay unchanged. |
