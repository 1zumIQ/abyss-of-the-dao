# Workshop

Workshop is an independent delivery unit. It retains configured routes/pages,
Worker/Workflow/Queue/DO entrypoints, environment/provider bindings, deployment
tooling and final composition. Complete feature implementations, repositories,
state/UI and behavior tests follow their owners in the accepted
[capability boundaries](../../docs/architecture/capability-package-boundaries.md).
Existing App-local feature modules identify remaining migration work, not a permanent
half-App/half-package design. [Project structure](../../docs/architecture/project-structure.md)
records current source placement; this document does not implement the target moves.

Cloudflare Workers Builds executes from this directory:

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

`cloudflare-builds:deploy` activates a Preview/Production deployment: it first
reads the target Registry metadata Queue, then sends one
`card_manifest_reconciliation` message after `wrangler deploy` succeeds.
`cloudflare-builds:upload` uploads an isolated version without activation or a
Registry message. Local `workshop:deploy:publish:cloudflare:*` and
`workshop:deploy:cloudflare:*` share the hook. Prepare, checks/dry-runs and builds
do not invoke it.

Each environment has one Registry metadata Queue. The existing publication
request ledger owns FIFO, writer leases, failure facts and generation/CAS.
The two-hour Cron compensates four cleanup Outboxes, observes overdue work and
sends one scheduled Registry reconciliation. Old maintenance HTTP routes,
cross-environment relays and `registry:publish:*` CLI paths are removed.

Public directory/package/exact-release/publisher pages have one-year Edge ISR
TTL with event invalidation. No-change checks and signature-only snapshot renewal
preserve caches. Redelivered Queue messages retry invalidation before completion;
exhausted retries use the DLQ or an explicit revalidation smoke. No-change Cron
runs do not repeatedly clear pages.

Exact-entry and opening-presets embeds are one-year ISR empty shells without
SSR content/session reads. Production preview/opening-directory APIs read current
available published public content with Registry tags/event invalidation;
Preview/Development retain Cookie/DPoP authentication and no-store. Public clients
omit credentials. Downloads, drafts, review and mutations retain authorization.

For complete post-deployment revalidation acceptance, select one authorized target:

```sh
pnpm -s daoyuan verify smoke-revalidation --target preview
pnpm -s daoyuan verify smoke-revalidation --target production
```

The smoke writes a `card_manifest_reconciliation` message to the target Queue.
It is a remote write, excluded from local test/check/deployment orchestration.
It warms `/workshop` to `CF-Cache-Status: HIT`, sends the message and requires
`HIT -> (MISS|EXPIRED) -> HIT` from the same Cloudflare data center. Queue acceptance,
consumer `204` or another data center's cold cache alone is insufficient.

Use `pnpm -s daoyuan dev start --zone workshop`. Cloudflare is Workshop's only platform;
the Vercel target and its Workflow DevKit path are
[retired](../../docs/decisions/2026-10-20-retire-workshop-vercel-target.md). Branches,
variables, watched paths and releases belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).

## Same-origin Wiki authentication fixture

Copy `.env.cloudflare.development.example` to `.env.cloudflare.development`, then:

```sh
pnpm preview:workshop:vinext-auth
```

This builds the Workshop vinext artifact, runs Wrangler at 3001, then starts Wiki
vinext development at 3000. Browse only `http://127.0.0.1:3000/workshop`: Wiki hosts
the configured Auth issuer routes and rewrites Workshop to 3001. There is no HMR;
restart after source changes.
Occupied 3000/3001 ports fail rather than drifting. The development file overrides
only two local origins; database, R2, secrets and other values remain in
`.env.cloudflare.preview`.

Direct `http://127.0.0.1:3001/workshop` can test Workshop editing/submission/review/
admin APIs. Development/Preview direct origins accept same-origin mutations and
`/workshop/api/auth/session` introspects a valid environment-signed fixture cookie:
Development `daoyuan-session-development`, Preview `__Host-daoyuan-session`.
It never issues/refreshes cookies and supplies no Discord OAuth, logout or avatar
proxy; real login uses Wiki at 3000. Session introspection alone bypasses the
Preview access flag and grants no data/page/mutation capability. Flags, Workshop
profile and RBAC still apply; moderation requires moderator/admin. Production
exposes no direct session endpoint and direct-origin mutations fail closed.

## Wire lineages

Writer and reader rules, down-level emission and the index of every workspace's lineages are in [schema evolution](../../docs/architecture/schema-evolution.md#3-registered-wire-lineages).

| Boundary | Writer | Historical/current-only policy and owner |
| --- | --- | --- |
| Deployment artifact | same-build provider/target/config SHA-256, no Envelope | Strict plain manifest the build writes and the same deployment execution reads back in its isolated `dist` artifact; never published or referenced by runtime; any mismatch, including a manifest an earlier build wrapped in an Envelope, rejects the artifact and the next build regenerates it |
| Wiki package publication answer (`GET /workshop/api/registry/packages/<packageId>/wiki`) | v1 | Public, shared-cached answer the package page reads after load. Each published entry names its document's source `version` and, as an optional v1 addition, `contentVersions`: the releases that hold the same entry content, resolved on the server by the Wiki content-equivalence rule. A reader treats an answer without it, such as a cached copy written earlier, as naming the source version alone; an earlier reader ignores it. `app/workshop/_lib/wiki-package-publication` |

Workshop admission rejections now return the existing v1 mutation-error envelope (`data.code/message`) instead of an empty API body, preserving HTTP 401/403/503 semantics and status-based clients. No rejection body is persisted or replayed. Document rewrites carry those actual statuses; current Cloudflare RSC rewrites use 200 transport so the router can render the same sign-in/denied/unavailable views without a hard reload. Both retain no-cache recovery. Production artifact/readiness admission changes are intentional; handler authentication and Preview admission remain intact. See the [access policy](../../docs/architecture/workshop-production-access-gate.md).

Database preflight/catalog CLI observations now emit v2 reports with nullable Neon project metadata, the observed role, and a verified non-secret connection target. V1 reports remain historical operator files; repository operations consume newly queried observations, with no persisted-report decoder or path that reloads archived reports into a current operation. The separate durable rebaseline control schema is unchanged. No historical observation is rewritten or used as current target proof. See the [PostgreSQL migration operating contract](../../docs/architecture/workshop-postgres-supabase-migration-spec.md).
