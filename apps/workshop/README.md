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

Before activation, Workers Builds and manual deployments run the candidate's
`dist/registry-gate.mjs` with the target's public trust configuration. It first
reads the target database's columns from the running Worker's
`/workshop/api/healthz/database` and stops when a table or column the candidate's
schema declares is missing. An unreadable answer also stops it; a running version
that predates the route skips only this check. If the running version cannot
answer because it is broken, roll it back first. While Production admission is
closed for maintenance the route answers 403 and deployments stop, so reopen
admission before deploying. The gate then checks the current
signed Index against the bundled Card Data and resolver even when the Manifests
are unchanged. A changed pointer repeats the check. A 404 alone
cannot bootstrap a Registry. Confirming first use requires read access to the
target database and private R2 bucket. Missing evidence blocks activation.
The deployment resolves the target Registry metadata Queue before activation
and sends one `card_manifest_reconciliation` message after Wrangler succeeds.
Retained-version rollback keeps its independent compatibility review.
`cloudflare-builds:upload` uploads an isolated version without activation or a
Registry message. Local `workshop:deploy:publish:cloudflare:*` and
`workshop:deploy:cloudflare:*` share the hook. Prepare, checks/dry-runs and builds
do not invoke it.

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
| Share creation (`POST /workshop/api/shares`) | current-only v1 | Signed-in visitors send one package or release with an optional message and receive its landing address. A closed [personalized sharing flag](../../docs/architecture/og-image-worker.md#personalized-shares) rejects creation with 403. Sender and route ship in one Worker; a page left open across a change reports that no link was made. The stored record is [Sharing's lineage](../../packages/sharing/README.md). `app/workshop/_lib/share-contract` |
| Wiki package publication answer (`GET /workshop/api/registry/packages/<packageId>/wiki`) | v1 | Public, shared-cached answer the package page reads after load. Each published entry names its document's source `version` and, as an optional v1 addition, `contentVersions`: the releases that hold the same entry content, resolved on the server by the Wiki content-equivalence rule. A reader treats an answer without it, such as a cached copy written earlier, as naming the source version alone; an earlier reader ignores it. `app/workshop/_lib/wiki-package-publication` |
