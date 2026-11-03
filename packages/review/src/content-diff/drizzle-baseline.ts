import 'server-only';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/publication/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseLineage,
} from '@daoyuan/database/workshop/schema';
import { and, eq } from 'drizzle-orm';

import type { ContentDiffBaselinePort } from './persistence';

/**
 * Resolves a review baseline only from the immutable authoring snapshot that
 * belongs to the exact package + release address. Compiled artifact output is
 * intentionally never used to reconstruct editable content.
 */
export function createDrizzleWorkshopContentDiffBaselinePort():
ContentDiffBaselinePort<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async readBaseline(transaction, address) {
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
          (
            row.snapshotHash !== canonicalJsonSha256(row.snapshotEnvelope)
            && !hasLegacyEntryContentMarkers(row.snapshotEnvelope)
          )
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
    },
  });
}
