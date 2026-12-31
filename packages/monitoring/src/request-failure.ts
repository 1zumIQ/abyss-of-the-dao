import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import type { FailureOutcome } from '@daoyuan/monitoring/failure-facts';

/**
 * How a browser request failed, the same words for every DaoYuan client. The
 * calling operation is not among them: it is the client's own fact, and a
 * transport only adds what it saw.
 */
export type RequestFailureReason =
  /** No response arrived: offline, reset, blocked or timed out. */
  | 'request-failed'
  /** The response started and its body stopped before the end. */
  | 'response-interrupted'
  /** The complete body is not JSON. */
  | 'response-not-json'
  /** The JSON does not match the contract this build reads. */
  | 'response-incompatible'
  /** The server answered with an error status. */
  | 'http-status';

/** Where a request stopped, in the words copied reports use. */
export type RequestFailureStage = 'transport' | 'response' | 'rejected' | 'result';

const STAGES: Readonly<Record<RequestFailureReason, RequestFailureStage>> = {
  'request-failed': 'transport',
  'response-interrupted': 'response',
  'response-not-json': 'response',
  'response-incompatible': 'result',
  'http-status': 'rejected',
};

export function requestFailureStage(reason: RequestFailureReason): RequestFailureStage {
  return STAGES[reason];
}

/**
 * Whether a failed write is known not to have been applied. Only an error
 * status below 500 says so: a lost response, one that cannot be read or a
 * server error does not prove that nothing changed.
 */
export function requestFailureOutcome(
  reason: RequestFailureReason,
  status: number | null,
): Extract<FailureOutcome, 'rejected' | 'unknown'> {
  return reason === 'http-status' && status !== null && status < 500 ? 'rejected' : 'unknown';
}

export type ResponseBodyFailure = Readonly<{
  reason: Extract<RequestFailureReason, 'response-interrupted' | 'response-not-json'>;
  cause: unknown;
}>;

/**
 * Reads a response's JSON body. `Response.json()` rejects alike for a dropped
 * connection and for bytes that are not JSON; reading the text first tells a
 * transfer that can be retried from an answer that cannot.
 */
export function readResponseJson(response: Pick<Response, 'text'>): Effect.Effect<unknown, ResponseBodyFailure> {
  return portStep(() => response.text()).pipe(
    Effect.mapError((cause): ResponseBodyFailure => ({ reason: 'response-interrupted', cause })),
    Effect.flatMap((source) => Effect.try({
      try: () => JSON.parse(source) as unknown,
      catch: (cause): ResponseBodyFailure => ({ reason: 'response-not-json', cause }),
    })),
  );
}
