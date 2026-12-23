export type SnapshotScheduler = {
  requestAfterDomCommit(messageId: number): void;
  requestReconcile(messageId: number): void;
  requestFinalFlush(messageId: number): void;
  /** Compatibility path for roots without a durable message id. */
  requestRootReconcile(root: Element): void;
  clear(): void;
  dispose(): void;
};

type SnapshotSchedulerHandlers = {
  onAfterDomCommit(messageId: number): void;
  onReconcile(messageId: number): void;
  onFinalFlush(messageId: number): void;
  onRootReconcile(root: Element): void;
};

type PendingKind = 'after-dom' | 'reconcile' | 'final-flush';

/**
 * Batches after-DOM snapshot work per message id and de-duplicates ticks.
 * Event handlers schedule work here; they never patch DOM directly.
 * Stream-mode bookkeeping lives on the controller (`activeStreamingMessageId`
 * + `state.streamingActive`), not on the scheduler.
 */
export function createHighlightSnapshotScheduler(
  handlers: SnapshotSchedulerHandlers,
): SnapshotScheduler {
  const pendingByMessageId = new Map<number, PendingKind>();
  const pendingRoots = new Set<Element>();
  let scheduled = false;
  let disposed = false;

  const clear = (): void => {
    pendingByMessageId.clear();
    pendingRoots.clear();
  };

  const flush = (): void => {
    scheduled = false;
    if (disposed) {
      return;
    }

    const messageWork = Array.from(pendingByMessageId.entries());
    pendingByMessageId.clear();
    const roots = Array.from(pendingRoots);
    pendingRoots.clear();

    for (const [messageId, kind] of messageWork) {
      if (kind === 'final-flush') {
        handlers.onFinalFlush(messageId);
        continue;
      }
      if (kind === 'reconcile') {
        handlers.onReconcile(messageId);
        continue;
      }
      handlers.onAfterDomCommit(messageId);
    }

    for (const root of roots) {
      handlers.onRootReconcile(root);
    }
  };

  const schedule = (): void => {
    if (scheduled || disposed) {
      return;
    }
    scheduled = true;
    queueMicrotask(flush);
  };

  const enqueueMessage = (messageId: number, kind: PendingKind): void => {
    if (disposed) {
      return;
    }
    const existing = pendingByMessageId.get(messageId);
    if (!existing) {
      pendingByMessageId.set(messageId, kind);
      schedule();
      return;
    }

    // Priority: final-flush > reconcile > after-dom
    const rank = { 'after-dom': 0, reconcile: 1, 'final-flush': 2 } as const;
    if (rank[kind] >= rank[existing]) {
      pendingByMessageId.set(messageId, kind);
    }
    schedule();
  };

  return {
    requestAfterDomCommit(messageId) {
      enqueueMessage(messageId, 'after-dom');
    },
    requestReconcile(messageId) {
      enqueueMessage(messageId, 'reconcile');
    },
    requestFinalFlush(messageId) {
      enqueueMessage(messageId, 'final-flush');
    },
    requestRootReconcile(root) {
      if (disposed) {
        return;
      }
      pendingRoots.add(root);
      schedule();
    },
    clear,
    dispose() {
      disposed = true;
      clear();
    },
  };
}
