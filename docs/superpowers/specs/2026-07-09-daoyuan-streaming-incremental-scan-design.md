# Daoyuan term widget streaming incremental scan design

Status: reviewed; locked for implementation
Date: 2026-07-09
Review: 2026-07-09 grill-me amendments applied

This spec is the source of truth for refactoring the Daoyuan Tavern term widget from per-token full-root rescans into a durable incremental streaming highlight pipeline. If implementation details conflict with this document, update the spec first or stop for product clarification.

This is a structural refactor, not a patch around the existing scanner. The implementation must prefer small, testable modules with explicit contracts over hidden DOM state or one-off event fixes.

This document supersedes the streaming scan details in:

- `docs/superpowers/specs/2026-07-05-daoyuan-tavern-term-widget-embed-design.md`
- `docs/superpowers/specs/2026-07-09-daoyuan-scan-rules-design.md`

The loader injection model, `scanRules` contract, term index ownership, popover behavior, and iframe embed behavior still apply. This document owns the streaming/highlight runtime architecture, state model, and DOM write semantics.

## Background

The current widget stream path is only partially incremental.

What already exists:

- One-line loader import still works in Tavern / JS-Slash-Runner.
- The runtime already scopes work to eligible `.mes_text` roots instead of scanning the whole document.
- The matcher itself is already relatively cheap for the current term set.
- `MutationObserver` work is already limited to affected roots.

What is still wrong:

- On `STREAM_TOKEN_RECEIVED`, the runtime clears the processed marker on the latest eligible root and re-runs a full root scan.
- Cross-event behavior is therefore still `latest message root -> full TreeWalker -> full text-node rematch`.
- Tavern rewrites `.mes_text` during streaming, so the widget loses previously inserted `<dao-term>` nodes and redoes work repeatedly.
- With `stream_fade_in` enabled, Tavern may additionally wrap text in transient `span.text_segment` nodes via `morphdom`, which means the visible DOM shape changes even when the visible text meaning does not.

The user request is not a local patch. The requested outcome is:

- true tail increment across stream ticks
- explicit handling for cross-token terms
- support for rollback and non-pure-append changes
- modern, layered runtime architecture
- dedicated regression coverage for real Tavern stream behavior

## Goals

1. Replace per-token full-root rescans with true incremental tail processing across stream ticks.
2. Keep highlight behavior visible during streaming, not only after generation finishes.
3. Preserve current term-matching semantics unless a later spec intentionally changes them.
4. Preserve current skip rules and assistant-message eligibility rules from the `scanRules` spec.
5. Derive overlap requirements from matcher capabilities instead of hardcoding runtime constants.
6. Key streaming state by `messageId`, not by DOM node identity.
7. Treat Tavern DOM rewrite churn as a first-class constraint and recover cleanly from it.
8. Preserve host-generated semantic HTML wherever possible instead of replacing `.mes_text.innerHTML`.
9. Keep fallback scope limited to the affected message root, never the whole document.
10. Produce a reusable host-agnostic incremental highlight core plus a Tavern-specific adapter.
11. Treat hostile or malformed third-party DOM as expected input and enforce explicit work budgets.
12. Keep persistent highlight state in message-level runtime state, not in root-level DOM processed markers.

## Non-Goals

- Do not change the public loader URL contract.
- Do not change term index ownership or move term data maintenance to Tavern users.
- Do not defer all highlight work until `GENERATION_ENDED`.
- Do not rely on idle timers or guessed debounce windows to decide when a term is stable.
- Do not introduce a second independent DOM write path for streaming versus non-streaming.
- Do not treat `17` or any other concrete overlap value as a runtime constant.
- Do not globally rescan the whole document when one stream tick becomes ambiguous.
- Do not use `data-daoyuan-term-processed` as the core state model for the new pipeline.
- Do not let the Tavern adapter, incremental engine, or DOM applier own each other's responsibilities.

## Host Reality

The implementation must match SillyTavern's actual runtime behavior.

### Event timing

- `STREAM_TOKEN_RECEIVED` fires before Tavern writes the new `.mes_text` HTML.
- `eventSource.emit()` awaits listeners, so heavy DOM work inside the token listener delays Tavern's own DOM write.
- SillyTavern core currently emits `GENERATION_ENDED` from `hideStopButton()` with `chat.length`. For a zero-based final message id `n`, that payload is normally the end-exclusive value `n + 1`; compatible hosts may instead provide `n` directly.
- On the streaming completion path, SillyTavern emits that generation boundary before it awaits `MESSAGE_RECEIVED`. MVU performs its optional second-model analysis from the awaited `MESSAGE_RECEIVED` listener and may rerender the message only after that work completes.
- `GENERATION_STOPPED` does not emit a message id.

