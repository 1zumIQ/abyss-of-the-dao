import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import {
  submissionContentCodec,
  submissionContentEnvelopeSchemaV4,
} from '@daoyuan/domain/submission/content';
import {
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  type WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';

import {
  decodeValidationSnapshotWithLineage,
} from '../canonical';
import type { ValidationDraftPort } from '../draft-port';
import type {
  ValidationReleaseAuthoringSnapshotDecoder,
} from '../inherited-release-source';
import type {
  EncodedSubmissionContent,
  ValidationPersistenceResult,
  VerifiedSubmissionContent,
} from '../persistence';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from '../submission-projection';

export type DrizzleWorkshopValidationPersistenceOptions = Readonly<{
  blobEnvironment: 'preview' | 'production';
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder;
  /** Authoring's Draft rows, which only Authoring queries. */
  drafts: ValidationDraftPort;
}>;

export const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
  retryAfterSeconds?: number,
  cause?: unknown,
): ValidationPersistenceResult<Value> => ({
  ok: false,
  code,
  ...(cause === undefined ? {} : { cause }),
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
});

export function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

export function exactCanonicalValue(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

type ValidationSnapshotPersistenceRow = Readonly<{
  contentEnvelope: unknown;
  payloadBytes: number;
  snapshotHash: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
}>;

export function decodeSnapshotRow(
  row: ValidationSnapshotPersistenceRow,
): StoredValidationSnapshotData {
  return decodeValidationSnapshotWithLineage(row.contentEnvelope, {
    snapshotHash: row.snapshotHash,
    payloadBytes: row.payloadBytes,
    packageRecordId: row.packageRecordId,
    workItemId: row.workItemId,
    draftId: row.draftId,
    revision: row.revision,
    sourceDraftHash: row.sourceDraftHash,
  }).envelope.data;
}

type ProjectedSubmissionCandidate = Extract<
  ReturnType<typeof encodeValidatedSnapshotSubmissionCandidate>,
  { success: true }
>;

/** Keeps the run's frozen identity while comparing its content with the validated snapshot. */
export function verifySubmissionCandidateProjection(
  candidate: Omit<EncodedSubmissionContent, 'assetIds'>,
  projection: ProjectedSubmissionCandidate,
): VerifiedSubmissionContent | null {
  try {
    const stored = canonicalJsonIdentity(candidate.envelope);
    if (stored.sha256 !== candidate.contentHash || stored.payloadBytes !== candidate.payloadBytes) {
      return null;
    }
    if (stored.canonicalJson !== projection.canonicalJson) {
      // The v4 rollout changed the ruleset, so earlier candidates are already
      // stale here. A v4 candidate can still have an older entry-content tag.
      // Verify its exact wire shape before the reader upgrades or strips fields.
      const wire = submissionContentEnvelopeSchemaV4.parse(candidate.envelope);
      if (requireCanonicalJson(wire) !== stored.canonicalJson
        || requireCanonicalJson(submissionContentCodec.decode(wire)) !== projection.canonicalJson) {
        return null;
      }
    }
    return Object.freeze({ ...candidate, data: projection.data, assetIds: projection.assetIds });
  } catch {
    return null;
  }
}
