# ADR: Keep presentation and operator tooling out of model and server closures

> Status: Accepted and implemented.
>
> Date: 2026-11-24
>
> Amends: [capability package boundaries](../architecture/capability-package-boundaries.md#change-surface)
> and the [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md),
> which assigned the iframe protocol to Modal and host-embedding mechanisms to UI.
> Applies the evidence rule of the [measured boundaries ADR](./2026-11-13-measured-change-surface-boundaries.md).

## Context

The measured boundaries ADR cut the widest edges of the 2026-10-26 to 2026-11-13
window. Replaying the 71 pull requests merged from 2026-11-14 to 2026-11-24
against the graph at `61a714843` (58 workspaces) shows where the change surface
is widest now:

```sh
pnpm report:change-surface --replay 2026-11-14 --until 2026-11-24 --ref 61a714843
```

| Workspace | Transit edits in PRs | Transitive dependents | Product |
| --- | ---: | ---: | ---: |
| `packages/ui` | 8 | 35 | 280 |
| `packages/config` | 3 | 57 | 171 |
| `packages/domain` | 8 | 20 | 160 |
| `packages/workshop-governance` | 16 | 10 | 160 |
| `tooling/app-manifest` | 6 | 24 | 144 |
| `packages/modal` | 5 | 27 | 135 |
| `packages/workshop-client` | 9 | 12 | 108 |

The median pull request invalidated 11 workspaces, 14 of 71 invalidated at
least half of them, and the total was 1,119 workspaces (51,456 weighted by test
files). The work in the window was design work: the frequently edited producers
are presentation workspaces (UI, Modal, Workshop Client's shell and the
administration console inside Workshop Governance) and the App manifest's
provision contracts. Their dependents included workspaces that render nothing
and run no operator command, each through one or two imports:

- Domain imported the two-value embed theme list from Modal, and Content held
  the term popover, which imports UI and Modal. Domain, Rules, Data, Card Data
  and everything behind them therefore reran on each UI or Modal edit.
- Auth imported one parent-window helper from UI and held the Wiki's sign-in
  dialog; Workshop Observability held the route error screen's reporting hook,
  typed by UI; Database imported Auth in one agreement test. Governance's
  identity policy, Assets, Validation and Publication reached UI through them.
- Governance's own administration console (89 view files, edited in 16 pull
  requests) shared a workspace with the identity policy its seven dependents
  import.
- Data and Card Data declared three CLI provisions, so they depended on the App
  manifest and the CLI SDK, and each manifest edit reran the data closure.

The specification already says that separate runtime entries cannot repair an
unwanted workspace dependency. Nothing checked it for presentation or operator
tooling.

## Decision

1. **Presentation workspaces stay out of model and server closures.** UI,
   Modal, Term Popover, Workshop Client and Workshop Administration are
   presentation workspaces. Content, Data, Search, Domain, Rules, Card Data,
   Embed, Auth, Database, Blob, Workshop Observability, Workshop Governance,
   Assets, Validation, Publication, Publishing and Wiki Authoring reach none of
   them over any package.json dependency kind, and neither does Tavern Runtime,
   which draws its own host dialog. The workspace boundary test
   fails with the dependency path that breaks it.
2. **`@daoyuan/embed` owns React-free embedding primitives**: the iframe
   message and theme protocol (from Modal) and the business-free host
   mechanisms (from UI). It depends on Schema alone. Domain takes the theme
   list from it and no longer depends on Modal; Auth takes the parent-window
   lookup from it. One leaf rather than two: a replay of a separate protocol
   and host leaf differed by 0.4% of the weighted total.
3. **`@daoyuan/term-popover` owns the term popover's presentation.** Content
   keeps the term models, index, matching sources and Markdown text extraction
   and depends on no presentation workspace.
4. **`@daoyuan/workshop-administration` owns the administration console**, and
   Workshop Governance keeps the policy other capabilities authorize against
   (identity, access policy, moderation). The access gate's state views, which
   import nothing from Governance, belong to Workshop Client.
5. **A view that a package would hold for one App belongs to that App.** The
   Wiki owns its sign-in dialog. Workshop's route error reporting hook belongs
   to Workshop Client, which already depends on Workshop Observability and UI.
6. **An agreement test lives where both owners are already dependencies.**
   Governance, not Database, compares the database's publisher display-name
   projection with Auth's derivation.
7. **Packages never depend on operator tooling.** The CLI provisions over Data
   and Card Data are `tooling/data-operations`, which declares them as an App
   does; the CLI discovers declarations under `tooling/*` too. No workspace
   under `packages/` reaches the App manifest, the CLI SDK or the CLI; the
   workspace boundary test checks it.
8. **The boundary validator derives its source roots.** It walks every
   workspace's `src`, the top-level roots its registry names and its
   `additionalSourceRoots`, instead of a list in Verification that 12 commits
   edited between 2026-10-26 and 2026-11-24.

## Evidence

Measured before the change against the same history, relocating the moved
paths (`--edits` file with one `relocate` entry per move):

```sh
pnpm report:change-surface --replay 2026-11-14 --until 2026-11-24 --ref 61a714843 \
  --graph-rev 61a714843 --edits <relocations>
```

| Per pull request | Before | After |
| --- | ---: | ---: |
| Workspaces invalidated, median / p75 / p90 | 11 / 26 / 36 | 6 / 23 / 35 |
| Test-weighted invalidation, median / p75 / p90 | 684 / 1,255 / 1,486 | 526 / 1,048 / 1,405 |
| Pull requests invalidating at least half (29) | 14 | 10 |
| Invalidations in total | 1,119 | 995 (−11.1%) |
| Test-weighted total | 51,456 | 45,878 (−10.8%) |

| Workspace | Transitive dependents before → after | Product before → after |
| --- | ---: | ---: |
| `packages/ui` | 35 → 19 | 280 → 152 |
| `packages/workshop-governance` | 10 → 11 | 160 → 33 |
| `tooling/app-manifest` | 24 → 7 | 144 → 42 |
| `packages/modal` | 27 → 11 | 135 → 44 |
| `packages/workshop-client` | 12 → 8 | 108 → 72 |
| `packages/embed` (new) | 32 | 96 |
| `packages/workshop-administration` (new) | 3 | 48 |

Embed sits below Domain, Content and Auth, so its own edits reach their
dependents; it changed in 3 of the 71 pull requests, against 13 for UI and
Modal together. Governance gains one dependent (the console) but loses 13 of
its 16 edits to it.

Replays rejected two further splits. Workshop Client's shell changed in 7 pull
requests, but 5 of them also edited UI, which reaches the same feature
packages, so a separate shell workspace saves nothing measurable. Narrowing
`packages/config`'s `transit` inputs would hide files that dependents'
typechecks read, which the specification forbids as an omitted input.

## Consequences

- Design changes to shared views, the modal frame, the Workshop shell or the
  administration console rerun presentation packages and the Apps, not models,
  rules, data, persistence or server operations.
- Tailwind's `@source` lists in the Wiki and Workshop stylesheets name the
  packages that hold views: Term Popover in place of Content, Workshop
  Administration in place of Workshop Governance, and no Auth.
- A new workspace registers nothing in Verification for graph validation. A
  root outside `src` still needs a glob in the validation task's inputs; the
  workspace boundary test fails until it is hashed.
- The App manifest still reaches every App: provision contracts for all Apps
  share one file. Splitting it per App needs a contract owner that neither the
  CLI nor another App depends on, and the replay does not justify that yet.
