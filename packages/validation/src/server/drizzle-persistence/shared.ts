import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import {
  submissionContentCodec,
  submissionContentEnvelopeSchemaV4,
} from '@daoyuan/domain/submission/content';
import {
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';

import {
  decodeValidationSnapshotWithLineage,
} from '../canonical';
import type { ValidationDraftPort } from '../draft-port';
import { failure, success } from '../persistence-result';
import type {
  EncodedSubmissionContent,
  ValidationPersistenceResult,
  VerifiedSubmissionContent,
} from '../persistence';
import type { EncodedSubmissionCandidate } from '../submission-projection';

export type DrizzleWorkshopValidationPersistenceOptions = Readonly<{
  blobEnvironment: PackageReleaseEnvironment;
  /** Authoring's Draft rows, which only Authoring queries. */
  drafts: ValidationDraftPort;
}>;

export function decodeSnapshotRow(
  row: Parameters<typeof decodeValidationSnapshotWithLineage>[1] & { contentEnvelope: unknown },
): StoredValidationSnapshotData {
  return decodeValidationSnapshotWithLineage(row.contentEnvelope, row).envelope.data;
}

/** Keeps the run's frozen identity while comparing its content with the validated snapshot. */
export function verifySubmissionCandidateProjection(
  candidate: Omit<EncodedSubmissionContent, 'assetIds'>,
  projection: EncodedSubmissionCandidate,
): ValidationPersistenceResult<VerifiedSubmissionContent> {
  try {
    const stored = canonicalJsonIdentity(candidate.envelope);
    if (stored.sha256 !== candidate.contentHash || stored.payloadBytes !== candidate.payloadBytes) {
      return failure('VALIDATION_INFRASTRUCTURE_FAILED', new Error('Submission candidate failed invariant: stored-identity'));
    }
    if (stored.canonicalJson !== projection.canonicalJson) {
      // The v4 rollout changed the ruleset, so earlier candidates are already
      // stale here. A v4 candidate can still have an older entry-content tag.
      // Verify its exact wire shape before the reader upgrades or strips fields.
      const wire = submissionContentEnvelopeSchemaV4.parse(candidate.envelope);
      if (canonicalizeJson(wire) !== stored.canonicalJson
        || canonicalizeJson(submissionContentCodec.decode(wire)) !== projection.canonicalJson) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED', new Error('Submission candidate failed invariant: snapshot-projection'));
      }
    }
    return success(Object.freeze({ ...candidate, data: projection.data, assetIds: projection.assetIds }));
  } catch (cause) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED', cause);
  }
}
