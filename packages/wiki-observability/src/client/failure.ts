'use client';

import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';
import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
  details?: Readonly<Record<string, unknown>>;
}>;

type ReportedWikiFailure = { failure: WikiClientFailure; logged: boolean };

/** A server-rendered failure's record holds its render digest; the browser sends no second event. */
const failureChannel = createBrowserFailureChannel<WikiClientFailure>({
  isRecordedElsewhere: (error) => readRenderDigest(error) !== null,
});
const reportedFailures = new WeakMap<object, ReportedWikiFailure>();
/** IDs shown before their error is reported; the report reuses them. */
const assignedFailureIds = new WeakMap<object, string | null>();

/** Installed only by the consented browser SDK bootstrap. */
export function setWikiClientRemoteReporter(reporter: BrowserFailureReporter<WikiClientFailure>): void {
  failureChannel.setReporter(reporter);
}

function createFailureId(): string | null {
  try {
    return crypto.randomUUID();
  } catch {
    return null;
  }
}

/**
 * The diagnostic ID an error is or will be reported under. A screen can show
 * it while rendering, before the effect that reports the error runs.
 */
export function wikiClientFailureIdFor(error: object): string | null {
  const reported = reportedFailures.get(error);
  if (reported) return reported.failure.failureId;
  if (!assignedFailureIds.has(error)) assignedFailureIds.set(error, createFailureId());
  return assignedFailureIds.get(error) ?? null;
}

type WikiClientFailureReportOptions = Readonly<{
  failureId?: string;
  details?: Readonly<Record<string, unknown>>;
  logToConsole?: boolean;
}>;

/**
 * The failure an error already has, or a new one. `remember` keeps it, with
 * its diagnostic ID, for later reports of the same error.
 */
function prepareWikiClientFailure(
  error: unknown, operation: string, options: WikiClientFailureReportOptions,
) {
  const key = typeof error === 'object' && error !== null ? error : null;
  const previous = key === null ? undefined : reportedFailures.get(key);
  const failure: WikiClientFailure = previous?.failure ?? {
    failureId: options.failureId ?? (key !== null && assignedFailureIds.has(key) ? assignedFailureIds.get(key) ?? null : createFailureId()), operation, ...(options.details === undefined ? {} : { details: options.details }),
  };
  const logToConsole = options.logToConsole !== false && !previous?.logged;
  const remember = () => {
    if (key !== null) reportedFailures.set(key, { failure, logged: Boolean(previous?.logged || logToConsole) });
  };
  return { failure, previous, logToConsole, remember };
}

/** Logs a caught client failure once and forwards it to Sentry when the user has opted in. */
export function reportWikiClientFailure(
  error: unknown, operation: string, options: WikiClientFailureReportOptions = {},
): WikiClientFailure {
  const { failure, previous, logToConsole, remember } = prepareWikiClientFailure(error, operation, options);
  // A failure is kept once it is logged or captured.
  if (previous !== undefined || logToConsole) remember();
  try {
    if (logToConsole) {
      // A server-rendered failure is found by its render digest, not a browser ID.
      const renderDigest = readRenderDigest(error);
      console.error(
        `[DaoYuan Wiki] ${operation} failed (${renderDigest === null ? failure.failureId ?? 'no diagnostic ID' : `render digest ${renderDigest}`})`,
        error,
        ...(options.details === undefined ? [] : [options.details]),
      );
    }
  } catch {
    // A broken Console must not prevent remote diagnostics.
  }
  // The delivery never rejects; a later send reads its outcome.
  void failureChannel.capture(error, () => {
    remember();
    return failure;
  });
  return failure;
}

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure sent earlier
 * is not sent again; its first delivery decides the outcome. A server-rendered
 * failure resolves `recorded`: the server's record holds its render digest.
 */
export function sendWikiClientFailure(
  error: unknown,
  operation: string,
): Promise<BrowserFailureUpload> {
  return failureChannel.send(error, () => {
    const { failure, remember } = prepareWikiClientFailure(error, operation, { logToConsole: false });
    remember();
    return failure;
  });
}
