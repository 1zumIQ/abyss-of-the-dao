import {
  createBrowserFailureChannel,
  type BrowserFailureReporter,
  type BrowserFailureUpload,
} from '@daoyuan/monitoring/browser-failure-channel';
import { createFailureId, parseFailureId, readRenderDigest } from '@daoyuan/monitoring/failure-reference';

/** What an owner says about a browser failure it reports or shows. */
export type BrowserFailureContext = Readonly<{
  operation: string;
  /** The server failure ID of the response that failed, which the browser's report then shares. */
  failureId?: string | null | undefined;
}>;

export type BrowserFailureReportOptions = Readonly<{
  /** The error to send in place of a presentation wrapper; both share one identity. */
  capture?: Error;
  /** False when the surface or an adapter's caller presents the failure. */
  logToConsole?: boolean;
}>;

/**
 * The reference a failure surface shows and the send that uploads the failure
 * under it. `upload` is null for a failure that may not be sent: one its owner
 * deliberately leaves unreported, or one the server recorded under its render
 * digest.
 */
export type BrowserFailureHandle = Readonly<{
  failureId: string;
  /** When the failure was first described, in epoch milliseconds. */
  occurredAt: number;
  upload: (() => Promise<BrowserFailureUpload>) | null;
}>;

type FailureState<Context> = {
  readonly failureId: string;
  readonly occurredAt: number;
  /** The error this failure is sent as. */
  readonly captured: unknown;
  context?: Context;
  reported: boolean;
  logged: boolean;
  sendable?: BrowserFailureHandle;
  copyOnly?: BrowserFailureHandle;
};

export type BrowserFailureReports<Context extends BrowserFailureContext, Failure> = Readonly<{
  /** Installs the destination; only the consented SDK bootstrap calls this. */
  setReporter(reporter: BrowserFailureReporter<Failure>): void;
  /**
   * Names a failure without reporting it, such as an expected rejection a
   * surface still shows, and returns its failure ID.
   */
  note(error: unknown, context: Context): string;
  /** Logs a failure once and sends it once while consent allows. Returns its failure ID. */
  report(error: unknown, context: Context, options?: BrowserFailureReportOptions): string;
  /** Sends a failure an error screen already shows, under the same ID. */
  send(error: unknown, context: Context): Promise<BrowserFailureUpload>;
  /** One stable handle per error, for a surface that re-derives its details on every render. */
  handle(error: unknown, context: Context): BrowserFailureHandle;
  /** The context a failure was first named or reported under. */
  contextOf(error: unknown): Context | undefined;
  /** Whether an owner reported the failure, so its ID can resolve to a record. */
  isReported(error: unknown): boolean;
}>;

export type BrowserFailureReportsOptions<Context extends BrowserFailureContext, Failure> = Readonly<{
  /** The Console prefix, such as `DaoYuan Wiki`. */
  label: string;
  /** The owner's name in the Console line; its operation by default. */
  describe?: (context: Context) => string;
  /** The owner's facts the error does not hold, printed after it in the Console. */
  consoleFacts?: (context: Context) => Readonly<Record<string, unknown>> | undefined;
  /** The record the remote reporter receives; null when the context is invalid. */
  createRecord: (error: unknown, context: Context, failureId: string) => Failure | null;
  /** Whether a surface may send a failure nothing reported before. */
  sendsUnreported: boolean;
}>;

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * The browser's failures, one identity per error. The first owner that reports
 * a failure decides its operation and facts; the Console line, the remote
 * event, the surface's copied report and a later send all read that one
 * description, so they cannot disagree. Reporting never throws.
 */
export function createBrowserFailureReports<Context extends BrowserFailureContext, Failure>(
  options: BrowserFailureReportsOptions<Context, Failure>,
): BrowserFailureReports<Context, Failure> {
  // A server-rendered failure's record holds its render digest; the browser sends no second event.
  const channel = createBrowserFailureChannel<Failure>({
    isRecordedElsewhere: (error) => readRenderDigest(error) !== null,
  });
  const states = new WeakMap<object, FailureState<Context>>();

  const stateOf = (error: unknown, context: Context, captured: unknown = error): FailureState<Context> => {
    const known = (isObject(error) ? states.get(error) : undefined)
      ?? (isObject(captured) ? states.get(captured) : undefined);
    const state: FailureState<Context> = known ?? {
      failureId: parseFailureId(context.failureId) ?? createFailureId(),
      occurredAt: Date.now(),
      captured,
      reported: false,
      logged: false,
    };
    state.context ??= context;
    if (isObject(error)) states.set(error, state);
    if (isObject(captured) && !states.has(captured)) states.set(captured, state);
    return state;
  };
  const recordOf = (state: FailureState<Context>) => () => (
    options.createRecord(state.captured, state.context!, state.failureId)
  );
  const send = (error: unknown, context: Context): Promise<BrowserFailureUpload> => {
    const state = stateOf(error, context);
    return channel.send(state.captured, recordOf(state));
  };

  return {
    setReporter: (reporter) => channel.setReporter(reporter),
    note: (error, context) => stateOf(error, context).failureId,
    report(error, context, reportOptions) {
      const state = stateOf(error, context, reportOptions?.capture ?? error);
      // The first report decides; a surface that only described the failure before knew less.
      const named = state.reported ? state.context ?? context : context;
      state.context = named;
      state.reported = true;
      if (reportOptions?.logToConsole !== false && !state.logged) {
        state.logged = true;
        try {
          // A server-rendered failure is found by its render digest, not a browser ID.
          const renderDigest = readRenderDigest(error);
          const facts = options.consoleFacts?.(named);
          console.error(
            `[${options.label}] ${options.describe?.(named) ?? named.operation} failed (${
              renderDigest === null ? state.failureId : `render digest ${renderDigest}`})`,
            error,
            ...(facts === undefined ? [] : [facts]),
          );
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A broken Console is the local channel itself; it has nowhere to report and must not stop the remote capture that follows.
        } catch {}
      }
      // The delivery never rejects; a later send reads its outcome.
      void channel.capture(state.captured, recordOf(state));
      return state.failureId;
    },
    send,
    handle(error, context) {
      const state = stateOf(error, context);
      const sendable = isObject(error) && readRenderDigest(error) === null
        && (state.reported || options.sendsUnreported);
      const reference = { failureId: state.failureId, occurredAt: state.occurredAt };
      return sendable
        ? state.sendable ??= { ...reference, upload: () => send(error, context) }
        : state.copyOnly ??= { ...reference, upload: null };
    },
    contextOf: (error) => (isObject(error) ? states.get(error)?.context : undefined),
    isReported: (error) => isObject(error) && states.get(error)?.reported === true,
  };
}
