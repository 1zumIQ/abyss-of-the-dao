# Tavern Runtime host-operation ownership

> Status: Draft 0.8 — the host-operations entry and reporting policy own Runtime's
> internal host work, Character Creator's and Terms Widget's; lint and module
> boundaries reject host access that bypasses the entry.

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
| Workshop | Uses a bridge to the parent-page Runtime, which executes installation and host reads/writes through the Tavern frame. |
| Terms Widget | Reaches Tavern Helper events, message reads and the streaming message ID only through the entry; its install, instance, loader and Preview diagnostics lifetimes are operation scopes. |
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
changes, so they supersede a running read. A successful apply publishes the state
its final capture verified without an immediate reread. An invalidation that
arrives during or after that readback, a session or deferred-bridge change, or a
failure starts a fresh read. Starting the readback clears invalidations that
predate it; later ones stay pending.

An ordinary content read that times out or loses its transfer gets one more read
in the same attempt, through a fresh scope. All waiting directories share it.
Any other failure, or a second failure, keeps its outcome and notice.

The host may recover without sending an event. After a snapshot reaches the page,
chat compares its content with the latest snapshot for that read. A pending read
keeps one comparison, replacing the evidence on each Reread. A newer chat read
ends the comparison. Chat requests a fresh session read after a host read failure,
when the snapshot passes the checks that refused the installation, or when it
finds a previously missing Worldbook. A snapshot that passes those checks also
triggers a refresh if directory text, isolation or diagnostics changed, even
when both books have the same names. Matching results start no read.

Before a signed template falls back to the original directory, a missing result
gets one fresh session read. A read already in progress counts as that read.
Concurrent calls share it, as do sequential calls within a known live generation.
The recovery read has no further transfer retry. The next generation can try
again. A lookup cannot interrupt an apply, restore missing event subscriptions
or retry an unclassified defect. A filtered empty string is valid. A null result
lets the template warn and use the original.

## Host operations entry

`@daoyuan/tavern-runtime/host-operations` is the managed entry. Its import closure
holds no installation, controller or runtime code and no schema library, so each
independently released script bundles its own copy; no live instance or message
contract is shared between scripts. The bootstrap/controller bridge keeps its
shipped call shapes. The entry is registered as its own module boundary, so a
script can be allowed it without the rest of Runtime; the Scripts build verifies
that the Terms Widget bundles take nothing else from Runtime.

The kernel behind the entry is layered. Scopes, deadlines, events, errors and
reporting are public primitives. Window lookups, the Tavern HTTP client and
host-function checks are kernel-internal raw access. The Tavern frame and the
Tavern Helper bridge name each host capability once on top of that, and the
Tavern host adds Creator's per-call deadlines and exclusive keys. Only the
entry's barrel is public; Runtime's own entrypoint and runtime code may import
the Tavern frame directly.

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
- An **event watch** subscribes before the operation that should cause the event
  and waits with a bound. Binding confirmation registers its synchronous
  `settings_updated` observer through `ownerFirstEvents`. The parent page's
  native `makeFirst` keeps the observer alive through Helper runner teardown
  and delivers it before other listeners can block it. The fallback uses
  Helper's `eventMakeFirst`, then `eventOn`.
- Owner writes run as their own operations. Any pre-write and confirmation reads
  an older owner owns are bounded and cancelled with them. The current Worldbook
  writer awaits the parent page's [native save acknowledgement](./workshop-tavern-host-contract-failure-ownership.md#worldbook-mutation-reads).
  Apply's final capture supplies the independent durable verification.

### Tavern host

`connectTavernHost(frame)` connects a script frame to the outermost Tavern window
and is where a script reaches SillyTavern, Tavern Helper, the event source, MVU's
validation event and the Tavern HTTP API; Character Creator uses nothing else,
and the remaining consumers follow. That window is the page itself. Tavern
Helper's cleanup protector answers a script frame's `window.parent` with a Proxy
of the page that undoes the frame's writes when the frame unloads;
`findTavernOwnerWindow` resolves the page behind it through the owner's
document, so the exclusive-operation locks stay shared by every frame and
outlive the frame that created them.

- Reads (chat file, settings, worldbook, MVU validation and readiness) run
  under read deadlines and end with their scope.
- Model generation follows the host streaming preference and runs until the
  host settles, the user stops that generation or the owning scope ends.
- Writes (worldbook creation and save, bindings, reply creation, chat save and
  reload) receive no signal; a write's target names it in a timeout.
- `exclusive(scope, key, work)` runs one operation per key across every frame of
  that Tavern window. A caller arriving while it runs receives its outcome. A
  write whose wait expired keeps the key until it settles, so it never overlaps
  the next operation; callers meanwhile receive a timeout naming it.
