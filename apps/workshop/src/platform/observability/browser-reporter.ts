import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';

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
 * Remote destinations installed only by the optional browser SDK bootstrap
 * after user consent. Failures and capacity watermarks are separate facts; a
 * watermark reuses the shipped `workshop.failure` record shape so existing
 * remote grouping and tags stay stable, but it never carries an error.
 */
type WorkshopClientWatermarkReporter = (watermark: SanitizedWorkshopFailure) => void;

/** `recorded`: a server-rendered failure the server reported instead of the browser. */
type WorkshopClientFailureUpload = BrowserFailureUpload;

/** Failures with a server digest were already reported by the server. */
const failureChannel = createBrowserFailureChannel<SanitizedWorkshopFailure>({
  isRecordedElsewhere: (error) => error instanceof Error && hasServerDigest(error),
});
let watermarkReporter: WorkshopClientWatermarkReporter | undefined;

export function setWorkshopClientRemoteReporter(
  reporter: BrowserFailureReporter<SanitizedWorkshopFailure>,
): void {
  failureChannel.setReporter(reporter);
}

export function setWorkshopClientWatermarkReporter(reporter: WorkshopClientWatermarkReporter): void {
  watermarkReporter = reporter;
}

type WorkshopClientFailureReportOptions = Readonly<{
  capture?: Error;
  /** HTTP adapters leave local failure presentation to their UI owner. */
  logToConsole?: boolean;
}>;

/** Observation-only capacity facts: labels and counters, never user content. */
type WorkshopClientWatermarkContext = Readonly<{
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

type WorkshopClientFailureContext = Omit<WorkshopFailureContext, 'boundary' | 'level'>;

/**
 * Reports locally, then remotely once per error while consent allows it;
 * `delivery` is absent when nothing was captured, so a later send can still
 * capture the failure.
 */
function captureWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
  options: WorkshopClientFailureReportOptions,
): Readonly<{ failureId: string | null; delivery?: Promise<boolean> }> {
  const localFailureId = reportCaughtWorkshopBrowserFailure(error, context, options.logToConsole !== false);
  const capturedError = options.capture ?? error;
  const delivery = failureChannel.capture(
    capturedError,
    () => createBrowserFailure(capturedError, context, localFailureId),
  );
  return delivery === undefined ? { failureId: localFailureId } : { failureId: localFailureId, delivery };
}

function createBrowserFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
  failureId: string | null,
): SanitizedWorkshopFailure | null {
  return createSanitizedWorkshopFailure(error, 'browser', {
    ...context,
    ...(failureId === null ? {} : { failureId }),
    level: 'error',
    boundary: 'react',
  });
}

export function reportWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
  options: WorkshopClientFailureReportOptions = {},
): string | null {
  return captureWorkshopClientFailure(error, context, options).failureId;
}

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure captured
 * earlier is not sent again; its first delivery decides the outcome.
 */
export function sendWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
): Promise<WorkshopClientFailureUpload> {
  return failureChannel.send(error, () => (
    createBrowserFailure(error, context, reportCaughtWorkshopBrowserFailure(error, context, false))
  ));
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
    watermarkReporter?.(watermark.data);
  } catch {
    // A water level is diagnostics; it must never break the preview.
  }
}
