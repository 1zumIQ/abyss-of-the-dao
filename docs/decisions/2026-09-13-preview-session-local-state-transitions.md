# ADR: Reuse validated immutable projections for local Preview transitions

> Status: Implemented. Date: 2026-09-13. Inspected source baseline: `1a2a9b15d`.
>
> Sources: [local preview](../architecture/workshop-local-configuration-preview.md), [schema evolution](../architecture/schema-evolution.md), and [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md). Related [Worker projection decision](./2026-08-24-preview-worker-consumer-view-state.md) remains effective; this changes only in-process browser transitions, not wire.

## Context

`WorkshopPreviewSession` owns current browser state. Its local checking/incomplete transitions previously reparsed and recursively froze the entire current projection although only analysis, intent direction, and sometimes read-only changed. Projection validation also rebuilds graph/reference indexes; no new external evidence entered these local transitions.

## Ownership evidence

| Stage | Input/owner | Required treatment |
| --- | --- | --- |
| Initial/ended state | Internal constructors | Keep validation/freezing. |
| Worker state/progress/expiry | Unknown cross-thread message | Keep complete schema/historical readers/identity validation and recursive freeze. |
| Local checking/incomplete | Private validated frozen session state | Reuse unchanged immutable subtrees and freeze newly changed objects. |
| UI snapshot/subscription | Session getter and Provider | Preserve contents, timing, and package subscription semantics. |

Private `#setState` has no arbitrary public setter. Every state assignment comes from the validated entry points or these pure local transitions. Entry freezing prevents reused subtrees from becoming mutable aliases.

## Decision

Construct typed checking/incomplete state directly, reusing card/projection/undo depth; freeze new analysis and top-level state. Remove only these two full parse/deep-freeze passes. Preserve boundary `freezeTree`, initial/ended validation, existing intent clearing, lifecycle-failure read-only, retained prior read-only, and visible old projection during failure.

Keep action/session revisions, latest-wins, pending promise settlement, cancellation/disposal/expiry, and Tavern apply identity/security. Add no validated-object registry, generic freeze library, second cache, or state-management layer. If a legitimate assignment is not validated/frozen, fix evidence/ownership instead of hiding it with a cast.

## What we give up

Local transitions no longer revalidate old immutable content defensively against a hypothetical future unsafe setter. Any future ingress must establish its own trust/immutability boundary. Public snapshots remain frozen; removing all freezing would change the getter contract and requires separate review.

## Acceptance criteria

Public session actions cover checking success/failure, expiry read-only, superseded action, disposal, preserved nonempty graph/package/diff content, immutable old snapshots, and replacement by new Worker results. Keep malformed/future/supported-history/identity codec behavior; change no version or historical reader.

Review confirms these two transitions no longer traverse full projections. Performance claims require representative same-input measurement, not reference equality or exact milliseconds as product tests. Focused session/protocol/Provider behavior, typecheck/lint, and any affected boundary/artifact checks prove the change.

## Risks

This reuse is justified by validated in-process immutable ownership, not same repository/build. Never extend it to unvalidated Worker, Registry, Tavern, or persisted input. It removes duplicate validation/copy/freezing but does not establish measured latency/frame gains or eliminate Provider selection comparison/rendering.

## Related local ownership repairs

The same accepted change also gave conditional requests one `if-none-match` parser for Registry GET/HEAD, preserving preflight/CORS/cache/failure behavior through an exact platform entry; unified Publication persistence result/error mapping without importing execution/build dependencies into manual retry; and used one Authoring error status/message table with identity classification.

The explicitly authorized `PACKAGE_ALREADY_PUBLISHED` message became `A published Workshop package cannot be permanently deleted`, with status 409 and unchanged code/fields/version. HTTP display text changed without rewriting persisted data. No new dependency, flag, framework, or service layer was introduced.
