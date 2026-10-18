import 'server-only';

import { createHash } from 'node:crypto';

import {
  packageReleaseAuthoringSnapshotCodec,
} from '@/modules/publication/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
} from '@/platform/database/schema';
import { and, eq } from 'drizzle-orm';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type { ContentDiffBaselinePort } from './persistence';

function hashPersistedEnvelope(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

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
        packageRecordId: workshopPackageReleaseAuthoringSnapshots.packageRecordId,
        sourceSubmissionId:
          workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
        sourceContentHash:
          workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
        snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
        snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
        releaseSubmissionId: workshopPackageReleases.submissionId,
        releaseContentHash: workshopPackageReleases.contentHash,
        releasePackageId: workshopPackageReleases.packageId,
        releaseVersion: workshopPackageReleases.version,
        releaseEnvironment: workshopPackageReleases.environment,
      }).from(workshopPackageReleaseAuthoringSnapshots).innerJoin(
        workshopPackageReleases,
        and(
          eq(
            workshopPackageReleases.releaseId,
            workshopPackageReleaseAuthoringSnapshots.releaseId,
          ),
          eq(
            workshopPackageReleases.packageRecordId,
            workshopPackageReleaseAuthoringSnapshots.packageRecordId,
          ),
        ),
      ).where(and(
        eq(
          workshopPackageReleaseAuthoringSnapshots.packageRecordId,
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
          row.snapshotHash !== hashPersistedEnvelope(row.snapshotEnvelope)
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
