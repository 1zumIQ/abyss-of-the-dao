# Tavern Runtime host-operation ownership

> Status: Draft 0.6 — the host-operations entry and reporting policy own Runtime's
> internal host work and Character Creator's; Terms Widget and lint enforcement follow.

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
| Character Creator | Runs every host call through the entry's Tavern host; keeps its projections, conflict rules and messages. |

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

### Tavern host

`connectTavernHost(frame)` connects a script frame to the outermost Tavern window
and is where a script reaches SillyTavern, Tavern Helper, the event source, MVU's
validation event and the Tavern HTTP API; Character Creator uses nothing else,
and the remaining consumers follow. Each call is one named
host operation with its own deadline:

- Reads (chat file, settings, worldbook, MVU validation and readiness,
  generation) run under read deadlines and end with their scope. Ending a
  generation stops it.
- Writes (worldbook creation and save, bindings, reply creation, chat save and
  reload) receive no signal; a write's target names it in a timeout.
- `exclusive(scope, key, work)` runs one operation per key across every frame of
  that Tavern window. A caller arriving while it runs receives its outcome. A
  write whose wait expired keeps the key until it settles, so it never overlaps
  the next operation; callers meanwhile receive a timeout naming it.
- `waitForHostState` polls host state that changes without an event, as a read.

Results are host data; consumers validate and project them. A consumer chooses
its deadlines; Creator keeps 20-second reads and writes and 180 seconds for
generation, reply creation and MVU's reply processing.

Runtime's own installation writers still call the overlapping host functions
(`saveWorldInfo`, `reloadCurrentChat`, Helper events) directly with their
admission and Ledger semantics. Moving them onto the Tavern host precedes lint
enforcement, which allows no production exemptions.

### Character Creator lifecycle

- The session scope ends `session-invalid` on a chat change and `disposed` on
  pagehide or disposal. A draft epoch under it ends `superseded` when another
  window changes the draft; reloading the draft starts a new epoch.
- Each start, resume, retry and startup maintenance is its own root operation
  with a trace, linked to the draft epoch, and holds the chat's exclusive key.
- The session subscribes before startup maintenance and keeps invalidation and
  conflicts, replaying them to later subscribers. Bootstrap verifies the target
  before mounting and mounts the current chat after a change.
- MVU field validation stops between fields once its opening ends. The opening
  reply is created only after MVU has initialized, which a page reload restarts;
  otherwise MVU would never process it.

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

Character Creator logs host failures and unexpected errors once, with the trace;
expected endings, creator checks, rules and storage outcomes reach only its UI.
Its copyable diagnostic carries the same trace, the host reason and the host
evidence, so a pasted report matches the console line.
