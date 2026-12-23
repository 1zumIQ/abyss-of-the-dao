# Agent instructions

Hooks and tests enforce the mechanical rules: pnpm only, the commit subject format, import boundaries, catalog dependency versions, merged migration bytes and documentation links. Fix what they report; never bypass them.

## Always

Read and enforce the applicable repository standards before designing, implementing or reviewing changes. Actively prevent type and rule duplication, over-defensiveness, over-engineering, redundancy and duplicated workflow ownership.

- For a question, review, diagnosis or plan, inspect and report without editing. For a change, edit locally and run the checks without asking; ask before a push, release, deploy, `--apply`, remote write, destructive or paid operation.
- Before reviewing any pull request, read and execute the review procedure in [`docs/automation/pr-review.md`](./docs/automation/pr-review.md) before fetching the candidate or submitting a review.
- Follow [data modeling](./docs/architecture/data-modeling.md). Compose or derive TypeScript variants from the owning definition. Reuse validated data within each trust boundary.
- Before adding fields or state, trace the data from its producer to each [production consumer](./docs/automation/pr-review.md#review-the-code).
- Run the narrowest matching row of the README's [checks by change](./README.md#checks-by-change) before committing.
- Write comments, logs, errors and documentation in English. Interface copy goes through the typed `en`/`zh` message catalogs.
- A commit driven by an issue carries `Fixes #N` or `Refs #N` in its body. Pull requests target `dev-cf`.

## Read first, only when the change touches it

| Change | Read |
| --- | --- |
| Anything stored, or sent between separately deployed parts: database rows, Redis and R2 values, browser or Tavern storage, `.dymod` and other artifacts, HTTP and message contracts | [Data and production compatibility](./CONTRIBUTING.md#data-and-production-compatibility), then [schema evolution](./docs/architecture/schema-evolution.md). Shipped bytes keep arriving: a changed shape gets a new version, the old reader stays until its bytes can no longer arrive, a shipped version or migration is never edited, and the lineage row in the owning workspace's README records the change |
| Workspace, package, route or deployment boundaries | [Architecture](./CONTRIBUTING.md#architecture) and [project structure](./docs/architecture/project-structure.md) |
| Workshop execution, queues, retries or SQL state | [Execution ownership](./docs/architecture/schema-evolution.md#workshop-execution-ownership-cutover) and [Workshop runtime](./docs/architecture/workshop-cloudflare-runtime.md#durable-execution-and-database) |
| CI | [Continuous integration](./docs/operations/ci.md) |
| Tests | [Writing tests](./docs/development/writing-tests.md) |
| Time, retries, cancellation or failure handling | [Writing code with Effect](./docs/development/effect.md) |
| Game versions | [Maintenance guide](./docs/operations/maintenance.md) |
| Operator commands (`pnpm -s daoyuan …`) | The [`daoyuan-cli` skill](./.agents/skills/daoyuan-cli/SKILL.md) |
| Sentry issues and events | [Sentry issue lookup](./.agents/skills/daoyuan-start/SKILL.md#sentry-issue-lookup) with the workspace CLI |
| Development setup, running or debugging services | [Local development](./README.md#local-development); also [cloud development](./docs/operations/cloud-development.md) for Claude Code Cloud, Codex Cloud or CI |
| Releases and deploys | [Contributions and releases](./README.md#contributions-and-releases) |

Run commands from the repository root.
