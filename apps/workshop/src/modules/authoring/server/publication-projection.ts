import 'server-only';

import {
  projectVisiblePublicationState,
  type VisiblePublicationStateFacts,
} from '@/modules/publication/domain/visible-state';
import type { ReleasePublicationStatus } from '@/modules/publication/domain/release-publication';
import { decodePersistedPublicationFailure } from '@/modules/publication/server/canonical';

export type AuthorPublicationProjectionInput = Readonly<{
  releasePublicationId: string;
  version: string;
  createdAt: string;
  visibleState: Omit<VisiblePublicationStateFacts, 'latestAttemptFailureRetryable'>;
  failureEnvelope: unknown;
  failureHash: string | null;
}>;

export function projectAuthorPublicationStage(
  workItemStatus: 'approved' | 'published',
  visibleStatus: ReleasePublicationStatus,
): 'approved' | 'publishing' | 'publish_failed' | 'published' {
  switch (visibleStatus) {
    case 'pending':
      if (workItemStatus === 'approved') return 'approved';
      break;
    case 'running':
      if (workItemStatus === 'approved') return 'publishing';
      break;
    case 'failed':
      if (workItemStatus === 'approved') return 'publish_failed';
      break;
    case 'succeeded':
      if (workItemStatus === 'published') return 'published';
      break;
  }
  throw new TypeError('Workshop WorkItem terminal state does not match publication facts');
}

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
