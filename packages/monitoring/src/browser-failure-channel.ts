/**
 * Sends one app failure record to a remote destination. Resolves whether the
 * destination accepted it; returns undefined when nothing was captured, for
 * example because the user has not opted in, so a later attempt can still
 * send the failure.
 */
export type BrowserFailureReporter<Failure> = (
  failure: Failure,
  error: unknown,
) => Promise<boolean> | undefined;

/** `recorded`: another runtime, such as the server, reports this failure instead. */
export type BrowserFailureUpload = 'sent' | 'recorded' | 'failed';

export type BrowserFailureChannel<Failure> = Readonly<{
  /** Installs the destination; only the consented SDK bootstrap calls this. */
  setReporter(reporter: BrowserFailureReporter<Failure>): void;
  /**
   * Sends `error` once while a reporter is installed and returns that
   * delivery. A later call for the same error returns the first delivery
   * without sending again. Returns undefined when nothing was captured:
   * without a reporter, for a failure recorded elsewhere, when `createFailure`
   * returns null or when the reporter captured nothing.
   */
  capture(error: unknown, createFailure: () => Failure | null): Promise<boolean> | undefined;
  /**
   * Sends a failure an error screen already shows, waiting for the reporter
   * the consented bootstrap installs. An error sent earlier is not sent
   * again; its first delivery decides the outcome.
   */
  send(error: unknown, createFailure: () => Failure | null): Promise<BrowserFailureUpload>;
}>;

export type BrowserFailureChannelOptions = Readonly<{
  /** Failures another runtime reports; sending one resolves `recorded`. */
  isRecordedElsewhere?: (error: unknown) => boolean;
  /** Covers loading the consented SDK chunk, then confirming delivery. */
  reporterTimeoutMs?: number;
}>;

const DEFAULT_REPORTER_TIMEOUT_MS = 15_000;

/**
 * The browser state around consented failure reporting: the reporter slot and
 * waiting for it, each error's delivery so it is sent at most once, and the
 * send-now outcome. Apps keep their failure records, IDs and console output.
 * Observability failures never escape: error UI must stay usable without it.
 */
export function createBrowserFailureChannel<Failure>(
  options: BrowserFailureChannelOptions = {},
): BrowserFailureChannel<Failure> {
  const reporterTimeoutMs = options.reporterTimeoutMs ?? DEFAULT_REPORTER_TIMEOUT_MS;
  const deliveries = new WeakMap<object, Promise<boolean>>();
  const reporterWaiters = new Set<() => void>();
  let reporter: BrowserFailureReporter<Failure> | undefined;

  const isRecordedElsewhere = (error: unknown): boolean => {
    try {
      return options.isRecordedElsewhere?.(error) === true;
    } catch {
      return false;
    }
  };

  const waitForReporter = (): Promise<boolean> => {
    if (reporter !== undefined) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        reporterWaiters.delete(notify);
        resolve(false);
      }, reporterTimeoutMs);
      const notify = () => {
        clearTimeout(timer);
        resolve(true);
      };
      reporterWaiters.add(notify);
    });
  };

  const capture = (error: unknown, createFailure: () => Failure | null): Promise<boolean> | undefined => {
    if (reporter === undefined) return undefined;
    try {
      if (isRecordedElsewhere(error)) return undefined;
      const key = (typeof error === 'object' && error !== null) || typeof error === 'function' ? error : null;
      const previous = key === null ? undefined : deliveries.get(key);
      if (previous !== undefined) return previous;
      const failure = createFailure();
      if (failure === null) return undefined;
      const attempt = reporter(failure, error);
      if (attempt === undefined) return undefined;
      const delivery = attempt.then((accepted) => accepted === true, () => false);
      if (key !== null) deliveries.set(key, delivery);
      return delivery;
    } catch {
      return undefined;
    }
  };

  return {
    setReporter(next) {
      reporter = next;
      for (const notify of reporterWaiters) notify();
      reporterWaiters.clear();
    },
    capture,
    async send(error, createFailure) {
      try {
        if (isRecordedElsewhere(error)) return 'recorded';
        if (!await waitForReporter()) return 'failed';
        const delivery = capture(error, createFailure);
        return delivery !== undefined && await delivery ? 'sent' : 'failed';
      } catch {
        return 'failed';
      }
    },
  };
}
