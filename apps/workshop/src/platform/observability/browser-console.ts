export type WorkshopBrowserFailureContext = Readonly<{
  subsystem: string;
  operation: string;
}>;

const reportedFailures = new WeakSet<object>();

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null)
    || typeof value === 'function';
}

export function reportCaughtWorkshopBrowserFailure(
  error: unknown,
  context: WorkshopBrowserFailureContext,
): void {
  if (isObject(error)) {
    if (reportedFailures.has(error)) return;
    reportedFailures.add(error);
  }

  try {
    console.error(
      `[DaoYuan Workshop] ${context.subsystem}.${context.operation} failed`,
      error,
    );
  } catch {
    // Observability must never replace the failure already handled by the UI.
  }
}
