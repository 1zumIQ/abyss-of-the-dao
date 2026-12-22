import 'server-only';

import {
  reviewDecisionDetailsCodec,
  type ReviewDecisionDetailsDataV1,
} from '@daoyuan/review/domain';
import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';

function encodeCanonicalEnvelope<Envelope>(envelope: Envelope): Readonly<{
  envelope: Envelope;
  canonicalJson: string;
  sha256: string;
}> {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(envelope);
  return Object.freeze({
    envelope,
    canonicalJson,
    sha256,
  });
}

export function hashPersistedReviewEnvelope(value: unknown): string {
  return canonicalJsonSha256(value);
}

export function encodeReviewDecisionDetails(details: ReviewDecisionDetailsDataV1) {
  return encodeCanonicalEnvelope(reviewDecisionDetailsCodec.encode(details));
}

export function encodePublicationBuildPlan(plan: FrozenPublicationPlan) {
  return encodeCanonicalEnvelope(publicationBuildPlanCodec.encode(plan));
}
