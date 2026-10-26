# ADR: Let app code use the design system and i18n without per-edge registration

> Status: Implemented. Date: 2026-10-21.
>
> Amends [Explicit source-target families for module entry policy](./2026-08-24-module-boundaries-entry-family-policy.md) for one class of imports. Current owner: [project structure](../architecture/project-structure.md). Issue: #66.
>
> Registry location amended 2026-10-25: each workspace now registers its boundaries in its own `module-boundaries.ts`, and the two predicate families live in `module-boundaries/workspaces.ts`. See [workspace-owned boundary registries](./2026-10-25-workspace-owned-boundary-registries.md).

> App-local feature policy amended 2026-10-25: complete App features and their
> tests may import concrete same-App leaves without per-feature public-entry or
> edge registration. Package-to-App/cross-App imports and runtime closures remain
> checked. See [workspace-owned boundary registries](./2026-10-25-workspace-owned-boundary-registries.md#complete-app-ownership-amendment).

## Context

The module-boundary registry, `tooling/verification/module-boundaries/config.ts`, is the most frequently changed shared file in the repository: 263 of 2,036 non-merge commits on `dev-cf` between 2026-07-21 and 2026-10-21 (13%), as reported by `pnpm report:change-surface --hotspots`. Much of that routine volume registers app code using `@daoyuan/ui` and `@daoyuan/i18n`. One UI component used by one Workshop module needed four registry edits in #63. #46 added a hand-written `.map` granting `ui.state-panel` to seven Workshop UI modules. No Workshop entry was in the UI family, so each Workshop UI import was its own explicit edge.

These registrations record no decision a reviewer needs: they neither couple business modules nor invert a layer. The entry-family ADR nevertheless rejects rules derived from owner, runtime kind or target package, because such rules newly allow pairs that are denied today.

## Original decision (2026-10-21)

Two families are defined by predicates over the registered areas:

| Family | Sources | Targets |
| --- | --- | --- |
| `app-ui-design-system` | Client areas owned under `apps/` | Public entries owned by `packages/ui` |
| `app-i18n` | Every area owned under `apps/` | Public entries owned by `packages/i18n` |

`selectEntryIds()` resolves each predicate into an exact, ordered ID list when the configuration loads. Families therefore stay explicit source and target sets: `validateConfig()` still rejects unknown and duplicate members and overlaps with explicit edges or other families, and a comparison over every source/target pair stays exact. A predicate that selects nothing fails the load.

The explicit edges and family members these families cover were removed: 103 explicit edges (101 app client → `ui.*`, 2 app → `i18n.*`), 33 app client members of the UI family, 71 app members of the three i18n families, and the `localized-public-pathnames` family, all of whose members are app areas. The schema family is unchanged; it lists the 33 former UI members itself because it was built on the UI list.

At the original implementation, every other relation remained explicit under the entry-family ADR:

- imports from packages, including `monitoring`, `i18n` and `catalog`, into `ui` or `i18n`;
- imports into any other package, such as `monitoring` or `shared-auth`;
- imports between business modules, inside an app or across apps.

The runtime-kind check, the private-area check and the acyclicity check are unchanged and apply to the new grants. The runtime-kind check is independent of edge grants, so `app-i18n` cannot let a server area import the client `i18n.react` entry.

## Evidence

Measured over the complete registered universe (357 areas, 343 public), against the configuration before this change:

| | Before | After |
| --- | ---: | ---: |
| Explicit edges | 1,228 | 1,125 |
| Granted area pairs | 9,901 | 12,811 |

All 2,910 newly granted pairs have an app source (Workshop 1,689, Wiki 1,191, Scripts 26, Check IP 4) and a public `ui` or `i18n` target. 2,640 of them pass the runtime-kind check: 2,020 app → `ui` and 620 app → `i18n`. No pair was removed, no pair reaches a private area, and no pair targets another package.

The broader rules measured for #66 were rejected: any client area → public `ui` would newly allow 4,148 runtime-compatible pairs, including 204 from `monitoring` and 68 from `i18n`, which inverts the layering. Any area → public `i18n` would newly allow 1,138, including 227 from `ui` and 37 from `monitoring`.

## Consequences

An app module can import a new public `@daoyuan/ui` or `@daoyuan/i18n` entry, and a new app area can import existing ones, without editing `config.ts`. Reviewers lose the per-edge record of which app modules use which design-system entries; the import graph still shows it, and `validate:module-boundaries` still checks every such import's runtime kind and exact public entry.

A new predicate family needs a complete-universe measurement and its own amendment. The later complete-App-ownership rule replaces per-feature grants for same-App implementation; it does not grant package-to-App or cross-App imports or relax runtime validation.
