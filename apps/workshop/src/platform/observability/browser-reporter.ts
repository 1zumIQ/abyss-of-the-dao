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
type WorkshopClientRemoteReporter = Readonly<{
  /** Resolves whether the destination accepted the failure; undefined when consent is off and nothing was captured. */
  reportFailure(failure: SanitizedWorkshopFailure, error: unknown): Promise<boolean> | undefined;
  reportWatermark(watermark: SanitizedWorkshopFailure): void;
}>;

/** `recorded`: a server-rendered failure the server reported instead of the browser. */
type WorkshopClientFailureUpload = 'sent' | 'recorded' | 'failed';

/** Covers loading the consented SDK chunk, then confirming delivery. */
const REMOTE_REPORTER_TIMEOUT_MS = 15_000;
const capturedErrors = new WeakMap<object, Promise<boolean>>();
const remoteReporterWaiters = new Set<() => void>();
let remoteReporter: WorkshopClientRemoteReporter | undefined;

export function setWorkshopClientRemoteReporter(
  reporter: WorkshopClientRemoteReporter,
): void {
  remoteReporter = reporter;
  for (const notify of remoteReporterWaiters) notify();
  remoteReporterWaiters.clear();
}

function waitForRemoteReporter(timeoutMs: number): Promise<boolean> {
  if (remoteReporter !== undefined) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      remoteReporterWaiters.delete(notify);
      resolve(false);
    }, timeoutMs);
    const notify = () => {
      clearTimeout(timer);
      resolve(true);
    };
    remoteReporterWaiters.add(notify);
  });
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
  if (remoteReporter === undefined) return { failureId: localFailureId };

  try {
    if (capturedError instanceof Error && hasServerDigest(capturedError)) {
      return { failureId: localFailureId };
    }
    const key = (typeof capturedError === 'object' && capturedError !== null) || typeof capturedError === 'function'
      ? capturedError
      : null;
    const previous = key === null ? undefined : capturedErrors.get(key);
    if (previous !== undefined) return { failureId: localFailureId, delivery: previous };
    const failure = createSanitizedWorkshopFailure(capturedError, 'browser', {
      ...context,
      ...(localFailureId === null ? {} : { failureId: localFailureId }),
      level: 'error',
      boundary: 'react',
    });
    if (failure === null) return { failureId: localFailureId };
    const attempt = remoteReporter.reportFailure(failure, capturedError);
    if (attempt === undefined) return { failureId: localFailureId };
    const delivery = attempt.then((accepted) => accepted === true, () => false);
    if (key !== null) capturedErrors.set(key, delivery);
    return { failureId: localFailureId, delivery };
  } catch {
    // Error UI must remain usable when observability is unavailable.
    return { failureId: localFailureId };
  }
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
export async function sendWorkshopClientFailure(
  error: unknown,
  context: WorkshopClientFailureContext,
): Promise<WorkshopClientFailureUpload> {
  try {
    if (error instanceof Error && hasServerDigest(error)) return 'recorded';
    if (!await waitForRemoteReporter(REMOTE_REPORTER_TIMEOUT_MS)) return 'failed';
    const { delivery } = captureWorkshopClientFailure(error, context, { logToConsole: false });
    return delivery !== undefined && await delivery ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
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
