import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  restoreWorkshopPackageCommandCodec,
  softDeleteWorkshopPackageCommandCodec,
  workshopPackageModerationMutationSchemaV1,
  WorkshopModerationError,
  type WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';

import type {
  WorkshopModerationPersistence,
  WorkshopModerationPersistenceResult,
} from './persistence';

const failureMessages = Object.freeze({
  PACKAGE_NOT_FOUND: 'The requested published Workshop package does not exist',
  PACKAGE_STATE_CONFLICT: 'The Workshop package moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop moderation mutation ID is already in use',
  MODERATION_DATA_INTEGRITY_FAILED: 'Workshop moderation data is inconsistent',
} as const);

export type WorkshopModerationClock = () => Date;

export type WorkshopModerationCommit = Readonly<{
  mutation: WorkshopPackageModerationMutationV1;
  registryRequestId: string | null;
}>;

export type WorkshopModerationService<Transaction> = Readonly<{
  softDeletePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopModerationCommit>;
  restorePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopModerationCommit>;
}>;

function requireHiddenModerationCapability(actor: WorkshopActor): void {
  if (!hasWorkshopCapability(actor, 'moderate_packages')) {
    throw new WorkshopModerationError(
      'PACKAGE_NOT_FOUND',
      failureMessages.PACKAGE_NOT_FOUND,
    );
  }
}

function unwrapPersistenceResult(
  result: WorkshopModerationPersistenceResult,
): WorkshopModerationCommit {
  if (result.ok) {
    return Object.freeze({
      mutation: workshopPackageModerationMutationSchemaV1.parse(result.value),
      registryRequestId: result.registryRequestId,
    });
  }
  throw new WorkshopModerationError(result.code, failureMessages[result.code]);
}

function readOccurredAt(now: WorkshopModerationClock): string {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new WorkshopModerationError(
      'MODERATION_DATA_INTEGRITY_FAILED',
      failureMessages.MODERATION_DATA_INTEGRITY_FAILED,
    );
  }
  return value.toISOString();
}

export function createWorkshopModerationService<Transaction>(
  persistence: WorkshopModerationPersistence<Transaction>,
  now: WorkshopModerationClock = () => new Date(),
): WorkshopModerationService<Transaction> {
  return Object.freeze({
    async softDeletePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = softDeleteWorkshopPackageCommandCodec.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.softDeletePackage(transaction, {
        actor,
        command,
        createOccurredAt: () => readOccurredAt(now),
      }));
    },

    async restorePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = restoreWorkshopPackageCommandCodec.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.restorePackage(transaction, {
        actor,
        command,
        createOccurredAt: () => readOccurredAt(now),
      }));
    },
  });
}
