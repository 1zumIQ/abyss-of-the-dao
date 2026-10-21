import {
  createSanitizedWorkshopFailure,
  createWorkshopFailureId,
  reportCaughtWorkshopBrowserFailure,
  sanitizedWorkshopFailureSchema,
  WORKSHOP_FAILURE_SCHEMA_VERSION,
  type SanitizedWorkshopFailure,
  type WorkshopFailureContext,
} from '@/platform/observability';

/**
 * Remote destination installed only by the optional browser SDK bootstrap
 * after user consent. Failures and capacity watermarks are separate facts; a
 * watermark reuses the shipped `workshop.failure` record shape so existing
 * remote grouping and tags stay stable, but it never carries an error.
 */
export type WorkshopClientRemoteReporter = Readonly<{
  reportFailure(failure: SanitizedWorkshopFailure, error: unknown): void;
  reportWatermark(watermark: SanitizedWorkshopFailure): void;
}>;

const capturedErrors = new WeakSet<object>();
let remoteReporter: WorkshopClientRemoteReporter | undefined;

export function setWorkshopClientRemoteReporter(
  reporter: WorkshopClientRemoteReporter,
): void {
  remoteReporter = reporter;
}

export type WorkshopClientFailureReportOptions = Readonly<{
  capture?: Error;
  /** HTTP adapters leave local failure presentation to their UI owner. */
  logToConsole?: boolean;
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
  const localFailureId = reportCaughtWorkshopBrowserFailure(error, context, options.logToConsole !== false);

  const capturedError = options.capture ?? error;
  if (remoteReporter === undefined) return localFailureId;

  try {
    if (capturedError instanceof Error && hasServerDigest(capturedError)) {
      return localFailureId;
    }
    if ((typeof capturedError === 'object' && capturedError !== null) || typeof capturedError === 'function') {
      if (capturedErrors.has(capturedError)) return localFailureId;
      capturedErrors.add(capturedError);
    }
    const failure = createSanitizedWorkshopFailure(capturedError, 'browser', {
      ...context,
      ...(localFailureId === null ? {} : { failureId: localFailureId }),
      level: 'error',
      boundary: 'react',
    });
    if (failure === null) return localFailureId;
    remoteReporter.reportFailure(failure, capturedError);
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
    const watermark = sanitizedWorkshopFailureSchema.safeParse({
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
    if (!watermark.success) return;
    remoteReporter?.reportWatermark(watermark.data);
  } catch {
    // A water level is diagnostics; it must never break the preview.
  }
}
