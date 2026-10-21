'use client';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
  details?: Readonly<Record<string, unknown>>;
}>;

/** Resolves whether the destination accepted the failure; undefined when consent is off and nothing was captured. */
type WikiClientRemoteReporter = (error: unknown, failure: WikiClientFailure) => Promise<boolean> | undefined;

type ReportedWikiFailure = { failure: WikiClientFailure; logged: boolean; delivery?: Promise<boolean> };

/** Covers loading the consented SDK chunk, then confirming delivery. */
const REMOTE_REPORTER_TIMEOUT_MS = 15_000;

let remoteReporter: WikiClientRemoteReporter | undefined;
const reportedFailures = new WeakMap<object, ReportedWikiFailure>();
const remoteReporterWaiters = new Set<() => void>();

/** Installed only by the consented browser SDK bootstrap. */
export function setWikiClientRemoteReporter(reporter: WikiClientRemoteReporter): void {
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

function createFailureId(): string | null {
  try {
    return crypto.randomUUID();
  } catch {
    return null;
  }
}

type WikiClientFailureReportOptions = Readonly<{
  failureId?: string;
  details?: Readonly<Record<string, unknown>>;
  logToConsole?: boolean;
}>;

/**
 * Logs once, then sends once the reporter is installed and consent allows it;
 * `delivery` is absent until something was captured.
 */
function captureWikiClientFailure(
  error: unknown, operation: string, options: WikiClientFailureReportOptions,
): Readonly<ReportedWikiFailure> {
  const key = typeof error === 'object' && error !== null ? error : null;
  const previous = key === null ? undefined : reportedFailures.get(key);
  const failure: WikiClientFailure = previous?.failure ?? {
    failureId: options.failureId ?? createFailureId(), operation, ...(options.details === undefined ? {} : { details: options.details }),
  };
  const logToConsole = options.logToConsole !== false && !previous?.logged;
  const record: ReportedWikiFailure = {
    failure,
    logged: Boolean(previous?.logged || logToConsole),
    ...(previous?.delivery === undefined ? {} : { delivery: previous.delivery }),
  };
  if (key !== null && (previous !== undefined || remoteReporter !== undefined || logToConsole)) {
    reportedFailures.set(key, record);
  }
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
  try {
    const attempt = record.delivery === undefined ? remoteReporter?.(error, failure) : undefined;
    if (attempt !== undefined) record.delivery = attempt.then((accepted) => accepted === true, () => false);
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
  return record;
}

/** Logs a caught client failure once and forwards it to Sentry when the user has opted in. */
export function reportWikiClientFailure(
  error: unknown, operation: string, options: WikiClientFailureReportOptions = {},
): WikiClientFailure {
  return captureWikiClientFailure(error, operation, options).failure;
}

/**
 * Sends a failure an error screen already shows, under the same diagnostic ID,
 * once user consent has installed the remote reporter. A failure sent earlier
 * is not sent again; its first delivery decides the outcome.
 */
export async function sendWikiClientFailure(error: unknown, operation: string): Promise<'sent' | 'failed'> {
  try {
    if (!await waitForRemoteReporter(REMOTE_REPORTER_TIMEOUT_MS)) return 'failed';
    const { delivery } = captureWikiClientFailure(error, operation, { logToConsole: false });
    return delivery !== undefined && await delivery ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
