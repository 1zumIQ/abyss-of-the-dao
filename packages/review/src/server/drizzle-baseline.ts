import 'server-only';

import { verifiedReleaseBaselineContent } from '@daoyuan/domain/content-diff/computation';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseLineage,
} from '@daoyuan/database/workshop/schema';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { ReviewBaselinePort } from './persistence';

/**
 * Reads a review baseline from the authoring snapshot of the exact package +
 * release address; Domain verifies the row and decodes its content.
 */
export function createDrizzleWorkshopContentDiffBaselinePort():
ReviewBaselinePort<WorkshopDatabaseTransaction> {
  return Object.freeze({
    readBaseline(transaction, address) {
      return runPromise(Effect.gen(function* () {
        const [row] = yield* awaitPort(transaction.select({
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
        )));
        return verifiedReleaseBaselineContent(row, address);
      }));
    },
  });
}
