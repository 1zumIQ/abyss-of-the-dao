import 'server-only';

import {
  createdNextVersionDraftSchemaV1,
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  type CreateNextVersionDraftCommandV1,
  type CreatedNextVersionDraft,
  type DeleteUnpublishedPackageCommandV1,
  type DeletedUnpublishedPackage,
} from '@daoyuan/editor/authoring/domain';
import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopCreationCommandHash } from './creation-command';
import {
  persistNextVersionDraft,
  persistUnpublishedPackageDeletion,
  schedulePrivateImageGcHandoffs,
} from './drizzle-persistence';
import type { UnpublishedPackageDeletionParticipant } from './package-deletion-participant';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';

export type DeletedUnpublishedPackageMutation = Readonly<{
  response: DeletedUnpublishedPackage;
  cleanupOutboxIds: readonly string[];
}>;

export function createWorkshopNextVersionDraft(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateNextVersionDraftCommandV1,
  generateId: () => string = uuidV7,
): Promise<CreatedNextVersionDraft> {
  return runPromise(Effect.gen(function* () {
    // Admins hold every capability, so DLC managers also pass this gate.
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const created = unwrapWorkshopAuthoringPersistenceResult(
      (yield* persistNextVersionDraft(transaction, {
        actor,
        packageRecordId: command.data.packageRecordId,
        clientRequestId: command.data.clientRequestId,
        creationCommandHash: workshopCreationCommandHash({
          kind: 'next_version',
          packageRecordId: command.data.packageRecordId,
        }),
        workItemId: workshopWorkItemIdSchema.parse(generateId()),
        draftId: workshopDraftIdSchema.parse(generateId()),
      })),
    );
    return createdNextVersionDraftSchemaV1.parse(created);
  }));
}

/** Cleanup outboxes in the result are deferred by the caller only after the transaction commits. */
export function deleteWorkshopUnpublishedPackage(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: DeleteUnpublishedPackageCommandV1,
  options: Readonly<{
    generateId?: () => string;
    generateCleanupRecordId?: () => string;
    now?: () => Date;
    /** Joins the deletion before the cascade, as the App binds it. */
    participant?: UnpublishedPackageDeletionParticipant<WorkshopDatabaseTransaction>;
  }> = {},
): Promise<DeletedUnpublishedPackageMutation> {
  return runPromise(Effect.gen(function* () {
    const generateId = options.generateId ?? uuidV7;
    requireWorkshopCapability(actor, 'edit_owned_mod');
    const deleted = unwrapWorkshopAuthoringPersistenceResult((yield* persistUnpublishedPackageDeletion(
      transaction,
      {
        actor,
        packageRecordId: command.data.packageRecordId,
        cleanupBatchId: workshopPackageRecordIdSchema.parse(generateId()),
        cleanupOutboxId: workshopPackageRecordIdSchema.parse(generateId()),
        requestedAt: (options.now?.() ?? new Date()).toISOString(),
      },
      options.generateCleanupRecordId,
      options.participant,
    )));
    const gcOutboxIds = yield* schedulePrivateImageGcHandoffs(
      transaction,
      deleted.gcHandoffs,
      generateId,
    );
    return Object.freeze({
      response: deleted.response,
      cleanupOutboxIds: Object.freeze([
        ...(deleted.cleanupOutboxId === null ? [] : [deleted.cleanupOutboxId]),
        ...deleted.participantOutboxIds,
        ...gcOutboxIds,
      ]),
    });
  }));
}
