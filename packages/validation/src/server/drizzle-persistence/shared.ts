import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import type { AuthoringDraftData, authoringDraftCodec } from '@daoyuan/domain/mod-content/draft';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  submissionContentCodec,
} from '@daoyuan/domain/submission/content';
import {
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  type WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';

import {
  decodeValidationSnapshotWithLineage,
  sha256CanonicalJson,
} from '../canonical';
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

/** The stored Authoring Draft row a draft reader materializes. */
type ValidationDraftStorageRow = Readonly<{
  draftId: string;
  revision: number;
  contentEnvelope: unknown;
  contentHash: string;
  payloadBytes: number;
  baseContentHash: string;
  basePayloadBytes: number;
}>;

/**
 * Materializes the current Draft content from Authoring's storage within the
 * transaction. Authoring owns the slice storage; the delivery composition
 * supplies its reader.
 */
export type ValidationDraftReader = (
  transaction: WorkshopDatabaseTransaction,
  draft: ValidationDraftStorageRow,
) => Promise<Readonly<{
  envelope: ReturnType<typeof authoringDraftCodec.encode>;
  data: AuthoringDraftData;
}>>;

export type DrizzleWorkshopValidationPersistenceOptions = Readonly<{
  blobEnvironment: 'preview' | 'production';
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder;
  readMaterializedDraft: ValidationDraftReader;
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

function sameAssetIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length
    && left.every((assetId, index) => assetId === right[index]);
}

/**
 * Verifies stored candidate content once: its hash and length against its own
 * canonical bytes, those bytes against the snapshot projection, and its schema
 * and asset set by decoding it. The decoded data is what submission writes.
 */
export function verifySubmissionCandidateProjection(
  candidate: EncodedSubmissionContent,
  projection: ProjectedSubmissionCandidate,
): VerifiedSubmissionContent | null {
  if (
    candidate.contentHash !== projection.contentHash
    || candidate.payloadBytes !== projection.payloadBytes
    || !sameAssetIds(candidate.assetIds, projection.assetIds)
  ) {
    return null;
  }
  try {
    const persistedIdentity = sha256CanonicalJson(candidate.envelope);
    if (
      persistedIdentity.sha256 !== candidate.contentHash
      || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
        !== candidate.payloadBytes
      || persistedIdentity.canonicalJson !== projection.canonicalJson
    ) {
      return null;
    }
    const data = submissionContentCodec.decode(candidate.envelope).data;
    if (!sameAssetIds(Object.keys(data.assets).sort(compareBinaryText), candidate.assetIds)) {
      return null;
    }
    return Object.freeze({ ...candidate, data });
  } catch {
    return null;
  }
}
