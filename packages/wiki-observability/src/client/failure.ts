'use client';

import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';
import { readRenderDigest } from '@daoyuan/monitoring/failure-reference';
import { formatFailureReport, type FailureReportInput } from '@daoyuan/monitoring/failure-report';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
  details?: Readonly<Record<string, unknown>>;
}>;

type WikiFailureState = {
  failureId: string | null;
  reported?: WikiClientFailure;
  logged: boolean;
  handle?: WikiClientFailureHandle;
};

/** A server-rendered failure's record holds its render digest; the browser sends no second event. */
const failureChannel = createBrowserFailureChannel<WikiClientFailure>({
  isRecordedElsewhere: (error) => readRenderDigest(error) !== null,
});
const failures = new WeakMap<object, WikiFailureState>();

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

// A quiet failure still has an identity. Keep the full report only after logging or capture.
function stateFor(error: object, failureId?: string): WikiFailureState {
  const previous = failures.get(error);
  if (previous) return previous;
  const state = { failureId: failureId ?? createFailureId(), logged: false };
  failures.set(error, state);
  return state;
}

export function wikiClientFailureIdFor(error: object): string | null {
  return stateFor(error).failureId;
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
  const state = typeof error === 'object' && error !== null ? stateFor(error, options.failureId) : null;
  const previous = state?.reported;
  const failure: WikiClientFailure = previous ?? {
    failureId: state ? state.failureId : options.failureId ?? createFailureId(),
    operation,
    ...(options.details === undefined ? {} : { details: options.details }),
  };
  const logToConsole = options.logToConsole !== false && !state?.logged;
  const remember = () => {
    if (!state) return;
    state.reported = failure;
    if (logToConsole) state.logged = true;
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
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A broken Console is the local channel itself; it has nowhere to report and must not stop the remote capture that follows.
  } catch {}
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

/** This browser build's identity; Vinext replaces the expression at build time. */
function wikiBrowserRelease(): string | undefined {
  try {
    return process.env.__VINEXT_BUILD_ID;
  } catch {
    return undefined;
  }
}

export type WikiFailureReportInput = Omit<FailureReportInput, 'app' | 'runtime' | 'release'>;

/**
 * The canonical copied report of a Wiki browser failure: audited labels, never
 * a message. A server-rendered failure is listed under its render digest.
 */
export function formatWikiFailureReport(input: WikiFailureReportInput): string {
  return formatFailureReport({
    ...input,
    renderDigest: input.renderDigest ?? readRenderDigest(input.error),
    app: 'wiki',
    runtime: 'browser',
    release: wikiBrowserRelease(),
  });
}

/**
 * The reference a failure surface shows and the send that uploads it under
 * that same diagnostic ID, once the user turns diagnostics on. `upload` is
 * null for a server-rendered failure: the server already recorded it under its
 * render digest, which the copied report shows instead.
 */
export type WikiClientFailureHandle = Readonly<{
  failureId: string | null;
  /** When the surface first described this failure, in epoch milliseconds. */
  occurredAt: number;
  upload: (() => Promise<BrowserFailureUpload>) | null;
}>;

/**
 * One handle per error, so a surface that re-renders keeps one diagnostic ID,
 * time and upload identity for the failure. Nothing is sent until `upload`
 * runs; a failure the surface already reported keeps its details.
 */
export function wikiClientFailureHandle(error: object, operation: string): WikiClientFailureHandle {
  const state = stateFor(error);
  if (state.handle) return state.handle;
  state.handle = {
    failureId: state.failureId,
    occurredAt: Date.now(),
    upload: readRenderDigest(error) === null ? () => sendWikiClientFailure(error, operation) : null,
  };
  return state.handle;
}
