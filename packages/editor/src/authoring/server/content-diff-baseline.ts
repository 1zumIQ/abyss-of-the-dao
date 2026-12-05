import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseLineage,
} from '@daoyuan/database/workshop/schema';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { frozenRecordHashMatches } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { and, eq } from 'drizzle-orm';

/**
 * Reads a Draft's comparison baseline only from the immutable authoring
 * snapshot that belongs to the exact package + release address, and returns
 * its decoded content after the snapshot hash and lineage checks. Compiled
 * artifact output is intentionally never used to reconstruct editable content.
 */
export async function readDraftDiffBaseline(
  transaction: WorkshopDatabaseTransaction,
  address: Readonly<{ packageRecordId: string; baseReleaseId: string }>,
): Promise<StoredSubmissionContentData | null> {
  const [row] = await transaction.select({
    releaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
    packageRecordId: workshopPackageReleaseLineage.packageRecordId,
    sourceSubmissionId:
      workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
    sourceContentHash:
      workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
    snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
    snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
    releaseSubmissionId: workshopPackageReleaseLineage.submissionId,
    releaseContentHash: workshopPackageReleaseLineage.contentHash,
    releasePackageId: workshopPackageReleaseLineage.packageId,
    releaseVersion: workshopPackageReleaseLineage.version,
    releaseEnvironment: workshopPackageReleaseLineage.environment,
  }).from(workshopPackageReleaseAuthoringSnapshots).innerJoin(
    workshopPackageReleaseLineage,
    eq(
      workshopPackageReleaseLineage.releaseId,
      workshopPackageReleaseAuthoringSnapshots.releaseId,
    ),
  ).where(and(
    eq(
      workshopPackageReleaseLineage.packageRecordId,
      address.packageRecordId,
    ),
    eq(
      workshopPackageReleaseAuthoringSnapshots.releaseId,
      address.baseReleaseId,
    ),
  ));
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
    return null;
  }
}
