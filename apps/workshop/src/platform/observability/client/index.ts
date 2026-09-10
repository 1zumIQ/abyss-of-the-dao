'use client';

import * as Sentry from '@sentry/nextjs';

import {
  createSanitizedWorkshopFailure,
  reportCaughtWorkshopBrowserFailure,
  type WorkshopFailureContext,
} from '@/platform/observability';

const capturedErrors = new WeakSet<Error>();

export type WorkshopClientFailureReportOptions = Readonly<{
  capture?: false | Error;
}>;

function hasServerDigest(error: Error): boolean {
  try {
    const digest: unknown = Reflect.get(error, 'digest');
    return typeof digest === 'string' && digest.length > 0;
  } catch {
    return false;
  }
}

export function reportWorkshopClientFailure(
  error: unknown,
  context: Omit<WorkshopFailureContext, 'boundary' | 'level'>,
  options: WorkshopClientFailureReportOptions = {},
): string | null {
  const localFailureId = reportCaughtWorkshopBrowserFailure(error, context);

  const capturedError = options.capture === undefined
    ? error instanceof Error ? error : null
    : options.capture === false ? null : options.capture;
  if (capturedError === null) return localFailureId;

  try {
    if (hasServerDigest(capturedError) || capturedErrors.has(capturedError)) {
      return localFailureId;
    }
    capturedErrors.add(capturedError);
    const failure = createSanitizedWorkshopFailure(capturedError, 'browser', {
      ...context,
      ...(localFailureId === null ? {} : { failureId: localFailureId }),
      level: 'error',
      boundary: 'react',
    });
    if (failure === null) return localFailureId;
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
      Sentry.captureException(capturedError);
    });
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
  return localFailureId;
}
