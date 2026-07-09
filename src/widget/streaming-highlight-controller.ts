import {
  advanceHighlightState,
  markHighlightApplied,
  type HighlightAdvanceMode,
  type HighlightMessageState,
} from './incremental-highlight-core';
import {
  applyCommittedSpans,
  unwrapWidgetTerms,
  WIDGET_ID_ATTRIBUTE,
} from './highlight-dom-applier';
import {
  createHighlightSnapshotScheduler,
  type SnapshotScheduler,
} from './highlight-snapshot-scheduler';
import {
  DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
  extractNormalizedTextSnapshot,
  type HighlightSafetyBudget,
} from './normalized-text-snapshot';
import type { MessageBindingResolver } from './message-binding-resolver';
import type { CompiledScanRules } from './scan-rules';
import type { TermMatcher } from './term-matcher';
import type { StreamEventBridge } from './tavern-event-bridge';
import {
  collectAffectedScanRootsForMutations,
  collectScanRoots,
} from './scan-root-resolver';
import type { TavernBridge } from './scan-eligibility';

export type StreamingHighlightController = {
  refreshAll(): void;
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
   * Called around DOM mutation batches so the host can pause its MutationObserver.
   */
  withDomWrite?<T>(write: () => T): T;
  /**
   * Enrich newly created dao-term nodes (registry keys, kind attributes, …).
   */
  stampTerms?(root: Element): void;
};

const ANON_MESSAGE_ID_BASE = -1_000_000_000;