### DOM rewrite model

- During streaming, Tavern derives visible message text from cleaned/processed message text, not from the raw stream token payload.
- Tavern rewrites `.mes_text.innerHTML` on each visible update.
- When `stream_fade_in` is enabled, Tavern may split visible text into many `span.text_segment` wrappers before morphing the message DOM.

### Consequences

1. `STREAM_TOKEN_RECEIVED` must not be the direct DOM patch trigger.
2. Raw token text is not the stable matching truth source.
3. DOM identity cannot be the primary streaming state key.
4. Incremental logic must tolerate host-driven wrapper churn without silently changing matching semantics.
5. A generation-end payload is an untrusted message-id hint, not a durable state key.
6. The final visible body must become interactive at the validated generation boundary; post-response work such as MVU must not extend the paint-only phase.

## Chosen Approach

Use one unified `snapshot -> match -> apply` pipeline for:

- initial root highlighting
- non-stream full reconcile
- stream incremental updates
- message-level fallback after rollback or drift

The runtime will be split into nine focused layers:

1. **Matcher capability layer**
   - existing term matcher plus explicit capability metadata
2. **Snapshot policy layer**
   - host DOM to normalized text snapshot and matchable runs
3. **Incremental highlight engine**
   - pure state machine over normalized snapshots and matcher output
4. **DOM applier**
   - idempotent region unwrap/reapply that preserves host HTML as much as possible
5. **Tavern event bridge**
   - Tavern event subscription and cleanup only
6. **Generation finalization target resolver**
   - normalize host end signals against active stream state and live message roots
7. **Message binding resolver**
   - message id discovery and message root resolution only
8. **Snapshot scheduler**
   - after-DOM snapshot batching, fallback orchestration, and final flush
9. **Streaming presentation adapter**
   - transient CSS paint while text is unstable, interactive DOM after finalization

This is the durable refactor line. The existing `dom-scanner.ts` style `TreeWalker + replaceTextNode()` path must no longer remain the long-term final DOM write path for streaming or non-streaming message highlighting.

## Architecture

### 1. Matcher capabilities

The matcher layer must expose capability metadata computed from the normalized term set at construction time.

Required capability shape:

```ts
type TermMatcherCapabilities = {
  maxTermLength: number;
  unstableSuffixLength: number;
  matchingMode: 'longest-non-overlap';
};
```

Rules:

- `maxTermLength` is computed from the actual normalized term list.
- `unstableSuffixLength` is derived from matcher behavior, not hardcoded in widget orchestration code.
- For the current longest-priority, non-overlapping matcher, `unstableSuffixLength` must be `Math.max(0, maxTermLength - 1)`.
- `unstableSuffixLength` means the minimum trailing window whose match result can still change after future append-only text arrives.
- Empty normalized term sets must expose `maxTermLength: 0` and `unstableSuffixLength: 0`.
- The runtime must never embed literal overlap values such as `17`.
- If matcher semantics change later, capability calculation and tests must change with the matcher.

The preferred API is for `createTermMatcher()` to return both matching methods and capabilities.

### 2. Snapshot policy

Introduce a dedicated snapshot-policy module. Suggested file names:

- `src/widget/normalized-text-snapshot.ts`
- `src/widget/text-snapshot-policy.ts`

Responsibilities:

- extract a normalized, scanner-visible snapshot from a root element
- decide which DOM boundaries are transparent versus semantic
- merge transparent wrappers without changing semantic matching rules
- return adapter-owned opaque locators for DOM applier use only

Required output:

```ts
type SnapshotBoundaryKind = 'transparent' | 'semantic' | 'forced-break';

type NormalizedTextSegment = {
  text: string;
  start: number;
  end: number;
  boundaryBefore: SnapshotBoundaryKind;
  boundaryAfter: SnapshotBoundaryKind;
  locator?: unknown; // adapter-owned, opaque to the core engine
};

type MatchableTextRun = {
  id: string;
  text: string;
  start: number;
  end: number;
  segmentIndexes: number[];
};

type NormalizedTextSnapshot = {
  aggregateText: string;
  segments: NormalizedTextSegment[];
  matchableRuns: MatchableTextRun[];
  versionToken: string;
};
```

