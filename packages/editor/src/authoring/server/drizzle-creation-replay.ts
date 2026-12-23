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
import type { CreatedPackageDraft } from '@daoyuan/editor/authoring/domain';
import { hasWorkshopPackageMutationCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { PersistenceResult } from './persistence';

type ActiveCreationReplay = Extract<WorkshopCreationReplay, { disposition: 'active' }>;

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

const lockAndReadWorkshopCreationReplay = Effect.fn('editor.lock-and-read-workshop-creation-replay')(function* (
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

/**
 * What a repeated creation command answers, or null for a first one. The
 * caller holds the request's advisory lock afterwards, and checks that the
 * replayed Draft has the release lineage its own command creates.
 */
export const replayWorkshopCreation = Effect.fn('editor.replay-workshop-creation')(function* (
  transaction: WorkshopDatabaseTransaction,
  command: Readonly<{ actor: WorkshopActor; clientRequestId: string; creationCommandHash: string }>,
): Effect.fn.Return<PersistenceResult<Readonly<{
  created: CreatedPackageDraft;
  lineage: Pick<ActiveCreationReplay, 'baseReleaseId' | 'baseVersion'>;
}>> | null, unknown> {
  const { actor } = command;
  const replay = yield* lockAndReadWorkshopCreationReplay(transaction, actor.profileId, command.clientRequestId);
  if (!replay) return null;
  if (replay.commandHash !== command.creationCommandHash) return { ok: false, code: 'CREATE_REQUEST_CONFLICT' };
  if (
    replay.disposition === 'discarded'
    || replay.deletedAt !== null
    || !hasWorkshopPackageMutationCapability(actor, replay.packageType, replay.ownerProfileId, 'edit_owned_mod')
  ) {
    return { ok: false, code: 'PACKAGE_NOT_FOUND' };
  }
  const { packageRecordId, packageId, workItemId, draftId, baseReleaseId, baseVersion } = replay;
  return {
    ok: true,
    value: {
      created: { packageRecordId, packageId, workItemId, draftId, revision: 0 },
      lineage: { baseReleaseId, baseVersion },
    },
  };
});
