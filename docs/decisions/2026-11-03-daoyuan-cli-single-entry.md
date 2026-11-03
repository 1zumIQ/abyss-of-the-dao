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
> decision 1 (scope), decision 2 (where operations live) and the rejected
> "All-in-one general CLI" alternative.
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

2. **One package owns the command surface.** `tooling/daoyuan-ops-cli` has
   two layers:
   - `src/kernel/`: registry, flag parsing, `--help` and `schema`, the
     supervisor and worker, the result envelope and the run directory. It
     knows no domain.
   - `src/domains/<domain>/`: `contract.ts` declares every operation of the
     domain (id, flags, summary, `mutating`, deadline and implementing module),
     and `commands.ts` binds command paths to contracts. Operations the CLI
     implements itself (`auth`, `verify local`, and repository-wide commands to
     come) live beside them. `domains/index.ts` is the registry, and
     `domains/owners.ts` names every workspace that implements operations and
     its ops root.

   Owners are Apps and packages. An owner holds only **operation adapters**:
   `<workspace>/<ops root>/<command path>.ts`, whose default export is
   `defineOperation(contract, run)` with the contract imported from
   `@daoyuan/ops-cli/contracts/<domain>`. The ops root is `tooling/ops` for
   Apps and `src/ops` for packages. So `daoyuan storage cors sync` is
   `apps/workshop/tooling/ops/storage/cors/sync.ts`. An adapter turns typed
   input into calls to the owner's own libraries. Nothing else in an owner
   refers to the CLI.

   Adapters stay with their owners only because they must compile and run
   under the owner's tsconfig paths and import conditions. For example,
   Workshop's administrator services use `@/` paths and `react-server`
   conditions, which no other tsconfig can resolve.

3. **Dependencies point one way.** Owners depend on `@daoyuan/ops-cli` for
   contracts, and the CLI depends on no owner. The worker loads an adapter by
   the file path its contract names, inside the owner's workspace. Owners no
   longer export `./ops/*`. `@daoyuan/cli` stays the shared SDK (operation
   contract, targets, credentials, failure codes) while owner libraries still
   import it. It folds into the CLI package once they stop.

4. **Layout is enforced.** The CLI's own test checks, for every registered
   operation, that:
   - its module mirrors its command path;
   - it loads under its declared runtime;
   - it matches its contract.

   The registry rejects two operations sharing a module. Knip treats every
   ops root as an entry.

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

- Everything `daoyuan` can do, with every flag, is readable in
  `tooling/daoyuan-ops-cli/src/domains`. Changing a contract re-typechecks
  every owner adapter that implements it.
- Agents learn one tool. Every run produces one envelope plus a run log, not
  pages of script output.
- `@daoyuan/ops-cli` unit tests probe adapters in other workspaces. Turbo
  includes those ops roots in the CLI's test inputs, since the package graph
  no longer links them.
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
