# ADR: Project only consumed Preview Worker browser state

> Status: Implemented. Date: 2026-08-24.
>
> Workshop is released. This pre-launch projection is a shipped baseline; later evolution follows [post-launch compatibility](./2026-08-30-workshop-post-launch-compatibility.md).
>
> Sources: [schema evolution](../architecture/schema-evolution.md), [local preview](../architecture/workshop-local-configuration-preview.md), and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

The browser view broadcast transition, closure summary, and card coverage/managed entries/diagnostics with no UI consumers. UI needed card existence/status/core version and package intent direction. The full hydrated closure, coverage/verdict, undo, and apply plan still had essential Worker-internal consumers.

## Decision

Remove only the unused browser projection fields. Retain `packageIntentDirection`, `card.status`, `card.coreVersion`, null/generic/exact/unsupported-card shapes, and checking state through `analysis.status`. Keep internal actual/proposal/verdict, closure, checkpoints/undo, and Tavern apply facts.

Retain unknown/Envelope/Zod decoding, resource limits, session/action identity, structured redacted failures, latest-wins, and future rejection. The pre-launch producer/decoder/fixtures/UI change switched together without optional aliases, old readers, or dual writing. Registry, Scripts release metadata, durable Tavern ledger, and public APIs were outside scope.

## Acceptance criteria

Verify the wire and consumers no longer carry unused summaries while visible card/direction/checking states and internal solver/undo/apply behavior remain. Focused protocol/observable behavior, typecheck/lint/boundaries, and actual Cloudflare/Vercel artifact closure checks establish ownership; tests do not couple to private helper order.

## Risks and consequences

Do not accidentally delete internal facts by reusing a browser view type. An actual build closure is required to keep client and Worker aligned. Future UI demand must explicitly evolve the projection, and post-launch compatibility must account for reachable old artifacts.
