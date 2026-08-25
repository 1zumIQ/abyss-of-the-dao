import 'server-only';

import {
  projectVisiblePublicationState,
  type VisiblePublicationStateFacts,
} from '@/modules/publication/domain';
import { decodePersistedPublicationFailure } from '@/modules/publication/server/canonical';

export type AuthorPublicationProjectionInput = Readonly<{
  releasePublicationId: string;
  version: string;
  createdAt: string;
  visibleState: Omit<VisiblePublicationStateFacts, 'latestAttemptFailureRetryable'>;
  failureEnvelope: unknown;
  failureHash: string | null;
}>;

export function projectAuthorPublication(
  input: AuthorPublicationProjectionInput,
) {
  const hasFailure = input.failureEnvelope !== null || input.failureHash !== null;
  if ((input.failureEnvelope === null) !== (input.failureHash === null)) {
    throw new TypeError('Workshop publication failure identity is incomplete');
  }
  const failure = hasFailure
    ? decodePersistedPublicationFailure(
        input.failureEnvelope,
        input.failureHash!,
      ).data
    : null;
  const visible = projectVisiblePublicationState({
    ...input.visibleState,
    latestAttemptFailureRetryable: failure?.retryable ?? null,
  });
  if (visible.status !== 'failed' && failure !== null) {
    throw new TypeError('Active Workshop publication exposes a stale failure');
  }
  return Object.freeze({
    releasePublicationId: input.releasePublicationId,
    version: input.version,
    status: visible.status,
    failure: visible.status === 'failed' ? failure : null,
    createdAt: input.createdAt,
    updatedAt: visible.updatedAt,
  });
}
