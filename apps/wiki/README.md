# Wiki

Wiki is an independent delivery unit. It retains configured routes/pages, Worker/DO
entrypoints, environment/provider/origin/Cookie bindings, deployment tooling and
final composition. Auth, Applause, Sharing, Publishing and Notifications own their
complete implementations, repositories, UI/state and tests under the accepted
[capability boundaries](../../docs/architecture/capability-package-boundaries.md).
The target `@daoyuan/catalog-browser` owns complete catalog browsing, preferences,
client-data and search interaction; that workspace is not created by this document.
App-local feature source is migration work, not a permanent split capability.
[Project structure](../../docs/architecture/project-structure.md) records the
current checkout separately from that target.

Cloudflare Workers Builds executes from this directory:

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

Local development uses root `pnpm dev:wiki`. Branches, build variables, watched
paths and release boundaries belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).
