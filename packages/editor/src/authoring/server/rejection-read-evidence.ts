import 'server-only';

import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';
import { sha256CanonicalJson } from '@daoyuan/validation/server/canonical';

import { authoringReadIntegrityFailure } from './draft-read-context';
import { WorkshopAuthoringReadModelError } from './read-model';

type AuthoringRejectionEvidence = Readonly<{
  submissionId: string | null;
  decisionId: string | null;
  outcome: 'approved' | 'rejected' | null;
  detailsEnvelope: unknown;
  detailsHash: string | null;
  decidedAt: Date | null;
}>;

export function decodeAuthoringRejection(evidence: AuthoringRejectionEvidence) {
  if (
    !evidence.submissionId
    || !evidence.decisionId
    || evidence.outcome !== 'rejected'
    || evidence.detailsEnvelope === null
    || !evidence.detailsHash
    || !evidence.decidedAt
  ) {
    return authoringReadIntegrityFailure('Workshop rejection lineage is incomplete');
  }
  try {
    if (sha256CanonicalJson(evidence.detailsEnvelope).sha256 !== evidence.detailsHash) {
      return authoringReadIntegrityFailure('Workshop review decision hash does not match');
    }
    const details = reviewDecisionDetailsCodec.decode(evidence.detailsEnvelope).data;
    if (details.outcome !== 'rejected') {
      return authoringReadIntegrityFailure(
        'Workshop rejection details do not match the decision',
      );
    }
    return {
      reason: details.reason,
      feedback: details.feedback,
      decidedAt: evidence.decidedAt,
    };
  } catch (cause) {
    if (cause instanceof WorkshopAuthoringReadModelError) throw cause;
    return authoringReadIntegrityFailure(
      'Workshop review decision is not current-readable',
      { cause },
    );
  }
}
