import 'server-only';

import type { VisiblePublicationStateFacts } from '@daoyuan/publication/domain/visible-state';
import type { ReleasePublicationStatus } from '@daoyuan/publication/domain/release-publication';
import { projectLatestAttemptOutcome } from '@daoyuan/publication/server/publication-evidence';

type AuthorPublicationProjectionInput = Readonly<{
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
  const outcome = projectLatestAttemptOutcome(input.visibleState, input);
  return Object.freeze({
    releasePublicationId: input.releasePublicationId,
    version: input.version,
    status: outcome.status,
    failure: outcome.failure,
    createdAt: input.createdAt,
    updatedAt: outcome.updatedAt,
  });
}
