import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';

import { createWorkshopFailureId } from './sanitizer';
import { workshopFailureIdSchema } from './support';

export type WorkshopBrowserFailureContext = Readonly<{
  subsystem: string;
  operation: string;
  failureId?: string | null;
}>;

const reportedFailures = new WeakMap<object, { failureId: string; logged: boolean }>();

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null)
    || typeof value === 'function';
}

export function reportCaughtWorkshopBrowserFailure(
  error: unknown,
  context: WorkshopBrowserFailureContext,
  logToConsole = true,
): string | null {
  const previous = isObject(error) ? reportedFailures.get(error) : undefined;
  if (previous !== undefined && (previous.logged || !logToConsole)) return previous.failureId;

  try {
    const supplied = workshopFailureIdSchema.safeParse(context.failureId);
    const failureId = previous?.failureId ?? (supplied.success ? supplied.data : createWorkshopFailureId());
    if (logToConsole) {
      // A server-rendered failure is found by its render digest, not a browser ID.
      const renderDigest = readRenderDigest(error);
      console.error(
        `[DaoYuan Workshop] ${context.subsystem}.${context.operation} failed (${renderDigest === null ? failureId : `render digest ${renderDigest}`})`,
        error,
      );
    }
    if (isObject(error)) reportedFailures.set(error, { failureId, logged: logToConsole });
    return failureId;
  } catch {
    // Observability must never replace the failure already handled by the UI.
    return null;
  }
}
