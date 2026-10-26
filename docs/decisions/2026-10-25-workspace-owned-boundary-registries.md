# ADR: Let each workspace own its module-boundary registrations

> Status: Implemented. Date: 2026-10-25.
>
> Amends the registry location assumed by [app foundation entry families](./2026-10-21-app-foundation-entry-families.md) and [explicit source-target families](./2026-08-24-module-boundaries-entry-family-policy.md). The initial registry relocation preserved the entry policy; the App-ownership amendment below now permits cohesive App-local implementation. Current owner: [project structure](../architecture/project-structure.md#12-verification-and-invariants).

## Context

The module-boundary registry, `tooling/verification/module-boundaries/config.ts`, held every public entry, private area, test-support entry, explicit edge and family member of every workspace in one 3,400-line file. `pnpm report:change-surface --hotspots` counted it in 264 of 2,119 non-merge commits on `dev-cf` between 2026-07-27 and 2026-10-25 (12%), the most frequently changed file in the repository. Every capability extraction adds registrations, so concurrent tasks in unrelated capabilities edited the same file and conflicted there.

The file and the boundary plugin's resolver also read every workspace's `package.json`. Each workspace's `lint` task therefore listed the registry and all `apps/*`, `packages/*` and `tooling/*` manifests as inputs: one registration or manifest change anywhere invalidated every lint task.

## Decision

Each workspace registers its own boundaries in `module-boundaries.ts` at its root:

- packages declare how their `exports` map becomes public entries; apps register actual strict/runtime entrypoints rather than every feature implementation;
- private areas, test-support entries and roots must lie inside the workspace;
- explicit edges and family memberships start only from the workspace's own areas;
- a family's targets are declared once, by the workspace that owns them. The two predicate families (`app-ui-design-system`, `app-i18n`) stay in `module-boundaries/workspaces.ts`.

`loadModuleBoundaryConfig()` composes every registry for `validate:module-boundaries`, the change-surface report and the verification tests. Lint calls `loadScopedModuleBoundaryConfig(cwd)`, which loads the linted workspace and its direct workspace dependencies, found through the workspace's own `node_modules` links. The plugin's resolver sees only those workspaces.

Turbo follows the same closure. A scriptless `boundaries` task hashes `module-boundaries.ts` and `package.json`. `lint` depends on `transit` and `^boundaries` and no longer lists the central registry or every manifest. `transit`, `build*`, `typecheck` and `test:unit` exclude `module-boundaries.ts`, so a registration change reruns only the lint tasks that can observe it, `validate:module-boundaries` and the verification workspace. Verification typechecks every registry and lists them in its graph-validation inputs. Its graph-validation task also hashes scanned App tooling and Database tooling sources, with hidden directories excluded in the same way as the scanner, so changes to those imports cannot replay an obsolete successful boundary check.

### Complete App ownership amendment

The [capability ownership decision](./2026-10-24-capability-packages-and-domain-consolidation.md)
permits complete App-owned features. The validator recognizes source ownership
across `apps/*/src`: same-App source and tests may import feature, shared and
platform leaves directly without forwarding barrels or artificial public-entry
registrations. Package-to-App and cross-App imports remain forbidden, including
type-only imports. App feature cycles, declared runtime boundaries and full client
closures remain validated. Package entry/export policy and genuine strict App
runtime boundaries are retained.

Wiki's local feature migration therefore removes per-feature public entries,
allowed edges and entry-family registrations. Its configured platform/runtime
entries remain where they enforce a real runtime boundary. Search has no
Content/Data/App dependency, and Modal's pure protocol closure excludes React, UI,
framework and host-runtime implementations; graph regressions verify those
constraints rather than counting moved files or enforcing former source paths.

## Original relocation evidence

The composed configuration was compared with the central file it replaces, normalized by identifier: 419 areas, 1,405 explicit edges, 9 families and 13,683 granted area pairs are identical. The only difference is six Workshop test-support entries for local-preview Worker files that had already moved to `@daoyuan/previewer`; their files no longer existed.

`tests/workspace-boundaries.test.ts` checks, for every registered workspace, that the scoped registry contains the same area definitions as the full one and grants exactly the same relations from the workspace's areas to every area in its scope. It also checks that a registry cannot register another workspace's area or edge.

## Consequences

A capability change registers its boundaries beside its code. Moving a capability into a package moves its registrations into that package's file. Editing a Workshop registration no longer invalidates Wiki, Scripts or package lint caches, and no build, typecheck or unit-test cache.

Lint resolves workspace packages only within the dependency scope. An import of an undeclared workspace package is left unresolved by lint, as other unresolvable specifiers are; typechecking, `validate:unused` and `validate:module-boundaries`, which still resolve against every workspace, reject it. Cross-workspace relative imports from E2E fixtures into App source remain denied; local App tests follow their own App ownership.