Rules:

- `aggregateText` and `segments` must live in the same coordinate system.
- `matchableRuns` are the only units passed to the matcher.
- Only `transparent` boundaries may be merged into the same `MatchableTextRun`.
- `semantic` and `forced-break` boundaries must split matchable runs.
- The core engine may read `aggregateText`, segment offsets, and matchable run offsets.
- The core engine must not understand or persist `locator`.
- `versionToken` is adapter-owned and exists only to identify snapshot freshness and reapply drift.
- Snapshot extraction must apply the same `scanRules` skip semantics as root scanning.

### 3. Boundary policy

Boundary policy must be centralized in the snapshot layer, not scattered through scanner and runtime code.

Transparent boundaries:

- adjacent plain text nodes
- `span.text_segment` wrappers from Tavern stream fade-in
- other host wrappers that do not change matching semantics and are explicitly classified as transparent

Semantic boundaries:

- `<br>`
- block boundaries
- links, buttons, code, preformatted content, form fields, and other skipped regions
- semantic markdown boundaries that would change current matching behavior if crossed
- any boundary not explicitly classified as transparent

This preserves current semantics while making stream-fade wrappers non-disruptive.

### 4. Incremental highlight engine

Introduce a pure host-agnostic engine. Suggested file names:

- `src/widget/streaming-highlight-engine.ts`
- `src/widget/incremental-highlight-core.ts`

Required persistent state:

```ts
type SnapshotSummary = {
  aggregateText: string;
  matchableRuns: Array<Pick<MatchableTextRun, 'id' | 'start' | 'end' | 'text'>>;
  versionToken: string;
};

type CommittedTermSpan = {
  runId: string;
  start: number;
  end: number;
  text: string;
  recordId: string;
  candidateIds?: string[];
};

type PendingTail = {
  runId: string;
  start: number;
  text: string;
};

type StreamingMessageState = {
  messageId: number;
  streamingActive: boolean;
  lastSnapshot: SnapshotSummary;
  committedSpans: CommittedTermSpan[];
  pendingTail?: PendingTail;
  lastStableBoundaryByRunId: Record<string, number>;
  lastAppliedVersionToken?: string;
  lastFallbackReason?: string;
  lastSkipReason?: string;
};

type HighlightMessageState = StreamingMessageState;
```

Rules:

- State is keyed by `messageId`.
- DOM `Element` identity is not part of durable state.
- Committed spans are immutable text-coordinate data, not live DOM references.
- Pending unstable text is explicit state, not inferred from DOM wrappers.
- The engine owns append detection, rollback detection, stable-boundary advancement, and final flush decisions.
- The engine must operate within matchable runs and must never match across `semantic` or `forced-break` boundaries.
- The engine never stores node paths, live `Text` nodes, or DOM `Range` objects.

### 5. DOM applier

Introduce a dedicated DOM apply layer. Suggested file names:

- `src/widget/term-region-applier.ts`
- `src/widget/highlight-dom-applier.ts`

Responsibilities:

- apply committed spans to the current host DOM snapshot
- perform DOM-native localized unwrap/reapply
- preserve host-generated semantic DOM wherever possible
- tolerate transparent wrapper churn

Required result shape:

```ts
type ApplyResult =
  | { status: 'applied'; versionToken: string; appliedSpanCount: number }
  | { status: 'reapply-needed'; reason: string }
  | { status: 'fallback-needed'; reason: string };
```

Hard requirements:

- Do not rebuild the full `.mes_text.innerHTML`.
- Do not introduce a second HTML rendering pipeline.
- Before applying a new span set, remove this widget instance's existing `dao-term` wrappers in the affected message root.
- Reapply spans against the current snapshot using DOM `Range`, text-node splitting, or equivalent DOM-native primitives.
- Use snapshot locators only within this boundary layer.
- Use one shared unwrap primitive for reapply, fallback, and uninstall.
- Unwrap must preserve light DOM children and host-generated transparent wrappers; it must not rebuild plain text from `termElement.textContent`.
- If a span crosses a `semantic` or `forced-break` boundary, the applier must reject that span or request message-local fallback instead of flattening the region.
- Widget-owned DOM writes must be marked or scoped so they do not trigger an unbounded rescan loop.

### 6. Tavern event bridge

Introduce a small Tavern event bridge. Suggested file names:

- `src/widget/tavern-event-bridge.ts`

Responsibilities:

