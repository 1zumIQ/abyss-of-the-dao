# Workshop Tavern capture read scopes

Each complete capture and runtime-entity capture creates its own optional synchronous owner-bridge read scope. Lazily share one settings read, one character response per avatar and one Promise per worldbook name within that invocation. The settings read keeps only the Worldbook names and the saved additional links, because the settings string and presets can take hundreds of megabytes. Damaged settings leave the names readable and fail only a reader of the links. Concurrent and sequential consumers reuse the same raw result while their existing decoders, fingerprints, unknown-field handling and current-character synchronization checks still run.

Installation maintenance reads saved additional links from the shared settings read and primary links from the persisted roster. A scope with `loadWorkshopCharacterRoster` loads that roster first, so a complete row for the current avatar also supplies its bindings and extensions. A missing or shallow current card, a row without `data`, or an unavailable roster requires an addressed character read. Older scopes omit this optional capability and keep the addressed read.

The roster and all batches of missing card lookups share one host read budget. The current card's bindings and the intervening Worldbook scan keep their own deadlines. If the roster times out, the link scan starts no further card requests. If the remaining time runs out during a batch, the scope cancels pending lookups. Incomplete coverage retains known links and the first failure for the inspection notice. These reads never refresh or write the host's character memory. Every inspection opens a fresh scope.

