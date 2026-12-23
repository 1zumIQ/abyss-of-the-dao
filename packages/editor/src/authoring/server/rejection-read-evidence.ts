import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import 'server-only';

import { reviewDecisionDetailsCodec } from '@daoyuan/review/domain';

type ReviewDecisionDetails = ReturnType<typeof reviewDecisionDetailsCodec.decode>['data'];

import { authoringReadIntegrityFailure } from './draft-read-context';
import { WorkshopAuthoringReadModelError } from './read-model';

type AuthoringDecisionEvidence = Readonly<{
  submissionId: string | null;
  decisionId: string | null;
  outcome: 'approved' | 'rejected' | null;
  detailsEnvelope: unknown;
  detailsHash: string | null;
  decidedAt: Date | null;
}>;

/** The verified details of a review decision that must have this outcome. */
export function decodeAuthoringDecision<Outcome extends ReviewDecisionDetails['outcome']>(
  evidence: AuthoringDecisionEvidence,
  outcome: Outcome,
) {
  if (
    !evidence.submissionId
    || !evidence.decisionId
    || evidence.outcome !== outcome
    || evidence.detailsEnvelope === null
    || !evidence.detailsHash
    || !evidence.decidedAt
  ) {
    return authoringReadIntegrityFailure(`Workshop ${outcome} review decision lineage is incomplete`);
  }
  try {
    if (canonicalJsonSha256(evidence.detailsEnvelope) !== evidence.detailsHash) {
      return authoringReadIntegrityFailure('Workshop review decision hash does not match');
    }
    const details = reviewDecisionDetailsCodec.decode(evidence.detailsEnvelope).data;
    if (!hasOutcome(details, outcome)) {
      return authoringReadIntegrityFailure(`Workshop ${outcome} review decision has details of another outcome`);
    }
    return { details, decidedAt: evidence.decidedAt };
  } catch (cause) {
    if (cause instanceof WorkshopAuthoringReadModelError) throw cause;
    return authoringReadIntegrityFailure(
      'Workshop review decision is not current-readable',
      { cause },
    );
  }
}

function hasOutcome<Outcome extends ReviewDecisionDetails['outcome']>(
  details: ReviewDecisionDetails,
  outcome: Outcome,
): details is Extract<ReviewDecisionDetails, { outcome: Outcome }> {
  return details.outcome === outcome;
}

export function decodeAuthoringRejection(evidence: AuthoringDecisionEvidence) {
  const { details: { reason, feedback }, decidedAt } = decodeAuthoringDecision(evidence, 'rejected');
  return { reason, feedback, decidedAt };
}
