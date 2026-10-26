# Workshop Tavern capture read scopes

Each complete capture and runtime-entity capture creates its own optional synchronous owner-bridge read scope. Lazily share one settings response, one current-character response and one Promise per worldbook name within that invocation. Concurrent and sequential consumers reuse the same raw result while their existing decoders, fingerprints, unknown-field handling and character synchronization checks still run.

Scopes end with the invocation. New durable captures reread persistence; a failure affects only its own scope. This is not an atomic snapshot across Tavern HTTP requests. Writes keep uncached owner reads, last-moment preconditions and durable confirmation. Preserve separate complete captures before writes, final readbacks and runtime refresh after a terminal installation.

The bridge factory exposes scopes from `entrypoint/capture-read-scope.ts`, which owns their request sharing, cancellation, freshness and timing. Native writers stay in `owner-bridge.ts`; both reuse the stateless host readers and projections in `owner-host.ts`, and writers never receive a scope.

## Freshness

A scope is either `durable` or `session`. Durable is the default, and an older bridge that ignores the option always provides it. Apply preflight and final readback always use durable scopes. Snapshot previews and runtime content refreshes use session scopes. After an apply ends `stale`, previews use durable scopes until another apply outcome replaces it, so a stale session view cannot keep repeating.

| Read | Session source | Durable source |
| --- | --- | --- |
| Current bindings | Helper `getCharWorldbookNames('current')`: the loaded card's `extensions.world` and in-memory `charLore` | Loaded bindings compared with `/api/characters/get` and `/api/settings/get` |
| Worldbook names | Helper `getWorldbookNames`, or durable settings when Helper lacks it | `/api/settings/get` |
| Character Regex | The loaded card's raw `extensions.regex_scripts`, the array `RawCharacter.getRegexScripts` returns | The loaded array compared with `/api/characters/get` |
| Worldbook bodies | `/api/worldinfo/get`, except unbound ownership candidates | `/api/worldinfo/get` |
| Unbound ownership candidates | SillyTavern `loadWorldInfo`, confirmed through `/api/worldinfo/get` when a Binding may claim the character | `/api/worldinfo/get` |

Ownership discovery still reads every `DaoYuan Workshop · ` candidate. In a session scope, a candidate that is neither the primary book nor bound to the current character comes from `loadWorldInfo`. A warm `worldInfoCache` answers without HTTP; a miss fetches the book once and caches it for later scopes. Only control entries are projected and copied. If a cached Binding claims the current character, or cannot be decoded, the candidate is read from persistence before it counts, so a cache can never create ownership. A cache that trails persistence written elsewhere can hide an unbound install or a second owner from a preview. It is therefore not durable orphan or ambiguity coverage, and durable scopes never use it. `loadWorldInfo` requests cannot be aborted, so scopes join an in-flight load of the same book; nothing is retained after it settles. `/api/worldinfo/list` is not a cheaper source, because it parses every book.

Every read resolves the current character from the loaded session, so a missing character fails as `character-unavailable`. A character SillyTavern has not fully loaded (`shallow`) uses its durable reads. Session reads copy raw values before returning them, keep unknown Regex fields, and never use Helper's projected Regex getter. Session values hold for the scope that read them and invalidate with it.

Session values describe what this Tavern page uses. They are not durable evidence. Unsaved bindings, duplicate or malformed `charLore` records, unsaved Regex edits, and changes from another tab or device stay invisible until a durable scope reads persistence. Durable scopes keep rejecting those disagreements. Mutations still check their own durable preconditions before writing.

When a host-read deadline expires, its timeout carries bounded request timing from the scope: at most 16 requests, pending first, each with its endpoint kind, phase (`awaiting-response`, `reading-body`, `settled` or `failed`), elapsed time and response time. A `loadWorldInfo` load counts as a `worldbook` request; it has no response phase, so it stays `awaiting-response` until it settles. The timing contains no names, bodies, headers, settings, card text or chats.

## Cancellation

Each shared request owns an abort controller. A consumer that passes a wait signal holds a lease until its wait ends. When a host-read deadline expires, that consumer's lease ends. The request is aborted only if no other lease remains, so a request still needed by another consumer keeps running. A consumer without a signal, such as a historical adapter, holds its lease until the request settles. A request abandoned by every consumer is restarted for a later consumer in the same scope. A request that failed stays failed for that scope.

The capture closes its scope when it finishes, whether it succeeded or failed. Closing aborts whatever is still pending. A cancelled or invalidated controller session also closes its active capture scopes. The exception is a running apply mutation: its readback continues so the outcome stays known. Mutations never receive a scope or a signal. An expired wait never aborts or retries a write. Aborting stops client transfer and parsing; it does not prove that SillyTavern stopped handler work that had already started. The `host-operation-timeout` classification, bounded candidate concurrency and fresh retry scopes are unchanged.

Bootstrap closures and parent controllers can outlive one another. New consumers use the old path when an old bridge lacks the optional capability; old consumers retain existing methods on a new bridge. Read options, the wait signal and the scope's `close` are optional capabilities. Older bridges ignore the extra argument and lack `close`; newer bridges serve calls that carry no options. Validate capability function shapes from `unknown`, and validate data at existing boundaries. No JSON/message/schema or durable version changes are involved.

Do not introduce TTLs, cross-capture caches, mutable global scopes, a second state machine or dependencies. Allow separate safety stages to perform independent reads.
