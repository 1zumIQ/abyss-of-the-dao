import 'server-only';

import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { frozenRecordHashMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';

/** The exact package release whose authoring snapshot is a diff baseline. */
export type ReleaseBaselineAddress = Readonly<{
  packageRecordId: string;
  baseReleaseId: string;
}>;

/**
 * One persisted release authoring snapshot joined with the release lineage
 * that published it, as each owner's baseline read fetches it.
 */
export type ReleaseBaselineRow = Readonly<{
  releaseId: string;
  packageRecordId: string;
  sourceSubmissionId: string;
  sourceContentHash: string;
  snapshotEnvelope: unknown;
  snapshotHash: string;
  releaseSubmissionId: string;
  releaseContentHash: string;
  releasePackageId: string;
  releaseVersion: string;
  releaseEnvironment: string;
}>;

/**
 * Resolves a diff baseline only from the immutable authoring snapshot that
 * belongs to the exact package + release address: the stored hash must match
 * the original snapshot bytes, and the snapshot, its source submission and the
 * published release must agree. A missing row, any mismatch or an undecodable
 * snapshot has no baseline. Compiled artifact output is intentionally never
 * used to reconstruct editable content.
 */
export function verifiedReleaseBaselineContent(
  row: ReleaseBaselineRow | undefined,
  address: ReleaseBaselineAddress,
): StoredSubmissionContentData | null {
  if (!row) return null;

  try {
    if (
      !frozenRecordHashMatches(row.snapshotEnvelope, canonicalJsonSha256(row.snapshotEnvelope), row.snapshotHash)
      || row.sourceSubmissionId !== row.releaseSubmissionId
      || row.sourceContentHash !== row.releaseContentHash
    ) {
      return null;
    }
    const snapshot = packageReleaseAuthoringSnapshotCodec.decode(
      row.snapshotEnvelope,
    ).data;
    if (
      snapshot.releaseId !== row.releaseId
      || snapshot.releaseId !== address.baseReleaseId
      || snapshot.packageRecordId !== row.packageRecordId
      || snapshot.packageRecordId !== address.packageRecordId
      || snapshot.sourceSubmissionId !== row.sourceSubmissionId
      || snapshot.sourceContentHash !== row.sourceContentHash
      || snapshot.packageId !== row.releasePackageId
      || snapshot.version !== row.releaseVersion
      || snapshot.environment !== row.releaseEnvironment
    ) {
      return null;
    }
    return snapshot.content.data;
  } catch {
    // An undecodable snapshot is no baseline, like a mismatched one.
    return null;
  }
}
