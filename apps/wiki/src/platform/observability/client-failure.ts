'use client';

export type WikiClientFailure = Readonly<{
  failureId: string | null;
  operation: string;
}>;

type WikiClientRemoteReporter = (error: unknown, failure: WikiClientFailure) => void;

let remoteReporter: WikiClientRemoteReporter | undefined;
const reportedFailures = new WeakMap<object, WikiClientFailure>();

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
export function reportWikiClientFailure(error: unknown, operation: string): WikiClientFailure {
  const key = typeof error === 'object' && error !== null ? error : null;
  const previous = key === null ? undefined : reportedFailures.get(key);
  if (previous !== undefined) return previous;

  const failure: WikiClientFailure = { failureId: createFailureId(), operation };
  if (key !== null) reportedFailures.set(key, failure);
  try {
    console.error(`[DaoYuan Wiki] ${operation} failed (${failure.failureId ?? 'no diagnostic ID'})`, error);
    remoteReporter?.(error, failure);
  } catch {
    // Error UI must remain usable when observability is unavailable.
  }
  return failure;
}