/**
 * Owns message-level highlight state and drives the unified
 * snapshot → match → apply pipeline for stream and non-stream paths.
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
  let disposed = false;

  const budget: HighlightSafetyBudget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
    maxMatchesPerMessage: normalizeMaxMatches(
      options.maxMatchesPerRoot ?? options.budget?.maxMatchesPerMessage,
      DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxMatchesPerMessage,
    ),
  };

  const withDomWrite = options.withDomWrite ?? (<T>(write: () => T) => write());

  const processMessage = (
    messageId: number,
    root: Element,
    mode: HighlightAdvanceMode,
    reason: string,
  ): void => {
    if (disposed) {
      return;
    }

    // Always snapshot host text without our wrappers so coordinates stay stable and
    // skip rules never hide already-highlighted light DOM content.
    const extraction = withDomWrite(() => {
      unwrapWidgetTerms(root, options.widgetId);
      return extractNormalizedTextSnapshot(root, {
        scanRules: options.scanRules,
        budget,
        widgetId: options.widgetId,
      });
    });

    if (extraction.status === 'skipped') {
      const previous = states.get(messageId);
      if (previous) {
        states.set(messageId, { ...previous, lastSkipReason: extraction.reason });
      }
      return;
    }

    if (extraction.status === 'budget-exceeded') {
      const previous = states.get(messageId);
      states.set(messageId, {
        messageId,
        streamingActive: mode === 'streaming',
        lastSnapshot: previous?.lastSnapshot ?? {
          aggregateText: '',
          matchableRuns: [],
          versionToken: 'budget-exceeded',
        },
        committedSpans: previous?.committedSpans ?? [],
        lastStableBoundaryByRunId: previous?.lastStableBoundaryByRunId ?? {},
        lastAppliedVersionToken: previous?.lastAppliedVersionToken,
        lastSkipReason: extraction.reason,
        lastFallbackReason: reason,
      });
      if (options.debug) {
        console.warn('DaoYuanTermWidget snapshot budget exceeded', extraction.reason);
      }
      return;
    }

    const previous = states.get(messageId);
    const advanced = advanceHighlightState({
      messageId,
      previous,
      snapshot: extraction.snapshot,
      matcher: options.matcher,
      mode,
      maxMatches: budget.maxMatchesPerMessage,
    });

    let nextState = advanced.state;
    if (mode === 'streaming') {
      nextState = { ...nextState, streamingActive: true };
    }

    if (advanced.spans.length === 0) {
      // Already unwrapped for snapshot extraction; nothing to reapply.
      states.set(messageId, markHighlightApplied(nextState, extraction.snapshot.versionToken));
      return;
    }

    // We always unwrap before snapshot, so reapply whenever there are committed spans.
    const applyResult = withDomWrite(() => applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: options.widgetId,
      budget,
    }));

    if (applyResult.status === 'applied') {
      nextState = markHighlightApplied(nextState, applyResult.versionToken);
      options.stampTerms?.(root);
      states.set(messageId, nextState);
      return;
    }

    if (applyResult.status === 'reapply-needed' || applyResult.status === 'fallback-needed') {
      // Message-local fallback: full reconcile once more with fresh snapshot.
      if (mode !== 'reconcile') {
        processMessage(messageId, root, 'reconcile', applyResult.reason);
        return;
      }
      nextState = {
        ...nextState,
        lastFallbackReason: applyResult.reason,
        lastSkipReason: applyResult.reason,
      };
      states.set(messageId, nextState);
      if (options.debug) {
        console.warn('DaoYuanTermWidget apply fallback failed', applyResult.reason);
      }
    }
  };

  const resolveRootForMessageId = (messageId: number): Element | undefined => {
    const bound = options.binding.rootForMessageId(messageId);
    if (bound) {
      rootsByMessageId.set(messageId, bound);
      return bound;
    }
    const cached = rootsByMessageId.get(messageId);
    if (cached?.isConnected) {
      return cached;
    }
    rootsByMessageId.delete(messageId);
    return undefined;
  };

  const resolveMessageIdForRoot = (root: Element): number => {
    const known = options.binding.messageIdForRoot(root);
    if (known !== undefined) {
      rootsByMessageId.set(known, root);
      return known;
    }
    const existing = anonIds.get(root);
    if (existing !== undefined) {
      rootsByMessageId.set(existing, root);
      return existing;
    }
    const id = nextAnonId;
    nextAnonId -= 1;
    anonIds.set(root, id);
    rootsByMessageId.set(id, root);
    return id;
  };

  const processRoot = (root: Element, mode: HighlightAdvanceMode, reason: string): void => {
    const messageId = resolveMessageIdForRoot(root);
    if (mode === 'streaming') {
      activeStreamingMessageId = messageId;
    }
    processMessage(messageId, root, mode, reason);
  };

  const scheduler: SnapshotScheduler = createHighlightSnapshotScheduler({
    onAfterDomCommit(messageId, reason) {
      const root = resolveRootForMessageId(messageId)
        ?? (activeStreamingMessageId === messageId ? options.binding.latestEligibleRoot() : undefined);
      if (!root) {
        return;
      }
      rootsByMessageId.set(messageId, root);
      const mode: HighlightAdvanceMode = states.get(messageId)?.streamingActive || activeStreamingMessageId === messageId
        ? 'streaming'
        : 'reconcile';
      processMessage(messageId, root, mode, reason);
    },
    onReconcile(messageId, reason) {
      const root = resolveRootForMessageId(messageId);
      if (!root) {
        return;
      }
      processMessage(messageId, root, 'reconcile', reason);
    },
    onFinalFlush(messageId) {
      const root = resolveRootForMessageId(messageId)
        ?? options.binding.latestEligibleRoot();
      if (!root) {
        states.delete(messageId);
        rootsByMessageId.delete(messageId);
        if (activeStreamingMessageId === messageId) {
          activeStreamingMessageId = undefined;
        }
        return;
      }
      processMessage(messageId, root, 'final-flush', 'generation-ended');
      if (activeStreamingMessageId === messageId) {
        activeStreamingMessageId = undefined;
      }
    },
    onRootReconcile(root, reason) {
      processRoot(root, 'reconcile', reason);
    },
  });

  const stopToken = options.eventBridge.onToken(() => {
    const fromProcessor = options.binding.activeStreamingMessageId();
    const messageId = fromProcessor
      ?? activeStreamingMessageId
      ?? (() => {
        const latest = options.binding.latestEligibleRoot();
        return latest ? resolveMessageIdForRoot(latest) : undefined;
      })();

    if (messageId === undefined) {
      return;
    }

    activeStreamingMessageId = messageId;
    scheduler.markStreaming(messageId);
    // Bookkeeping only — actual snapshot waits for DOM commit (MutationObserver).
    // Still schedule a soft after-dom so hosts without mutations can settle on microtask.
    scheduler.requestAfterDomCommit(messageId, 'stream-token');
  });

  const stopEnded = options.eventBridge.onEnded((messageId) => {
    activeStreamingMessageId = messageId;
    scheduler.requestFinalFlush(messageId);
  });

  const stopStopped = options.eventBridge.onStopped(() => {
    const messageId = activeStreamingMessageId
      ?? options.binding.activeStreamingMessageId();
    scheduler.clearStreaming(messageId);
    if (messageId !== undefined) {
      // Best-effort reconcile — not the canonical final commit signal.
      scheduler.requestReconcile(messageId, 'generation-stopped');
    }
    activeStreamingMessageId = undefined;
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

  return {
    refreshAll() {
      const roots = collectScanRoots(options.root, options.scanRules, options.tavernBridge);
      for (const root of roots) {
        processRoot(root, 'reconcile', 'refresh');
      }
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

      const affected = collectAffectedScanRootsForMutations(
        options.root,
        options.scanRules,
        mutationRecords,
        options.tavernBridge,
      );

      for (const root of affected) {
        const messageId = options.binding.messageIdForRoot(root) ?? anonIds.get(root);
        if (messageId !== undefined) {
          const streaming = states.get(messageId)?.streamingActive
            || activeStreamingMessageId === messageId;
          if (streaming) {
            scheduler.markStreaming(messageId);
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
      stopEnded();
      stopStopped();
      stopInvalidated();
      stopMore();
      scheduler.dispose();
      states.clear();
      rootsByMessageId.clear();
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

export function isWidgetOwnedMutationTarget(node: Node, widgetId: string): boolean {
  if (!(node instanceof Element)) {
    return false;
  }
  const tagName = node.tagName.toLowerCase();
  if (tagName === 'dao-term-popover' || tagName === 'dao-modal-frame') {
    return true;
  }
  return node.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId;
}
