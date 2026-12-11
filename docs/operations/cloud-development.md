# Cloud development

Cloud- and CI-specific provisioning for Claude Code Cloud, Codex Cloud and the
existing GitHub workflows. Use the [README](../../README.md#local-development)
for ordinary local setup, service commands and verification. Agent-specific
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

The existing `.github/actions/check-setup` action uses `bootstrap.sh --ci` and
keeps the established pnpm store, Turbo and Cargo caches and CI sharding. CI
provisions Node.js separately and does not install browsers or third-party
fixtures on every static/test shard.

| Script | Responsibility |
| --- | --- |
| `common.sh` | Repository/tool discovery, pnpm selection and content-keyed stage markers |
| `system.sh` | Root-only Linux browser/system dependencies, locked browser binaries, Rust and optional pnpm-store prefetch |
| `bootstrap.sh` | Frozen-lockfile install, pinned runtime, local Husky, Rust, both Playwright browsers and public test fixtures; `--cloud` and `--ci` select their respective modes, and `--cloud` writes missing local env files from the environment |
| `third-party.sh` | Required public test fixtures or the explicit complete third-party inventory |
| `claude-session-start.sh` | Claude remote/linked-worktree detection, concurrent-session locking and bootstrap logging |
| `services.sh` | Background startup, readiness, status, logs and ownership-checked shutdown using the existing zone launcher |
| `smoke.sh` | Repeat bootstrap, configuration links, a Worker build and real Chromium/WebKit tests |

The scripts are non-interactive and idempotent, and fail with a nonzero status.
pnpm reconciles `node_modules` on every bootstrap. Content keys cover the
lockfile, toolchain files, script versions and OS/architecture for more expensive
stages. A branch switch or dependency update therefore invalidates only the
affected stages; an unchanged restored cache is reused. A failed stage writes
no success marker.

Local Linux users without root access must install Playwright's system
libraries through their normal system-administration path. Cloud `system.sh`
requires root; ordinary local `pnpm bootstrap` does not escalate privileges.

Bootstrap prepares only the public Tavern test fixtures. See
[third-party repositories](../development/third-party.md) for the optional
source-inspection and private-SDK inventory. It never pulls provider
environments, starts services or uses Production data; `--cloud` copies only
the environment variables a session already has into the ignored local files
described under [full five-zone development](#full-five-zone-development). It
also fetches the full history of a shallow cloud checkout: Wiki development and
the pre-push gate read the commit that last changed each dataset input. Committed generated artifacts stay in their owning packages; workspace
type generation remains in the existing typecheck/build tasks.

Start and inspect services using the README or the shared
[`daoyuan-start` Skill](../../.agents/skills/daoyuan-start/SKILL.md). Shared
Skills live in `.agents/skills/`; `.claude/skills/` contains relative links to
those same directories, not copies. Add a corresponding link when adding a
shared Skill.

## Claude Code Cloud

### Environment fields

Create a dedicated environment for this repository. Select **Limited** network
access with **Allow package managers** enabled, and use this Setup Script:

```bash
bash tooling/agent-environment/system.sh --prefetch
```

The setup phase runs before the environment's variables are available. It must
use only public downloads and set its own non-interactive package-manager
behavior. The script installs the locked Playwright browsers and their Linux
dependencies, the pinned Rust toolchain, and a pnpm-store prefetch. Independent
downloads run concurrently. Keep setup near the platform's five-minute snapshot
guideline; a snapshot preserves files, not running processes.

The committed `.claude/settings.json` SessionStart matcher is `startup|resume`.
Its hook runs project bootstrap in remote sessions and linked local worktrees,
coalesces concurrent setup, and logs to the worktree Git directory. It skips the
primary local checkout. This separates system provisioning in the snapshot from
current-project dependency synchronization after branch switches and cache
restoration. Do not run a second concurrent installation when the hook is
already running; inspect the log named in its status output if it fails.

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
timed out under load in the pre-push gate. They change only how many tasks run
at once, never which checks run.

Do not set `NODE_ENV` globally. Setup-script requests do not receive Claude
network secrets. Runtime programs that need a raw credential require an
environment variable; a network secret is suitable only when the proxy can
attach it to the intended HTTPS request. Anyone allowed to use an environment
can read its direct variables, so prefer isolated, least-privilege test
credentials.

No committed MCP server is required for bootstrap, testing or acceptance.
User/local MCP definitions do not carry into cloud sessions. If a project MCP
server is added later, document its domains and credentials here. The existing
PreToolUse safety hook uses platform-independent Node.js; the SessionStart
limitations above still apply.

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
`dev:cloudflare` and to the pre-push gate's `test:e2e:wiki-apps` stage, which
starts every zone. A workstation keeps its own files; with a file in place,
same-named shell variables do not replace Workshop's inputs.

`DAOYUAN_AUTH_ORIGIN` and `PUBLIC_SITE_ORIGIN` are the same isolated HTTPS
Preview origin in these inputs. Development still serves on loopback: Workshop
takes its local origins from `.env.cloudflare.development` (or, without it, from
that file's template), and Wiki and the Notification Worker take Wiki's from its
`.env.local`. `STORAGE_PREVIEW_DATABASE_URL` must be
a non-Production pooled Neon URL accepted by the existing development loader.
Cloud sessions reach the internet only through an HTTPS proxy, which refuses
Postgres on port 5432. When an HTTPS proxy is set and the direct connection
fails, Workshop development bridges local Hyperdrive to the same database over
Neon's WebSocket endpoint (`wss://<host>/v2`) through that proxy
(`apps/workshop/tooling/environment/cloud-database-bridge.ts`); elsewhere it
connects directly.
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
sh.rustup.rs
static.rust-lang.org
index.crates.io
crates.io
static.crates.io
cdn.playwright.dev
playwright.download.prss.microsoft.com
```

Only tasks that use the corresponding optional integration need these hosts:

- `api.cloudflare.com` and the exact `*.r2.cloudflarestorage.com` account host.
- The exact isolated host in `STORAGE_PREVIEW_DATABASE_URL` (normally
  `*.neon.tech`) and `KV_REST_API_URL` (normally `*.upstash.io`).
- `discord.com` and `cdn.discordapp.com` for real non-Production OAuth.
- The exact non-Production host in `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` and any
  asset/font origins the task exercises, including an `*.r2.dev` host only when
  that is the configured public bucket URL.
- The Sentry DSN host only when Sentry is explicitly enabled.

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

It repeats bootstrap, validates JSON settings and shared Skill links, verifies
the pinned Node runtime, builds Check IP for Cloudflare, and runs Tavern
transport tests in Chromium and WebKit. `verify:local:cloud` remains a
compatibility alias for the full `verify:local` gate; it does not skip WebKit or
reduce test coverage.

For service acceptance without provider credentials, use a credential-free zone:

```bash
pnpm start -- --zone=check-ip
pnpm services status
pnpm services stop
```

Then run the README's checks-by-change rows and its full gate when required.
Full five-zone startup additionally proves the isolated Preview configuration;
a successful build or smoke test is not evidence that remote-backed Workshop
development is ready.

## Platform limits

- Cloud VM resources vary. Use the existing concurrency controls documented in
  the README on constrained machines; never reduce the required test coverage.
- Claude snapshots and Codex published filesystems do not preserve running
  processes. Start services in each task and synchronize dependencies after a
  repository refresh.
- Self-hosted GitHub Enterprise Server is unsupported by current Codex Cloud.
  Interactive SSO and personal machine configuration are not portable to either
  platform.
- Provider-hosted environment creation/publication, network-secret injection
  and deployed acceptance require separate provider-side verification. Local,
  Docker and fixture results do not prove those platform behaviors.
