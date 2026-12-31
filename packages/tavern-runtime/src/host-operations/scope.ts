import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';
import { failureCauses } from '@daoyuan/monitoring/failure-facts';

import {
  HostOperationEndedError,
  readAbortReason,
  readHostOperationEnding,
  type HostOperationEnding,
} from './errors';
import {
  createHostFailureReport,
  type HostFailureDiagnostics,
  type HostFailureReporter,
} from './report';

/**
 * One host operation's lifetime. Requests, subscriptions and timers it starts
 * are registered with it and released when it ends, however it ends. A scope
 * ends once: as completed, as an expected ending, or failed. Only a failure
 * is reported, and a root reports each failure once.
 */
export interface HostOperationScope {
  readonly operation: string;
  /** Shared by every scope of one root operation. */
  readonly traceId: string;
  /** Aborted with the ending or failure when the scope ends. */
  readonly signal: AbortSignal;
  /** The clock of every deadline and wait in this operation; shared by its children. */
  readonly timers: TimerPort;
  readonly ended: boolean;
  /** A scope that ends with this one; ending the child leaves this scope running. */
  child(operation: string): HostOperationScope;
  /**
   * Runs `release` when this scope ends, at once if it already has. The
   * returned function withdraws a release that is no longer needed.
   */
  defer(release: () => void): () => void;
  /** Ends without a failure report. An Error ends it as the abort reason of its owned work. */
  end(reason?: HostOperationEnding | Error): void;
  /**
   * Ends the operation as failed and reports it, unless the scope already
   * ended or the error is itself an expected ending.
   */
  fail(error: unknown, diagnostics?: HostFailureDiagnostics): void;
  /** Rejects work that would start after this scope ended. */
  throwIfEnded(): void;
}

export type HostOperationScopeOptions = Readonly<{
  operation: string;
  /** Correlates this operation's reports; a Workshop action supplies its action ID. */
  traceId?: string;
  actionId?: string;
  /**
   * Receives this operation's failures. A scope without one belongs to a
   * callee whose failures reach its caller's scope as thrown errors.
   */
  reporter?: HostFailureReporter;
  /** An external lifetime: when it aborts, this scope ends with its reason. */
  signal?: AbortSignal;
  /** Deadlines and waits of this operation; tests pass virtual timers. Defaults to the system's. */
  timers?: TimerPort;
}>;

type Root = {
  readonly traceId: string;
  readonly timers: TimerPort;
  readonly actionId?: string;
  readonly reporter?: HostFailureReporter;
  readonly reported: WeakSet<object>;
  readonly fingerprints: Set<string>;
};

export function createRandomHexToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  // getRandomValues is also available to Tavern pages served without HTTPS.
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createHostTraceId(): string {
  return createRandomHexToken(16);
}

/** A failure as its owned work's abort reason; a thrown primitive cannot be one. */
function failureReason(error: unknown): Error {
  return typeof error === 'object' && error !== null
    ? error as Error
    : new TypeError('Tavern host operation failed with a non-Error value');
}

function report(root: Root, operation: string, error: unknown, diagnostics?: HostFailureDiagnostics): void {
  const reporter = root.reporter;
  if (reporter === undefined) return;
  const causes = failureCauses(error);
  if (causes.some((cause) => root.reported.has(cause))) return;
  const failure = createHostFailureReport({
    operation,
    traceId: root.traceId,
    ...(root.actionId === undefined ? {} : { actionId: root.actionId }),
    error,
    ...(diagnostics === undefined ? {} : { diagnostics }),
  });
  for (const cause of causes) root.reported.add(cause);
  // A classified failure class reports once per root; unclassified failures
  // may be distinct defects, so only their identity deduplicates them.
  if (failure.classified) {
    const fingerprint = failure.fingerprint.join('\u0000');
    if (root.fingerprints.has(fingerprint)) return;
    root.fingerprints.add(fingerprint);
  }
  try {
    reporter(failure);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A reporter that throws cannot report itself; the failure still reaches the caller that handles it.
  } catch {
    // Reporting never replaces the failure the caller is handling.
  }
}

