import 'server-only';

import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { readInterruption } from '@daoyuan/monitoring/failure-facts';

import type { TokenRejection } from '../../token-rejection';

/** The check a request's DPoP credentials failed. It never reaches the client, whose answer names no check. */
export type DpopRejectionReason =
  | 'request-not-allowed'
  | 'credentials-missing'
  | `${'grant' | 'access-token' | 'proof'}-${TokenRejection}`
  | 'proof-key-mismatch'
  | 'proof-key-invalid'
  | 'proof-method'
  | 'proof-url'
  | 'proof-stale'
  | 'proof-token-hash'
  | 'proof-replayed';

/** Credentials that do not authorize the request: an expected answer, never a failure to report. */
export class DpopRejected extends Data.TaggedError('DpopRejected')<{
  readonly reason: DpopRejectionReason;
}> {}

/**
 * This server could not verify or issue a credential: a key it derives or
 * imports, or the replay store, failed. That says nothing about the request, so
 * the caller answers a 503 and reports it, with the dependency's failure as the cause.
 */
export class DpopServiceUnavailable extends Data.TaggedError('DpopServiceUnavailable')<{
  readonly stage: 'auth-token-key' | 'auth-proof-key' | 'auth-replay-store';
  readonly reason: 'timeout' | 'aborted' | 'store-unavailable' | 'key-unavailable';
  readonly cause: unknown;
}> {
  override readonly message = `DPoP is unavailable at ${this.stage}`;

  static key(stage: 'auth-token-key' | 'auth-proof-key', cause: unknown): DpopServiceUnavailable {
    return new DpopServiceUnavailable({ stage, reason: 'key-unavailable', cause });
  }

  static replayStore(cause: unknown): DpopServiceUnavailable {
    return new DpopServiceUnavailable({
      stage: 'auth-replay-store', reason: readInterruption(cause) ?? 'store-unavailable', cause,
    });
  }
}

export function reject(reason: DpopRejectionReason): Effect.Effect<never, DpopRejected> {
  return Effect.fail(new DpopRejected({ reason }));
}

export type DpopRejection = Readonly<{ kind: 'rejected'; reason: DpopRejectionReason }>;

/**
 * Runs a verification as the phase `name` and settles its rejection as a value.
 * Rejections are routine and write no log; the reason is an attribute of the
 * phase's trace span, where a sampled invocation shows it to an operator.
 */
export function settleRejection<A, E>(
  name: string,
  verification: Effect.Effect<A, E | DpopRejected>,
): Effect.Effect<A | DpopRejection, Exclude<E, DpopRejected>> {
  return verification.pipe(
    Effect.catchIf(
      (error): error is DpopRejected => error instanceof DpopRejected,
      ({ reason }) => Effect.as(
        Effect.annotateCurrentSpan('daoyuan.reason', reason),
        { kind: 'rejected', reason } as const,
      ),
    ),
    withFailurePhase(name),
  );
}
