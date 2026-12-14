import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleaseLineage,
} from '@daoyuan/database/workshop/schema';
import {
  verifiedReleaseBaselineContent,
  type ReleaseBaselineAddress,
} from '@daoyuan/domain/content-diff/computation';
import type { StoredSubmissionContentData } from '@daoyuan/domain/submission/content';
import { and, eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

/**
 * Reads a Draft's comparison baseline from the authoring snapshot of the exact
 * package + release address; Domain verifies the row and decodes its content.
 */
export const readDraftDiffBaseline = Effect.fn('editor.read-draft-diff-baseline')(function* (
  transaction: WorkshopDatabaseTransaction,
  address: ReleaseBaselineAddress,
): Effect.fn.Return<StoredSubmissionContentData | null, unknown> {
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
});