- `waitForHostState` polls host state that changes without an event, as a read.

Results are host data; consumers validate and project them. A consumer chooses
its deadlines. Creator uses 20 seconds for ordinary reads and writes. Reply
creation and MVU processing can each keep the caller waiting for up to three
minutes. Native work continues if that wait expires, and recovery can confirm
the existing reply later.

### Tavern frame

`connectTavernFrame(frame)` is how Runtime's bootstrap, owner bridge and capture
reads reach the host. Tavern Helper functions run on the script frame that
bootstrapped Runtime. The parent Tavern page owns SillyTavern context calls,
HTTP requests, native event subscriptions (`ownerEvents` and `ownerFirstEvents`)
and Worldbook persistence. HTTP uses the parent page's `fetch`. TauriTavern has
no HTTP server: it serves `/api` by patching `fetch`, always on the page. A
script frame that navigates again is unpatched until its `load` event, and
TauriTavern stops patching new frames after the page's first `beforeunload`,
which a cancelled navigation (an external link, a download) also fires. An
unpatched frame's request reaches the
asset protocol, which answers any path with the app shell as a 200 HTML page,
and the read fails as `host-json-invalid`. A request made through the page
outlives its frame, so reads rely on their signal and deadline. It
names each capability Runtime uses (memory reads, Worldbook loads and saves,
the Worldbook list reload,
in-memory chat rendering and reload, character selection and refresh, settings saves, extension prompts,
the native and Helper binding writers, Worldbook deletion, script trees, Helper events,
the open button, the slash command, toasts and the character, settings and
Worldbook HTTP reads and attribute merge) and holds no policy:

