# Turbo cache authorization

The [Workers Builds cache](../../docs/operations/workers-build-cache.md)
and CI share the `daoyuan-turbo-cache` Worker and its private R2 bucket.
[The patch](./ci-access.patch) scopes access to the upstream Turbo v8 API.
Keep the existing Worker name, storage binding, seven-day retention,
dashboard and daily cleanup schedule.

| Worker binding | Allowed access |
| --- | --- |
| `TURBO_TOKEN` | Legacy Workers Builds namespaces and maintenance. Cannot read or write CI artifacts. |
| `TURBO_RW_TOKEN` | Trusted CI and Preview Builds read and upload tagged artifacts in `daoyuan-ci` only. |
| `TURBO_RO_TOKEN` | Read artifacts and metadata in `daoyuan-ci` only. |
| `TURBO_PR_SIGNING_KEY` | Worker-only secret for issuing short-lived PR credentials. Generate at least 32 random bytes. |

Use independent credentials. CI requests supply exactly one team selector,
normally `slug=daoyuan-ci`. All CI roles can use Turbo's read-only batch
metadata query during planning. The Worker discards their analytics events.
Only the legacy role can invoke bucket cleanup. Turbo clients verify artifact
signatures using a key shared with Preview. Set Preview's `TURBO_TEAM` to
`daoyuan-ci` and configure its `WORKERS_BUILD_CACHE_TOKEN` and
`TURBO_REMOTE_CACHE_SIGNATURE_KEY` for that team. Keep Production's signing
key and access token out of CI, workstations and cloud sessions.

## Pull requests

Same-repository jobs send `POST /v8/ci/pr-token` with a
[GitHub Actions identity](https://docs.github.com/en/actions/reference/security/oidc)
as the bearer token and `TURBO_RO_TOKEN` in `X-Turbo-Reader`. The Worker verifies
GitHub's signature, expiry, audience `daoyuan-turbo-cache`, repository name
and ID, `pull_request` event, `dev-cf` base and `refs/pull/N/merge` ref.
The response contains a 40-minute `token` for Turbo. Keep the Worker signing
key separate from the artifact signature key and all runner secrets.
A token GitHub's keys reject returns 401. When the Worker cannot download
GitHub's keys within 10 seconds, or gets an error or malformed key set, it
returns 503 so that CI retries. Each isolate downloads the keys on its first
exchange, so a slow download is an outage, not a rejected identity.

The client keeps `slug=daoyuan-ci`. The Worker derives `daoyuan-ci-pr-N` from
the verified token and directs uploads there. Batch queries, HEAD and GET
check the shared team first and consult that PR only for missing hashes.
No client can select a PR team by name. A new commit changes only the hashes
that Turbo invalidates. Trusted jobs and other PRs cannot consume those writes.

## Rebuild and verify

Start from a fresh checkout of
[upstream API 5.1.0](https://github.com/AdiRishi/turborepo-remote-cache-cloudflare/tree/fdbf76b8eedb1575aea7abd56e74b6568218212b).
From the Abyss of the Dao root with `UPSTREAM` set to that checkout's absolute path, run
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

For rollout, preserve existing credentials and dashboard variables with
`--keep-vars`. Provision `TURBO_PR_SIGNING_KEY` on the Worker and deploy
the generated config with authorization. Until the exchange succeeds,
PR jobs warn and retain shared read-only access. Verify an unchanged labelled
draft and Ready run from separate runner caches. Confirm another PR and
a trusted push miss the PR-only hash, and a trusted upload takes precedence.
Rotating the PR key invalidates outstanding PR tokens without removing any
artifacts or changing the other clients' access.

## Wire lineages

| Boundary | Producer and reader | Storage and compatibility |
| --- | --- | --- |
| Turbo v8 artifacts | Turbo clients and upstream API 5.1.0 | Opaque bytes and upstream metadata at `<team>/<hash>` in R2 expire after seven days. CI adds a team and an authorization policy. Existing bytes and format stay unchanged. |
| PR token exchange v1 | Cache Worker and CI jobs | The uncached response contains one opaque `token` string. Only the Worker reads the signed merge ref. Tokens expire in 40 minutes. |
| Check manifest v1 | Check aggregate of PR runs and candidates, and the [promoter](../../.github/actions/check-setup/promote.sh) | A seven-day run artifact `check-manifest-v1-<tree>` holds one JSON object: `version`, `run`, `revision`, `tree`, `toolchain` and `tasks` as `[taskId, hash]` pairs of output-free Full tasks the run scheduled. The promoter requires every field and a matching run and tree, and promotes nothing otherwise. |
| Check executed v1 | Full jobs of PR runs and candidates, and the [promoter](../../.github/actions/check-setup/promote.sh) | A seven-day run artifact `check-executed-v1-<job index>` holds `{ version: 1, tasks }`, the `[taskId, hash]` pairs that Turbo's run summary shows as a cache miss with exit code 0 in that job. The promoter promotes only manifest tasks named here, skips any other version, and promotes nothing without evidence. |
| Promoted checks v1 | Promoter and [planner](../verification/ci-plan/cache.ts) | The seven-day artifact `check-promoted-v1` of a successful promoter push run holds `{ version: 1, entries }`; each entry has `pr`, `merge`, `tree`, `run`, `toolchain`, `tasks` and `promotedAt`. Readers skip malformed entries, entries admitted more than seven days earlier or without `promotedAt`, and any other version. A changed shape gets a new name, which old readers never find. |
| PR checks v2 | Check aggregate and [planner](../verification/ci-plan/cache.ts) | Immutable Actions caches under `pr-checks-v2-` hold space-separated HMAC-SHA256 tags scoped to the PR merge ref, toolchain, run key and current Turbo task. The same bytes are also a seven-day run artifact named after the key, which current-base candidates of that PR read; a candidate's own tags use the PR's merge ref. The former v1 JSON index uses a disjoint prefix and cannot reach this reader. Eviction, expiry or key rotation falls back to signed Turbo artifacts. |
