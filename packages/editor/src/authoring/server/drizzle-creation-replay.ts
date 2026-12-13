import 'server-only';

import { and, eq, sql } from 'drizzle-orm';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageCreationIntents,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

type WorkshopCreationReplay =
  | Readonly<{
      disposition: 'discarded';
      commandHash: string;
    }>
  | Readonly<{
      disposition: 'active';
      commandHash: string;
      packageRecordId: string;
      packageId: string;
      packageType: WorkshopPackageType;
      ownerProfileId: string | null;
      deletedAt: Date | null;
      workItemId: string;
      draftId: string;
      baseReleaseId: string | null;
      baseVersion: string | null;
    }>;

export const lockAndReadWorkshopCreationReplay = Effect.fn('editor.lock-and-read-workshop-creation-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
  clientRequestId: string,
): Effect.fn.Return<WorkshopCreationReplay | null, unknown> {
  const lockIdentity = [
    'daoyuan.workshop.authoring.creation',
    actorProfileId,
    clientRequestId,
  ].join(':');
  yield* awaitPort(transaction.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))
  `));

  const [row] = yield* awaitPort(transaction.select({
    commandHash: workshopPackageCreationIntents.commandHash,
    intentPackageRecordId: workshopPackageCreationIntents.packageRecordId,
    intentWorkItemId: workshopPackageCreationIntents.workItemId,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    deletedAt: workshopPackages.deletedAt,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    draftId: workshopAuthoringDrafts.draftId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    baseVersion: workshopPackageReleases.version,
  }).from(workshopPackageCreationIntents).leftJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopPackageCreationIntents.packageRecordId,
      ),
      eq(
        workshopPackageVersionWorkflows.workItemId,
        workshopPackageCreationIntents.workItemId,
      ),
    ),
  ).leftJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageVersionWorkflows.packageRecordId,
    ),
  ).leftJoin(
    workshopAuthoringDrafts,
    eq(
      workshopAuthoringDrafts.workItemId,
      workshopPackageVersionWorkflows.workItemId,
    ),
  ).leftJoin(
    workshopPackageReleases,
    and(
      eq(
        workshopPackageReleases.packageRecordId,
        workshopPackageVersionWorkflows.packageRecordId,
      ),
      eq(
        workshopPackageReleases.releaseId,
        workshopPackageVersionWorkflows.baseReleaseId,
      ),
    ),
  ).where(and(
    eq(workshopPackageCreationIntents.createdByProfileId, actorProfileId),
    eq(workshopPackageCreationIntents.clientRequestId, clientRequestId),
  )).limit(1));
  if (!row) return null;
  if (row.intentPackageRecordId === null && row.intentWorkItemId === null) {
    return { disposition: 'discarded', commandHash: row.commandHash };
  }
  if (
    row.intentPackageRecordId === null
    || row.intentWorkItemId === null
    || row.packageRecordId === null
    || row.packageId === null
    || row.packageType === null
    || row.workItemId === null
    || row.draftId === null
  ) {
    throw new Error('Workshop creation intent has incomplete active result lineage');
  }
  return {
    disposition: 'active',
    commandHash: row.commandHash,
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    packageType: row.packageType,
    ownerProfileId: row.ownerProfileId,
    deletedAt: row.deletedAt,
    workItemId: row.workItemId,
    draftId: row.draftId,
    baseReleaseId: row.baseReleaseId,
    baseVersion: row.baseVersion,
  };
});
