import {
  advanceHighlightState,
  markHighlightApplied,
  type HighlightAdvanceMode,
  type HighlightMessageState,
} from './incremental-highlight-core';
import {
  applyCommittedSpans,
  collectWidgetTerms,
  unwrapTermElement,
  unwrapWidgetTerms,
  type ApplyCommittedSpansOptions,
  type ApplyResult,
} from './highlight-dom-applier';
import {
  hasWidgetTerms,
  rootMatchesCommittedSpans,
} from './highlight-dom-state';
import {
  createHighlightSnapshotScheduler,
  type SnapshotScheduler,
} from './highlight-snapshot-scheduler';
import {
  DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
  extractNormalizedTextSnapshot,
  type HighlightSafetyBudget,
} from './normalized-text-snapshot';
import type { MessageBindingResolver } from '../adapters/silly-tavern/message-binding-resolver';
import type { CompiledScanRules } from './scan-rules';
import type { TermMatcher } from './term-matcher';
import type { StreamEventBridge } from '../adapters/silly-tavern/tavern-event-bridge';
import type { StreamingHighlightPainter } from './streaming-highlight-painter';
import { resolveGenerationFinalizationTarget } from '../adapters/silly-tavern/generation-finalization-target';
import {
  collectAffectedScanRootsForMutations,
  collectScanRoots,
} from '../adapters/silly-tavern/scan-root-resolver';
import type { TavernBridge } from '../adapters/silly-tavern/scan-eligibility';

export type StreamingHighlightController = {
  refreshAll(): void;
  replaceMatcher(next: TermMatcher): void;
  processRoots(roots: Iterable<Element>, mode?: HighlightAdvanceMode): void;
  handleMutations(mutationRecords: MutationRecord[]): void;
  dispose(): void;
  /** Test/debug surface */
  getMessageState(messageId: number): HighlightMessageState | undefined;
};

export type StreamingHighlightControllerOptions = {
  widgetId: string;
  root: Document | DocumentFragment | Element;
  scanRules: CompiledScanRules;
  matcher: TermMatcher;
  tavernBridge?: TavernBridge;
  binding: MessageBindingResolver;
  eventBridge: StreamEventBridge;
  maxMatchesPerRoot?: number;
  budget?: Partial<HighlightSafetyBudget>;
  debug?: boolean;
  /**
   * Host-provided DOM write boundary (e.g. pause MutationObserver).
   * The controller wraps this and re-snapshots the active stream when host text
   * diverges during the write window (concurrent append while observer is paused).
   * Not re-entrant — never nest withDomWrite calls.
   */
  withDomWrite?<T>(write: () => T): T;
  /**
   * Enrich newly created dao-term nodes (registry keys, kind attributes, …).
   * When `createdTerms` is provided, only those nodes need stamping.
   */
  stampTerms?(root: Element, createdTerms?: readonly Element[]): void;
  /**
   * Optional apply implementation (defaults to applyCommittedSpans).
   * Minimal seam for tests that need forced fail-then-succeed apply sequences.
   */
  applySpans?(options: ApplyCommittedSpansOptions): ApplyResult;
  /** Optional paint-only renderer for transient stream updates. */
  streamPainter?: StreamingHighlightPainter;
};

const ANON_MESSAGE_ID_BASE = -1_000_000_000;
const MAX_RETAINED_MESSAGE_COUNT = 128;

/**
 * Owns message-level highlight state and drives the unified
 * snapshot → match → apply pipeline for stream and non-stream paths.
 *
 * processMessage lifecycle invariants (I1–I6):
 * I1  Interactive paths snapshot before DOM writes. Paint-only streaming may
 *     remove this widget's committed wrappers once before its transient snapshot.
 * I2  No DOM write on non-ok extraction.
 * I3  Apply is atomic for widget terms and host content integrity.
 * I4  State commits only after paint, live-DOM proof, or successful DOM apply.
 * I5  One-shot reconcile retry only (absorbed Issue 8).
 * I6  Terminal failure preserves stream-still-live streamingActive.
 */
