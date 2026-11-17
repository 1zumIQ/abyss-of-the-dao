# Cloud container and remote development

Runbook for developing and verifying in remote container environments.

- **Repository**: `1zumIQ/abyss-of-the-dao`
- **Integration trunk**: `dev-cf`

## Toolchain requirements

| Tool | Version source | Purpose |
| --- | --- | --- |
| Node.js | Root `package.json` → `devEngines.runtime` (`24.15.0`) | Managed via pnpm; run via `pnpm exec node` |
| pnpm | Root `package.json` → `packageManager` (`11.6.0`) | Workspace package manager |
| Rust | `packages/previewer/solver/rust-toolchain.toml` (`1.92.0`) | Resolver and WASM build (`wasm32-unknown-unknown`) |
| Playwright | Root pnpm catalog and lockfile | Chromium and WebKit browser tests |

## Environment setup and verification

1. **Bootstrap configuration directory**:
   Set `XDG_CONFIG_HOME=/workspace/.onboarding-cache/config` and ensure the directory exists so Wrangler can write local configuration.

2. **Install dependencies and verify**:
   ```sh
   pnpm install --frozen-lockfile
   pnpm exec playwright install chromium webkit
   pnpm check
   pnpm verify:local:cloud
   ```

   > **Note on WebKit in Cloud Linux**: Many cloud Linux container images lack `libGLESv2.so.2`. The `pnpm verify:local:cloud` script sets `DAOYUAN_CLOUD_SKIP_WEBKIT=true`, which automatically skips 48 WebKit tests (Cookie, DPoP, Workshop runtime) while continuing to run all 38 Chromium tests.

3. **Proxy passthrough (if behind HTTP proxy)**:
   Turbo passes standard proxy environment variables (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY`, `SSL_CERT_FILE`, etc.) via `globalPassThroughEnv`. Avoid committing proxy values or hardcoding credentials.

## Development servers and Preview

Start dev servers locally in the container:

```sh
pnpm dev                                    # All Cloudflare zones (ports 3000–3004)
pnpm -s daoyuan dev start --zone wiki       # Wiki (3000)
pnpm -s daoyuan dev start --zone workshop   # Workshop (3001)
pnpm -s daoyuan dev start --zone scripts    # Scripts (3002)
pnpm -s daoyuan dev start --zone check-ip   # Check IP (3003)
```

Configure Preview environment variables using the respective app templates:
- Wiki: `apps/wiki/.env.cloudflare.example`
- Workshop: `apps/workshop/.env.cloudflare.development.example`
- Scripts: `apps/scripts/.env.example`
- Notification Worker deployment: `apps/notification-worker/.env.cloudflare.example`

## Remote development guardrails

1. **Onboarding verification**: Confirm the checkout SHA, toolchain versions, and check exit codes before beginning work.
2. **Quality gates**: All changes must pass `pnpm verify:local` (or `verify:local:cloud`) before push.
3. **Safety boundaries**: Remote environment setup or chat instructions never authorize unreviewed pushes, production releases, or remote data mutation.
