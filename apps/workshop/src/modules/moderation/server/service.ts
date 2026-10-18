import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  restoreWorkshopPackageCommandReader,
  softDeleteWorkshopPackageCommandReader,
  workshopModerationAuditEventIdSchema,
  workshopPackageModerationMutationSchemaV2,
  WorkshopModerationError,
  type WorkshopPackageModerationMutationV2,
} from '@/modules/moderation/domain';
import { v7 as uuidV7 } from 'uuid';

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

export type WorkshopModerationIdGenerator = () => string;
export type WorkshopModerationClock = () => Date;

export type WorkshopModerationService<Transaction> = Readonly<{
  softDeletePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageModerationMutationV2>;
  restorePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageModerationMutationV2>;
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
): WorkshopPackageModerationMutationV2 {
  if (result.ok) return workshopPackageModerationMutationSchemaV2.parse(result.value);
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
  generateId: WorkshopModerationIdGenerator = uuidV7,
  now: WorkshopModerationClock = () => new Date(),
): WorkshopModerationService<Transaction> {
  function generatedAuditEventId(): string {
    return workshopModerationAuditEventIdSchema.parse(generateId());
  }

  return Object.freeze({
    async softDeletePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = softDeleteWorkshopPackageCommandReader.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.softDeletePackage(transaction, {
        actor,
        command,
        auditEventId: command.mutationId ?? generatedAuditEventId(),
        createOccurredAt: () => readOccurredAt(now),
      }));
    },

    async restorePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = restoreWorkshopPackageCommandReader.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.restorePackage(transaction, {
        actor,
        command,
        auditEventId: command.mutationId ?? generatedAuditEventId(),
        createOccurredAt: () => readOccurredAt(now),
      }));
    },
  });
}
