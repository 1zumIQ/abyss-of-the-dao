export type SnapshotScheduler = {
  markStreaming(messageId: number): void;
  requestAfterDomCommit(messageId: number, reason: string): void;
  requestReconcile(messageId: number, reason: string): void;
  requestFinalFlush(messageId: number): void;
  /** Compatibility path for roots without a durable message id. */
  requestRootReconcile(root: Element, reason: string): void;
  clearStreaming(messageId?: number): void;
  dispose(): void;
};

export type SnapshotSchedulerHandlers = {
  onAfterDomCommit(messageId: number, reason: string): void;
  onReconcile(messageId: number, reason: string): void;
  onFinalFlush(messageId: number): void;
  onRootReconcile(root: Element, reason: string): void;
};

type PendingKind = 'after-dom' | 'reconcile' | 'final-flush';

type PendingMessageWork = {
  kind: PendingKind;
  reason: string;
};

/**
 * Batches after-DOM snapshot work per message id and de-duplicates ticks.
 * Event handlers schedule work here; they never patch DOM directly.
 */
export function createHighlightSnapshotScheduler(
  handlers: SnapshotSchedulerHandlers,
): SnapshotScheduler {
  const streamingIds = new Set<number>();
  const pendingByMessageId = new Map<number, PendingMessageWork>();
  const pendingRoots = new Set<Element>();
  let rootReasons = new Map<Element, string>();
  let scheduled = false;
  let disposed = false;

  const flush = (): void => {
    scheduled = false;
    if (disposed) {
      pendingByMessageId.clear();
      pendingRoots.clear();
      rootReasons = new Map();
      return;
    }

    const messageWork = Array.from(pendingByMessageId.entries());
    pendingByMessageId.clear();
    const roots = Array.from(pendingRoots);
    const reasons = rootReasons;
    pendingRoots.clear();
    rootReasons = new Map();

    for (const [messageId, work] of messageWork) {
      if (work.kind === 'final-flush') {
        handlers.onFinalFlush(messageId);
        continue;
      }
      if (work.kind === 'reconcile') {
        handlers.onReconcile(messageId, work.reason);
        continue;
      }
      handlers.onAfterDomCommit(messageId, work.reason);
    }

    for (const root of roots) {
      handlers.onRootReconcile(root, reasons.get(root) ?? 'root-reconcile');
    }
  };

  const schedule = (): void => {
    if (scheduled || disposed) {
      return;
    }
    scheduled = true;
    queueMicrotask(flush);
  };

  const enqueueMessage = (messageId: number, kind: PendingKind, reason: string): void => {
    if (disposed) {
      return;
    }
    const existing = pendingByMessageId.get(messageId);
    if (!existing) {
      pendingByMessageId.set(messageId, { kind, reason });
      schedule();
      return;
    }

    // Priority: final-flush > reconcile > after-dom
    const rank = { 'after-dom': 0, reconcile: 1, 'final-flush': 2 } as const;
    if (rank[kind] >= rank[existing.kind]) {
      pendingByMessageId.set(messageId, { kind, reason });
    }
    schedule();
  };

  return {
    markStreaming(messageId) {
      streamingIds.add(messageId);
    },
    requestAfterDomCommit(messageId, reason) {
      enqueueMessage(messageId, 'after-dom', reason);
    },
    requestReconcile(messageId, reason) {
      enqueueMessage(messageId, 'reconcile', reason);
    },
    requestFinalFlush(messageId) {
      streamingIds.delete(messageId);
      enqueueMessage(messageId, 'final-flush', 'generation-ended');
    },
    requestRootReconcile(root, reason) {
      if (disposed) {
        return;
      }
      pendingRoots.add(root);
      rootReasons.set(root, reason);
      schedule();
    },
    clearStreaming(messageId) {
      if (messageId === undefined) {
        streamingIds.clear();
        return;
      }
      streamingIds.delete(messageId);
    },
    dispose() {
      disposed = true;
      streamingIds.clear();
      pendingByMessageId.clear();
      pendingRoots.clear();
      rootReasons = new Map();
    },
  };
}