Scopes end with the invocation. New durable captures reread persistence; a failure affects only its own scope. A snapshot never becomes chat content: chat [reads its own session scope](./tavern-runtime-host-operations.md#lifecycle-rules), because a snapshot may be durable and predate a change the host has announced since. This is not an atomic snapshot across Tavern HTTP requests. A current owner offers the optional live `applyWorldbookWrites` capability; an older adapter keeps its uncached owner reads, last-moment preconditions and durable confirmation. A current apply uses one complete durable preflight, Worldbook writes based on that capture, and one fresh complete durable final readback. A successful verified final state seeds runtime content without another immediate read. Preserve separate complete captures before writes and final readbacks.

The bridge factory exposes scopes from `entrypoint/capture-read-scope.ts`, which owns their request sharing, cancellation, freshness and timing. Native writers live in the owner bridge modules listed under [Owner bridge modules](#owner-bridge-modules); both reuse the stateless host readers and projections in `owner-host.ts`, and writers never receive a capture scope. Each write runs as its own [host operation](./tavern-runtime-host-operations.md). A current apply relies on its final capture for durable Worldbook readback. Older adapters keep their per-write reads.

## Freshness

A scope is either `durable` or `session`. Durable is the default, and an older bridge that ignores the option always provides it. Apply preflight and final readback always use durable scopes. Snapshot previews and runtime content refreshes use session scopes. After an apply ends `stale`, or fails after it may have written part of its target, previews use durable scopes until another apply outcome replaces it. A stale session view cannot keep repeating, and a write whose reply was lost is shown as stored rather than planned again; a loaded edit that persistence lacks is refused rather than overwritten.

| Read | Session source | Durable source |
| --- | --- | --- |
| Current bindings | Helper `getCharWorldbookNames('current')`: the loaded card's `extensions.world` and in-memory `charLore` | Loaded bindings compared with `/api/characters/get` and `/api/settings/get` |
| Worldbook names | Helper `getWorldbookNames`, or durable settings when Helper lacks it | `/api/settings/get` |
| Character Regex | The loaded card's raw `extensions.regex_scripts`, the array `RawCharacter.getRegexScripts` returns | The loaded array compared with `/api/characters/get` |
| Worldbook bodies | `/api/worldinfo/get`, except unbound ownership candidates | `/api/worldinfo/get` |
| Unbound ownership candidates | SillyTavern `loadWorldInfo`, confirmed through `/api/worldinfo/get` when a Binding may claim the character | `/api/worldinfo/get` |

Ownership discovery still reads every `DaoYuan Workshop · ` candidate. In a session scope, a candidate that is neither the primary book nor bound to the current character comes from `loadWorldInfo`. A warm `worldInfoCache` answers without HTTP; a miss fetches the book once and caches it for later scopes. Only control entries are projected and copied. If a cached Binding claims the current character, or cannot be decoded, the candidate is read from persistence before it counts, so a cache can never create ownership. A cache that trails persistence written elsewhere can hide an unbound install or a second owner from a preview. It is therefore not durable orphan or ambiguity coverage, and durable scopes never use it. `loadWorldInfo` requests cannot be aborted, so scopes join an in-flight load of the same book; nothing is retained after it settles. `/api/worldinfo/list` is not a cheaper source, because it parses every book.

Durable discovery reads each candidate's complete body once per scope, however many consumers need it. Once the adapter has projected an unbound candidate's controls and no Binding among them can claim the current character, it calls the scope's optional `releaseWorkshopWorldbook(name)`. The scope then forgets that settled body, so a scan of many unrelated books retains only the batch in flight; a later reader of the book downloads it again. The primary book, bound books and possible claimants stay for the content reads that follow. A pending or failed read is never released. No narrower durable read exists in SillyTavern 1.18 or 1.19. `/api/worldinfo/get` takes only a name, reads the whole file, parses it and serializes it whole, all synchronously; `/api/worldinfo/list` parses every book and returns only its name and book-level `extensions`; `loadWorldInfo` and Tavern Helper's `getWorldbook` wrap `/get`. The control-entry projection therefore saves client memory after the response, not transfer, server parsing or client parsing. A book-level marker read through `/list` would be a new persisted ownership record that cannot find installations written before it existed, and a cache reused across captures is excluded below. The minimal capability that would reduce the work is a SillyTavern `/api/worldinfo/get` option that returns only entries whose `comment` matches the control entry names, filtered on the server; that removes transfer and client parsing but not the server's file read and parse.

Every read resolves the current character from the loaded session, so a missing character fails as `character-unavailable`. A character SillyTavern has not fully loaded (`shallow`) uses its durable reads. Session reads copy raw values before returning them, keep unknown Regex fields, and never use Helper's projected Regex getter. Session values hold for the scope that read them and invalidate with it.

Session values describe what this Tavern page uses. They are not durable evidence. Unsaved bindings, duplicate or malformed `charLore` records, unsaved Regex edits, and changes from another tab or device stay invisible until a durable scope reads persistence. Durable scopes keep rejecting those disagreements. A current owner exposes the optional live `applyWorldbookWrites` capability, which the adapter selects for apply Worldbook writes. Those writes carry the preflight capture's expected state instead of opening owner read scopes: a managed replacement gets the captured `rawFingerprint`, while an enabled-state switch parses its serialized raw JSON, applies the `disable` changes to the whole raw book and preserves fields Workshop does not model. Existing-book replacements rely on the durable preflight and final comparison. Before creating a managed book, the writer rereads the durable name index to reject names that differ only by case or accents. Character Regex and script writers keep their dedicated durable activation checks. An older adapter keeps its uncached owner reads, last-moment preconditions and durable confirmation.

On a stock first install with a new book, five settings reads cover six checks.

| Read | Purpose |
| --- | --- |
| Durable preflight | Compare the current bindings and index with the prepared plan before any write. |
| Before creation | Reject a name collision introduced during the intervening character and primary-book writes. The native edit endpoint can overwrite a file. |
| After creation | Reload the page's Worldbook list so the native UI can select the new book. |
| Before binding | Read settings again and check every persisted binding against the live rows before the whole-file save. |
| After the settings save | Confirm the target and the other characters' rows. These settings begin the final durable capture. |

The binding step refreshes the list when a new name is missing. A stale
list can still trigger a [second lookup](./tavern-runtime-host-operations.md#tavern-frame).
Another tab can save links through the native UI while the list downloads.
Those saves bypass this page's observer and the Workshop reservation. After
the reload, the owner starts a new write check and reads settings independently.
A local save that finished during the refresh is part of that fresh snapshot.
A save already pending at admission blocks a stock binding. When a local
settings save crosses the read or the IndexedDB claim, the owner waits for
its receipt under the host read deadline and rereads settings once while
holding the claim. Every binding row must still match. A lost response,
a changed row or another overlapping save prevents submission. The binding
setter is never replayed.
Standalone creation and hosts without a list reader keep the best-effort refresh.

Binding is the last apply write. Only its matching post-save read with a
settled native receipt can supply the index and decoded binding rows to the
first final capture. A one-use identity keeps those fields inside the owner
and drops the rest of the settings and presets. A pending or intervening
observed write, an older bridge, a repair or a retry takes a fresh read.
The final capture still checks live bindings and fetches the card and books
from persistence. The preflight response never crosses a write.

Preview, runtime observation and final verification project the entries
without retaining a serialized copy of the whole Worldbook. A current adapter
asks `readWorkshopWorldbookSnapshot` for a `shape`: `entries` lends it the
scope's raw book, which it only serializes or validates at once, and
`fingerprint` also skips the entry projection. A call without a shape, from an
older adapter, still gets a detached raw book and every entry. Apply preflight
still rereads every required book and captures the raw write precondition,
including host-only fields, for each book the plan will change.
Maintenance keeps its independent complete fingerprints.

Final capture independently rereads the persisted books after the [native save](./workshop-tavern-host-contract-failure-ownership.md#worldbook-mutation-reads) acknowledges the submitted document. The final readback confirms the entries the apply planned to change; it cannot detect an edit made elsewhere to another entry of the same primary Worldbook between preflight and the save. An enabled-state switch saves the whole book built from the preflight copy, so such an edit is replaced and the apply still succeeds. This window, from the preflight until the primary-Worldbook save that follows the Regex and script writes, is accepted: closing it needs a full Worldbook read before each write, which the last rule of this specification excludes.

On HTTP(S) loopback, the Runtime requests uncompressed responses for
`/api/characters/get`, `/api/settings/get` and `/api/worldinfo/get`.
[Fetch](https://fetch.spec.whatwg.org/#http-network-or-cache-fetch) supplies
`Accept-Encoding: identity` for `Range: bytes=0-`. The server
[ignores the range on POST](https://www.rfc-editor.org/rfc/rfc9110.html#section-14.2)
and sends the full document. A 206 response cannot serve as evidence.
This skips compression work after SillyTavern records `X-Response-Time`
at the cost of more bytes on loopback. Remote hosts keep compression. See the
[host measurements](../../../packages/tavern-runtime/e2e/README.md#loopback-response-compression).

When a host-read deadline expires, its timeout carries bounded request timing from the scope: at most 16 requests, pending first, each with its endpoint kind, phase (`awaiting-response`, `downloading-body`, `reading-body`, `settled` or `failed`), elapsed time and response time. The Owner reads each body as a stream, so a request that has its headers is `downloading-body` until the last byte arrives. It also reports the declared `content-length`, the `content-encoding` (a plain token such as `gzip`, otherwise `other`), SillyTavern's `X-Response-Time` as `serverMs` (how long its handler ran before answering, which separates server work from waiting around it), the bytes received, and the times of its last chunk, finished download and finished parse, all as offsets from the request start. Parsing is synchronous, so no phase can observe it; its duration is `parsedMs - downloadedMs`. A response without a body stream cannot be split and stays `reading-body` without those fields. The timeout also reports `timerLagMs`, how late the deadline timer fired: a blocked page delays it, so a small value means the page was responsive while the bytes stalled. The page-facing failure evidence keeps its earlier row shape and reports `downloading-body` as `reading-body`. A `loadWorldInfo` load counts as a `worldbook` request; it has no response phase, so it stays `awaiting-response` until it settles. The timing contains no names, bodies, request headers, settings, card text or chats, only those three response headers.

## Cancellation

Each shared request owns an abort controller. A consumer that passes a wait signal holds a lease until its wait ends. When a host-read deadline expires, that consumer's lease ends. The request is aborted only if no other lease remains, so a request still needed by another consumer keeps running. A consumer without a signal, such as a historical adapter, holds its lease until the request settles. A request abandoned by every consumer is restarted for a later consumer in the same scope. A request that failed stays failed for that scope.

The capture closes its scope when it finishes, whether it succeeded or failed. Closing aborts whatever is still pending. A cancelled or invalidated controller session also closes its active capture scopes. The exception is a running apply mutation: its readback continues so the outcome stays known. Mutations never receive a capture scope, and the write call itself never receives a signal. The write scope owns dedicated character and binding confirmation reads, the managed-book creation index read, TauriTavern's pre-submission flush wait, and legacy owner reads. The binding deadline covers its required list refresh. Standalone list and editor refreshes remain best-effort. An expired wait never aborts or retries a write. Aborting stops client transfer and parsing; it does not prove that SillyTavern stopped handler work that had already started. The `host-operation-timeout` classification, bounded candidate concurrency and fresh retry scopes are unchanged.

The parent-owned background content attempt also owns its read lifetime. Replacing
the attempt, invalidating it at mutation start, replacing the bridge, or uninstalling
immediately cancels its session scope. Merely discarding the stale result is
insufficient: superseded downloads otherwise keep HTTP/1.1 connections occupied
until completion or the host deadline, delaying foreground captures. Public content
waiters follow the newest attempt; expected supersession is not a reported read
failure. A legacy bridge without cancellation still cannot publish stale content or
advance from ownership discovery to primary/managed content reads after cancellation,
although its active discovery and host calls may continue. The [transport regression](../../../packages/tavern-runtime/e2e/README.md#background-refresh-transport-regression)
exercises the actual browser connections.

Bootstrap closures and parent controllers can outlive one another. New consumers use the old path when an old bridge lacks the optional capability; old consumers retain existing methods on a new bridge. Read options, the wait signal, the snapshot `shape`, the scope's `close` and `releaseWorkshopWorldbook`, and `applyWorldbookWrites` are optional capabilities. Older bridges ignore the extra argument, lack `close` and use their durable-confirmed writers; newer bridges serve calls that carry no options. Validate capability function shapes from `unknown`, and validate data at existing boundaries. No frame/message, JSON schema or durable version changes and no deployment change are involved.

Do not introduce TTLs, cross-capture caches, mutable global scopes, a second state machine or dependencies. Keep the durable preflight and final readback separate; do not reintroduce per-write full Worldbook reads in the current apply path.

## Owner bridge modules

`createWorkshopTavernOwnerBridge` in `entrypoint/owner-bridge.ts` composes the bridge: it probes host capabilities, builds the shared stores and assigns the live ABI methods. The table below is the target layout: each owner-operation family moves into its own module beside the factory, so a change to one family neither reads nor re-verifies the others. Only `owner-host-state.ts` exists today; every other family still lives in the factory.

| Module | Owns | Status |
| --- | --- | --- |
| `owner-write.ts` | Mutation conflict and not-submitted errors, `runOwnerWrite`, `readForWrite` and the persisted-JSON copy every writer shares | Planned |
| `owner-character-editor.ts` | Character editor and memory synchronization shared by Regex and Script writes | Planned |
| `owner-character-regexes.ts` | Character Regex mutation parsing, the write and its persistence and session confirmation | Planned |
| `owner-character-scripts.ts` | Character Script mutation parsing, the Tavern Helper collection write, editor synchronization and script execution state | Planned |
| `owner-worldbooks.ts` | Worldbook replace, entry enablement, detach and delete, with save confirmation and list reloads | Planned |
| `owner-character-bindings.ts` | Additional and primary Worldbook binding writes and their settings confirmation | Planned |
| `owner-host-state.ts` | Regex execution and preset state, the character-pool generation read and scan input, and generation and World Info event hooks | Exists; the event hooks still live in the factory |

A family module exports only what the factory or another family calls. Moving code between these modules never changes a bridge method name, its presence probe, an error's `code`/`owner`/`reason`, or the synchronous span of a check-then-act sequence. Only a separate, reviewed change may alter those.

The planned modules land one phase per module, each passing the unchanged owner-bridge suites.
