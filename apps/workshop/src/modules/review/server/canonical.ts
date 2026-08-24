import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  reviewDecisionDetailsCodec,
  reviewFeedbackCodec,
  type ReviewDecisionDetailsDataV1,
} from '@/modules/review/domain';
import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlanV1,
} from '@/modules/publication/domain';
import type { ReviewFeedbackV1 } from '@/modules/content/domain';

function encodeCanonicalEnvelope<Envelope>(envelope: Envelope): Readonly<{
  envelope: Envelope;
  canonicalJson: string;
  sha256: string;
}> {
  const canonicalJson = requireCanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
  });
}

export function hashPersistedReviewEnvelope(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

export function encodeReviewDecisionDetails(details: ReviewDecisionDetailsDataV1) {
  return encodeCanonicalEnvelope(reviewDecisionDetailsCodec.encode(details));
}

export function encodeReviewFeedback(feedback: ReviewFeedbackV1) {
  return encodeCanonicalEnvelope(reviewFeedbackCodec.encode(feedback));
}

export function encodePublicationBuildPlan(plan: FrozenPublicationPlanV1) {
  return encodeCanonicalEnvelope(publicationBuildPlanCodec.encode(plan));
}
