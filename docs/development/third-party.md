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

Every entry uses HTTPS; no machine-specific SSH alias is required. Initial
branches must exist upstream: local branches in another checkout are not copied
into a new worktree.

These are moving upstream branches, not pinned commits. Existing checkouts may
use a different branch or contain local changes. Record the actual commit and
host/extension versions when reporting a reproduction.

## Worktree initialization

Run the shared bootstrap from the monorepo root:

```bash
pnpm bootstrap
```

The [Codex local environment](../../.codex/environments/daoyuan.toml) uses the
same script for new worktrees. Claude's
[`SessionStart` hook](../../tooling/agent-environment/claude-session-start.sh),
configured in [`.claude/settings.json`](../../.claude/settings.json), runs it in
linked local worktrees and skips the primary checkout. Cloud sessions use
`pnpm bootstrap:cloud` as described in the
[remote development runbook](../operations/cloud-development.md).

Bootstrap clones only the public SillyTavern and JS-Slash-Runner test fixtures.
To prepare every source-inspection checkout and attempt the optional private
SDKs, run:

```bash
bash tooling/agent-environment/third-party.sh --all
```

Cloning uses `git clone --single-branch --branch <branch>`. Setup reuses existing
clones and linked Git worktrees without fetching, switching branches, resetting
or overwriting local changes. It stops when an existing checkout path has
missing or invalid Git metadata. Inspect or move that directory before retrying.

The command also installs the locked monorepo dependencies, initializes Husky
locally, ensures the configured Rust/WASM toolchain, and installs Playwright
Chromium and WebKit. It does not install dependencies inside third-party
repositories, start hosts, copy local environment files, link Vercel projects or
pull provider environments. Platform worktree support may copy the explicit
[`.worktreeinclude`](../../.worktreeinclude) entries; otherwise configure each
checkout from the owning app's examples.

To add only the new extension checkout to an otherwise prepared worktree, run
this while `third-party/ST-Prompt-Template` is absent:

```bash
mkdir -p third-party
git clone --single-branch --branch main \
  https://github.com/zonde306/ST-Prompt-Template.git \
  third-party/ST-Prompt-Template
```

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
layout and its contract with Workshop. Setup clones it to
`third-party/daoyuan-wiki-sdk` under the same access rule. It stays private
because `references/builtin/` carries the game's own content.

`daoyuan wiki export-references` regenerates the reference tree in that
checkout, and `daoyuan storage wiki-sdk publish` publishes a commit of its
`main`; the [Wiki Dataset runbook](../operations/wiki-datasets.md#workshop-content)
has the full sequence, which ends with setting `sdk_revision` in the `agent`
row of `WorkshopWikiAgentSettings`.
