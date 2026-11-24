# ADR: Justify package boundaries with measured invalidation

> Status: Accepted and implemented. The change-surface refactor plan that
> ordered the work was deleted once its last phase closed, as its header
> required. Its final revision is `docs/todos/change-surface-refactor-plan.md`
> at commit `f9c681e14`; each step's commit also records its replayed
> before/after numbers in its body.
>
> Date: 2026-11-13
>
> Amends: [capability package boundaries](../architecture/capability-package-boundaries.md#change-surface).

## Context

The [capability-package decision](./2026-10-24-capability-packages-and-domain-consolidation.md)
made change surface the primary boundary criterion, and
[workspace-owned boundary registries](./2026-10-25-workspace-owned-boundary-registries.md)
removed the most frequently edited registration file. From 2026-10-26 to
2026-11-13, `origin/dev-cf` merged 211 pull requests into 56 workspaces. Replayed
against the current workspace graph, the median pull request changes the
`transit` hash of 24 workspaces, and 81 change it for at least half of them.
`typecheck`, `lint` and `test:unit` depend on `transit`, so each of those
workspaces reruns its checks.

Replaying candidate extractions against the same pull requests separated the
moves that help from the ones that only look modular:

- Extracting Content's Wiki Dataset or Domain's Tavern contracts into new
  workspaces increased raw invalidation and left the test-weighted total within
  0.5%. Their consumers already depend on the source package, and the extracted
  workspace adds one more node to rerun.
- Removing edges reduced invalidation. Every deployed App devDepends on the
  operator CLI for its declaration contract. Each CLI edit therefore reran all
  five Apps and their dependents, and it placed Wiki inside the Domain and Rules
  closure that the specification excludes. Replacing that edge with an App
  manifest contract alone cut invalidations by 6% and the number of pull
  requests invalidating half the repository from 81 to 61.

The specification's "evidence of a useful dependency or independent-change
boundary" did not say how to collect that evidence, so the evidence varied from
one extraction to the next.

## Decision

1. **A new workspace removes an edge or isolates a hotspot.** It must remove a
   dependency edge from a frequently edited producer to its consumers, or
   isolate a file that unrelated changes keep editing together. The pull
   request shows this by replaying merged pull requests with
   `pnpm report:change-surface --replay`. Relocating code without removing an
   edge does not justify a workspace.
2. **Domain stays one workspace.** Wiki Dataset stays in Content, and the Tavern
   contracts stay in Domain, until their consumer sets shrink enough for a
   replay to show a gain.
3. **Deployed Apps never depend on operator tooling.** An App depends only on
   the App manifest contract that declares it. The CLI depends on that contract
   and reads each App's declaration from disk.
4. **Monitoring owns failure-chain serialization limits.** Cause depth and text
   caps for reported failures have one definition, in `@daoyuan/monitoring`.
5. **The change report measures invalidation.** The CI change-surface summary
   reports the workspaces whose `transit` closure a pull request reaches, raw
   and weighted by test files. That number is the measure for task-cache work.

## Consequences

- Extraction reviews record a replay instead of a narrative estimate.
- Splits that the replay rejected are not repeated without new evidence.
- Wiki's closure excluding Domain, Rules, Card Data, Publication and Script
  Review becomes a checked invariant rather than a statement.
- Shared constants, schemas and rules keep the owners the specification already
  assigns. This decision changes how a workspace boundary is justified, not who
  owns a definition.
