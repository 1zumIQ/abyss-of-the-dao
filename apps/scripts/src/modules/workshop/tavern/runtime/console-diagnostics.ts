const reportedFailures = new WeakSet<object>();

type WorkshopTavernFailureOperation =
  | 'apply preparation'
  | 'character change handling'
  | 'character change validation'
  | 'character pinning'
  | 'content runtime lifecycle subscription'
  | 'content runtime refresh'
  | 'controller construction'
  | 'controller result delivery'
  | 'lifecycle subscription'
  | 'message handling'
  | 'modal state delivery'
  | 'post-apply runtime refresh'
  | 'prepared apply'
  | 'session offer delivery'
  | 'snapshot capture'
  | 'theme delivery';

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
