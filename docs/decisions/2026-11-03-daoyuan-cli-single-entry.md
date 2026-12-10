# ADR: One `daoyuan` CLI for all development and agent operations

> Status: Accepted.
>
> Date: 2026-11-03.
>
> Implementation: In progress; the specification's section 7 tracks each phase.
>
> Specification: [Unified DaoYuan CLI](../compose/spec/workshop-cli-operator-authority.md).
>
> Amends: [Unify deployment, acceptance and release in one CLI](./2026-11-02-workshop-cli-operator-authority.md),
> its scope and where operations live (now in [the specification](../compose/spec/workshop-cli-operator-authority.md) §2)
> and its rejected "All-in-one general CLI" alternative.
>
> Amended by: [Every `daoyuan` command is one capability](./2026-11-03-daoyuan-cli-capabilities.md),
> which replaces decisions 2–4: owner adapters, `owners.ts` and the
> per-domain contract exports are gone.

## Context

The 2026-11-02 decision put deployment and operations behind `daoyuan` and
explicitly left development work as package scripts. Two tracks resulted:

- Root `package.json` still carries about 80 scripts. Agents also reach
  `pnpm --filter … <script>`, `tsx apps/<app>/tooling/<file>.ts` and app
  package scripts directly. Each has its own flags, env loading and text
  output, so agents spend time and tokens finding the right entrypoint and
  reading its logs.
- The CLI itself had no single home. Command modules lived in
  `tooling/daoyuan-ops-cli`, but every command's contract (flags, summary,
  mutability) lived next to its implementation in `apps/*/tooling/ops`,
  `packages/data/src/ops` or `tooling/response-store/src/ops`. Owners exposed
  them through `./ops/*` package exports, and the CLI depended on every App to
  reach them. Reading what the CLI can do meant reading six workspaces.
- `apps/*/tooling` mixes CLI adapters, legacy `main()` entrypoints, build
  hooks, test fixtures and libraries. The same concerns (env files,
  Cloudflare credentials, argv parsing, failure codes) are implemented several
  times.

## Decision

1. **One entry point.** `daoyuan` is the only entry point for development and
   agent work in this repository: running and building Apps, checks and tests,
   data generation, validation and audits, deployment, operations and
   acceptance. Agents and runbooks never call `pnpm <script>`, `pnpm --filter`
   or `tsx <file>` for work a command covers. The `daoyuan-cli` skill is the
   agent interface.

   Package scripts remain only where something other than a person or agent
   calls them:
   - Per-package `build`, `typecheck`, `lint` and `test:*` tasks that Turbo runs.
   - Root `dev`, `build`, `test`, `check` and `verify:local`, which CI and the
     Git hooks call. They run the same Turbo tasks the CLI runs.
   - Workers Builds entrypoints (`cloudflare-builds:*`), which Cloudflare calls.
   - Build-time plugins, Vitest and Playwright fixtures, and the worktree
     bootstrap that runs before `pnpm install`.

Decisions 2–4 (owner-held operation adapters, contracts exported by
`@daoyuan/ops-cli`, and the ops-root layout test) are replaced by
[Every `daoyuan` command is one capability](./2026-11-03-daoyuan-cli-capabilities.md).
Adapters had stayed with their owners only because they must compile and run
under the owner's tsconfig paths and import conditions.

5. **New domains for development work.** `dev`, `build`, `check`, `test`,
   `data`, `validate` and `audit` join the 2026-11-02 domains. Finite commands
   such as `check`, `test`, `data`, `validate` and `audit` are ordinary
   operations: their tool output goes to the run log, and the envelope reports
   the outcome, the failing task and a `debugCommand`. Long-running commands
   such as `dev` need a streaming execution mode with inherited stdio and no
   envelope. The kernel gains that mode before the `dev` domain lands.

6. **Migration retires the old track in the same change.** When a command
   lands, the same change deletes the package script it replaces, its root
   alias and the legacy entrypoint. That is the file's `main()`, argv parsing
   and direct-invocation guard; the file stays as a library.
   `tooling/verification/tests/package-scripts.test.ts` keeps retired scripts
   from coming back.

7. **One implementation per concern.** Env files, Cloudflare account
   credentials, zone resolution and failure codes resolve through the SDK
   (`@daoyuan/cli/target`, `/failure`). Adapters receive typed input, so owner
   libraries lose their own argv parsers as their entrypoints retire.

## Consequences

- Agents learn one tool. Every run produces one envelope plus a run log, not
  pages of script output.
- Owner `tooling/` directories shrink to libraries, build hooks and fixtures
  as entrypoints retire.

## Alternatives considered

- **Move every operation into the CLI package.** This would put all CLI code
  in one tree. But adapters import owner code that uses owner-only tsconfig
  paths and import conditions, which the CLI's typecheck cannot resolve.
  Matching them would mean project references or rewriting those imports.
  Central contracts with owner-held adapters keep the command surface in one
  place without that coupling.
- **Keep contracts with owners (the 2026-11-02 layout).** This scatters the
  command surface across six workspaces. It also makes the CLI depend on
  every App, which reverses the natural direction.
- **Wrap package scripts as subprocess commands.** This keeps each script's
  own flags, env handling and text output, and only renames the entry point.
