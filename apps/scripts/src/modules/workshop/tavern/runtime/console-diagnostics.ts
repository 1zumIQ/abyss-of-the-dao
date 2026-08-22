const reportedFailures = new WeakSet<object>();

export type WorkshopTavernFailureOperation =
  | 'apply preparation'
  | 'bootstrap'
  | 'character change handling'
  | 'character change validation'
  | 'character pinning'
  | 'content runtime lifecycle subscription'
  | 'content runtime refresh'
  | 'controller construction'
  | 'controller result delivery'
  | 'controller result validation'
  | 'connection deadline'
  | 'frame loading'
  | 'frame message decoding'
  | 'frame message identity'
  | 'frame message sequencing'
  | 'lifecycle subscription'
  | 'message handling'
  | 'modal state delivery'
  | 'port message transport'
  | 'post-apply runtime refresh'
  | 'prepared apply'
  | 'session offer delivery'
  | 'snapshot capture'
  | 'theme delivery';

export type WorkshopTavernRuntimeFailureCode =
  | 'connection-timeout'
  | 'controller-result-invalid'
  | 'frame-load-invalid'
  | 'frame-message-invalid'
  | 'frame-message-mismatched'
  | 'frame-message-out-of-order'
  | 'port-messageerror';

export class WorkshopTavernRuntimeError extends Error {
  constructor(readonly code: WorkshopTavernRuntimeFailureCode) {
    super(`Workshop Tavern runtime failed: ${code}`);
    this.name = 'WorkshopTavernRuntimeError';
  }
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null)
    || typeof value === 'function';
}

export function reportWorkshopTavernFailure(
  operation: WorkshopTavernFailureOperation,
  error: unknown,
): void {
  if (isObject(error)) {
    if (reportedFailures.has(error)) return;
    reportedFailures.add(error);
  }

  try {
    console.error(`[DaoYuan Workshop] Tavern ${operation} failed`, error);
  } catch {
    // Diagnostics must not replace the already-handled Tavern failure.
  }
}
