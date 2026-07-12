# Applause System Review Todo

Status: completed implementation record
Source: full applause-system review on 2026-07-11
Scope: confirmed and implemented optimization items from that review and its
Redis cost follow-up.

This file records the original review findings and their completed resolution. Keep
`docs/applause-counter-spec.md` and `docs/applause-counter-operations.md`
synchronized with any changed runtime or cost contract.

## 1. Correct sliding-window `Retry-After`

- Priority: P1
- Status: DONE
- Current issue: `consume_sliding` returns the next bucket boundary whenever a
  request is denied. After crossing that boundary, the previous bucket can
  still contribute enough weighted usage to deny the request again. The first
  response can therefore advertise a retry time that is too short, while the
  next denial can cache a cooldown that is much longer than necessary.
- Cost and UX impact:
  - A client can resume when the server will still reject it, creating another
    Function invocation and Redis evaluation.
  - The second rejection can disable writes for nearly a full `10s`, `10min`,
    or `24h` bucket even when only a small amount of additional decay is needed.
  - Count atomicity is not affected, but availability and overload behavior are.
- Key files:
  - `src/server/applause/write-script.ts`
  - `src/server/applause/store.ts`
  - `src/server/applause/store.test.ts`
  - `src/server/applause/store.provider.test.ts`
- Target direction:
  - For every denied sliding window, calculate the earliest timestamp at which
    `current + previous * remainingWeight + increment <= limit` can hold.
  - Return the maximum required wait across all denied source windows.
  - Keep fixed-window global limits on their existing bucket-reset semantics.
  - Continue using Redis `TIME`; do not introduce application wall-clock input.
- Acceptance criteria:
  - A request made after the returned `Retry-After` is not immediately rejected
    solely because of the same unchanged sliding-window state.
  - Tests cover denials immediately before and after bucket boundaries for
    `10s`, `10min`, and `24h` windows.
  - Tests cover known and shared-unknown source limits, including a small
    increment after a nearly exhausted previous bucket.
  - Multiple simultaneous source denials still return the longest necessary
    wait.
  - Existing atomic write, conservative accounting, and no-retry guarantees
    remain intact.

Resolution (2026-07-11):

- Added exact first-admissible-millisecond calculation for both current-bucket
  decay and the two-bucket `current + increment > limit` case.
- A source denial now recomputes the next admission across the request window
  and all three delta windows after conservative accounting, then returns the
  longest wait. Global fixed windows retain bucket-reset semantics.
- Split client read/write cooldown caps: GET remains `86,400s`; POST supports
  up to `172,800s`, matching the worst `24h` two-bucket wait and source TTL.
- Deterministic tests cover `10s / 10min / 24h`, known/unknown, both sides of a
  bucket boundary, equality, longest-window selection, and `T-1 / T` behavior.
  The opt-in real-Upstash contract also verifies the two-bucket result against
  Redis `TIME`.

## 2. Remove the applause core from unrelated initial page bundles

- Priority: P2
- Status: DONE
- Current issue: the root layout mounts `ApplauseProvider`, which imports the
  full client store and permanent character registry. Pages without an applause
  consumer do not issue API requests, but still download and parse the shared
  applause state machine.
- Measured baseline: the existing local production output contains an applause
  core chunk of approximately `45.6 KB` minified / `13.2 KB` gzip. Treat this as
  a comparison baseline rather than a permanent size contract.
- Cost and performance impact:
  - Unrelated pages pay client-transfer, parse, and initialization cost.
  - Registry growth increases this shared cost even when the current route
    cannot show an applause surface.
- Key files:
  - `src/app/layout.tsx`
  - `src/components/ApplauseProvider.tsx`
  - `src/applause/client-store.ts`
  - `src/applause/client-response.ts`
  - `src/applause/registry.ts`
  - `data/applause-character-registry.json`
- Target direction:
  - Keep a stable document-wide store so gallery cards, standalone detail, and
    intercepted modal surfaces continue sharing state.
  - Defer loading the network/state-machine implementation and registry until
    the first applause consumer appears, or introduce an equivalently small
    root shell with a lazily loaded core.
  - Do not simply move the Provider into one page subtree if that breaks modal
    slot ownership, route transitions, or same-document de-duplication.
  - Keep embed iframes isolated as independent browser documents.
- Acceptance criteria:
  - A route with no applause consumer does not download the full applause core
    or character registry in its initial client chunks.
  - The first consumer can initialize without losing the first click or
    producing duplicate GET/POST requests.
  - Gallery, standalone detail, normal modal, and embed behavior retain their
    current sharing boundaries.
  - Weekly and lazy full-ranking GET de-duplication still pass under rapid
    route transitions and concurrent consumer mounts.
  - Record before/after minified and compressed chunk sizes from a fresh
    production build.

Resolution (2026-07-11):

- Kept document ownership in the root layout, but moved the public snapshots
  and Store port into a lightweight contract. The root Provider now starts
  with a stable inert Store and has no runtime import of the core or registry.
- `ApplauseCoreBoundary` installs the real Store once from the actual gallery,
  standalone-character, and character-modal consumer trees. The Store remains
  attached across route transitions; intercepted modals share it, while embed
  iframes remain isolated by their separate browser documents.
- Strict Mode and concurrent-boundary tests verify one installation; weekly
  and lazy full-ranking GET de-duplication, optimistic click, modal, gallery,
  standalone, and embed-oriented component tests remain green.
- Fresh production build comparison:
  - before shared core: `45,553B` minified / `13,280B` gzip / `11,126B` Brotli;
  - after consumer core: `42,881B` minified / about `12,528B` gzip / about
    `10,622B` Brotli per consumer route;
  - lore, fortunes, changelog, and migrate manifests reference no core/registry
    chunk; gallery, standalone character, normal modal, changelog modal, and
    embed character manifests each reference exactly one consumer core chunk.