- subscribe to Tavern events
- normalize event names and arguments
- expose cleanup handles
- avoid DOM reads and highlight decisions

Required shape:

```ts
type StreamEventBridge = {
  onToken(listener: () => void): Stop;
  onEnded(listener: (signal: { messageIdHint?: number }) => void): Stop;
  onStopped(listener: () => void): Stop;
  onMessageInvalidated(listener: (messageId: number) => void): Stop;
};
```

Rules:

- `messageIdHint` must remain explicitly untrusted at this boundary.
- When Tavern Helper exposes `eventMakeFirst`, the generation-end listener must use it so a slow earlier extension listener cannot postpone the interactive commit. Hosts with only `eventOn` keep the normal subscription fallback.
- The bridge must not subtract one, inspect DOM, or choose the final message. Target resolution belongs to the next layer.

### 7. Generation finalization target resolver

Introduce a dedicated finalization target resolver. Suggested file name:

- `src/widget/generation-finalization-target.ts`

Responsibilities:

- combine the untrusted event hint with the controller-owned active stream id
- recognize both exact-id and end-exclusive-id host contracts
- validate every candidate against a live message root
- fail closed instead of redirecting a missing target into the latest eligible message

Resolution order:

1. exact event hint when it resolves to a live eligible root
2. end-exclusive event hint minus one
3. active stream id as a root-validated recovery candidate only when the host hint is absent or invalid

Exact-root validation disambiguates exact-id hosts from current SillyTavern's
`chat.length` payload without relying on adjacency to cached controller state.
A valid host hint that resolves neither exactly nor end-exclusively must fail
closed; it must not fall back to an unrelated mounted active root. A detached
target must clear its own transient state without hydrating another message.

### 8. Message binding resolver

Introduce a dedicated binding resolver. Suggested file names:

- `src/widget/tavern-message-binding.ts`
- `src/widget/message-binding-resolver.ts`

Responsibilities:

- discover the active stream message id
- resolve a `messageId` to the current eligible message root
- map a message root back to a `messageId` when the host API is absent
- provide a latest-root compatibility fallback without making latest-root stateful

Message id discovery priority:

1. `globalThis.SillyTavern.getContext().streamingProcessor?.messageId`
2. compatible bridge-provided helpers
3. existing latest-eligible-root fallback

This is optional capability probing, not a hard dependency. If the direct `SillyTavern` API is absent, the adapter must continue using the current bridge and DOM fallback path.

Required shape:

```ts
type MessageBindingResolver = {
  activeStreamingMessageId(): number | undefined;
  rootForMessageId(messageId: number): Element | undefined;
  latestEligibleRoot(): Element | undefined;
  messageIdForRoot(root: Element): number | undefined;
};
```

Rules:

- `latestEligibleRoot()` is only a compatibility fallback when no message id can be discovered.
- Once a message id is discovered for a fallback root, runtime state must migrate to `messageId`-keyed state.

### 9. Snapshot scheduler

Introduce a snapshot scheduler. Suggested file names:

- `src/widget/highlight-snapshot-scheduler.ts`
- `src/widget/streaming-highlight-controller.ts`

Responsibilities:

- receive events from the event bridge
- use the message binding resolver to identify affected message roots
- batch after-DOM snapshot extraction
- de-duplicate work per message id
- drive incremental advance, full reconcile, reapply, and final flush

Required shape:

```ts
type SnapshotScheduler = {
  requestAfterDomCommit(messageId: number, reason: string): void;
  requestReconcile(messageId: number, reason: string): void;
  requestFinalFlush(messageId: number): void;
  requestRootReconcile(root: Element, reason: string): void;
  dispose(): void;
};
```

> **Errata (2026-07-09):** `markStreaming` / `clearStreaming` were removed from the scheduler API. Stream bookkeeping lives on the controller (`activeStreamingMessageId` + `state.streamingActive`). The scheduler only batches after-DOM / reconcile / final-flush work.

Rules:

- `STREAM_TOKEN_RECEIVED` must call bookkeeping and schedule after-DOM work only.
- The canonical streaming snapshot trigger is the affected message root's committed DOM change, observed through root-scoped mutation scheduling or an equivalent host DOM-commit signal.
- `MutationObserver` is therefore part of the primary streaming timing model, not merely an emergency fallback.
- Event handlers must not patch `.mes_text` directly.

## `dao-term` component refactor

`dao-term` must be refactored to support region lifting without flattening content.

Current behavior is not sufficient because the component renders from `this.textContent`.

