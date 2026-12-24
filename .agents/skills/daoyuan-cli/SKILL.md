---
name: daoyuan-cli
description: DaoYuan's repository CLI for development verification and operations. Use for local checks and tests, environment validation, cache smoke tests, deployment checks/status/rollback, database maintenance, Workshop authoring/review/publication, Creator and Scripts releases, Tavern fixtures and acceptance, game version and data maintenance, authentication, R2 storage and image assets, WAF/CDN rules, Sentry release tracking, and CLI command changes.
---

# DaoYuan CLI (`daoyuan`)

`daoyuan` (`tooling/daoyuan-ops-cli`) is the repository's single entry point for operations and, as commands land, development work.

**Discover before running.** List registered commands, inspect the selected command's schema or help, and review its plan before applying a change.

Before writing a temporary script or custom check, inspect registered CLI
commands and existing repository verification/test entrypoints for equivalent
coverage. Reuse an existing entrypoint when it covers the task.

## Documentation

| Topic | Document |
| --- | --- |
| Command behavior, fallbacks and CLI architecture | [CLI specification](../../../docs/compose/spec/workshop-cli-operator-authority.md) |
| Development, verification, shared slot and releases | [Development and operations](../../../docs/README.md) |
| Workshop package authoring, review and publication | [Workshop CLI guide](../../../docs/operations/workshop-cli-authoring.md) |
| Game version maintenance | [Maintenance guide](../../../docs/operations/maintenance.md) |
| Character Creator publication | [Creator release runbook](../../../docs/operations/character-creator-release.md) |
| Preview acceptance when explicitly invoked | [Preview acceptance skill](../daoyuan-preview-acceptance/SKILL.md) |

## Find commands

```sh
pnpm -s daoyuan                                  # List registered commands
pnpm -s daoyuan schema verify smoke-revalidation  # Discover deployed cache smoke flags
pnpm -s daoyuan schema db migrate                 # Flags as JSON Schema
pnpm -s daoyuan db migrate --help                 # Usage in the JSON envelope
```

Use `-s`: without it, pnpm appends a lifecycle line to stdout on a non-zero
exit, so output is no longer one JSON document. Inspect the schema before first
using a command; select the intended target and scope from its actual flags.
Planned commands are not registered.

## Read output

Commands print one JSON envelope to stdout. Logs and artifacts are available
through the paths in the envelope; read them when needed.

| Exit | Status | Meaning |
| --- | --- | --- |
| 0 | `passed` | The requested scope passed; a plan may pass without applying changes. |
| 1 | `failed` | The operation, verification or argument parsing failed. |
| 2 | `blocked` | A prerequisite such as a credential or environment is missing. |
| 3 | `manual_required` | A review or other continuation is required. |

Read `data`, including `applied`, readiness and blockers where present, before
claiming an outcome. For fan-out commands acting on multiple targets, inspect
`data.targets` and each step's target; writes stop at the first target that does
not pass. `outcomePath` records progress while a command runs and the final
envelope afterwards; a `running` record whose process is gone was interrupted.

## Plan and apply changes

Mutating commands normally plan without `--apply` and report `data.applied`.
Review the plan, then apply the same command when the action is authorized.
`--apply` does not grant authorization; follow the [repository rules](../../../docs/operations/releases.md)
and the authorization already given for the task.

Exceptions include `auth login|logout`, which write the local credential file,
and `verify smoke-revalidation`, which publishes an idempotent Registry Queue
refresh trigger as part of its check.

## Recover from failures

1. Inspect `failedStep`, `reason` and `missing`; read the relevant `logPath` tail
   only when needed. Use `diffPath` or `artifactPath` for details when present.
2. Inspect `debugCommand` before running it: it can repeat the failed command,
   including `--apply`. For `parse-arguments`, it points to the command's schema.
   Fix the cause and resume the operation.
3. After a partial apply, re-plan against current state and use the owning runbook
   to decide whether the remaining action is safe to repeat.

For `manual_required`, inspect the command's continuation and owning guide;
continue when the facts and existing authorization allow it, and ask the user
when their decision is needed. If escalation is necessary, report `runId`,
`failedStep` and `reason` without exposing credentials.