- SillyTavern keeps its own Worldbook list in memory and reloads it only
  through `updateWorldInfoList`. Its `deleteWorldInfo` and Tavern Helper's
  `setCurrentCharLorebooks` refuse a book that list lacks, even though
  persistence has it. The list misses a book another tab or device created,
  and on TauriTavern it can miss a book this page just created: TauriTavern
  answers concurrent settings reads with one request, so the reload that
  follows the save can receive a response that began before it. The owner
  bridge therefore reloads the list before a deletion or a binding write that
  names an unlisted book, at most twice, since the second reload cannot join
  a request older than the first. The native `charSetAuxWorlds` setter does
  not check the list, so the owner [checks it at submission](./workshop-tavern-host-contract-failure-ownership.md#host-completion).
  A failed reload is reported as not submitted.
- Each host function is looked up when called, so nothing captured at bootstrap
  outlives a host that replaced it. `has(capability)` probes presence; callers use
  it where a missing function keeps a specific error, and bootstrap still fails
  fast on a missing capability.
- A missing function fails as `host-capability-unavailable` before the call; a
  missing SillyTavern context fails with a `TypeError`, as before.
  Writers take an `onSubmissionStarted` hook that runs once, immediately before
  the host call that may commit, so the owner bridge's fences still classify a
  failure before it as not submitted.
- Deadlines, fences, conflicts, read sharing and timing evidence, and the Ledger
  stay with the owner bridge and capture reads, and the bootstrap/controller
  bridge keeps its shipped shape.
- Diagnostics do not connect a frame: they read one synchronous memory snapshot
  and the Helper versions, without waits.

The frame is not part of the public entry: its operations follow Runtime's
supported Helper versions, not a contract for other scripts. Only its streaming
message read, which Terms Widget uses, is exported. The Tavern host is
not built on it, since it binds the outermost Tavern window and SillyTavern's own
event source.

### Tavern Helper bridge

Tavern Helper projects its globals (`eventOn`, `eventMakeFirst`, `tavern_events`,
`retrieveDisplayedMessage`, `getChatMessages`) into each script iframe, not into
the Tavern page itself. `snapshotTavernHelperGlobals(frame)` captures them once;
a script that runs in the page uses globals a frame captured for it.
`connectTavernHelper(globals)` reads each field when used, so globals captured by
an older or newer script behave the same:

- `events(priority)` is a host event source keyed by `tavern_events` key.
  `first` uses `eventMakeFirst` where present. An unknown key or a missing
  emitter subscribes nothing, and a removed listener stays silent even when the
  host returned no way to unsubscribe it.
- Message reads return host values unvalidated, or nothing without Tavern Helper.

The `#chat` predicate that recognises the Tavern page is a neutral embedding
mechanism in UI's parent-window entry, shared by Runtime's bootstrap, Terms Widget
and Applause; Applause cannot depend on Runtime, which would place Domain and
Rules in Wiki's dependency closure.

### Terms Widget lifecycle

- Each `install()` is a root operation whose term-index read has a 20-second read
  deadline. `uninstall()` without an instance ID cancels every install still
  loading, which aborts its request; an install commits an instance only while its
  operation is still running. A cancelled `install()` rejects with the
  `cancelled` ending; `autoInstall()` then resolves `undefined` without a warning
  or failure callback, and a later `autoInstall()` starts a fresh install.
  Settling auto-installs change only shared state that is still their own.
- Each instance owns an operation for its Tavern Helper subscriptions and
  Workshop entry reads, which the next invalidation supersedes; disposing the
  instance ends it. Instance teardown stays callable through the shared window
  state that older runtimes read.
- The loader's operation lasts as long as its script frame. A pagehide at any
  step ends it: the runtime wait, polled as host state for 20 seconds, stops, and
  an instance the loader owns, or one that arrives later, is uninstalled.
- Preview diagnostics own one operation per panel; each run's term-index probe is
  a child under a 15-second read deadline that the next run supersedes and
  disposal ends. Its request takes an abort signal from the display window's realm.
- Chat DOM scanning, eligibility and highlighting stay with the widget. The
  shipped `__DaoYuanTermWidgetTavernBridge__` key, its shape and the `tavernBridge`
  install option are unchanged.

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

### Enforcement

- ESLint rejects production code outside the kernel that names a host global,
  SillyTavern context member or Tavern Helper function, as a member, a computed
  or template key, a destructured property, a `Reflect`/`Object` key, an `in`
  operand or a global, and `getContext()` without arguments. Names the shipped
  bridge and Creator's Tavern host reuse as methods are rejected only when read
  from a window or a cast, destructured from one, or used as a computed key. Tests, E2E, fixtures and the kernel are exempt;
  `window.parent` embed messaging is not matched.
- In Tavern script code (Runtime, Terms Widget, Creator, the Applause widget and
  the Scripts entrypoints), any `/api/` string is reserved for the kernel; Wiki
  and Workshop keep their own routes.
- Imports of the kernel's raw-access modules are rejected outside the kernel.
- The entry declares an entry closure: `validate:module-boundaries` walks its
  value imports, dynamic ones included, and rejects any file outside the kernel
  and any `zod` import, naming the chain.
- Remaining gaps: a window reached through an untyped value or destructured in a
  parameter or assignment, a host key that is not a literal (`source[name]`), and
  expressions in Vue templates. The closure and the raw-access import rule
  keep both out of other scripts.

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
evidence, so a pasted report matches the console line. Terms Widget passes no
reporter: its install, loader and Preview failures keep their console warnings
and diagnostics, and endings stay silent.

### Degradation notices

A surface that goes on with less is no failed operation, so it does not report.
It writes one console warning with a fixed `reason` and bounded facts: counts,
kinds and field names, never entry, card or book names. `createDegradationNotices`
repeats a topic only when its facts change, because content is read again on every
chat and World Info change. It covers directories, the image index, the character
pool and optional Regex scopes. Two directory states also show a toast, because
each needs a different step from the user: a host without the World Info hook
cannot isolate the original directories, and a changed card, installation or
directory entry cannot be filtered. The second toast names the affected entries
and the step that fixes them, and another character's card shows it again even
for the same reason. An installation whose entries are invalid is a failure,
reported when its reason changes.

The signed controllers show a notice of their own, in the browser's language,
whenever a directory read returns `null`. So once the host has explained why a
directory cannot be filtered, the read answers with the entry's own unfiltered
text, which is what the controller's fallback would read, and the host's toast
stays the only notice. The controller still decides alone, and so adds its
notice to the host's, in these cases:

- the primary Worldbook has no entry with the directory's title, or more than
  one. The fallback finds an entry by title alone, so a renamed entry, or one
  reused under the directory's UID, is never used in its place;
- the entry uses EJS, macros or decorators, which only the controller evaluates;
- the host could not read the content, so it has nothing to answer with.

Without the Scripts runtime the controller's notice is the only one. Its wording
and language change only with the signed bytes, in a new DLC version.

Work that goes on after a failed item, such as a global reset or the scan of every
card's links, counts each failed step and reason in a `FailureTally`. The first
failure is the cause of the final error, and `failedSteps` lists them all.

### Correlation without a trace

Reports, copied details and Sentry share the root's trace ID, and an action's
reports share its Workshop action ID across the MessagePort. Two callers cannot
carry either:

- signed EJS templates call `directories.*()` and receive text or `null`. They
  show [their own notice](#degradation-notices) for `null`; the reason is the
  Tavern page's console warning for the same read;
- a bridge installed by an earlier Scripts release answers without attribution.
  Its failure keeps the calling operation's trace and states an unclassified
  reason rather than a guessed one.

Tavern installs no tracer. `Effect.fn` names appear in a report as the failed
stage and are not exported as spans.
