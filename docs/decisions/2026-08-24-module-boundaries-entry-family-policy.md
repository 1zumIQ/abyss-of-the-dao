# ADR: Explicit source-target families for module entry policy

> Status: Implemented. Date: 2026-08-24.
>
> Source: [project structure](../architecture/project-structure.md). Supersedes the deleted 2026-08-21 proposal using fresh configuration and production-graph evidence.
>
> Amended 2026-10-21 by [app code using the design system and i18n without per-edge registration](./2026-10-21-app-foundation-entry-families.md): two families resolved from predicates cover app → `ui` and app → `i18n` imports. The rejected alternatives below still apply to every other relation.

## Context

The audit found 7,029 allowed entries (7,016 unique), including 13 exact duplicates. Across 3,462 source files only 1,019 permitted area pairs were used. Most policy volume expanded two bounded products: exact eligible sources × UI entries and a different exact source set × schema entries. Expansion changed no semantics but hid the policy and duplicate permissions.

Unused pairs still define future permission. Comparing current imports alone cannot prove equivalence.

## Decision

Represent each family as an explicit registered source-ID set and target-ID set. A pair is allowed only when both memberships match. Replace the two expanded products with these exact dedicated readonly sets, without broad all-source arrays or string-prefix matching.

Compare before/after allow/deny verdicts over the complete registered public/private area universe, every source×target pair. Check the current production graph separately. `validateConfig()` rejects duplicate/unknown family members, overlap permissions, and explicit edges duplicating a family pair. Unrelated stale explicit-edge cleanup requires separate consumer/target evidence.

## Acceptance criteria

Prove complete-universe permission equality and unchanged production verdicts, rejection for ineligible sources, and zero family/explicit/exact duplicate permissions. Run `pnpm validate:module-boundaries` and focused verification workspace typecheck/tests. Audit counts are historical observations, not permanent thresholds.

## Consequences and risks

Policy readers reason about two bounded sets instead of thousands of pairs. New members require explicit registration. Overbroad shared source arrays or an incomplete universe would silently change future authority, so both are forbidden.

## Rejected alternatives

Universal target sets, observed-import-only comparison, handwritten expanded lists, per-import approval that narrows the existing policy, and prefix-based automatic registration all fail to preserve the exact established relation.

Rules that derive relations from runtime kind, owning app or module, layer direction, or package targets fail the same way. A 2026-10-20 measurement over the complete universe found that the narrowest such rule, same-module imports into a domain, contracts, routes, config, messages or protocol area, covered 65 of 1,171 explicit edges and newly allowed 60 denied pairs. Broader rules newly allowed between 1,800 and 24,000 pairs. Edges therefore stay explicit.