function createScope(root: Root, operation: string, parent?: HostOperationScope): HostOperationScope {
  const controller = new AbortController();
  const releases = new Set<() => void>();
  let ended = false;

  const scope: HostOperationScope = Object.freeze({
    operation,
    traceId: root.traceId,
    signal: controller.signal,
    timers: root.timers,
    get ended() { return ended; },
    child: (childOperation: string) => createScope(root, childOperation, scope),
    defer: (release: () => void) => {
      if (ended) {
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The operation already ended and its outcome is decided; a late release only clears a timer or listener it no longer needs.
        try { release(); } catch { /* A release cannot fail the ended operation. */ }
        return () => undefined;
      }
      const owned = () => release();
      releases.add(owned);
      return () => { releases.delete(owned); };
    },
    end: (reason: HostOperationEnding | Error = 'completed') => {
      if (ended) return;
      ended = true;
      controller.abort(typeof reason === 'string' ? new HostOperationEndedError(reason) : reason);
      // Release in reverse order: later work may depend on earlier registrations.
      for (const release of [...releases].reverse()) {
        try {
          release();
          // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Releases clear timers and remove listeners, including host emitters' unsubscriptions; one that throws must not keep the remaining resources alive or change how the scope ended.
        } catch {
          // Every owned resource is still released.
        }
      }
      releases.clear();
    },
    fail: (error: unknown, diagnostics?: HostFailureDiagnostics) => {
      const ending = readHostOperationEnding(error);
      if (ending !== null) {
        scope.end(ending);
        return;
      }
      if (!ended) {
        scope.end(failureReason(error));
      } else if (readHostOperationEnding(readAbortReason(controller.signal)) !== 'completed') {
        // After an expected ending or an earlier failure, a late error is its
        // consequence. Only a completed operation can still fail afterwards.
        return;
      }
      report(root, operation, error, diagnostics);
    },
    throwIfEnded: () => {
      if (ended) throw readAbortReason(controller.signal);
    },
  });

  if (parent !== undefined) {
    const withdraw = parent.defer(() => scope.end(readAbortReason(parent.signal)));
    scope.defer(withdraw);
  }
  return scope;
}

export function createHostOperationScope(options: HostOperationScopeOptions): HostOperationScope {
  const root: Root = {
    traceId: options.traceId ?? options.actionId ?? createHostTraceId(),
    timers: options.timers ?? systemTimers,
    ...(options.actionId === undefined ? {} : { actionId: options.actionId }),
    ...(options.reporter === undefined ? {} : { reporter: options.reporter }),
    reported: new WeakSet(),
    fingerprints: new Set(),
  };
  const scope = createScope(root, options.operation);
  const external = options.signal;
  if (external !== undefined) {
    if (external.aborted) {
      scope.end(readAbortReason(external));
    } else {
      const onAbort = () => scope.end(readAbortReason(external));
      external.addEventListener('abort', onAbort, { once: true });
      scope.defer(() => external.removeEventListener('abort', onAbort));
    }
  }
  return scope;
}

export type HostOperationOutcome<T> =
  | Readonly<{ kind: 'completed'; value: T }>
  | Readonly<{ kind: 'ended'; ending: HostOperationEnding }>
  | Readonly<{ kind: 'failed'; error: unknown }>;

/**
 * Runs work as the whole of `scope`: the scope completes with its value,
 * ends with an expected ending, or fails and reports once. It never rejects.
 */
export async function runHostOperation<T>(
  scope: HostOperationScope,
  work: (scope: HostOperationScope) => Promise<T> | T,
): Promise<HostOperationOutcome<T>> {
  try {
    scope.throwIfEnded();
    const value = await work(scope);
    // Work may end its own scope, for example by failing it with diagnostics.
    const ending = scope.ended ? readHostOperationEnding(readAbortReason(scope.signal)) : 'completed';
    if (ending === null) return Object.freeze({ kind: 'failed', error: readAbortReason(scope.signal) });
    if (ending !== 'completed') return Object.freeze({ kind: 'ended', ending });
    scope.end('completed');
    return Object.freeze({ kind: 'completed', value });
  } catch (error) {
    // Work interrupted by an expected ending ended; an error after the work
    // completed its own scope is still a failure.
    const scopeEnding = scope.ended ? readHostOperationEnding(readAbortReason(scope.signal)) : null;
    const ending = readHostOperationEnding(error) ?? (scopeEnding === 'completed' ? null : scopeEnding);
    if (ending !== null) {
      scope.end(ending);
      return Object.freeze({ kind: 'ended', ending });
    }
    scope.fail(error);
    return Object.freeze({ kind: 'failed', error });
  }
}
