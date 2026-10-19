# Workshop Tavern capture read scopes

Each complete capture and runtime-entity capture creates its own optional synchronous owner-bridge read scope. Lazily share one settings response, one current-character response and one Promise per worldbook name within that invocation. Concurrent and sequential consumers reuse the same raw result while their existing decoders, fingerprints, unknown-field handling and character synchronization checks still run.

Scopes end with the invocation. New captures reread persistence; a failure affects only its own scope. This is not an atomic snapshot across Tavern HTTP requests. Writes keep uncached owner reads, last-moment preconditions and durable confirmation. Preserve separate complete captures before writes, final readbacks and runtime refresh after a terminal installation.

Bootstrap closures and parent controllers can outlive one another. New consumers use the old path when an old bridge lacks the optional capability; old consumers retain existing methods on a new bridge. Validate capability function shapes from `unknown`, and validate data at existing boundaries. No JSON/message/schema or durable version changes are involved.

Do not introduce TTLs, cross-capture caches, mutable global scopes, a second state machine or dependencies. Allow separate safety stages to perform independent reads.
