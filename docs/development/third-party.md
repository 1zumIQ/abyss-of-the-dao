# Third-party repositories

`third-party/` holds independent Git checkouts for source inspection, upstream
data maintenance and local Tavern integration testing. The entire directory is
gitignored. These repositories are not pnpm workspaces, Git submodules or
vendored application dependencies; their contents and local changes are not
committed with this monorepo.

## Repository inventory

The `daoyuan_third_party` array in
[`setup-worktree.sh`](../../tooling/codex/setup-worktree.sh) owns the directory,
clone URL and initial branch for each checkout below;
[Script Review's SDK](#script-reviews-sdk) has its own entry there.

| Directory under `third-party/` | Upstream | Initial branch | Purpose |
| --- | --- | --- | --- |
| `Daoyuan` | [YttriumCarbide/Daoyuan](https://github.com/YttriumCarbide/Daoyuan) | `v2` | DaoYuan image data, source TOML and generated image indexes used during catalog maintenance. |
| `JS-Slash-Runner` | [N0VI028/JS-Slash-Runner](https://github.com/N0VI028/JS-Slash-Runner) | `main` | Tavern Helper extension: script execution, iframe runtime and host API behavior used by DaoYuan's Tavern integrations. |
| `SillyTavern` | [SillyTavern/SillyTavern](https://github.com/SillyTavern/SillyTavern) | `release` | Browser/server Tavern host for inspecting host behavior and reproducing integrations locally. |
| `ST-Prompt-Template` | [zonde306/ST-Prompt-Template](https://github.com/zonde306/ST-Prompt-Template) | `main` | SillyTavern EJS template extension for dynamic prompts, character cards and World Info; reference for template processing and extension interactions. |
| `TauriTavern` | [Darkatse/TauriTavern](https://github.com/Darkatse/TauriTavern) | `main` | Native desktop/mobile Tavern host for inspecting platform behavior and reproducing integrations locally. |

The Daoyuan clone uses `git@github-new:YttriumCarbide/Daoyuan.git`; the local
`github-new` SSH host alias must provide GitHub access. The other entries use
HTTPS. Initial branches must exist upstream: local branches in another checkout
are not copied into a new worktree.

These are moving upstream branches, not pinned commits. Existing checkouts may
use a different branch or contain local changes. Record the actual commit and
host/extension versions when reporting a reproduction.

## Worktree initialization

Run the shared setup from the monorepo root:

```bash
bash tooling/codex/setup-worktree.sh
```

The [Codex environment](../../.codex/environments/daoyuan.toml) runs this script
for new worktrees. Claude's
[`SessionStart` hook](../../tooling/codex/claude-session-start.sh), configured in
[`.claude/settings.json`](../../.claude/settings.json), runs the same script once
per fresh linked worktree. It skips the primary checkout and records successful
initialization in the worktree's Git directory. Existing initialized worktrees
need a manual rerun when the repository inventory changes.

Setup clones missing entries with `git clone --single-branch --branch <branch>`.
It reuses existing checkouts without fetching, switching branches, resetting or
overwriting local changes. A directory that exists without the expected `.git`
directory causes setup to fail; inspect or move that directory before retrying.
The [`.worktreeinclude`](../../.worktreeinclude) file copies local configuration,
while setup creates the third-party checkouts independently in each worktree.

The command also installs the locked monorepo dependencies, initializes Husky,
restores missing local runtime files from the primary checkout, uses Vercel
link/environment-pull fallbacks when required local files are absent, ensures
the configured Rust/WASM toolchain, and installs Playwright Chromium. It does
not install dependencies inside these third-party repositories or start hosts.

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

When adding another repository, update the setup array and this inventory
together. Keep the documentation outside `third-party/` so the monorepo tracks
it, and keep generated DaoYuan data in its existing owning packages; see the
[maintenance guide](../operations/maintenance.md).

### Script Review's SDK

The Script Review Agent's instructions, project documents, runtime references and
tools live in the private
[`kyriwebblight/daoyuan-review-sdk`](https://github.com/kyriwebblight/daoyuan-review-sdk)
repository, so changing them needs no Workshop deployment. Its
[README](https://github.com/kyriwebblight/daoyuan-review-sdk#readme) covers its
layout, its contract with Workshop and how to refresh its copies of these
checkouts. Setup clones it to `third-party/daoyuan-review-sdk` with the GitHub
CLI's credentials and logs a skip on a machine without access, because only
publishing needs it. The copies stay private: JS-Slash-Runner is PolyForm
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
`main`; the [maintenance guide](../operations/maintenance.md#wiki-dataset-publication)
has the full sequence, which ends with setting `sdk_revision` in the `agent`
row of `WorkshopWikiAgentSettings`.
