const reportedFailures = new WeakSet<object>();

type WorkshopTavernFailureOperation =
  | 'apply preparation'
  | 'character change handling'
  | 'character change validation'
  | 'character pinning'
  | 'lifecycle subscription'
  | 'message handling'
  | 'post-apply runtime refresh'
  | 'prepared apply'
  | 'snapshot capture';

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
