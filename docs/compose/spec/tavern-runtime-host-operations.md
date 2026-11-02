# Tavern Runtime host-operation ownership

> Status: Draft 0.5 — the host-operations entry and reporting policy own Runtime's
> internal host work; Character Creator, Terms Widget and lint enforcement follow.

## Goal

Manage the lifecycle and resources of every host API call in one place. Each
read, write, event subscription and timer a script starts against Tavern, and
each HTTP request behind them, belongs to an operation that releases it as soon
as the work becomes obsolete or its owner ends.

This prevents the failure that started this work. Superseded background refreshes
kept their Tavern reads open, holding the browser's connections to the backend,
so foreground reads and writes queued behind them and hit their timeouts. Reads,
writes and refreshes now share one ownership model: obsolete reads are cancelled
at once, refreshes for the same target share one read, and writes are bounded
without being aborted, so they cannot starve or corrupt one another.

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

In the content runtime, a Worldbook save for the current chat is an update of the
same target; a chat change, a replaced bridge and a finished apply are target
changes, so they supersede a running read.

## Host operations entry

`@daoyuan/tavern-runtime/host-operations` is the managed entry. Its import closure
holds no installation, controller or runtime code and no schema library, so each
independently released script bundles its own copy; no live instance or message
contract is shared between scripts. The bootstrap/controller bridge keeps its
shipped call shapes.

- An **operation scope** is one operation's lifetime. Requests, subscriptions and
  timers register with it and are released when it ends, however it ends. A child
  ends with its parent; ending a child leaves the parent running.
- A scope ends once: completed, with an expected ending (`cancelled`, `superseded`,
  `session-invalid`, `disposed`) or failed. Endings are typed and matched by shape
  across bundles, never by message text; a request cancelled by its owner rejects
  with the owner's reason.
- A **read deadline** runs the read in a child scope and aborts it at the deadline
  or when its owner ends, so no later stage starts. A **write deadline** bounds the
  caller's wait only: the write never receives a signal, and a write still pending
  at the deadline is handed back so its fence holds until it settles.
- An **event watch** subscribes before the operation that should cause the event,
  so a confirmation cannot be missed, and waits with a bound. An owner write that
  is never confirmed fails at the write deadline and stops observing.
- Owner writes run as their own operations. Their pre-write and confirmation
  reads are bounded and cancelled with them; nothing else about write admission,
  conflicts or durable confirmation changes.

## Reporting

Only a failed scope reports, through the reporter its root was created with.
Expected endings, failures after an expected ending or an earlier failure, and
failures that wrap an already reported cause are not reported again; a failure
after an operation completed is. Within one root, a classified failure class
reports once. A report carries:

- the operation, a trace ID shared by the root's scopes (the Workshop action ID
  when an action started it) and the reason, from the owner's diagnostic, then
  the nearest host or schema failure in the causes, then a fixed unclassified
  category;
- for a classified failure, a fingerprint of operation, reason and host
  operation or write target, so it groups across messages, values and releases.
  Unclassified failures keep the reporter's own grouping, so distinct defects
  stay apart;
- allowlisted host evidence: operation, phase, deadline timing, timer lag, write
  target, submission, provider status, the failed request and owned request rows.

The Workshop runtime reporter writes one console line per report and, with
consent, captures the original thrown value in Sentry with the fingerprint, trace
and evidence. The existing bounded error data extraction is unchanged. Scripts
without a consent source report to the console only.
