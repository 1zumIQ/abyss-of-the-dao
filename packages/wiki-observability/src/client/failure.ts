'use client';

import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';
import { formatFailureReport, type FailureReportInput } from '@daoyuan/monitoring/failure-report';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
  details?: Readonly<Record<string, unknown>>;
}>;

type ReportedWikiFailure = { failure: WikiClientFailure; logged: boolean };

const failureChannel = createBrowserFailureChannel<WikiClientFailure>();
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
      console.error(
        `[DaoYuan Wiki] ${operation} failed (${failure.failureId ?? 'no diagnostic ID'})`,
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
 * is not sent again; its first delivery decides the outcome.
 */
export async function sendWikiClientFailure(
  error: unknown,
  operation: string,
): Promise<Exclude<BrowserFailureUpload, 'recorded'>> {
  const outcome = await failureChannel.send(error, () => {
    const { failure, remember } = prepareWikiClientFailure(error, operation, { logToConsole: false });
    remember();
    return failure;
  });
  // Wiki has no server-recorded browser failures; keep the delivery evidence otherwise.
  return outcome === 'recorded' ? 'failed' : outcome;
}

/** This browser build's identity; Vinext replaces the expression at build time. */
function wikiBrowserRelease(): string | undefined {
  try {
    return process.env.__VINEXT_BUILD_ID;
  } catch {
    return undefined;
  }
}

export type WikiFailureReportInput = Omit<FailureReportInput, 'app' | 'runtime' | 'release'>;

/** The canonical copied report of a Wiki browser failure: audited labels, never a message. */
export function formatWikiFailureReport(input: WikiFailureReportInput): string {
  return formatFailureReport({ ...input, app: 'wiki', runtime: 'browser', release: wikiBrowserRelease() });
}

/**
 * The reference a failure surface shows and the send that uploads it under
 * that same diagnostic ID, once the user turns diagnostics on.
 */
export type WikiClientFailureHandle = Readonly<{
  failureId: string | null;
  /** When the surface first described this failure, in epoch milliseconds. */
  occurredAt: number;
  upload: () => Promise<Exclude<BrowserFailureUpload, 'recorded'>>;
}>;

const failureHandles = new WeakMap<object, WikiClientFailureHandle>();

/**
 * One handle per error, so a surface that re-renders keeps one diagnostic ID,
 * time and upload identity for the failure. Nothing is sent until `upload`
 * runs; a failure the surface already reported keeps its details.
 */
export function wikiClientFailureHandle(error: object, operation: string): WikiClientFailureHandle {
  const previous = failureHandles.get(error);
  if (previous !== undefined) return previous;
  const handle: WikiClientFailureHandle = {
    failureId: wikiClientFailureIdFor(error),
    occurredAt: Date.now(),
    upload: () => sendWikiClientFailure(error, operation),
  };
  failureHandles.set(error, handle);
  return handle;
}
