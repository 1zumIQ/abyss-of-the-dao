import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * The delivery evidence for one captured failure: the destination accepted
 * it, refused it or the request failed (`rejected`), or no response arrived
 * in time, so whether it was sent is unknown (`unconfirmed`).
 */
export type BrowserFailureDelivery = 'accepted' | 'rejected' | 'unconfirmed';

/**
 * Sends one app failure record to a remote destination. Resolves its delivery
 * evidence (`true`/`false` are accepted and rejected); returns undefined when
 * nothing was captured, for example because the user has not opted in, so a
 * later attempt can still send the failure.
 */
export type BrowserFailureReporter<Failure> = (
  failure: Failure,
  error: unknown,
) => Promise<BrowserFailureDelivery | boolean> | undefined;

/**
 * `recorded`: another runtime, such as the server, reports this failure instead.
 * `unavailable`: no reporter captured it, for example because the SDK did not
 * load. `unconfirmed`: no response confirmed its delivery in time.
 */
export type BrowserFailureUpload = 'sent' | 'recorded' | 'failed' | 'unavailable' | 'unconfirmed';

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
  /** Runs the reporter wait; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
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
  const runner = options.runner ?? liveRunner;
  const deliveries = new WeakMap<object, Promise<BrowserFailureDelivery>>();
  const reporterWaiters = new Set<() => void>();
  let reporter: BrowserFailureReporter<Failure> | undefined;

  const isRecordedElsewhere = (error: unknown): boolean => {
    try {
      return options.isRecordedElsewhere?.(error) === true;
    } catch {
      return false;
    }
  };

  const waitForReporter: Effect.Effect<boolean> = Effect.suspend(() => {
    if (reporter !== undefined) return Effect.succeed(true);
    return Effect.callback<boolean>((resume) => {
      const notify = () => {
        resume(Effect.succeed(true));
      };
      reporterWaiters.add(notify);
      return Effect.sync(() => {
        reporterWaiters.delete(notify);
      });
    }).pipe(Effect.timeoutOrElse({ duration: reporterTimeoutMs, orElse: () => Effect.succeed(false) }));
  });

  const deliver = (
    error: unknown,
    createFailure: () => Failure | null,
    onThrow?: () => void,
  ): Promise<BrowserFailureDelivery> | undefined => {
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
      const delivery = runPromise(awaitPort(attempt).pipe(Effect.match({
        onSuccess: (result): BrowserFailureDelivery => result === true || result === 'accepted' ? 'accepted'
          : result === 'unconfirmed' ? 'unconfirmed' : 'rejected',
        onFailure: (): BrowserFailureDelivery => 'rejected',
      })));
      if (key !== null) deliveries.set(key, delivery);
      return delivery;
    } catch {
      onThrow?.();
      return undefined;
    }
  };
  // `capture` keeps returning one promise per error, as before delivery evidence.
  const acceptances = new WeakMap<Promise<BrowserFailureDelivery>, Promise<boolean>>();
  const capture = (error: unknown, createFailure: () => Failure | null): Promise<boolean> | undefined => {
    const delivery = deliver(error, createFailure);
    if (delivery === undefined) return undefined;
    let accepted = acceptances.get(delivery);
    if (accepted === undefined) {
      accepted = runPromise(Effect.map(awaitPort(delivery), (evidence) => evidence === 'accepted'));
      acceptances.set(delivery, accepted);
    }
    return accepted;
  };

  return {
    setReporter(next) {
      reporter = next;
      for (const notify of reporterWaiters) notify();
      reporterWaiters.clear();
    },
    capture,
    send(error, createFailure) {
      return runPromise(Effect.gen(function* () {
        if (isRecordedElsewhere(error)) return 'recorded';
        if (!(yield* waitForReporter)) return 'unavailable';
        let threw = false;
        const delivery = deliver(error, createFailure, () => { threw = true; });
        if (delivery === undefined) return threw ? 'failed' : 'unavailable';
        const evidence = yield* awaitPort(delivery);
        return evidence === 'accepted' ? 'sent' : evidence === 'unconfirmed' ? 'unconfirmed' : 'failed';
      }).pipe(
        // Observability never escapes to the error screen: whatever went wrong, the upload failed.
        Effect.catchCause((): Effect.Effect<BrowserFailureUpload> => Effect.succeed('failed')),
      ), { runner });
    },
  };
}
