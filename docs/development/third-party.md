# Third-party repositories

`third-party/` holds independent Git checkouts for source inspection, upstream
data maintenance and local Tavern integration testing. The entire directory is
gitignored. These repositories are not pnpm workspaces, Git submodules or
vendored application dependencies; their contents and local changes are not
committed with this monorepo.

## Repository inventory

The repository arrays in
[`third-party.sh`](../../tooling/agent-environment/third-party.sh) own the
clone URL and initial branch for each checkout below. Public Tavern fixtures,
source-inspection references and private SDKs are separate groups.

| Directory under `third-party/` | Upstream | Initial branch | Purpose |
| --- | --- | --- | --- |
| `Daoyuan` | [YttriumCarbide/Daoyuan](https://github.com/YttriumCarbide/Daoyuan) | `v2` | DaoYuan image data, source TOML and generated image indexes used during catalog maintenance. |
| `JS-Slash-Runner` | [N0VI028/JS-Slash-Runner](https://github.com/N0VI028/JS-Slash-Runner) | `main` | Tavern Helper extension: script execution, iframe runtime and host API behavior used by DaoYuan's Tavern integrations. |
| `SillyTavern` | [SillyTavern/SillyTavern](https://github.com/SillyTavern/SillyTavern) | `release` | Browser/server Tavern host for inspecting host behavior and reproducing integrations locally. |
| `ST-Prompt-Template` | [zonde306/ST-Prompt-Template](https://github.com/zonde306/ST-Prompt-Template) | `main` | SillyTavern EJS template extension for dynamic prompts, character cards and World Info; reference for template processing and extension interactions. |
| `TauriTavern` | [Darkatse/TauriTavern](https://github.com/Darkatse/TauriTavern) | `main` | Native desktop/mobile Tavern host for inspecting platform behavior and reproducing integrations locally. |

New checkouts use the configured HTTPS URL as `origin`, including local clones.

These are moving upstream branches, not pinned commits. Existing checkouts may
use a different branch or contain local changes. Record the actual commit and
host/extension versions when reporting a reproduction.

## Worktree initialization

The [standard bootstrap](./local-development.md) clones the public
SillyTavern and JS-Slash-Runner test fixtures. In a cloud session, run
`pnpm bootstrap:cloud --with-fixtures` when you need them. To prepare every source-inspection
checkout and attempt the optional private SDKs, run:

```bash
bash tooling/agent-environment/third-party.sh --all
```

The command reuses existing checkouts without fetching, switching branches,
resetting or overwriting local changes. Fix an existing checkout's missing or
invalid Git metadata before retrying.

Missing entries normally come from GitHub. A linked worktree first checks
the primary checkout's `third-party/` directory for each configured branch.
If present, it clones the branch locally at its current commit, with an
independent working tree and index. Uncommitted changes stay in the primary
checkout. Setup does not install dependencies inside these repositories or
start their hosts.

Claude Code runs the bootstrap in a new linked worktree from its
`SessionStart` hook and, for Agent-tool subagents started with
`isolation: "worktree"`, from its `SubagentStart` hook, whose `cwd` names the
subagent's own worktree. Both go through
`tooling/agent-environment/claude-session-start.sh`, which skips the primary
checkout and shares one lock and success marker per worktree under
`<git-dir>/daoyuan-agent-environment/`. A subagent start returns at once when
that local worktree already has `session-start.success`. A remote subagent also
checks the [cloud install marker](../operations/cloud-development.md#core-and-optional-toolchains).
If setup is pending it waits for bootstrap before running. Other tools that create worktrees run
`pnpm bootstrap` themselves.

Platform worktree support may copy the explicit
[`.worktreeinclude`](../../.worktreeinclude) entries; bootstrap never copies
local environment files or pulls provider environments.

Cloning ST-Prompt-Template does not install or enable it in a Tavern host. Follow
its [upstream installation instructions](https://github.com/zonde306/ST-Prompt-Template#installation)
when a reproduction requires the extension. Its
[feature guide](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/features.md)
and [API reference](https://github.com/zonde306/ST-Prompt-Template/blob/main/docs/reference.md)
describe template processing and available functions.

## Inspection and updates

Inspect a checkout before changing its version:

```bash
git -C third-party/ST-Prompt-Template status --short --branch
git -C third-party/ST-Prompt-Template remote -v
git -C third-party/ST-Prompt-Template rev-parse HEAD
```

Update deliberately inside the owning checkout. For a clean checkout already
on its configured upstream branch, `git -C third-party/ST-Prompt-Template pull
--ff-only` advances it without creating a merge commit. Preserve local work and
follow the upstream repository's own setup/build instructions when running it.

When adding another repository, update the appropriate setup array and this
inventory together. Keep the documentation outside `third-party/` so the monorepo tracks
it, and keep generated DaoYuan data in its existing owning packages; see the
[maintenance guide](../operations/maintenance.md).

### Script Review's SDK

The Script Review Agent's instructions, project documents, runtime references and
tools live in the private
[`kyriwebblight/daoyuan-review-sdk`](https://github.com/kyriwebblight/daoyuan-review-sdk)
repository, so changing them needs no Workshop deployment. Its
[README](https://github.com/kyriwebblight/daoyuan-review-sdk#readme) covers its
layout, its contract with Workshop and how to refresh its copies of these
checkouts. `third-party.sh --all` attempts to clone it with the GitHub CLI's
credentials and logs a skip on a machine without access, because only publishing
needs it. The copies stay private: JS-Slash-Runner is PolyForm
Noncommercial 1.0.0, and the other three runtimes are AGPL-3.0.

To release a change, publish its commit, which must be on the repository's `main`,
then point the environment at it:

```bash
pnpm -s daoyuan storage review-sdk publish --target preview --commit <commit>
```

That reviews the plan; add `--apply` once remote writes are authorized. Then set
`sdk_revision` in the `agent` row of `WorkshopScriptReviewSettings`. New attempts
use that commit, and attempts already running keep theirs. Publications are never
replaced or expired, so moving back means naming the earlier commit.

### The Wiki SDK

The WikiSummaryAgent's instructions, writing guides, templates, examples,
evaluation bar and builtin reference files live in the private
[`kyriwebblight/daoyuan-wiki-sdk`](https://github.com/kyriwebblight/daoyuan-wiki-sdk)
repository, released by commit like the review SDK. Its
[README](https://github.com/kyriwebblight/daoyuan-wiki-sdk#readme) covers its
layout and its contract with Workshop. The optional command attempts to clone
it to `third-party/daoyuan-wiki-sdk` under the same access rule. It stays private
because `references/builtin/` carries the game's own content.

`daoyuan wiki export-references` regenerates the reference tree in that
checkout, and `daoyuan storage wiki-sdk publish` publishes a commit of its
`main`; the [Wiki Dataset runbook](../operations/wiki-datasets.md#workshop-content)
has the full sequence, which ends with setting `sdk_revision` in the `agent`
row of `WorkshopWikiAgentSettings`.
