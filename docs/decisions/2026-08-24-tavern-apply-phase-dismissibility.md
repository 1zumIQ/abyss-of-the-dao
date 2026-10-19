# ADR: Derive Tavern apply dismissibility from phase

> Status: Implemented. Date: 2026-08-24.
>
> Workshop is released. This pre-launch protocol shape is the shipped baseline; future Workshop/Scripts/Tavern evolution follows [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Sources: [schema evolution](../architecture/schema-evolution.md), [Tavern integration](../architecture/workshop-tavern-integration-v2.md), and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

Apply-state sent both phase (`preflight | mutating | verifying`) and dismissibility. The only producer always made preflight dismissible and the other two non-dismissible, while the schema allowed contradictory pairs. Host latch and Workshop controls therefore had two wire owners for one authority fact.

## Decision

Remove apply-state `dismissible` and derive it with one shared pure phase predicate: preflight permits dismissal; mutating/verifying do not. Scripts producer/host, Workshop bridge/provider/UI, and shared codec switched in the same pre-launch artifact change without aliases/defaults/dual writing.

Keep modal-state dismissibility: recovery, terminal settlement, and host mutation authority are not fully determined by apply phase. Keep Controller outcome cache, terminal-ready/terminal-ack replay, and durable Tavern ledger. The original retirement did not cover durable/public Registry or Scripts metadata.

## Acceptance criteria

Apply codecs/producers reject/omit the redundant field; all realm permission consumers use the shared predicate. Verify accessible close controls, host latch, status, modal permissions, terminal replay/ledger, malformed/future/session rejection, focused cross-package checks, actual artifact closure, and cross-realm E2E.

## Risks and consequences

Future permission semantics require an explicit phase/state change rather than a conflicting parallel boolean. One realm hand-writing its own map would recreate divergence. Current-only retirement after launch requires complete byte/reference/deployment-skew evidence; session scope alone is not proof.
