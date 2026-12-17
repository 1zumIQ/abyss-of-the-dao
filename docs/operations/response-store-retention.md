# Response Store retention

Wiki and Workshop use Vinext's self-contained Response Store
(`responseStoreAdapter({ mode: 'self-contained' })` in each app's `vite.config.ts`,
`@cloudflare/workers-response-store` 1.2.1). Every deployed Worker version starts
with its own cold cache. Neither the store nor Vinext removes a version's data
when it leaves traffic. This runbook retires the data of versions that can no
longer serve and keeps everything that still can.

Upstream references are pinned to the
[`vinext@1.4.7` release](https://github.com/cloudflare/vinext/blob/vinext@1.4.7/packages/workers-response-store/README.md),
which includes the installed Response Store 1.2.1. Its version-scoped R2 layout,
reservation retention and cleanup sequence retain the same operational contract.
The local patch stores an eight-byte revision prefix inside each active object.
A purge or stale rewrite replaces the prefix, changing the body ETag used for
conditional R2 writes. Retention still operates on the version prefix. The
[upgrade record](../development/vinext-patch-regression-tracking.md#vinext-147-upgrade)
identifies the installed bytes and the local R2 and SQLite regressions.

## Three retention clocks

| Clock | Owner | What it controls | What it does not do |
| --- | --- | --- | --- |
| Content freshness | Route `revalidate`/cache headers, tag and path invalidation ([Vinext caching guide](https://vinext.dev/docs/guides/caching), [freshness and tags](https://github.com/cloudflare/vinext/blob/vinext@1.4.7/packages/workers-response-store/README.md#freshness-and-tags)) | Whether an entry is fresh, may be served stale while it regenerates, or is hard-expired | Delete R2 objects. Regenerating a key replaces that version's `active` object in place. |
| R2 retention | This runbook | Objects under `runtime-cache/<version-id>/` in each `CACHE_BODIES` bucket | Change freshness. The buckets have no expiration rule, only the default seven-day abort of incomplete multipart uploads. |
| Durable Object retention | `CacheMetadata` SQLite objects in each Worker's namespace | Revisions, write reservations, tombstones and tag timestamps of one version and layout | Cross-version cleanup. The store's alarm only fences abandoned reservations and drains tombstones. |

An [R2 lifecycle rule](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
is a storage-retention mechanism, not an ISR timer. Do not add an age rule on
`runtime-cache/`. Wiki entries can stay fresh for a year, so an age rule would
delete valid data of the active version and of rollback targets
([upstream guidance](https://github.com/cloudflare/vinext/blob/vinext@1.4.7/packages/workers-response-store/README.md#version-retention-and-cleanup)).
Do not shorten ISR freshness or share a version ID between deployments to reclaim
storage.

## Retention policy

`daoyuan storage response-store preview` classifies every
`runtime-cache/<version-id>/` prefix against the Worker's deployments and full
version list. The Workers API lists the 10 most recent deployments.

| Class | Rule |
| --- | --- |
| `active` | A version of the current deployment, at any percentage |
| `rollback-protected` | A version of one of the previous 3 deployments (Production) or the previous deployment (Preview); a version passed with `--retain`; a version uploaded after the current deployment (a candidate); or a version that stopped serving less than one hour ago |
| `retired` | Any other version of this Worker |
| `unknown` | A segment that is not a version ID, or a version ID that this Worker does not list. Never deleted; review it. |

Age alone never retires a prefix. Before an apply, pass `--retain` for any older
version that must stay a rollback target. Rolling back to a version whose prefix
was retired is still safe: that version starts with a cold cache and refills it.
The one-hour window follows the store's one-hour retention of abandoned write
reservations. It keeps the data of a version whose in-flight requests may still
be writing.

## Procedure

Use an API token with Workers Scripts Read and Workers R2 Storage Read for the
preview, and R2 Write only for apply:

```bash
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pnpm -s daoyuan storage response-store preview --worker wiki --target preview --plan ~/response-store/wiki-preview-plan.json
```

The CLI applies only with `--apply` and resolves relative plan and receipt paths
from the repository root.

1. **Preview (read-only).** Reports each prefix with its class, reason, object
   count, bytes and layouts, plus objects outside any version prefix. Listing
   stops after `--max-pages` pages of 1,000 objects per prefix (default 10); a `+`
   marks a lower bound. `--plan` writes the classified inventory and the retired
   versions to a new file; without it, the CLI writes the plan into its run
   directory and returns the path. Keep plans and receipts outside the checkout
   as operation records.
2. **Review.** Confirm the current deployment and every `retired` version. Rerun
   with `--retain` to keep more rollback targets. Apply needs an explicit
   authorization for the named environment.
3. **Apply.** `daoyuan storage response-store apply --plan <file>` re-reads the
   deployments and versions and reports what it would retire; add `--apply` to
   delete. It deletes nothing unless every planned version is
   still `retired`. It then lists and deletes every object under each
   `runtime-cache/<version-id>/` prefix in batches of up to 1,000 exact keys,
   lists that prefix again and writes a receipt. Bulk-delete errors do not
   identify failed keys; readback reconciles successful deletions and reports
   the keys that remain. Run buckets sequentially to share the account's
   [REST API rate limit](https://developers.cloudflare.com/r2/platform/limits/#cloudflare-rest-api).
   Each run reserves a new timestamped receipt beside the plan (or the
   new `--receipt` file) before its first deletion. A refused run records its
   error there. An interrupted run also records the objects and bytes it had
   already deleted, with `remainingObjects: null` when the readback did not run. The receipt lists versions, objects and bytes removed, objects that
   remain, failed keys and the metadata outcome. An `incomplete` version sets a
   failing exit code.
4. **Readback.** Run preview again. The retired prefixes must be absent, and the
   active and protected prefixes must have the same classification. Repeating
   apply with the same plan is safe: it reports `already-absent` and deletes
   nothing.
5. **Live check.** Verify a cached page of the active deployment, for example
   with `daoyuan verify smoke-revalidation --target <target>` for Workshop.

## Following the upstream retirement sequence

Upstream's [cleanup sequence](https://github.com/cloudflare/vinext/blob/vinext@1.4.7/packages/workers-response-store/README.md#version-retention-and-cleanup)
has three steps. This workflow applies them as follows.

1. **Purge through the retired version: not performed.** No application-owned
   path calls `purge({ purgeEverything: true })`. Its edge purge is not
   version-scoped: the store tags edge entries `runtime-cache-<key-hash>` for every
   version, so the purge would also evict the active version's edge copies and
   force a refill. The purge also writes tombstones, which
   [fence delayed writes](https://github.com/cloudflare/vinext/blob/vinext@1.4.7/packages/workers-response-store/README.md#storage-and-operational-behavior)
   only for the version that serves them. A retired version receives no
   deployment traffic. Both apps keep `preview_urls: true`, so a request to a
   retired version's preview URL can still miss, refill and write under that
   version's own prefix. Those objects belong only to the retired version and
   cannot reach another version. The next preview reports them, and apply removes
   them again.
2. **Delete the whole R2 prefix: performed.** Apply deletes everything under
   `runtime-cache/<version-id>/`, covering every layout (`r2-v2`,
   `r2-v2/shards-<count>` and older layouts). It never deletes single objects
   inside an active or protected prefix: their tombstones keep purged entries
   from returning. The tool only reads and writes the `CACHE_BODIES` bucket that
   the app's `wrangler.jsonc` names for the target. Registry history, MOD
   artifacts, business objects and other buckets stay outside this workflow.
3. **Reclaim SQLite storage in the owning Worker.** The operator CLI still
   reports deferred metadata. The [retention Workflow](../../packages/cache/src/response-store-retention.ts)
   matches each known version's `<version-id>:r2-v2` ID against stored objects,
   including versions with no R2 prefix. Both adapters use a single shard.
   Extend discovery before introducing another layout. Never delete a namespace.

## Scheduled retirement

The Workflow runs daily at 04:47 UTC for Wiki and 04:57 UTC for Workshop in
each environment. Configure the Worker secret `RESPONSE_STORE_READER` as JSON
with `worker` (script name), `namespace` (that script's CacheMetadata namespace
ID), `account` (account ID) and `token` (Workers Metadata Read-Only). Keep it
out of the repository, Workflow input, step results and logs. R2 and Durable
Object writes use only the Worker's own bindings.

Each step reads the first remaining page, rechecks deployment history and
deletes up to 1,000 keys. On an empty prefix the patched object serializes
retirement with purge work and defers while any invalidations or live writes
remain. A retry reads live state. The Workflow output counts acknowledged
bodies, bytes, retired objects and deferrals. Lost acknowledgements can
undercount removals. Inspect failed steps in Cloudflare Workflows and rerun
the Workflow with empty input. Remove the schedule and stop running instances
to pause maintenance.

The Workflow uses the CLI's classifier with a rollback depth of zero on both
targets. It leaves current, candidate, settling and unknown versions alone.
An older rollback starts cold. The CLI retains its default rollback window
for manual plans. A manual `--retain` applies to that plan alone. Pause
scheduled retirement before deliberately warming an older rollback target.

## Pending tombstones of a superseded version

A purge queues tombstones on the `CacheMetadata` object of the version that
ran it, and that object's alarm keeps writing them to the version's own prefix
after a deployment moves traffic away: it runs the newest code but drains the
queue it holds. On 2026-12-14 a builtin publication's purge on `0e6f934a`
kept writing eight-byte markers under that prefix through two later
deployments, about 22,857 successful PUTs over an hour, the last at 10:49:19
UTC, while the retried refresh ran on the new version
([#1255](https://github.com/1zumIQ/abyss-of-the-dao/issues/1255)).

The decision is to keep draining until the queue is empty. A traffic switch
does not end what the old version can still serve:

- **Rollback.** The version stays `rollback-protected` (above). A rollback
  serves its prefix again, and only the tombstones keep the purged pages from
  returning there.
- **Preview URLs and requests in flight.** Both apps keep `preview_urls: true`,
  and requests that started before the switch finish on the old version
  within the one-hour reservation window. Each still reads and refills that
  prefix.
- **Revision fencing.** A tombstone replaces the object's revision prefix, so
  a render that started before the purge loses its conditional write instead
  of publishing old content.
- **Edge scope.** The drain's edge purges use `runtime-cache-<key-hash>` tags,
  which every version's edge copies carry (above), so dropping queued work
  would also drop edge invalidation the old version requested.

The drain ends by itself, and its cost is small: 22,857 Class A operations
cost about $0.10 at R2's $4.50 per million, and each marker stores eight
bytes. The point where the remaining work stops mattering is the prefix's
retirement, not the switch: once this runbook classifies the version
`retired`, apply deletes its whole prefix, tombstones included, and an
unfinished drain only rewrites objects that are deleted again. Ending a drain
earlier would need a reproduction of a deployment during a partly settled
purge that shows no resurrection after a rollback and no lost edge work;
nothing is changed until then.

To measure a drain, query R2 Analytics for the `CACHE_BODIES` bucket:
successful `PutObject` grouped by second and object name, counting objects
whose `sum.responseObjectSize` equals `8 × sum.requests` as markers, and
attribute them to a prefix by the object name's version segment. Workers
Logs of the `CacheMetadata` alarm give the running script version. Totals are
estimates under [adaptive sampling](https://developers.cloudflare.com/analytics/graphql-api/sampling/).

## Verification

`tooling/response-store` tests seed a local Miniflare R2 bucket with active,
rollback, retired, candidate and unknown versions. The seed also contains
sharded and older layouts, a lookalike prefix, a loose object, a sibling root and
a business key. The tests prove that apply removes exactly the retired prefixes
and can be repeated without changes. They also prove that a rollback between
preview and apply deletes nothing, and that a failed deletion is reported and
finished by a later run. ISR behavior is unchanged and remains covered by the
apps' existing Response Store tests.
