# Local development

[![Node.js 24.24.0](https://img.shields.io/badge/Node.js-24.24.0-387c3b.svg?logo=nodedotjs&logoColor=white)](../../package.json)
[![pnpm 11.29.1](https://img.shields.io/badge/pnpm-11.29.1-b45309.svg?logo=pnpm&logoColor=white)](../../package.json)

## 1. Install dependencies

Use the pnpm version in the root `package.json`. Run this from the repository root
to install dependencies, the resolver toolchain, browsers and public Tavern fixtures.

```bash
pnpm bootstrap
```

Rerun bootstrap after branch, dependency or toolchain changes.

New binary assets are stored in [Git LFS](https://git-lfs.com); install it first.
A clone, checkout or pull leaves them as small pointer files, because every
download counts against the repository's monthly LFS bandwidth. Bootstrap, the
Wiki build and the Wiki development server replace the pointers through
[`lfs.sh`](../../tooling/agent-environment/lfs.sh), from objects any worktree
of the clone already has where possible. Do not run `git lfs install`: Husky
owns the hooks, and its `pre-push` uploads new objects.
The public repository contains the finished world map artwork. Only artists
rebuilding it need access to the [private originals submodule](../../packages/world-map/tooling/README.md#originals).
Bootstrap, preview and CI leave that submodule uninitialized.
[`.gitattributes`](../../.gitattributes) lists the file types, and the
older binaries that stay ordinary Git files.
See [cloud development](../operations/cloud-development.md) for platform setup,
caches and CI, or [third-party repositories](./third-party.md)
for local Tavern hosts, extensions and upstream data.

<details>
<summary>Check or restore the pinned Node.js version</summary>

Root verification and Cloudflare builds check `devEngines.runtime` automatically.
CI provisions Node.js separately and uses `--no-runtime`.

If a local install skipped the runtime, compare `pnpm exec node --version` with
`devEngines.runtime.version`. Run `pnpm runtime set node <version>` with that pin
to restore the workspace runtime.

</details>

## 2. Configure the apps

Fill in the owning app's templates with development or Preview values.
Keep secrets in ignored local files or with the provider. The root template
covers build and tooling inputs only. Deployments do not inherit it.

| App | Local configuration |
| --- | --- |
| Wiki and Scripts | Copy each app's `.env.example` to its own `.env.local`. |
| Workshop | Use `.env.cloudflare.preview` for [Preview inputs](../../apps/workshop/.env.cloudflare.example) and [`.env.cloudflare.development`](../../apps/workshop/.env.cloudflare.development.example) for local origins. |
| Notification Worker | Use Wiki's `.env.local` locally and [`.env.cloudflare.<target>`](../../apps/notification-worker/.env.cloudflare.example) for deployment. |
| OG Worker | Use Wiki's `.env.local` locally and [`.env.cloudflare.<target>`](../../apps/og-worker/.env.cloudflare.example) for deployment. |

Workshop and Scripts require their enable flags to be exactly `true`.
Wiki requires valid upstream origins for local and historical rewrites.

When a file is missing, development reads same-named environment variables for
empty template entries. [Cloud setup](../operations/cloud-development.md#all-zone-development)
writes the files from those variables.

## 3. Start the services

Check for existing listeners first. The `X-Daoyuan-Zone` header identifies which
zone owns a port. Reuse matching listeners.

```bash
pnpm start
pnpm services status
```

`pnpm start` launches every zone in the background on ports 3000–3005 and
checks readiness. A single zone still uses every local origin, so requests
to a stopped zone will fail.

| Task | Command |
| --- | --- |
| Start only Wiki in the background | `pnpm start -- --zone=wiki` (repeat `--zone` for more zones) |
| Run all Cloudflare zones in the foreground | `pnpm dev` |
| Run Workshop in the foreground | `pnpm -s daoyuan dev start --zone workshop` |
| Free the ports and clear `.next/dev` before starting | `pnpm start -- --clean` |
| Follow the managed development log | `pnpm services logs` |
| Stop this checkout's managed launcher | `pnpm services stop` |

<details>
<summary>Port offsets, Worker bindings, proxies and browsers</summary>

- Set `DAOYUAN_DEV_PORT_OFFSET=1000` to shift all local ports and origins together.
- The launcher shares `.wrangler/dev-registry` across zones. Override it with
  `CLOUDFLARE_DEV_REGISTRY_PATH`. Without a shared registry, `wrangler dev` and
  the Cloudflare Vite plugin register in different directories and Workshop
  cannot find the Notification Worker, nor the OG Worker its owners.
- Turbo passes `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` and `SSL_CERT_FILE`
  through `globalPassThroughEnv`. Never commit proxy values or credentials.
- Turbo also passes `PLAYWRIGHT_BROWSERS_PATH` so browser tasks find browsers
  installed outside Playwright's default cache.

</details>

<details>
<summary>Preview and Production origins</summary>

Loopback development needs neither Preview origin. For Preview operations,
copy [.env.preview-origins.example](../../.env.preview-origins.example) to the ignored
`.env.preview-origins` at the repository root. Set the shared Wiki and Workshop
origin and the separate Scripts asset origin.

Environment variables take precedence. Export `DAOYUAN_PREVIEW_ORIGIN` for the
[Scripts release example](../operations/releases.md#scripts-cdn).

| Purpose | Preview | Production |
| --- | --- | --- |
| Wiki public/auth/canonical, Workshop `PUBLIC_SITE_ORIGIN` and Scripts public/canonical | `DAOYUAN_PREVIEW_ORIGIN` | `https://daoyuan.mayuworld.com` |
| Scripts asset upstream (Vercel) | `DAOYUAN_PREVIEW_SCRIPTS_ORIGIN` | `https://scripts.daoyuan.mayuworld.com` |
| Scripts CDN | `https://cdn.daoyuan.mayuworld.com/scripts/preview/` | `https://cdn.daoyuan.mayuworld.com/scripts/prod/` |

- Wiki uses `WORKSHOP_ZONE_ORIGIN` and `SCRIPTS_ZONE_ORIGIN` only on loopback.
- In Production, Cloudflare routes `/workshop*` directly to Workshop.
- Deployed Wikis serve no Scripts paths. Published scripts load from the CDN.
  Workshop and Scripts each enable their own flag.

</details>

Continue with [checks by change](./verification.md#checks-by-change).
