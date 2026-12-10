# Cloud container and remote development

Runbook for developing and verifying in Claude Code Cloud, Codex Cloud, local
checkouts and CI.

- **Repository**: `1zumIQ/abyss-of-the-dao`
- **Integration trunk**: `dev-cf`

The current platform references are Claude Code's
[cloud environments](https://code.claude.com/docs/en/cloud-environments),
[Skills](https://code.claude.com/docs/en/skills) and
[project instructions](https://code.claude.com/docs/en/memory), and Codex's
[current cloud environments](https://learn.chatgpt.com/docs/environments/cloud-environments),
[AGENTS.md discovery](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
and [Legacy environments](https://developers.openai.com/codex/cloud/environments).
The Legacy mechanism is retained only for Code Review and the Linear/GitHub
integrations; new work uses current Codex Cloud.

## One infrastructure, four entry modes

`tooling/agent-environment/` owns environment provisioning. It replaces the old
`tooling/codex/` directory and contains no application or test business logic.

| Environment | Required entry | Services and acceptance |
| --- | --- | --- |
| Claude Code Cloud | Environment Setup Script: `bash tooling/agent-environment/system.sh --prefetch`; committed SessionStart Hook then runs `bootstrap.sh --cloud` | `pnpm start`; `pnpm smoke:cloud`; `pnpm verify` |
| Current Codex Cloud | Install Script: `bash tooling/agent-environment/bootstrap.sh --cloud`; Start Skill: `.agents/skills/daoyuan-start/SKILL.md` | Publish, start a new task, then run the same commands |
| Codex Cloud Legacy | Setup Script and Maintenance Script both use `bash tooling/agent-environment/bootstrap.sh --cloud` | Maintenance reconciles dependencies whenever a cached container resumes |
| Local | `pnpm bootstrap` | `pnpm start` or foreground `pnpm dev`; `pnpm verify` |
| Existing CI | `.github/actions/check-setup` runs `bootstrap.sh --ci` | Existing pnpm store, Turbo and Cargo caches and sharding stay unchanged |

A local host needs Bash, Git, and Node.js with Corepack or pnpm already
available. These are host prerequisites, not project dependencies; bootstrap
installs or selects every project-pinned tool from the checked-in manifests.

At every task start, after changing branches, and after dependency or toolchain
inputs change, run `pnpm bootstrap` locally or `pnpm bootstrap:cloud` in a cloud
task. This is required after current Codex Cloud's automatic repository refresh:
refresh preserves dependency caches but does not rerun installation or startup
commands.

Root commands are:

```bash
pnpm bootstrap        # Dependencies, pinned Node, Rust, browsers and public test fixtures
pnpm bootstrap:cloud  # The same plus Linux browser/system dependencies
pnpm start            # Existing dev launcher in the background plus readiness checks
pnpm dev              # Existing foreground launcher
pnpm test             # Unit and integration suites; no reduced cloud variant
pnpm test:e2e         # Root browser suites
pnpm verify           # Full local acceptance, identical to verify:local
pnpm smoke:cloud      # Minimal cloud smoke test; not a substitute for change gates
```

`verify:local:cloud` remains as a compatibility alias for `verify:local`; it no
longer skips WebKit or reduces the acceptance standard.

### Script ownership

| File | Responsibility |
| --- | --- |
| `common.sh` | Repository/tool discovery, pnpm selection and content-keyed stage markers |
| `system.sh` | Linux browser dependencies and binaries, Rust toolchain, optional pnpm-store prefetch |
| `bootstrap.sh` | Frozen-lockfile install, runtime verification, Husky locally, Rust, both browsers and public Tavern fixtures |
| `third-party.sh` | Required public test fixtures or the explicit complete third-party inventory |
| `claude-session-start.sh` | Cloud/local-worktree detection, concurrent-session locking and bootstrap logging |
| `services.sh` | Background startup, readiness, status, logs and ownership-checked shutdown |
| `smoke.sh` | Repeat bootstrap, configuration links, a real Worker build and real Chromium/WebKit tests |

The scripts are idempotent, non-interactive and fail with a nonzero status.
pnpm reconciles `node_modules` on every bootstrap. Content keys cover the
lockfile, toolchain files, script versions and OS/architecture for more expensive
stages, so restored caches are reused only until their inputs change. A failed
stage writes no success marker. Existing third-party checkouts are reused without
fetching, resetting or overwriting local work.

The default bootstrap clones only SillyTavern and JS-Slash-Runner, which the
Character Creator acceptance needs. Run
`bash tooling/agent-environment/third-party.sh --all` for source-inspection
repositories and optional private SDKs. Bootstrap never runs Vercel link/env
pull, copies provider secrets, starts services or uses Production data.

Generated catalog artifacts are already committed; workspace type generation
stays in the existing typecheck/build tasks rather than being duplicated in
bootstrap.

CI keeps its existing `--no-runtime` behavior because the runner provisions the
pinned runtime separately. It does not install browsers or third-party fixtures
on every static/test shard.

## Development services, logs and debugging

```bash
pnpm start
pnpm start -- --zone=wiki
pnpm start -- --zone=check-ip --zone=scripts
pnpm services status
pnpm services logs
pnpm services stop
```

`start` calls `daoyuan dev start`, so there is still one zone launcher and one
origin-composition implementation. It waits up to four minutes for every
selected port and prints each ready origin. Logs go to
`.daoyuan/agent-environment/development.log`; the PID belongs to the current
checkout. `stop` refuses an unrelated process. Use `DAOYUAN_DEV_LOG_LINES` to
change the log tail length and `DAOYUAN_DEV_PORT_OFFSET` to shift all ports.

When absent, startup creates only non-secret loopback files:
`apps/wiki/.env.local` and, for Workshop,
`apps/workshop/.env.cloudflare.development`. It never overwrites either file.
These files supply origins and public development settings, not credentials.
A single zone still receives the other zone origins, so cross-zone rewrites fail
unless their targets are running or intentionally configured elsewhere.

Unit and integration tests use existing in-memory fakes and isolated PGlite
databases. They do not need PostgreSQL, Redis, Cloudflare, Discord or Production
credentials. Native PostgreSQL 17 verification remains an explicit existing
suite with its own isolated Docker fixture.

## Claude Code Cloud configuration

### Environment fields

Create a dedicated environment for this repository and select **Limited**
network access with **Allow package managers** enabled. Use this Setup Script:

```bash
bash tooling/agent-environment/system.sh --prefetch
```

The setup phase runs before the environment's variables are available. The
script therefore sets its own non-interactive package-manager behavior and uses
only public downloads. It installs the exact Playwright version recorded in
`pnpm-lock.yaml`, its Chromium/WebKit Linux dependencies, the pinned Rust
toolchain, and a pnpm-store prefetch. Independent apt, browser-binary, Rust and
pnpm-store downloads run concurrently. Keep the total run near five minutes so
Claude snapshots it. The snapshot preserves files, not running processes.

The committed `.claude/settings.json` SessionStart matcher is `startup|resume`.
Its hook runs only in a remote session or a linked local worktree, locks
concurrent setup, and logs to the worktree Git directory. Project dependency
installation belongs here rather than in the system snapshot. The hook uses the
current lockfile after branch switches and cache restoration.

Repository hooks do not run in Claude project cloud threads or multi-repository
sessions. Those surfaces must use the Setup Script and then explicitly run
`pnpm bootstrap:cloud`; do not assume the Hook ran. User-level hooks and Skills
are not cloud configuration.

Recommended non-secret environment values are:

```dotenv
CI=true
HUSKY=0
COREPACK_ENABLE_DOWNLOAD_PROMPT=0
TURBO_TELEMETRY_DISABLED=1
BASH_DEFAULT_TIMEOUT_MS=600000
BASH_MAX_TIMEOUT_MS=1800000
```

Do not set `NODE_ENV` globally. Setup-script requests do not receive Claude
network secrets, so private package installation cannot depend on them. Runtime
programs that need a raw credential require an environment variable; a network
secret is suitable only when the proxy can attach that credential to the
intended HTTPS request. Anyone allowed to use an environment can read its direct
variables, so prefer isolated, least-privilege test credentials.

### Instructions, Skills, MCP and Hooks

`AGENTS.md` is the shared source of truth. Root `CLAUDE.md` imports it with
`@AGENTS.md` and contains only Claude-specific hook behavior. Shared Skills live
in `.agents/skills/`; relative links under `.claude/skills/` expose the same
files to Claude without copies. Add a link whenever another shared Skill is
added.

The repository has no committed `.mcp.json`, so no MCP server is required for
bootstrap, testing or acceptance. User/local MCP definitions do not carry into
cloud sessions. If one is added later, use project scope and document its
required domains and credentials. The existing PreToolUse safety hook is
platform-independent Node.js; the SessionStart limitations above still apply.

## Current Codex Cloud configuration

Create an environment, attach this repository and set:

- **Install Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`
- **Start Skill**: read and follow
  `.agents/skills/daoyuan-start/SKILL.md` (paste that instruction and the Skill
  body if the environment form does not offer a file picker).
- **HTTP Preview ports** when needed: `3000`, `3001`, `3002`, `3003` and `3004`.

Let Codex test the setup, save and **Publish** it. Start a new task, not an
existing task with retained state, and run `pnpm smoke:cloud`. Republish after
changing the base environment or system provisioning. Ordinary source, branch
and lockfile updates do not require republishing because the Start Skill and
`AGENTS.md` rerun bootstrap against current content keys.

Codex environment network secrets support substitution for allowed HTTPS
services on port 443 during setup and tasks. Use a direct environment variable
when code must read or sign with the raw value. Personal vault values can keep
shared-environment credentials per user. Repository Skills are available in
cloud tasks; personal Skills are not synchronized.

`.codex/environments/daoyuan.toml` is the existing Codex local-environment
entry. It reuses local `bootstrap.sh` and offers Start, Check, Unit Tests and
Cloudflare Build actions; it is not presented as a current Cloud environment
manifest.

### Legacy only

For Code Review or the Linear/GitHub integrations that still open Legacy
settings, set both fields:

- **Setup Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`
- **Maintenance Script**: `bash tooling/agent-environment/bootstrap.sh --cloud`

The second invocation is intentionally the same idempotent command: cached
containers may resume at another commit. Legacy **Secrets** are removed before
the agent phase, so they cannot supply runtime application variables. Use
isolated environment variables for runtime and never place Production values in
either script. Reset the Legacy cache only when a platform-level stale image
requires it; ordinary dependency updates are handled by Maintenance.

## Environment variables and external services

### No-credential checks

Bootstrap, `pnpm check`, `pnpm test`, `pnpm build:cloudflare`, the local PGlite
suites and `pnpm smoke:cloud` need public package/source downloads but no
provider credentials. Do not configure Production variables for these commands.

### Full five-zone development

Wiki uses the development values in its `.env.example`, with isolated
`DAOYUAN_AUTH_SESSION_SECRET`, `CONSUMER_SUBJECT_HMAC_SECRET`,
`KV_REST_API_URL` and `KV_REST_API_TOKEN`. Interactive Discord sign-in also
needs a non-Production `DAOYUAN_DISCORD_CLIENT_ID` and
`DAOYUAN_DISCORD_CLIENT_SECRET`.

Workshop's current Cloudflare development runtime is not a fully local emulation:
it intentionally reads isolated Preview inputs. Configure these names in the
cloud environment or an ignored local Preview file; values are never printed by
the setup scripts:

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

`DAOYUAN_AUTH_ORIGIN` and `PUBLIC_SITE_ORIGIN` are the same isolated HTTPS
Preview origin in these inputs. The separate generated development file maps
them to loopback for the local listener. `STORAGE_PREVIEW_DATABASE_URL` must be
a non-Production pooled Neon URL accepted by the existing development loader.
Use a disposable Preview database and R2/Redis namespaces, never Production.
Current Cloudflare development also requires the API token for its supported
remote bindings/Queue path; the built Cloudflare E2E fixture is the
credential-free alternative for public Worker and browser verification.

### Network domains

Keep package-manager access enabled on both platforms. The repository's public
bootstrap and tests use these destinations; add exact hosts instead of broad
wildcards where practical:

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
`api.cloudflare.com`, the exact `*.r2.cloudflarestorage.com` account host, the
exact isolated host in `STORAGE_PREVIEW_DATABASE_URL` (normally `*.neon.tech`),
the exact isolated host in `KV_REST_API_URL` (normally `*.upstash.io`), and
`discord.com`/`cdn.discordapp.com` for real non-Production OAuth. Also allow the
exact non-Production hosts in `DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN` and any
asset/font origins a task exercises (including an `*.r2.dev` host only when that
is the configured public bucket URL), and the Sentry DSN host only when Sentry
is explicitly enabled. Allowing a domain does not authorize an operation. Provider acceptance and
remote writes still require explicit authorization.

Proxy values and CA bundle paths stay in the platform environment and pass
through Turbo's existing `globalPassThroughEnv`. Never commit proxy credentials,
environment files, certificates or secret values.

## Minimum manual configuration checklist

1. Create a dedicated environment for this repository in the selected platform.
   Paste the Setup/Install fields above; do not create a second agent-specific
   bootstrap workflow.
2. Keep package-manager network access enabled. Add only the exact optional
   service hosts a task needs. No provider credential is required for the
   minimal smoke test, local PGlite tests, static checks or Cloudflare builds.
3. For full five-zone development, provision isolated Preview values from the
   owning provider and add the runtime variables listed above. Use personal or
   least-privilege test credentials where the platform exposes direct variables
   to other environment users. Never copy these values into the repository.
4. Publish/republish the Codex environment and start a **new** task, or select
   the Claude environment for a new session. Run the smoke test below. Existing
   Codex tasks retain their own old filesystem and are not publication evidence.
5. Keep Production credentials, deployments, remote writes and paid provider
   operations outside routine development unless separately authorized.

## Minimal smoke test and acceptance

Run the same minimal test in either cloud platform after setup/publication:

```bash
pnpm smoke:cloud
```

It performs a second idempotent bootstrap, validates JSON settings and shared
Skill links, verifies the pinned Node runtime, builds Check IP for Cloudflare,
and runs Tavern transport tests in both Chromium and WebKit. For service
acceptance without provider credentials, use a credential-free zone such as:

```bash
pnpm start -- --zone=check-ip
pnpm services status
pnpm services stop
```

Then run the README's checks-by-change rows and `pnpm verify` for the full gate.
Full five-zone startup additionally proves the isolated Preview configuration;
a successful unit build or smoke test is not evidence that remote-backed
Workshop development is ready.

## Platform limits and verification evidence

### Completed in this change

| Validation | Evidence |
| --- | --- |
| Local bootstrap | Passed on macOS, including locked dependencies, pinned Node, Rust, both browsers and the two public Tavern fixtures |
| Claude Hook | Real linked-worktree bootstrap, concurrent-session coalescing and stale-lock recovery passed |
| Managed services | Check IP started, returned its zone header, reported readiness and stopped its complete process tree on macOS and Ubuntu |
| CI compatibility | `bootstrap.sh --ci` and `check:ci plan` passed without installing browser/third-party stages |
| Full repository checks | `pnpm check` passed on the final host workspace: 130/130 static tasks and 67/67 test tasks |
| Ubuntu Cloudflare build | `pnpm build:cloudflare` completed every App target without provider credentials |
| Ubuntu cold start | A new x86_64 Ubuntu 24.04 checkout with no ignored env files, `node_modules`, browsers or fixtures completed `system.sh --prefetch` in 5m46s and cold `bootstrap.sh --cloud` in 54.7s |
| Cloud Smoke Test | `pnpm smoke:cloud` passed in 1m16s: Check IP Worker build plus all 22 Tavern transport cases in Chromium and WebKit |
| Auth and Workshop browser suites | Ubuntu completed Cookie 11 passed + 1 flaky (12 selected), DPoP 38/38 and Workshop runtime 44/44, including the WebKit projects |
| Cloudflare Preview acceptance | Host completed 27 passed, 25 conditionally skipped and no failures; the 4 GB Docker VM could not hold the Worker build plus Miniflare stage |
| Character Creator acceptance | Host completed 58 passed, 47 conditionally skipped and no failures with the same fixture commits used by Ubuntu |
| Cache invalidation | A lockfile content change reran the affected stages and completed cloud bootstrap in 18.0s; unchanged inputs reused the restored cache |
| Focused regression | The previously load-affected supervisor file passed alone: 22/22 tests |
| Complete pre-push gate | `pnpm verify:local` passed with the existing isolated Preview configuration, including five-zone browser acceptance, Worker builds and native-lint smoke coverage |

- Anthropic-hosted sessions run Ubuntu 24.04 x86_64 with approximately 4 vCPUs,
  16 GB RAM and 30 GB disk. Current Codex resources vary by plan. Do not raise
  existing test concurrency to compensate for slower shared VMs. The bare
  Ubuntu Docker validation used 4 vCPUs; its 16 GB container memory cap was
  limited by the Docker VM to about 4 GB, so full checks were rerun serially.
  The system phase took 5m46s with network-dependent apt downloads. Actual Claude
  snapshot eligibility therefore remains a platform check, not a local claim.
  On slower networks use a published Codex environment or an appropriately
  prebuilt/self-hosted image rather than skipping WebKit. On smaller VMs, set
  `DAOYUAN_CHECK_STATIC_CONCURRENCY`, `DAOYUAN_CHECK_TEST_CONCURRENCY` and
  `VITEST_MAX_WORKERS` to smaller positive integers. These change only process
  parallelism; every check and test still runs, and local defaults are unchanged.
- Claude snapshots and Codex published filesystems do not preserve running
  processes. Start services in each task and rerun bootstrap after repository
  refresh.
- Cloud browser tests install WebKit dependencies instead of skipping WebKit.
  Local non-root Linux users must install Playwright's OS dependencies through
  their normal system-administration path before running `pnpm bootstrap`;
  cloud scripts intentionally require root only for `system.sh`.
- Self-hosted GitHub Enterprise Server is unsupported by current Codex Cloud.
  Interactive SSO and personal machine configuration are not portable to either
  platform.
- Provider-hosted environment creation/publication, network-secret injection
  and deployed remote acceptance were not exercised. The complete `pnpm verify`
  gate passed during pre-push with the existing isolated Preview configuration;
  this is local and fixture evidence, not provider-publication evidence.
