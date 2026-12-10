# Agent instructions

Read and follow the [contribution guide](./CONTRIBUTING.md) for repository
guardrails, issue-linked commits and pull requests.

Use the [README](./README.md) for project structure, local development, required
verification and releases. Follow the [game version maintenance guide](./docs/operations/maintenance.md)
when adding or updating game versions.

The README's [checks by change](./README.md#checks-by-change) table says which checks a change needs.

Write and change tests by the [test-writing rules](./docs/development/writing-tests.md).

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
