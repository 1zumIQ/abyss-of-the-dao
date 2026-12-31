import 'server-only';

import type { ReadonlyData } from '@daoyuan/schema/deep-freeze';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  PrepareRegistryPublicationRequestInput,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
} from './persistence';

/** A request of the given kinds that is waiting for, in, or past publication. */
export type RegistryPreparedRequest<Kind extends RegistryPublicationRequestRead['kind']> = Readonly<{
  requestId: string;
  kind: Kind;
  status: Exclude<RegistryPublicationRequestRead['status'], 'failed'>;
}>;

/** Every idempotency key of one target starts with this; the failed request it retries, or `initial`, follows. */
export function requestRetryKeyPrefix(targetPrefix: string): string {
  return `${targetPrefix}:retry:`;
}

/**
 * Finds or prepares the request of one frozen target. A retryable failure is
 * succeeded by a new request keyed by the failed one, so concurrent callers
 * converge; a permanent failure stops the target.
 */
export const prepareRetryableRequest = Effect.fn('registry.publication.prepare-retryable-request')(function* <
  Transaction,
  Kind extends RegistryPublicationRequestRead['kind'],
>(
  transaction: Transaction,
  options: Readonly<{
    persistence: Pick<RegistryPublicationPersistence<Transaction>, 'readRequestByIdempotencyKey' | 'prepareRequest'>;
    generateId: () => string;
    kind: Kind;
    targetPrefix: string;
    input: ReadonlyData<Omit<PrepareRegistryPublicationRequestInput, 'requestId' | 'idempotencyKey'>>;
    /** Throws unless a stored request froze this target. */
    assertSameTarget: (existing: RegistryPublicationRequestRead) => void;
    permanentFailure: () => Error;
    invalidLineage: () => Error;
  }>,
): Effect.fn.Return<RegistryPreparedRequest<Kind>, unknown> {
  const { persistence, input } = options;
  const visited = new Set<string>();
  let incarnation = 'initial';
  for (;;) {
    const idempotencyKey = `${requestRetryKeyPrefix(options.targetPrefix)}${incarnation}`;
    const existing = yield* awaitPort(persistence.readRequestByIdempotencyKey(
      transaction,
      { environment: input.environment, idempotencyKey },
    ));
    if (existing !== null) options.assertSameTarget(existing);
    const { requestId, status, failure } = existing ?? (yield* awaitPort(persistence.prepareRequest(transaction, {
      ...input,
      requestId: options.generateId(),
      idempotencyKey,
    }))).request;
    if (status !== 'failed') return Object.freeze({ requestId, kind: options.kind, status });
    if (failure?.data.retryable !== true) throw options.permanentFailure();
    if (visited.has(requestId)) throw options.invalidLineage();
    visited.add(requestId);
    incarnation = requestId;
  }
});