export function createStreamingHighlightController(
  options: StreamingHighlightControllerOptions,
): StreamingHighlightController {
  const states = new Map<number, HighlightMessageState>();
  const anonIds = new WeakMap<Element, number>();
  /** Durable reverse lookup so anon / known ids can always resolve a live root. */
  const rootsByMessageId = new Map<number, Element>();
  let nextAnonId = ANON_MESSAGE_ID_BASE;
  let activeStreamingMessageId: number | undefined;
  /**
   * Message ids that completed generation final-flush.
   * Tokens for these ids are ignored until a real generation restart signal:
   * - host GENERATION_STARTED
   * - streamingProcessor idle after *this* id's end, then set again to this id
   * - explicit processRoots(..., 'streaming')
   * Never cleared merely because processor still holds the finished id.
   */
  const generationEndedMessageIds = new Set<number>();
  /**
   * Per-message idle-restart eligibility: ids that observed processor idle
   * after *their* final-flush (or while still ended). Global sticky flags are
   * unsafe when msg1 ends idle and msg2 ends with a stuck processor.
   */
  const processorIdleEligibleMessageIds = new Set<number>();
  let disposed = false;
  let matcher = options.matcher;

  const rememberRoot = (messageId: number, root: Element): void => {
    // Refresh insertion order so bounded retention behaves like a small LRU.
    rootsByMessageId.delete(messageId);
    rootsByMessageId.set(messageId, root);
  };

  const rootBelongsToBoundary = (root: Element): boolean => {
    if (options.root instanceof Document) {
      return options.root.documentElement.contains(root);
    }
    return options.root === root || options.root.contains(root);
  };

  const forgetCachedMessage = (messageId: number): void => {
    options.streamPainter?.clear(messageId);
    states.delete(messageId);
    rootsByMessageId.delete(messageId);
  };

  const pruneMessageRetention = (): void => {
    for (const [messageId, root] of rootsByMessageId) {
      if (messageId !== activeStreamingMessageId && !rootBelongsToBoundary(root)) {
        forgetCachedMessage(messageId);
      }
    }

    for (const [messageId] of rootsByMessageId) {
      if (
        rootsByMessageId.size <= MAX_RETAINED_MESSAGE_COUNT
        && states.size <= MAX_RETAINED_MESSAGE_COUNT
      ) {
        break;
      }
      if (messageId !== activeStreamingMessageId) {
        forgetCachedMessage(messageId);
      }
    }

    // A failed/rootless process can leave state without a reverse-root entry.
    for (const messageId of states.keys()) {
      if (states.size <= MAX_RETAINED_MESSAGE_COUNT) {
        break;
      }
      if (messageId !== activeStreamingMessageId && !rootsByMessageId.has(messageId)) {
        states.delete(messageId);
      }
    }
  };

  const markGenerationEnded = (messageId: number): void => {
    generationEndedMessageIds.add(messageId);
    if (options.binding.activeStreamingMessageId() === undefined) {
      processorIdleEligibleMessageIds.add(messageId);
    } else {
      // Stuck processor at end: this id is not idle-eligible until idle is observed later.
      processorIdleEligibleMessageIds.delete(messageId);
    }
  };

  const reopenGeneration = (messageId?: number): void => {
    if (messageId === undefined) {
      generationEndedMessageIds.clear();
      processorIdleEligibleMessageIds.clear();
      return;
    }
    generationEndedMessageIds.delete(messageId);
    processorIdleEligibleMessageIds.delete(messageId);
  };

  const budget: HighlightSafetyBudget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
    maxMatchesPerMessage: normalizeMaxMatches(
      options.maxMatchesPerRoot ?? options.budget?.maxMatchesPerMessage,
      DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxMatchesPerMessage,
    ),
  };

  const hostWithDomWrite = options.withDomWrite ?? (<T>(write: () => T) => write());
  const applySpans = options.applySpans ?? applyCommittedSpans;

  // Late-bound after scheduler exists.
  let recoverActiveStreamAfterDomWrite = (_reason: string): void => {};

  /**
   * Host write boundary + controller-owned stream recovery when, during the
   * write window (observer typically disconnected):
   * - stream-root textContent diverges (concurrent host append), or
   * - live widget terms appear from the inner write then disappear under stable
   *   text (same-text structural rewrite after apply, e.g. innerHTML restamp).
   * Pure highlight applies preserve both text and terms → no redundant reprocess.
   */
  const withDomWrite = <T>(write: () => T): T => {
    const streamId = activeStreamingMessageId;
    // Prefer rootsByMessageId (already populated by processRoot) — avoid binding
    // lookups that can throw or miss during the write boundary.
    const streamRoot = streamId === undefined ? undefined : rootsByMessageId.get(streamId);
    const textBefore = streamRoot?.textContent ?? null;
    let sawTermsAfterInnerWrite = Boolean(
      streamRoot && hasWidgetTerms(streamRoot, options.widgetId),
    );
    try {
      // Peek terms immediately after the inner write and before host post-write work
      // (host wrappers typically run mutations after calling `write()`).
      return hostWithDomWrite(() => {
        const result = write();
        if (streamId !== undefined) {
          const root = rootsByMessageId.get(streamId);
          sawTermsAfterInnerWrite = Boolean(root && hasWidgetTerms(root, options.widgetId));
        }
        return result;
      });
    } finally {
      // Never `return` from finally — it would replace the try return value with undefined.
      if (streamId !== undefined && !disposed) {
        const rootAfter = rootsByMessageId.get(streamId);
        const textAfter = rootAfter?.textContent ?? null;
        const hadTermsAfter = Boolean(
          rootAfter && hasWidgetTerms(rootAfter, options.widgetId),
        );
        const textDiverged = textBefore !== null && textAfter !== null && textBefore !== textAfter;
        // Same-text host rewrite that dropped dao-term nodes after our apply.
        const termsDroppedStableText = sawTermsAfterInnerWrite
          && !hadTermsAfter
          && textBefore !== null
          && textAfter === textBefore;
        if (textDiverged || termsDroppedStableText) {
          recoverActiveStreamAfterDomWrite('after-dom-write');
        }
      }
    }
  };

  /** True while generation is live for this message (not final-flush end bookkeeping). */
  const isStreamStillLive = (mode: HighlightAdvanceMode, messageId: number): boolean =>
    mode === 'streaming'
    || (mode !== 'final-flush' && activeStreamingMessageId === messageId);

  /** Clear active stream id and force state.streamingActive false for this message. */
  const endStreamingBookkeeping = (messageId: number): void => {
    if (activeStreamingMessageId === messageId) {
      activeStreamingMessageId = undefined;
    }
    const previous = states.get(messageId);
    if (previous?.streamingActive) {
      states.set(messageId, { ...previous, streamingActive: false });
    }
  };

  const clearMessageRoot = (messageId: number, root: Element): void => {
    if (hasWidgetTerms(root, options.widgetId)) {
      withDomWrite(() => {
        unwrapWidgetTerms(root, options.widgetId);
      });
    }
    forgetCachedMessage(messageId);
  };

  const commitPresentation = (
    messageId: number,
    versionToken: string,
    state: HighlightMessageState,
    mode: HighlightAdvanceMode,
  ): void => {
    let nextState = state;
    if (isStreamStillLive(mode, messageId)) {
      nextState = { ...nextState, streamingActive: true };
    }
    states.set(messageId, markHighlightApplied(nextState, versionToken));
  };

  /**
   * Guarantee: no widget-owned dao-term with blank visible text survives anywhere
   * inside the widget boundary. A blank term renders as a clickable underlined
   * stub (shadow button underlines whitespace) and is never a legitimate state.
   * Eligible roots already drop blank terms during apply; this sweep covers terms
   * whose message root is currently ineligible or not scanned (e.g. host rewrote
   * the covered text after a wrap while the message was hidden), so the blank
   * +underline state cannot persist across refresh.
   */
  const sweepBlankTerms = (): void => {
    for (const term of collectWidgetTerms(options.root, options.widgetId)) {
      if (!(term.textContent ?? '').trim()) {
        unwrapTermElement(term);
      }
    }
  };

  const processMessage = (
    messageId: number,
    root: Element,
    mode: HighlightAdvanceMode,
    _reason: string,
  ): void => {
    if (disposed) {
      return;
    }

    const usePaintOnlyStream = mode === 'streaming' && options.streamPainter?.supported === true;
    if (usePaintOnlyStream && hasWidgetTerms(root, options.widgetId)) {
      // Interactive terms belong to committed content. Remove them once when a
      // generation starts so host rewrites do not repeatedly destroy/recreate them.
      withDomWrite(() => {
        unwrapWidgetTerms(root, options.widgetId);
      });
    }
    if (!usePaintOnlyStream) {
      options.streamPainter?.clear(messageId);
    }

    // Phase A — Snapshot. Interactive paths are non-destructive; the explicit
    // paint-only exception above may remove this widget's committed wrappers once.
    const extraction = extractNormalizedTextSnapshot(root, {
      scanRules: options.scanRules,
      budget,
      widgetId: options.widgetId,
    });

    // Phase A failure — diagnostic-only state updates (I2).
    if (extraction.status === 'skipped') {
      options.streamPainter?.clear(messageId);
      clearMessageRoot(messageId, root);
      return;
    }

    if (extraction.status === 'budget-exceeded') {
      options.streamPainter?.clear(messageId);
      const previous = states.get(messageId);
      if (previous) {
        states.set(messageId, {
          ...previous,
          lastSkipReason: extraction.reason,
          lastFallbackReason: extraction.reason,
        });
      }
      if (options.debug) {
        console.warn('DaoYuanTermWidget snapshot budget exceeded', extraction.reason);
      }
      return;
    }

    // Phase B — Pure advance.
    const previous = states.get(messageId);
    const advanced = advanceHighlightState({
      messageId,
      previous,
      snapshot: extraction.snapshot,
      matcher,
      mode,
      maxMatches: budget.maxMatchesPerMessage,
    });

    if (usePaintOnlyStream) {
      const paintResult = options.streamPainter!.paint(
        messageId,
        extraction.snapshot,
        advanced.spans,
      );
      if (paintResult.status === 'painted') {
        commitPresentation(messageId, paintResult.versionToken, advanced.state, mode);
        return;
      }
      // Feature/range failures degrade to the established interactive DOM renderer.
      options.streamPainter?.clear(messageId);
    }

    // Phase C — No-op commit when live DOM already proves the desired spans.
    // Reconcile/final-flush may request confirmation even when state is current; use the
    // DOM proof as the durable gate so refresh/repeated import does not unwrap/reapply.
    if (rootMatchesCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: options.widgetId,
    })) {
      // Keep-only / no-op DOM path: still allow stamp self-heal for missing registry attrs.
      try {
        options.stampTerms?.(root, []);
      } catch {
        // Enrichment must not block state commit.
      }
      commitPresentation(messageId, extraction.snapshot.versionToken, advanced.state, mode);
      return;
    }

    // Phase D — Atomic apply (I3). Single withDomWrite; never nest.
    // spans may be empty → unwrap-only success when live terms must be cleared.
    // stampTerms runs inside the write so attribute enrichment is observer-paused.
    const applyResult = withDomWrite(() => {
      const result = applySpans({
        root,
        snapshot: extraction.snapshot,
        spans: advanced.spans,
        widgetId: options.widgetId,
        budget,
      });
      if (result.status === 'applied') {
        try {
          // Prefer stamping only newly created terms (differential insert path).
          options.stampTerms?.(root, result.createdTerms);
        } catch {
          // Enrichment must not undo a successful apply; state still commits below.
        }
      }
      return result;
    });

    if (applyResult.status === 'applied') {
      // I4: commit barrier first — live terms already match advanced.spans.
      commitPresentation(messageId, applyResult.versionToken, advanced.state, mode);
      return;
    }

    // I5 / absorbed Issue 8: one-shot reconcile retry only.
    if (mode !== 'reconcile') {
      processMessage(messageId, root, 'reconcile', applyResult.reason);
      return;
    }

    // Terminal failure must end with a clean DOM. Pre-insert failures preserve
    // reusable terms during the one-shot retry, then clean only if retry also fails.
    if (!applyResult.termsCleaned) {
      withDomWrite(() => {
        unwrapWidgetTerms(root, options.widgetId);
      });
    }

    // Terminal failure: DOM is clean (no widget terms). State must match DOM (I4).
    // I6: preserve streaming only while this message is still the active stream id.
    // Do NOT re-promote from previous.streamingActive (would stick after generation-stopped).
    // final-flush / generation-stopped clear activeStreamingMessageId before process so
    // terminal after end-of-stream bookkeeping yields streamingActive false.
    const streamStillActive = activeStreamingMessageId === messageId;

    states.set(messageId, {
      ...advanced.state,
      streamingActive: streamStillActive,
      committedSpans: [],
      pendingTail: advanced.state.pendingTail,
      lastAppliedVersionToken: undefined,
      lastFallbackReason: applyResult.reason,
      lastSkipReason: applyResult.reason,
    });
    if (options.debug) {
      console.warn('DaoYuanTermWidget apply fallback failed', applyResult.reason);
    }
  };

  const resolveRootForMessageId = (messageId: number): Element | undefined => {
    const cached = rootsByMessageId.get(messageId);
    if (cached && rootBelongsToBoundary(cached)) {
      const cachedMessageId = options.binding.messageIdForRoot(cached);
      if (messageId < 0 || cachedMessageId === messageId) {
        rememberRoot(messageId, cached);
        return cached;
      }
    }
    rootsByMessageId.delete(messageId);

    const bound = options.binding.rootForMessageId(messageId);
    if (bound) {
      rememberRoot(messageId, bound);
      return bound;
    }
    return undefined;
  };

  const resolveMessageIdForRoot = (root: Element): number => {
    const known = options.binding.messageIdForRoot(root);
    if (known !== undefined) {
      rememberRoot(known, root);
      return known;
    }
    const existing = anonIds.get(root);
    if (existing !== undefined) {
      rememberRoot(existing, root);
      return existing;
    }
    const id = nextAnonId;
    nextAnonId -= 1;
    anonIds.set(root, id);
    rememberRoot(id, root);
    return id;
  };

  const processRoot = (root: Element, mode: HighlightAdvanceMode, reason: string): void => {
    const messageId = resolveMessageIdForRoot(root);
    if (mode === 'streaming') {
      // Explicit stream start re-opens the message after a prior generation end.
      reopenGeneration(messageId);
      activeStreamingMessageId = messageId;
    }
    processMessage(messageId, root, mode, reason);
    pruneMessageRetention();
  };

  const scheduler: SnapshotScheduler = createHighlightSnapshotScheduler({
    onAfterDomCommit(messageId, reason) {
      const root = resolveRootForMessageId(messageId)
        ?? (activeStreamingMessageId === messageId ? options.binding.latestEligibleRoot() : undefined);
      if (!root) {
        return;
      }
      rememberRoot(messageId, root);
      const mode: HighlightAdvanceMode = states.get(messageId)?.streamingActive || activeStreamingMessageId === messageId
        ? 'streaming'
        : 'reconcile';
      processMessage(messageId, root, mode, reason);
      pruneMessageRetention();
    },
    onReconcile(messageId, reason) {
      const root = resolveRootForMessageId(messageId);
      if (!root) {
        return;
      }
      processMessage(messageId, root, 'reconcile', reason);
      pruneMessageRetention();
    },
    onFinalFlush(messageId) {
      // End stream bookkeeping before process so terminal I6 cannot re-promote
      // streamingActive after generation ended (sticky-streaming bug).
      endStreamingBookkeeping(messageId);
      markGenerationEnded(messageId);
      const root = resolveRootForMessageId(messageId);
      if (!root) {
        forgetCachedMessage(messageId);
        return;
      }
      processMessage(messageId, root, 'final-flush', 'generation-ended');
      // Canonical final-flush always ends streaming, even if process re-set flags.
      endStreamingBookkeeping(messageId);
      markGenerationEnded(messageId);
      pruneMessageRetention();
    },
    onRootReconcile(root, reason) {
      processRoot(root, 'reconcile', reason);
    },
  });

  recoverActiveStreamAfterDomWrite = (reason: string): void => {
    if (disposed || activeStreamingMessageId === undefined) {
      return;
    }
    scheduler.requestAfterDomCommit(activeStreamingMessageId, reason);
  };
  const stopToken = options.eventBridge.onToken(() => {
    const fromProcessor = options.binding.activeStreamingMessageId();

    // Processor idle: every currently ended id becomes eligible for idle→active re-open.
    if (fromProcessor === undefined && generationEndedMessageIds.size > 0) {
      for (const endedId of generationEndedMessageIds) {
        processorIdleEligibleMessageIds.add(endedId);
      }
    }

    const messageId = fromProcessor
      ?? activeStreamingMessageId
      ?? (() => {
        const latest = options.binding.latestEligibleRoot();
        return latest ? resolveMessageIdForRoot(latest) : undefined;
      })();

    if (messageId === undefined) {
      return;
    }

    if (generationEndedMessageIds.has(messageId)) {
      // True late token: this id never observed idle after its end (stuck processor) → ignore.
      // Real restart: this id is idle-eligible and processor is set to it again → re-open.
      // (GENERATION_STARTED also clears the ended set; processRoots streaming too.)
      const restartViaProcessorEdge =
        processorIdleEligibleMessageIds.has(messageId)
        && fromProcessor === messageId;
      if (!restartViaProcessorEdge) {
        return;
      }
      reopenGeneration(messageId);
    }

    activeStreamingMessageId = messageId;
    const previous = states.get(messageId);
    if (previous && !previous.streamingActive) {
      states.set(messageId, { ...previous, streamingActive: true });
    }
    // Bookkeeping only. STREAM_TOKEN_RECEIVED fires before a possible host DOM
    // rewrite; SillyTavern's FPS gate may skip that rewrite entirely. Keep the
    // current CSS paint as the visible front buffer until a real mutation drives
    // the next snapshot and atomically replaces it. Clearing here creates a
    // user-visible gap; scanning here reads stale DOM and duplicates post-commit work.
  });

  const stopGenerationStarted = options.eventBridge.onGenerationStarted(() => {
    // Host began a new generation — allow token-driven streaming for previously ended ids.
    reopenGeneration();
  });

  const stopEnded = options.eventBridge.onEnded((signal) => {
    const target = resolveGenerationFinalizationTarget({
      signal,
      activeMessageId: activeStreamingMessageId,
      resolveRoot: resolveRootForMessageId,
    });
    if (!target) {
      // A detached stream root must still leave the transient lifecycle clean;
      // never redirect its final flush into an unrelated latest message.
      if (activeStreamingMessageId !== undefined) {
        const detachedMessageId = activeStreamingMessageId;
        endStreamingBookkeeping(detachedMessageId);
        markGenerationEnded(detachedMessageId);
        forgetCachedMessage(detachedMessageId);
      }
      return;
    }

    // Keep the validated id long enough for scheduler final-flush. The flush
    // switches CSS paint to interactive DOM before awaited post-response work
    // (for example MVU's MESSAGE_RECEIVED handler) completes.
    activeStreamingMessageId = target.messageId;
    scheduler.requestFinalFlush(target.messageId);
  });

  const stopStopped = options.eventBridge.onStopped(() => {
    const messageId = activeStreamingMessageId
      ?? options.binding.activeStreamingMessageId();
    if (messageId !== undefined) {
      // End stream first so best-effort reconcile cannot stick streamingActive.
      endStreamingBookkeeping(messageId);
      // Best-effort reconcile — not the canonical final commit signal.
      scheduler.requestReconcile(messageId, 'generation-stopped');
    } else {
      activeStreamingMessageId = undefined;
    }
  });

  const stopInvalidated = options.eventBridge.onMessageInvalidated((messageId) => {
    scheduler.requestReconcile(messageId, 'message-invalidated');
  });

  const stopMore = options.eventBridge.onMoreMessagesLoaded(() => {
    const roots = collectScanRoots(options.root, options.scanRules, options.tavernBridge);
    for (const root of roots) {
      scheduler.requestRootReconcile(root, 'more-messages-loaded');
    }
  });

  const reconcileAll = (reason: string): void => {
    pruneMessageRetention();
    sweepBlankTerms();
    const roots = collectScanRoots(options.root, options.scanRules, options.tavernBridge);
    for (const root of roots) {
      processRoot(root, 'reconcile', reason);
    }
  };

  return {
    refreshAll() {
      reconcileAll('refresh');
    },
    replaceMatcher(next) {
      if (disposed || next === matcher) {
        return;
      }
      matcher = next;
      reconcileAll('matcher-replaced');
    },
    processRoots(roots, mode = 'reconcile') {
      for (const root of roots) {
        processRoot(root, mode, 'process-roots');
      }
    },
    handleMutations(mutationRecords) {
      if (disposed) {
        return;
      }

      pruneMessageRetention();

      const affected = collectAffectedScanRootsForMutations(
        options.root,
        options.scanRules,
        mutationRecords,
        options.tavernBridge,
      );

      for (const root of affected) {
        const messageId = options.binding.messageIdForRoot(root) ?? anonIds.get(root);
        if (messageId !== undefined) {
          rememberRoot(messageId, root);
          const streaming = states.get(messageId)?.streamingActive
            || activeStreamingMessageId === messageId;
          if (streaming) {
            scheduler.requestAfterDomCommit(messageId, 'mutation');
            continue;
          }
          scheduler.requestReconcile(messageId, 'mutation');
          continue;
        }
        scheduler.requestRootReconcile(root, 'mutation');
      }
    },
    dispose() {
      disposed = true;
      stopToken();
      stopGenerationStarted();
      stopEnded();
      stopStopped();
      stopInvalidated();
      stopMore();
      scheduler.dispose();
      states.clear();
      rootsByMessageId.clear();
      generationEndedMessageIds.clear();
      processorIdleEligibleMessageIds.clear();
      options.streamPainter?.dispose();
      withDomWrite(() => {
        unwrapWidgetTerms(options.root, options.widgetId);
      });
    },
    getMessageState(messageId) {
      return states.get(messageId);
    },
  };
}

function normalizeMaxMatches(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(value));
}
