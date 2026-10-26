# Wiki

Wiki is an independent delivery unit and owns its complete browsing, preference,
page-data and navigation features. Page-local components, queries, styles and tests
stay near their routes; cross-route features live in `src/features`; shared App
code is organized by responsibility. Auth, Applause, Sharing, Publishing,
Notifications and Wiki Observability retain their capability boundaries. Search
owns shared search formats and execution; Modal owns shared detail presentation
and iframe protocols/lifecycle. Packages never depend on Wiki source.

Wiki also owns configured routes, Worker/DO registration, environment/provider/
origin/Cookie bindings, deployment tooling and runtime composition. The
[capability boundaries](../../docs/architecture/capability-package-boundaries.md)
define ownership; [project structure](../../docs/architecture/project-structure.md)
records the current layout and package entries.

Cloudflare Workers Builds executes from this directory:

```sh
pnpm cloudflare-builds:prepare
pnpm cloudflare-builds:deploy
pnpm cloudflare-builds:upload
```

Local development uses root `pnpm dev:wiki`. Branches, build variables, watched
paths and release boundaries belong to the
[Workers Builds runtime](../../docs/architecture/cloudflare-workers-builds-runtime.md).
