'use client';

import * as Sentry from '@sentry/nextjs';

import {
  createSanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from '@/platform/observability';

const reportedErrors = new WeakSet<Error>();

function hasServerDigest(error: Error): boolean {
  try {
    const digest: unknown = Reflect.get(error, 'digest');
    return typeof digest === 'string' && digest.length > 0;
  } catch {
    return false;
  }
}

export function captureWorkshopClientFailure(
  error: Error,
  context: Omit<WorkshopFailureContext, 'boundary' | 'level'>,
): void {
  try {
    if (hasServerDigest(error) || reportedErrors.has(error)) return;
    reportedErrors.add(error);
    const failure = createSanitizedWorkshopFailure(error, 'browser', {
      ...context,
      level: 'error',
      boundary: 'react',
    });
    if (failure === null) return;
    Sentry.withScope((scope) => {
      scope.setTag('workshop.failure_id', failure.failureId);
      scope.setTag('workshop.subsystem', failure.subsystem);
      scope.setTag('workshop.operation', failure.operation);
      scope.setContext('workshop', failure);
      scope.setFingerprint([
        'workshop',
        failure.subsystem,
        failure.operation,
        failure.error.reason ?? failure.error.code ?? failure.error.kind,
      ]);
      Sentry.captureException(error);
    });
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
}
