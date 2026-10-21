'use client';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
  details?: Readonly<Record<string, unknown>>;
}>;

type WikiClientRemoteReporter = (error: unknown, failure: WikiClientFailure) => void;

let remoteReporter: WikiClientRemoteReporter | undefined;
const reportedFailures = new WeakMap<object, { failure: WikiClientFailure; logged: boolean }>();

/** Installed only by the consented browser SDK bootstrap. */
export function setWikiClientRemoteReporter(reporter: WikiClientRemoteReporter): void {
  remoteReporter = reporter;
}

function createFailureId(): string | null {
  try {
    return crypto.randomUUID();
  } catch {
    return null;
  }
}

/** Logs a caught client failure once and forwards it to Sentry when the user has opted in. */
export function reportWikiClientFailure(
  error: unknown, operation: string,
  options: Readonly<{ failureId?: string; details?: Readonly<Record<string, unknown>>; logToConsole?: boolean }> = {},
): WikiClientFailure {
  const key = typeof error === 'object' && error !== null ? error : null;
  const previous = key === null ? undefined : reportedFailures.get(key);
  const failure: WikiClientFailure = previous?.failure ?? {
    failureId: options.failureId ?? createFailureId(), operation, ...(options.details === undefined ? {} : { details: options.details }),
  };
  const logToConsole = options.logToConsole !== false && !previous?.logged;
  if (key !== null && (previous !== undefined || remoteReporter !== undefined || logToConsole)) {
    reportedFailures.set(key, { failure, logged: previous?.logged || logToConsole });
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
    if (previous === undefined) remoteReporter?.(error, failure);
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
  return failure;
}
