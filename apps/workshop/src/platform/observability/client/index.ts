'use client';

import {
  createSanitizedWorkshopFailure,
  createWorkshopFailureId,
  reportCaughtWorkshopBrowserFailure,
  sanitizedWorkshopFailureSchema,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from '@/platform/observability';

const capturedErrors = new WeakSet<Error>();
let remoteReporter: ((failure: SanitizedWorkshopFailure, error?: Error) => void) | undefined;

/** Installed only by the optional browser SDK bootstrap after user consent. */
export function setWorkshopClientRemoteReporter(
  reporter: (failure: SanitizedWorkshopFailure, error?: Error) => void,
): void {
  remoteReporter = reporter;
}

export type WorkshopClientFailureReportOptions = Readonly<{
  capture?: Error;
}>;

/** Observation-only capacity facts: labels and counters, never user content. */
export type WorkshopClientWatermarkContext = Readonly<{
  operation: string;
  counters: Readonly<Record<string, number>>;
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
    : options.capture;
  if (capturedError === null || remoteReporter === undefined) return localFailureId;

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
    remoteReporter(failure, capturedError);
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
  return localFailureId;
}

/**
 * Reports that a check is close to a client profile limit. This is a warning
 * fact about capacity, not a failure: it carries only the owner-provided
 * operation label and safe integer counters, so no user content can travel.
 */
export function reportWorkshopClientWatermark(
  context: WorkshopClientWatermarkContext,
): void {
  try {
    const failure = sanitizedWorkshopFailureSchema.safeParse({
      schemaVersion: WORKSHOP_FAILURE_SCHEMA_VERSION,
      event: 'workshop.failure',
      failureId: createWorkshopFailureId(),
      level: 'warning',
      runtime: 'browser',
      environment: 'unknown',
      boundary: 'react',
      subsystem: 'session',
      operation: context.operation,
      error: {
        kind: 'client-profile-watermark',
        code: 'client-profile-watermark',
        counters: context.counters,
      },
    });
    if (!failure.success) return;
    remoteReporter?.(failure.data);
  } catch {
    // A water level is diagnostics; it must never break the preview.
  }
}
