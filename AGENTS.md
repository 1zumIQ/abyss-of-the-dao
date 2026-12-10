# Agent instructions

Hooks and tests enforce the mechanical rules: pnpm only, the commit subject format, import boundaries, catalog dependency versions, merged migration bytes and documentation links. Fix what they report; never bypass them.

## Always

- For a question, review, diagnosis or plan, inspect and report without editing. For a change, edit locally and run the checks without asking; ask before a push, release, deploy, `--apply`, remote write, destructive or paid operation.
- Run the narrowest matching row of the README's [checks by change](./README.md#checks-by-change) before committing.
- Write comments, logs, errors and documentation in English. Interface copy goes through the typed `en`/`zh` message catalogs.
- A commit driven by an issue carries `Fixes #N` or `Refs #N` in its body. Pull requests target `dev-cf`.

## Read first, only when the change touches it

| Change | Read |
| --- | --- |
| Anything stored, or sent between separately deployed parts: database rows, Redis and R2 values, browser or Tavern storage, `.dymod` and other artifacts, HTTP and message contracts | [Data and production compatibility](./CONTRIBUTING.md#data-and-production-compatibility), then [schema evolution](./docs/architecture/schema-evolution.md). Shipped bytes keep arriving: a changed shape gets a new version, the old reader stays until its bytes can no longer arrive, a shipped version or migration is never edited, and the lineage row in the owning workspace's README records the change |
| Workspace, package, route or deployment boundaries | [Architecture](./CONTRIBUTING.md#architecture) and [project structure](./docs/architecture/project-structure.md) |
| Tests | [Writing tests](./docs/development/writing-tests.md) |
| Time, retries, cancellation or failure handling | [Writing code with Effect](./docs/development/effect.md) |
| Game versions | [Maintenance guide](./docs/operations/maintenance.md) |
| Operator commands (`pnpm -s daoyuan …`) | The [`daoyuan-cli` skill](./.agents/skills/daoyuan-cli/SKILL.md) |
| Releases and deploys | [Contributions and releases](./README.md#contributions-and-releases) |

## Start and synchronize the environment

Run commands from the repository root. At every task start, after changing
branches, and after dependency or toolchain inputs change, synchronize the
checkout before other work:

```bash
pnpm bootstrap        # Local development
pnpm bootstrap:cloud  # Claude Code Cloud or Codex Cloud
```

Bootstrap is non-interactive and idempotent. It installs the locked pnpm
dependencies, verifies the pinned Node.js runtime, prepares Rust and both
Playwright browsers, and clones the public Tavern test fixtures. Cloud mode
also installs Linux browser dependencies. It never pulls provider environments,
uses production credentials, or starts services. CI uses the same script's
`--ci` mode through `.github/actions/check-setup`; do not replace that mode with
a full browser install on every shard.

The full `third-party/` reference inventory is optional. Run
`bash tooling/agent-environment/third-party.sh --all` only when a task needs it;
private SDKs remain optional and require existing GitHub access.

## Run, debug and accept changes

- `pnpm start` starts all zones in the background and waits for their configured
  ports. Use `pnpm start -- --zone=wiki` for one zone. `pnpm dev` remains the
  foreground equivalent.
- `pnpm services status`, `pnpm services logs` and `pnpm services stop` inspect
  or stop the managed launcher. Its log is `.daoyuan/agent-environment/development.log`.
- Full five-zone development uses isolated Preview configuration, never
  Production. See [cloud and remote development](./docs/operations/cloud-development.md)
  for required variables, cloud setup fields, network domains and platform limits.
- `pnpm test` runs unit and integration suites; `pnpm test:e2e` runs the root
  browser suites. Select narrower checks with the README table.
- `pnpm verify` is the complete local acceptance gate, identical to
  `pnpm verify:local`. `pnpm smoke:cloud` is the minimal cloud smoke test:
  bootstrap, runtime validation, a Worker build, and real Chromium/WebKit tests.
  It does not replace the checks required for a code change.
- Provider acceptance, remote writes, pushes, deployments and paid operations
  require explicit authorization. Local fixtures and PGlite are the default;
  do not use Production data for routine development or tests.

Shared Skills live in `.agents/skills/`; `.claude/skills/` contains relative
links to those same directories, not copies. Use the `daoyuan-cli` Skill for CLI
selection and recovery, and `daoyuan-start` to start services and inspect
readiness. Keep general instructions in this file; `CLAUDE.md` only imports it
and records Claude-specific behavior.
