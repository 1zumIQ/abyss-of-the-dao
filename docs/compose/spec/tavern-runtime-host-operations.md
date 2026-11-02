# Tavern Runtime host-operation ownership

> Status: Draft 0.4 — single-flight refresh semantics agreed; refine incrementally.

## Context

The existing `@daoyuan/tavern-runtime` package owns Tavern access, persistence
and lifecycle under the [capability boundaries](../../architecture/capability-package-boundaries.md).
This proposal completes that ownership within the existing package.

| Consumer | Current integration |
| --- | --- |
| Workshop | Uses a bridge to the parent-page Runtime, which executes installation and host reads/writes. |
| Terms Widget | Consumes Runtime's public entry/image capabilities and retains its own Tavern/Helper event bridge. |
| Character Creator | Reuses Runtime's HTTP helper and manages its own adapter, timeouts and locks. |

Capability reuse exists; host-operation lifetimes are only partially managed
by Runtime. The timeout defect also occurred inside Runtime: replacing a refresh
did not end its requests. The [capture-scope contract](./workshop-tavern-capture-read-scope.md)
records the existing cancellation mechanism.

## Direction

- Expose explicit, narrow host capability entrypoints from Runtime.
- Runtime owns request scopes, cancellation, subscriptions, timers and write
  confirmation for operations submitted through those entrypoints.
- Features declare refresh intent and target identity; Runtime executes the work
  and releases its resources when that intent becomes obsolete.
- Code boundaries require consumers to use these managed entrypoints for host
  operations.

Feature-specific decisions, data projections and UI lifecycles stay with their
capability owners. Runtime's existing installation responsibilities remain there.
The [host completion contract](./workshop-tavern-host-contract-failure-ownership.md)
continues to distinguish API completion from confirmed persistence.

## Lifecycle rules

- Concurrent refresh requests for the same target share the in-flight refresh and
  its result. Updates received during that refresh schedule no follow-up. A new
  request after completion starts a fresh read.
- A target change or feature disposal cancels its obsolete read scopes.
- When an operation ends, Runtime releases its owned requests, subscriptions and
  timers completely.

Use the existing read-scope and cancellation mechanisms. No priority queue is
required.
