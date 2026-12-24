# Cloud development

Cloud- and CI-specific provisioning for Claude Code Cloud, Codex Cloud and the
existing GitHub workflows. Use the [local guide](../development/local-development.md)
for setup and service commands, and the [verification guide](../development/verification.md) for checks. Agent-specific
instruction files link here rather than duplicating this runbook.

Platform references:

- Claude Code: [cloud environments](https://code.claude.com/docs/en/cloud-environments),
  [Skills](https://code.claude.com/docs/en/skills) and
  [project instructions](https://code.claude.com/docs/en/memory).
- Codex: [current cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments),
  [AGENTS.md discovery](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
  and [Legacy environments](https://developers.openai.com/codex/cloud/environments).
  Legacy remains only for Code Review and the Linear/GitHub integrations.

## Shared provisioning

`tooling/agent-environment/` owns provisioning for all four environments. It
contains no application or test business logic. Cloud tasks synchronize the
current checkout with:

```bash
pnpm bootstrap:cloud
```

Run this after a repository refresh, branch change or dependency/toolchain
change. In particular, current Codex Cloud preserves dependency caches during a
repository refresh but does not rerun installation or startup commands. The
Start Skill below performs this synchronization.

### Core and optional toolchains

Core runs a frozen, prefer-offline install and checks the pinned Node runtime.
It writes missing local environment files as described under
[full five-zone development](#full-five-zone-development). A shallow cloud
checkout also needs full history for the Catalog Data build. Bootstrap tries
to fetch it once per invocation while the checkout is shallow.
It also downloads the [Git LFS files](../development/local-development.md#1-install-dependencies),
installing Git LFS when it runs as root on Linux. GitHub's LFS API is asked
directly and without credentials. If the platform refuses it, the files come
from `media.githubusercontent.com`, which has only pushed commits. When both
are blocked, bootstrap warns and continues, and only the Wiki build fails.

Prepare only what your task uses. The flags combine in one invocation:

```bash
pnpm bootstrap:cloud --with-rust                      # Resolver and WASM checks
pnpm bootstrap:cloud --with-browsers                 # Chromium and WebKit
pnpm bootstrap:cloud --with-fixtures                 # Public Tavern fixtures
pnpm bootstrap:cloud --with-rust --with-browsers --with-fixtures  # Full local verification
```

`pnpm setup:solver` and `pnpm setup:e2e` also work in a local checkout. The
latter installs both browsers and the public fixtures. On Linux, browser setup
includes system libraries when run as root. Otherwise ask the image maintainer
to provision them with `pnpm exec playwright install-deps chromium webkit`.
After a fresh Rust installation, put `$HOME/.cargo/bin` on the task's PATH
before running Cargo outside bootstrap.

`pnpm bootstrap` keeps the full local setup, including Husky.
`bootstrap.sh --ci` uses the Node runtime provisioned by Actions and leaves
optional toolchains to their jobs. See the [CI guide](./ci.md) for the
verification tiers. See [third-party repositories](../development/third-party.md)
for the optional source-inspection and private SDK inventory.

The cloud install marker lives under `node_modules`. It covers the lockfile,
workspace manifests, patches, bootstrap scripts, OS and architecture. A
restored snapshot with matching inputs, installation metadata and runnable
Node and tsx links skips installation. Runtime verification and missing-file
setup still run. If a partial restore left broken dependencies, delete
`node_modules/.daoyuan-core` and retry `pnpm bootstrap:cloud`.

Start and inspect services using the [local guide](../development/local-development.md) or the shared
[`daoyuan-start` Skill](../../.agents/skills/daoyuan-start/SKILL.md). Shared
Skills live in `.agents/skills/`; `.claude/skills/` contains relative links to
those same directories, not copies. Add a corresponding link when adding a
shared Skill.

## Claude Code Cloud

### Environment fields

Create a dedicated environment for this repository. Select **Limited** network
access with **Allow package managers** enabled. Add `github-cloud.githubusercontent.com`
and `media.githubusercontent.com` to **Allowed domains** for the Git LFS files,
and use this Setup Script:

```bash
bash tooling/agent-environment/system.sh --prefetch --minimal
```

The setup phase runs before the environment's variables are available. It must
use only public downloads and set its own non-interactive package-manager
behavior. Minimal setup runs `pnpm fetch` for the locked runtime and
dependencies. Defer Rust, Playwright, system libraries and Tavern fixtures
until a task needs them. A snapshot preserves files, not running processes.

The committed `.claude/settings.json` runs SessionStart on startup or resume
with a 180-second timeout. A remote session runs Core and a linked local
worktree runs local bootstrap. The primary local checkout is skipped.
SessionStart and SubagentStart share one worktree lock. Wait for the active
installation and inspect its log under the worktree Git directory on failure.
A warm remote startup should take at most five seconds. Time it in a remote
session with `time bash tooling/agent-environment/claude-session-start.sh </dev/null`.

Repository hooks do not run in Claude project cloud threads or multi-repository
sessions. On those surfaces, use the Setup Script and then explicitly run
`pnpm bootstrap:cloud`. User-level hooks and Skills are not cloud configuration.

Recommended non-secret environment values are:

```dotenv
CI=true
HUSKY=0
COREPACK_ENABLE_DOWNLOAD_PROMPT=0
TURBO_TELEMETRY_DISABLED=1
BASH_DEFAULT_TIMEOUT_MS=600000
BASH_MAX_TIMEOUT_MS=1800000
```

On a four-core VM, also set `DAOYUAN_CHECK_TEST_CONCURRENCY=2` and
`DAOYUAN_CHECK_STATIC_CONCURRENCY=2`: at the defaults, unrelated unit tests
timed out under load during full verification. They change only how many tasks run
at once, never which checks run.

Do not set `NODE_ENV` globally. Setup-script requests do not receive Claude
network secrets. Runtime programs that need a raw credential require an
environment variable; a network secret is suitable only when the proxy can
attach it to the intended HTTPS request. Anyone allowed to use an environment
can read its direct variables, so prefer isolated, least-privilege test
credentials.

No committed MCP server is required for bootstrap, testing or acceptance.
User/local MCP definitions do not carry into cloud sessions. If a project MCP
server is added later, document its domains and credentials here.

## Current Codex Cloud

Create an environment, attach this repository and set:

- **Install Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`
- **Start Skill**: read and follow
  `.agents/skills/daoyuan-start/SKILL.md` (paste that instruction and the Skill
  body if the environment form does not offer a file picker).
- **HTTP Preview ports** when needed: `3000`, `3001`, `3002`, `3003` and `3004`.
- **Environment variables**: the isolated Preview values under
  [full five-zone development](#full-five-zone-development), as direct
  variables, when the task runs remote-backed zones.

Let Codex test the setup, save and **Publish** it. Start a new task, not an
existing task with retained state, and run the smoke test below. Republish after
changing the base environment or system provisioning. Ordinary source, branch
and lockfile updates do not require republishing because the Start Skill
synchronizes the current checkout.

Codex environment network secrets support substitution for allowed HTTPS
services on port 443 during setup and tasks. Use a direct environment variable
when code must read or sign with the raw value. Personal vault values can keep
shared-environment credentials per user. Repository Skills are available in
cloud tasks; personal Skills are not synchronized.

`.codex/environments/daoyuan.toml` remains the Codex local-environment entry,
not a Cloud environment manifest. It reuses local `bootstrap.sh` and the same
root development and verification commands.

### Legacy only

For Code Review or the Linear/GitHub integrations that still open Legacy
settings, set both fields:

- **Setup Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`
- **Maintenance Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`

Maintenance intentionally repeats the idempotent command because a cached
container can resume at another commit. Legacy **Secrets** are removed before
the agent phase, so they cannot supply runtime application variables. Reset the
Legacy cache only for a platform-level stale image; ordinary dependency updates
are handled by Maintenance.

## Environment variables and external services

Bootstrap, `pnpm check`, `pnpm test`, `pnpm build:cloudflare`, local PGlite
suites and `pnpm smoke:cloud` require public downloads but no provider
credentials. Unit and integration tests use existing in-memory fakes and
isolated PGlite databases; native PostgreSQL verification retains its isolated
Docker fixture. Do not configure Production variables for routine checks.

### Read-only Turbo cache

Use the [remote cache instructions](./ci.md#remote-cache) for the approved
`TURBO_API` and `TURBO_TEAM`. Set `TURBO_TOKEN` to a dedicated read-only
credential in the task environment. Supply the team signing key through
`TURBO_REMOTE_CACHE_SIGNATURE_KEY` and set `TURBO_CACHE=local:rw,remote:r`.
Allow the cache endpoint over HTTPS. Keep CI write credentials out of agent
environments, snapshots and logs. Without credentials, use local caching.

### Full five-zone development

Wiki uses the development values in its `.env.example`, with isolated
`DAOYUAN_AUTH_SESSION_SECRET`, `CONSUMER_SUBJECT_HMAC_SECRET`,
`KV_REST_API_URL` and `KV_REST_API_TOKEN`. Interactive Discord sign-in also
needs a non-Production `DAOYUAN_DISCORD_CLIENT_ID` and
`DAOYUAN_DISCORD_CLIENT_SECRET`.

Workshop's current Cloudflare development runtime intentionally reads isolated
Preview inputs rather than providing fully local emulation. Configure these
names in the cloud environment or an ignored local Preview file; setup scripts
never print their values:

```text
CLOUDFLARE_ACCOUNT_ID
CLOUDFLARE_API_TOKEN
CONSUMER_SUBJECT_HMAC_SECRET
DAOYUAN_AUTH_ORIGIN
DAOYUAN_AUTH_SESSION_SECRET
DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING
DAOYUAN_WORKSHOP_DYMOD_SIGNING_KEYRING
DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY
DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN
DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET
DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY
DAOYUAN_WORKSHOP_R2_ACCESS_KEY_ID
DAOYUAN_WORKSHOP_R2_ACCOUNT_ID
DAOYUAN_WORKSHOP_R2_SECRET_ACCESS_KEY
KV_REST_API_TOKEN
KV_REST_API_URL
PUBLIC_SITE_ORIGIN
STORAGE_PREVIEW_DATABASE_URL
```

The apps read these values from their ignored local files first: Wiki's
`.env.local` and `.env.cloudflare.preview`, and Workshop's
`.env.cloudflare.preview`. `pnpm bootstrap:cloud` writes each missing file, with
mode `600`, from its checked-in template and the environment variables of the
same names, the same way on every platform. It never replaces an existing file,
and skips a file while the environment sets none of its inputs. When a file is
still missing, development reads the environment variables directly through
the same template (`packages/config/local-environment.ts`), so a cloud session
also starts without them. Either way a template's own values are development
settings and win, such as `DAOYUAN_ENVIRONMENT=development` and loopback
origins. A template value of `true` or `false` is only a switch's default: an
explicit environment value replaces it, so `DAOYUAN_WIKI_SENTRY_ENABLED`,
`DAOYUAN_WORKSHOP_SENTRY_ENABLED` and their `NEXT_PUBLIC_` variants reach
development without a hand-written file. Turbo passes the input names to
`dev:cloudflare` and to the Wiki suites of the `test:e2e:wiki-apps` stage
that start zones. A workstation keeps its own files; with a file in place,
same-named shell variables do not replace Workshop's inputs.

`DAOYUAN_AUTH_ORIGIN` and `PUBLIC_SITE_ORIGIN` are the same isolated HTTPS
Preview origin in these inputs. Development still serves on loopback: Workshop
takes its local origins from `.env.cloudflare.development` (or, without it, from
that file's template), and Wiki and the Notification Worker take Wiki's from its
`.env.local`. `STORAGE_PREVIEW_DATABASE_URL` must be
a non-Production pooled Neon URL accepted by the existing development loader.
With `HTTPS_PROXY` or `https_proxy` set, Workshop development checks direct
Postgres and HTTPS connectivity independently. When port 5432 is unreachable,
it bridges local Hyperdrive to the same database over Neon's WebSocket
endpoint (`wss://<host>/v2`) through the proxy. When a direct TLS handshake
with `api.cloudflare.com` fails, the Vite dev server routes HTTPS fetches
from both the Workshop Worker (Upstash and Queue HTTP Push) and Wrangler's
remote binding Worker (including R2) through Node using the proxy and
`NO_PROXY` exclusions. A successful probe keeps that connection direct.
Proxy credentials stay in Node. No system DNS changes or root access are needed.

To verify the Worker paths after `pnpm start -- --zone=workshop`, request
`GET /workshop/api/registry/packages` and, with the configured development
operator Bearer token, `GET /workshop/api/operator/whoami` on port 3001.
Expect HTTP 200 with the package list and operator identity respectively.

Use a disposable Preview database and R2/Redis namespaces. Current Cloudflare
development also requires the API token for its supported remote bindings/Queue
path; the built Cloudflare E2E fixture is the credential-free alternative for
public Worker and browser verification.

### Network domains

Keep package-manager access enabled on both platforms. Public bootstrap and
tests use these destinations; add exact hosts instead of broad wildcards where
practical:

```text
registry.npmjs.org
nodejs.org
archive.ubuntu.com
security.ubuntu.com
github.com
codeload.github.com
raw.githubusercontent.com
github-cloud.githubusercontent.com
media.githubusercontent.com
sh.rustup.rs
static.rust-lang.org
index.crates.io
crates.io
static.crates.io
cdn.playwright.dev
playwright.download.prss.microsoft.com
```

Only tasks that use the corresponding optional integration need these hosts:

- `api.cloudflare.com`, the session-specific `*.workers.dev` host for remote
  bindings and the exact `*.r2.cloudflarestorage.com` account host.
- The exact isolated host in `STORAGE_PREVIEW_DATABASE_URL` (normally
  `*.neon.tech`) and `KV_REST_API_URL` (normally `*.upstash.io`).
- `discord.com` and `cdn.discordapp.com` for real non-Production OAuth.
- The exact non-Production host in `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` and any
  asset/font origins the task exercises, including an `*.r2.dev` host only when
  that is the configured public bucket URL.
- The Sentry DSN host for error reporting. For [Sentry issue lookup](../../.agents/skills/daoyuan-start/SKILL.md#sentry-issue-lookup)
  allow `sentry.io` and the organization's regional API host. Set
  `SENTRY_AUTH_TOKEN` in the task environment on either platform.

Allowing a domain does not authorize an operation. Proxy values and CA bundle
paths stay in the platform environment. Never commit proxy credentials,
environment files, certificates or secret values.

## Minimum manual configuration checklist

1. Create a dedicated environment and paste the Setup/Install fields for
   [Claude](#claude-code-cloud) or [Codex](#current-codex-cloud). Reuse the
   committed scripts and Skill; do not create a second agent-specific workflow.
2. Enable package-manager access and add only the optional service hosts the
   task needs. The minimal smoke test needs no provider credential.
3. For full five-zone development, provision the isolated Preview values listed
   above. Never copy them into the repository or use Production for routine
   development and tests.
4. Publish the Codex environment and start a **new** task, or select the Claude
   environment for a new session. Run the smoke test below. Existing Codex tasks
   are not publication evidence.

## Minimal smoke test and acceptance

Run the same test in either cloud platform after setup/publication:

```bash
pnpm smoke:cloud
```

Core smoke runs the default cloud bootstrap, checks JSON settings and shared
Skill links, and builds Check IP for Cloudflare. Measure provisioning separately
with `time pnpm bootstrap:cloud` after restoring the snapshot. The target for
routine work is 30 seconds or less.

Run `pnpm smoke:cloud:full` to add the Tavern transport suite in Chromium and
WebKit. The suite uses in-repository host fixtures and needs only the browser stage.
`verify:local:cloud` remains an alias for the complete `verify:local` gate.
Prepare the full toolchain before invoking it.

For service acceptance without provider credentials, use a credential-free zone:

```bash
pnpm start -- --zone=check-ip
pnpm services status
pnpm services stop
```

Then run the [checks by change](../development/verification.md#checks-by-change) and its full gate when required.
Full five-zone startup additionally proves the isolated Preview configuration;
a successful build or smoke test is not evidence that remote-backed Workshop
development is ready.

## Platform limits

- Cloud VM resources vary. Use the existing concurrency controls documented in
  the [verification guide](../development/verification.md) on constrained machines; never reduce the required test coverage.
- Claude snapshots and Codex published filesystems do not preserve running
  processes. Start services in each task and synchronize dependencies after a
  repository refresh.
- Self-hosted GitHub Enterprise Server is unsupported by current Codex Cloud.
  Interactive SSO and personal machine configuration are not portable to either
  platform.
- Provider-hosted environment creation/publication, network-secret injection
  and deployed acceptance require separate provider-side verification. Local,
  Docker and fixture results do not prove those platform behaviors.
