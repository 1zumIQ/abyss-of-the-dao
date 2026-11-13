# ADR: Every `daoyuan` command is one capability

> Status: Accepted.
>
> Date: 2026-11-03.
>
> Implementation: Implemented; the specification's section 7.2 records it.
>
> Specification: [Unified DaoYuan CLI](../compose/spec/workshop-cli-operator-authority.md), sections 2.2 and 7.2.
>
> Amends: [One `daoyuan` CLI for all development and agent operations](./2026-11-03-daoyuan-cli-single-entry.md),
> decisions 2 (owner adapters), 3 (dependency direction) and 4 (layout enforcement).
>
> Amendment (2026-11-13): The [measured boundaries decision](./2026-11-13-measured-change-surface-boundaries.md)
> moves the declaration contract of decisions 2 and 4 out of the CLI. `defineApp`,
> its schema and the provision interfaces are the App manifest,
> `@daoyuan/app-manifest` (`tooling/app-manifest`); Apps depend on it and not on
> `@daoyuan/ops-cli`, which has no public entry.

## Context

After the single-entry decision, the CLI had one tool and one kernel, but
each App still implemented its own slice of the commands. Where several Apps
did the same job, each wrote an adapter, and `--app` or `--scope` picked one:
four `deploy check` adapters, two WAF sync adapters, and `verify env` and
`waf emergency` selectors with a single value. The duplication showed up in
the interface. The owner model (`owners.ts`, `implementedBy`, `ops/` in every
owner) also gave App folders the shape of the command tree.

## Decision

1. **One implementation per command, owned by the CLI.** Each command's code
   is `tooling/daoyuan-ops-cli/src/domains/<command path>.ts`, and its id is
   the command path. No command selects its code by App, so `--app` and
   `--scope` are gone. A flag may name what a command acts on (`--worker`,
   `--ruleset`, `--bucket`), and a command that acts on several declared
   targets acts on all of them when the flag is absent.
2. **Apps contribute declarations and libraries.** Each App has one
   `daoyuan.config.ts` at its root, written with `defineApp` from
   `@daoyuan/ops-cli/app` and validated by its zod schema. It holds data
   (Worker names per target, WAF rulesets and their package filter, optional
   steps, import conditions) and lazy references to the App libraries that
   implement the CLI's provision interfaces. A real difference between Apps
   is an optional step declared in data or a separate command.
3. **Execution stays in the App's workspace.** A contract's `runsIn` says
   where it runs: the CLI workspace, the one App providing a provision, or
   each declared Worker or ruleset. The kernel loads the declarations, then
   forks the CLI's module with `cwd` set to that workspace and its conditions,
   so App libraries keep their tsconfig paths. A command over several targets
   runs one worker per target and reports one envelope.
4. **Dependencies point one way.** Apps import only `@daoyuan/ops-cli/app`.
   The CLI imports no App; it loads declarations by path. It may depend on
   packages.

## Consequences

- `owners.ts`, `implementedBy`, `selectorCommand`, the owner prefix in ids,
  the per-domain contract exports and every `tooling/ops` and `src/ops`
  directory are deleted.
- Tests fail when an adapter directory returns, when a contract declares an
  `app` or `scope` input, when a declaration is missing or invalid, or when a
  capability has a second implementation.
- `@daoyuan/data` also declares an `images` provision, because its image
  tooling needs `react-server` conditions and is not a registered public
  entry of the package.

## Alternatives considered

- **Keep owner adapters and remove only the selectors.** Each App would still
  write its own `deploy check` and WAF sync, and the duplication would remain.
- **A registry of Apps inside the CLI.** It would make the CLI know every App
  and bring back the owner list. A declaration file per App keeps the data
  next to what it describes and type-checks its library references.
