import { createWorkshopFailureId } from './sanitizer';
import { workshopFailureIdSchema } from './support';

export type WorkshopBrowserFailureContext = Readonly<{
  subsystem: string;
  operation: string;
  failureId?: string | null;
}>;

const reportedFailures = new WeakMap<object, string>();

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null)
    || typeof value === 'function';
}

export function reportCaughtWorkshopBrowserFailure(
  error: unknown,
  context: WorkshopBrowserFailureContext,
): string | null {
  if (isObject(error)) {
    const previous = reportedFailures.get(error);
    if (previous !== undefined) return previous;
  }

  try {
    const supplied = workshopFailureIdSchema.safeParse(context.failureId);
    const failureId = supplied.success ? supplied.data : createWorkshopFailureId();
    console.error(
      `[DaoYuan Workshop] ${context.subsystem}.${context.operation} failed (${failureId})`,
      error,
    );
    if (isObject(error)) reportedFailures.set(error, failureId);
    return failureId;
  } catch {
    // Observability must never replace the failure already handled by the UI.
    return null;
  }
}