The new contract must be:

- `dao-term` is a semantic host for the lifted region
- visible content remains in light DOM
- shadow DOM provides interaction chrome through an internal button plus `<slot>`
- focus behavior may still use an internal button proxy
- accessibility labeling may derive from normalized visible text, not from rebuilding text-only shadow content

This change is required so the DOM applier can wrap transparent wrapper regions without destroying their content model.

## Unified Pipeline

The final architecture must use one highlighting pipeline for both full reconcile and stream increment.

That pipeline is:

1. extract normalized snapshot
2. advance or rebuild committed spans
3. apply committed spans to host DOM

The old scanner model may remain temporarily as a migration shim, but the end-state design is one coordinate system, one boundary policy, and one DOM write contract.

## Stream State Progression

### Token event handling

`STREAM_TOKEN_RECEIVED` must:

- mark the relevant `messageId` as actively streaming
- update stream bookkeeping only
- schedule after-DOM snapshot processing for that message id when it can be resolved
- not directly patch `.mes_text`

Reason:

- Tavern has not yet written the new DOM when the token event fires.

The post-token snapshot must be driven by the message root's committed DOM change, not by the raw token event. If the message id is temporarily unknown, the adapter may use the latest eligible root as a compatibility fallback, but it must migrate to message-id state as soon as an id can be resolved.

### Snapshot-driven incremental update

After Tavern writes the new DOM, the adapter obtains a new `NormalizedTextSnapshot`.

If each changed matchable run is a pure append of its previous run text and run boundaries are compatible, the engine uses incremental processing:

1. Compute the unstable suffix length from matcher capabilities.
2. Retain committed spans fully outside the overlap window.
3. Re-run matching only over the overlap window plus newly appended text.
4. Commit only matches that end before the new stable prefix boundary.
5. Leave the trailing unstable suffix uncommitted until enough text arrives or the stream finalizes.

Only the terminal matchable run may keep an unstable suffix: future right-appends
can extend that run. Every preceding run is already closed by a semantic or
forced boundary, so matches through its end must commit during streaming instead
of waiting for final flush. If run partitioning changes incompatibly, the normal
message-local full reconcile rule applies.

Retained spans that also appear inside the overlap rematch window must not consume
the accepted-match budget twice. The engine may reserve duplicate allowance for
that window, but the final committed span set must still respect the configured
per-message match cap.

This is the true tail increment behavior.

### Final flush

The validated `GENERATION_ENDED` signal is the canonical final flush trigger. Its raw payload must first pass through the generation finalization target resolver.

On final flush:

- the engine re-evaluates the remaining unstable suffix
- all remaining valid matches may commit
- stream state for that message becomes inactive
- the CSS Custom Highlight paint is cleared and interactive `dao-term` DOM is committed before awaited post-response work such as MVU completes

### Stop handling

`GENERATION_STOPPED` is not the primary commit signal.

It may:

- clear adapter-local active-stream bookkeeping
- request a best-effort reconcile for the currently tracked message if one exists

It must not replace the validated `GENERATION_ENDED` boundary as the canonical final flush contract.

## Fallback Model

Fallback must stay message-local.

### Full reconcile triggers

If any of the following happen, the runtime must fall back to a full reconcile of the affected message root only:

- snapshot text or matchable run text is not a pure append of the previous snapshot state
- snapshot extraction detects incompatible boundary drift
- explicit message-level events such as `MESSAGE_UPDATED`, `MESSAGE_EDITED`, or `MESSAGE_SWIPED`
- adapter cannot confidently bind the incoming stream update to the expected message root
- DOM applier cannot safely map committed spans back into the current snapshot
- a safety budget is exceeded for snapshot extraction, matching, or DOM application

### Fallback behavior

Full reconcile means:

- rebuild committed spans from the current full snapshot matchable runs
- reapply to the current root only
- update stored state to match the rebuilt snapshot

It must never mean rescanning the entire document.

## DOM Apply Semantics

The DOM applier must preserve host semantics as much as possible.

Preferred behavior:

- lift a matched region into a single `dao-term` host
- keep transparent wrapper content inside the host as slotted/light DOM content
- avoid flattening the region to a newly generated plain text string

This preserves:

- Tavern's existing markdown structure
- Tavern's `stream_fade_in` wrapper content where it is semantically transparent
- host-generated link/code semantics outside the matched region

## Safety Budgets

The new pipeline must keep the old bounded-scanning safety posture and extend it across snapshot extraction and DOM application.

