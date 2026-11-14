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

export function verifyEncodedSubmissionContent(
  encoded: EncodedSubmissionContent,
): Readonly<{
  content: ReturnType<typeof submissionContentCodec.decode>['data'];
  encoded: EncodedSubmissionContent;
}> | null {
  try {
    const persistedIdentity = sha256CanonicalJson(encoded.envelope);
    if (
      persistedIdentity.sha256 !== encoded.contentHash
      || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
        !== encoded.payloadBytes
    ) {
      return null;
    }
    const content = submissionContentCodec.decode(encoded.envelope).data;
    const assetIds = Object.keys(content.assets).sort(compareBinaryText);
    if (
      assetIds.length !== encoded.assetIds.length
      || assetIds.some((assetId, index) => assetId !== encoded.assetIds[index])
    ) {
      return null;
    }
    return Object.freeze({ content, encoded });
  } catch {
    return null;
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

export function verifySubmissionCandidateProjection(
  candidate: EncodedSubmissionContent,
  projection: ProjectedSubmissionCandidate,
): ReturnType<typeof verifyEncodedSubmissionContent> {
  const verified = verifyEncodedSubmissionContent(candidate);
  return verified !== null
    && candidate.contentHash === projection.contentHash
    && candidate.payloadBytes === projection.payloadBytes
    && candidate.assetIds.length === projection.assetIds.length
    && candidate.assetIds.every(
      (assetId, index) => assetId === projection.assetIds[index],
    )
    && exactCanonicalValue(candidate.envelope, projection.envelope)
    ? verified
    : null;
}
