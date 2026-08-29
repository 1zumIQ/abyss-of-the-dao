import 'server-only';

import { and, eq, sql } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import {
  workshopAuthoringDrafts,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
} from '@/platform/database/schema';

export type WorkshopCreationReplayRow = Readonly<{
  creationCommandHash: string;
  packageRecordId: string;
  packageId: string;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  deletedAt: Date | null;
  workItemId: string;
  draftId: string;
  baseReleaseId: string | null;
  baseVersion: string | null;
}>;

export async function lockAndReadWorkshopCreationReplay(
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
  clientRequestId: string,
): Promise<WorkshopCreationReplayRow | null> {
  const lockIdentity = [
    'daoyuan.workshop.authoring.creation',
    actorProfileId,
    clientRequestId,
  ].join(':');
  await transaction.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))
  `);

  const [row] = await transaction.select({
    creationCommandHash: workshopPackageVersionWorkflows.creationCommandHash,
    packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    deletedAt: workshopPackages.deletedAt,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    draftId: workshopAuthoringDrafts.draftId,
    baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
    baseVersion: workshopPackageReleases.version,
  }).from(workshopPackageVersionWorkflows).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageVersionWorkflows.packageRecordId,
    ),
  ).innerJoin(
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
    eq(workshopPackageVersionWorkflows.createdByProfileId, actorProfileId),
    eq(workshopPackageVersionWorkflows.creationRequestId, clientRequestId),
  )).limit(1);
  const creationCommandHash = row?.creationCommandHash;
  if (!row || !creationCommandHash) return null;
  return { ...row, creationCommandHash };
}