## 3. Use cached Lua execution without weakening no-retry safety

- Priority: P2
- Status: DONE
- Current issue: every POST calls `redis.eval(APPLAUSE_WRITE_SCRIPT, ...)`, so
  each batch sends the roughly `10 KB` Lua source to Upstash again.
- Cost and performance impact:
  - Repeated script transfer increases Function-to-Upstash bandwidth, request
    serialization work, and latency.
  - The waste scales with POST batch count rather than applause delta count.
- Key files:
  - `src/server/applause/runtime.ts`
  - `src/server/applause/store.ts`
  - `src/server/applause/write-script.ts`
  - `src/server/applause/store.test.ts`
  - `src/server/applause/store.provider.test.ts`
  - `docs/applause-counter-spec.md`
  - `docs/applause-counter-operations.md`
- Target direction:
  - Evaluate `Redis.createScript(APPLAUSE_WRITE_SCRIPT).exec(keys, args)` so a
    warm script uses `EVALSHA` and only an explicit `NOSCRIPT` response falls
    back to `EVAL`.
  - Create and reuse the script wrapper with the lazy Redis runtime services;
    do not construct it for every request.
  - Treat `NOSCRIPT` as proof that the rejected `EVALSHA` did not apply the
    write. No other error may trigger a second write request.
  - Update the specification and operations cost wording to distinguish one
    external Redis command/request from commands executed internally by Lua.
- Acceptance criteria:
  - Warm writes send `EVALSHA` without the full Lua body.
  - An explicit `NOSCRIPT` performs exactly one safe fallback `EVAL`, returns
    one applied result, and primes later `EVALSHA` calls.
  - Timeout, abort, network failure, malformed response, and operational Redis
    errors never fall back or replay the write.
  - The existing `2s` Redis deadline, zero SDK retry configuration, atomic
    count update, and result validation remain unchanged.
  - Provider-contract coverage verifies concurrent accumulation and a script
    cache-miss path without leaving temporary keys behind.
  - Capture before/after request-body bytes and latency so the optimization is
    justified by measured results.

Resolution (2026-07-11):

- Runtime creates one reusable `Redis.createScript(...)` object and a narrow
  write executor. Warm writes call `evalsha`; only an `UpstashError` whose text
  begins with the explicit `NOSCRIPT` token can call one fallback `eval`.
- The implementation intentionally does not call SDK `exec()`: installed
  `@upstash/redis@1.38.0` falls back when any Error message merely contains the
  `noscript` substring, which is weaker than this system's no-replay contract.
- The cold pair shares one operation-scoped `2s` AbortSignal through
  `AsyncLocalStorage`; SDK retries and auto-pipelining are both disabled.
- Unit tests cover warm execution, explicit cache miss, timeout, abort, network,
  operational Redis errors, malformed results, and fallback failure. The real
  provider contract verifies one cache-miss EVAL, subsequent EVALSHA, atomic
  accumulation, and exact temporary-key cleanup.
- Eight alternating real-provider samples for a one-character batch measured
  `12,987B → 373B` request bodies (`-12,614B / -97.13%`) and median latency
  `70.42ms → 60.91ms` (`-9.51ms / -13.50%`). Latency is a point-in-time network
  measurement, not an SLA.

## 4. Fold the global limiter into the counts Hash

- Priority: P1
- Status: DONE

Resolution (2026-07-11):

- Replaced the three-key script model with counts Hash plus source limiter.
  Global minute bucket, writes, and deltas now use three numeric `_:rl:*`
  reserved fields in the existing `v2` Hash; historical character counts do
  not move and source state retains its `48h + 1s` TTL.
- One `HMGET` reads global metadata plus all batch count fields, and the final
  `HSET` writes metadata plus all validated counts. The batched preflight is
  retained and `HINCRBY` remains prohibited.
- Warm success falls from `8` to `6` Upstash command-cost units while remaining
  one external `EVALSHA` request. Persisted rejection paths remain conservative
  and do not claim an artificial command reduction.
- Unit and real-provider tests cover the two-key structure, global request and
  delta denials, current-bucket corruption, stale-bucket recovery, legacy-key
  retirement-sentinel isolation, concurrent accumulation, and zero partial
  character writes. The rollout keeps that invalid legacy value without TTL so
  superseded three-key deployments permanently fail closed instead of silently
  resuming against a split limiter. A dry-run-by-default migration CLI invokes
  the canonical helper and verifies the exact value plus `PTTL = -1` before the
  maintenance window can resume writes.

## 5. Share ranking snapshots through Vercel Runtime Cache

- Priority: P1
- Status: DONE

Resolution (2026-07-11):

- Added a typed Runtime Cache adapter and ranking snapshot service between the
  Route Handlers and Redis repository. Versioned weekly/full keys include the
  environment, schema, active-registry fingerprint, and period IDs.
- The 2026-07-12 Top N contract superseded cross-shape projection. Weekly and
  full entries now remain independent and each same-shape period miss
  singleflights. A weekly miss sends one HMGET against the shared counts Hash,
  with current-week fields followed by previous-week fields; a full miss sends
  one five-dimension HMGET.
  Already-dispatched reads remain non-cancelable.
- Cached values retain their original authority time and are strictly parsed.
  Runtime reads are best effort and writes run through Next.js `after()`, so
  cache failure never delays the response or converts a successful Redis read
  into API failure.
- Runtime and CDN caching share one `15s`/period-boundary budget. Dynamic CDN
  TTL plus `X-Applause-Origin-Age` prevents either server or client from
  resetting freshness when a Runtime entry is returned through a fresh CDN
  response.
