# Codex Cloud and Dot remote development

The source environment uses GitHub repository `1zumIQ/abyss-of-the-dao` and the
long-lived `dev-cf` development branch. Task branches use the `codex/` prefix.
Pushes must pass the complete Husky gate and trigger the existing Cloudflare
Preview build for `dev-cf`. Deployment topology belongs to the
[Workers Builds specification](../architecture/cloudflare-workers-builds-runtime.md).

## Reusable environment setup

Use the [official environment guide](https://learn.chatgpt.com/docs/environments/cloud-environments)
to open Settings → Codex Cloud → Environments. Prefer updating the existing
personal environment for this repository. Its setup conversation should request:

> Prepare a `dev-cf` source development environment for DaoYuan. Read AGENTS.md,
> README.md, CONTRIBUTING.md, package.json, pnpm-lock.yaml
> and packages/previewer/solver/rust-toolchain.toml.
> Install the declared tools, dependencies, Chromium and WebKit. Run pnpm check
> and pnpm verify:local:cloud. The selected image lacks libGLESv2.so.2: record the
> confirmed WebKit exclusions (Cookie flow 6, DPoP 22, Workshop runtime 20; total
> 48), continue other tests, and report new failures separately. Save successful
> installation steps as the Install script and startup/readiness steps as the
> Start skill.

| Tool | Version source | Purpose |
| --- | --- | --- |
| Node.js | Root `package.json` → `devEngines.runtime` (`24.15.0` at documentation update) | Project scripts, builds and tests |
| pnpm | Root `package.json` → `packageManager` (`11.6.0`) | Single-lockfile workspace installation |
| Rust | `packages/previewer/solver/rust-toolchain.toml` (`1.92.0`) | Resolver source and WASM verification |
| Rust target | Same file: `wasm32-unknown-unknown` | Rebuild committed Resolver artifacts |
| Playwright | Root pnpm catalog and lockfile | Chromium and, where available, WebKit gates |

`workshop-resolver-bindgen` generates Resolver bindings using Cargo.lock; no
separate `wasm-bindgen-cli` installation is required. pnpm 11 manages the exact
Node runtime and checksum in pnpm-lock.yaml. `pnpm install` prepares it; project
scripts and `pnpm exec node` use it without a shell activation script. Bootstrapping
pnpm still requires platform Node 22 or later. Check an independent nonlogin
shell with both `pnpm exec node --version` and `pnpm -r exec node --version`.
Bare `node` may be the platform version. There is no root `.node-version`.
Dashboard-owned Workers Builds `NODE_VERSION` and `PNPM_VERSION` are separate
provider bootstrap configuration; local changes do not update them.

Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium webkit
pnpm check
pnpm verify:local:cloud
```

Set `DAOYUAN_CLOUD_SKIP_WEBKIT=true` only in the selected image with the confirmed
missing library. The three suites share a native Playwright `test.skip` condition:
6 Cookie, 22 DPoP (including WebKit iPad), and 20 runtime tests are excluded;
the 38 Chromium tests still run. `verify:local:cloud` sets this variable and calls
the same `verify:local` gate. Other environments and suites keep their complete
matrix. WebKit files must still be installed: the launch probe must confirm this
specific missing library, and restored dependencies automatically resume WebKit.
Unknown failures and dependency validation continue to fail the gate. Report
both the missing WebKit coverage and actual skip counts with a cloud-mode pass.

Also set `XDG_CONFIG_HOME=/workspace/.onboarding-cache/config` and create that
directory so Wrangler can write its local configuration. For historical Vercel
Wiki builds, use nonempty `NEXT_PUBLIC_ASSET_CDN_BASE_URL=http://127.0.0.1:3002`
as the local public asset origin; this neither starts services nor uses production
assets. `verify:local` checks local database schema/lineage, Resolver rebuilds,
Cloudflare builds, HTTP semantics and browsers. Vercel builds and artifact checks
are appended only with `DAOYUAN_VERIFY_VERCEL=true` (shell overrides root
`.env.local`); explicit `pnpm verify:vercel` always runs them. It does not migrate the
business database, deploy, or release CDN assets.

Publish the environment after its checks pass, then verify versions, installation
and gates again in each new task: an existing task's filesystem is independent
of the reusable environment. Start with the Package managers network preset;
add exact Node/Playwright download hosts from installation evidence and exact
Preview service hosts when needed.

Turbo strict filtering retains declared HTTP/HTTPS/ALL proxy and NO_PROXY names
(including lowercase forms), `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, and
`SSL_CERT_DIR` through `globalPassThroughEnv`. Do not store proxy/certificate
values in source or pass the entire environment. Transport values are excluded
from cache keys; application inputs remain task `env` entries. Next/Vercel Wiki
and Workshop builds download Google Fonts. A successful curl does not prove a
Turbo child inherited the proxy: inspect dry-run passthrough names, then run the
actual build. Preserve TLS verification and network failure behavior.

## Preview configuration and startup

Local source checks use isolated fixtures. A real Workshop Cloudflare runtime
also needs app-owned Preview configuration. See the
[Workshop README](../../apps/workshop/README.md),
`apps/workshop/.env.cloudflare.example`, and
`apps/workshop/.env.cloudflare.development.example`. Wiki uses
`apps/wiki/.env.example` and `.env.cloudflare.example`; Scripts uses
`apps/scripts/.env.example`.

Provide development values through Environment variables or Personal vault.
Network secrets may attach HTTP credentials to their exact destination hosts.
Production credentials, business databases and local ignored files are not
initialization inputs. Confirm the environment, variable and recipient before
expanding access or adding credentials.

```sh
pnpm dev                         # All Cloudflare zones; ports 3000–3003
pnpm dev:wiki                    # Wiki; 3000
pnpm dev:workshop:cloudflare      # Workshop; 3001
pnpm dev:scripts                 # Scripts; 3002
pnpm dev:check-ip                # Check IP; 3003
```

Reuse existing listeners identified by `X-Daoyuan-Zone`. Browser journeys use the
same Wiki entry point; preserve enable flags, origins and same-origin auth.
Configure a forwarded public URL through the owning runtime's origin validation,
without changing the canonical production origin.

## Working with Dot

After the user authorizes the remote configuration and exchange with the local
chat, select the published project environment in Dot. Provide the target branch,
scope and validation requirements. Confirm its checkout SHA, actual tool versions,
check exit statuses and missing Preview variable names before treating onboarding
as complete. The complete gate remains `pnpm verify:local` and `pre-push`.
Environment setup and cross-chat messages do not authorize extra pushes,
Production releases, remote business writes or broader permissions.