Required budget shape:

```ts
type HighlightSafetyBudget = {
  maxSegmentsPerSnapshot: number;
  maxCharactersPerSnapshot: number;
  maxMatchesPerMessage: number;
  maxApplyOperationsPerMessage: number;
};
```

Rules:

- Snapshot extraction must enforce segment count and character count limits.
- Matching must continue to support `maxMatches` and respect the message-level match budget.
- DOM application must enforce an operation budget for wrapper removal, range splitting, and wrapper insertion.
- Budget overflow must degrade or skip the affected message root only.
- Debug mode may expose `lastFallbackReason` or `lastSkipReason`; normal mode should fail closed without interrupting the host page.
- Safety tests must cover large text, many text nodes, many transparent wrappers, deep hostile nesting, and pre-existing widget wrappers.

## Compatibility Rules

This refactor must preserve:

- existing `scanRules` root/skip behavior
- assistant-message eligibility logic
- popover and embed behavior
- widget-owned transient UI filtering
- uninstall unwrap behavior

It may refactor module boundaries aggressively, but it must not widen matching across semantic DOM boundaries unless a later spec explicitly changes that contract.

### Processed marker compatibility

The new pipeline must not use root-level `data-daoyuan-term-processed` as core state.

Rules:

- `data-daoyuan-term-processed` may remain only for the old `dom-scanner.ts` migration shim or a temporary non-streaming compatibility path.
- Streaming and full reconcile decisions must come from `HighlightMessageState` / `StreamingMessageState`, snapshot versions, safety budgets, and scheduler state.
- DOM attributes may still record widget ownership, for example `data-dao-widget-id`, when needed for unwrap and widget-owned mutation filtering.
- Once the old scanner path is retired, `data-daoyuan-term-processed` should leave the primary runtime path.

## Testing Requirements

This work is incomplete unless all four verification layers exist.

### 1. Snapshot policy tests

Snapshot tests must cover:

- transparent run merging
- semantic and forced-break run splitting
- `span.text_segment` as transparent Tavern stream-fade structure
- `<br>`, links, buttons, code, preformatted content, form fields, and skipped regions as non-crossable boundaries
- snapshot budget overflow and degraded/skip results

### 2. Incremental engine tests

Pure engine coverage must include:

- append-only growth
- `境界` -> `境界体系`
- `广寒` -> `广寒宫圣女`
- rollback / text shortening
- matchable run changes
- same-text DOM drift requiring reapply
- messageId-keyed state
- pending unstable tail state
- final unstable suffix flush on `GENERATION_ENDED`

### 3. DOM applier tests

DOM applier coverage must include:

- idempotent unwrap/reapply
- light DOM slot content preservation
- transparent wrapper lifting into one `dao-term`
- semantic boundary rejection
- uninstall unwrap preserving children instead of flattening to text
- widget-owned mutation filtering
- DOM apply budget overflow

### 4. Tavern adapter and browser fixture tests

Widget/runtime tests must cover:

- `messageId`-keyed state
- `SillyTavern.getContext().streamingProcessor?.messageId` priority
- `STREAM_TOKEN_RECEIVED` bookkeeping without direct DOM patch
- after-DOM mutation scheduling before snapshot extraction
- `MESSAGE_UPDATED`, `MESSAGE_EDITED`, `MESSAGE_SWIPED`
- `GENERATION_ENDED`
- exact-id and end-exclusive `chat.length` generation-end payloads
- CSS paint becoming interactive DOM before a delayed MVU-style post-response rerender
- `GENERATION_STOPPED`

Playwright coverage must simulate real Tavern-like behavior, including:

- repeated `.mes_text` DOM rewrites
- cross-token term completion
- stream fade wrappers with `span.text_segment`
- non-pure-append rollback
- visible streaming highlight before generation end

## Migration Notes

Implementation may land in steps, but the architectural direction is fixed:

1. add matcher capabilities
2. add normalized snapshot policy with matchable runs and safety budgets
3. add pure incremental engine
4. add idempotent DOM applier and shared unwrap primitive
5. split Tavern integration into event bridge, message binding resolver, and snapshot scheduler
6. route stream and non-stream highlighting through the new pipeline
7. retire the old replace-text-node path as the primary write contract
8. remove `data-daoyuan-term-processed` from the primary runtime path

Do not stop at a partial patch that merely caches the latest root or batches token events while preserving the same full-root rescan architecture.
