# ADR: Preview session store owns package intent command state

> Status: Implemented. Date: 2026-08-24.
>
> Sources: [local preview](../architecture/workshop-local-configuration-preview.md) and [ownership convergence](../compose/spec/simplification-ownership-convergence.md).

## Context

The module-global command state/listener maps survived Provider unmount and allowed old promises to write again. A new Boundary with the same package ID could inherit failures/retry intents from another character or pinned Registry snapshot. The actual session owner already had lifecycle, action generation, package snapshots/listeners, and Context for separate title/action mounts.

## Decision

Move package pending/failure/last-intent/success-token state, execution, and retry into `WorkshopPreviewReactStore` package snapshots, reusing its listeners. Publish terminal results only while mounted and both page/session and command generation remain current. Remove `package-intent-command-store.ts`, global maps, and the second external-store orchestration; add no Provider/Context/generic framework.

Title and action area remain independent consumers of one snapshot. Preserve retry, successful version-selection reset, and natural primary operation as the fallback action.

## Acceptance criteria

Unmount an old failed/pending Boundary and mount the same package ID: new state is idle. Old resolve/false/reject cannot contaminate the new Store. Title/action observations agree for pending/failure/retry/success; verify through observable controls/session changes rather than private map/listener/render counts. Focused tests, typecheck/lint/boundaries pass.

## Consequences and risks

Rebuilt Boundaries intentionally do not retry old-session intent. Generation ownership must avoid rejecting valid same-session completions, and consumers must reuse one snapshot. Deleting map state on last unsubscribe, local component state, or another Context would patch symptoms or duplicate ownership and was rejected.
