# Workshop Tavern capture read scopes

Each complete capture and runtime-entity capture creates its own optional synchronous owner-bridge read scope. Lazily share one settings response, one current-character response and one Promise per worldbook name within that invocation. Concurrent and sequential consumers reuse the same raw result while their existing decoders, fingerprints, unknown-field handling and character synchronization checks still run.

Scopes end with the invocation. New captures reread persistence; a failure affects only its own scope. This is not an atomic snapshot across Tavern HTTP requests. Writes keep uncached owner reads, last-moment preconditions and durable confirmation. Preserve separate complete captures before writes, final readbacks and runtime refresh after a terminal installation.

## Cancellation

Each shared request owns an abort controller. A consumer that passes a wait signal holds a lease until its wait ends. When a host-read deadline expires, that consumer's lease ends. The request is aborted only if no other lease remains, so a request still needed by another consumer keeps running. A consumer without a signal, such as a historical adapter, holds its lease until the request settles. A request abandoned by every consumer is restarted for a later consumer in the same scope. A request that failed stays failed for that scope.

The capture closes its scope when it finishes, whether it succeeded or failed. Closing aborts whatever is still pending. A cancelled or invalidated controller session also closes its active capture scopes. The exception is a running apply mutation: its readback continues so the outcome stays known. Mutations never receive a scope or a signal. An expired wait never aborts or retries a write. Aborting stops client transfer and parsing; it does not prove that SillyTavern stopped handler work that had already started. The `host-operation-timeout` classification, bounded candidate concurrency and fresh retry scopes are unchanged.

Bootstrap closures and parent controllers can outlive one another. New consumers use the old path when an old bridge lacks the optional capability; old consumers retain existing methods on a new bridge. Read options, the wait signal and the scope's `close` are optional capabilities. Older bridges ignore the extra argument and lack `close`; newer bridges serve calls that carry no options. Validate capability function shapes from `unknown`, and validate data at existing boundaries. No JSON/message/schema or durable version changes are involved.

Do not introduce TTLs, cross-capture caches, mutable global scopes, a second state machine or dependencies. Allow separate safety stages to perform independent reads.
