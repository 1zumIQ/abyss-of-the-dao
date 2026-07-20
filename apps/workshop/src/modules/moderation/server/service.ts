import 'server-only';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  restoreWorkshopPackageCommandSchemaV1,
  softDeleteWorkshopPackageCommandSchemaV1,
  workshopModerationAuditEventIdSchema,
  workshopPackageModerationMutationSchemaV1,
  WorkshopModerationError,
  type WorkshopPackageModerationMutationV1,
} from '@/modules/moderation/domain';
import { v7 as uuidV7 } from 'uuid';

import type {
  WorkshopModerationPersistence,
  WorkshopModerationPersistenceResult,
} from './persistence';

const failureMessages = Object.freeze({
  PACKAGE_NOT_FOUND: 'The requested published Workshop package does not exist',
  PACKAGE_STATE_CONFLICT: 'The Workshop package moderation state has changed',
  MODERATION_DATA_INTEGRITY_FAILED: 'Workshop moderation data is inconsistent',
} as const);

export type WorkshopModerationIdGenerator = () => string;
export type WorkshopModerationClock = () => Date;

export type WorkshopModerationService<Transaction> = Readonly<{
  softDeletePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageModerationMutationV1>;
  restorePackage: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageModerationMutationV1>;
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
): WorkshopPackageModerationMutationV1 {
  if (result.ok) return workshopPackageModerationMutationSchemaV1.parse(result.value);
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
  function auditEventId(): string {
    return workshopModerationAuditEventIdSchema.parse(generateId());
  }

  return Object.freeze({
    async softDeletePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = softDeleteWorkshopPackageCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.softDeletePackage(transaction, {
        actor,
        command,
        auditEventId: auditEventId(),
        occurredAt: readOccurredAt(now),
      }));
    },

    async restorePackage(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = restoreWorkshopPackageCommandSchemaV1.parse(rawCommand);
      return unwrapPersistenceResult(await persistence.restorePackage(transaction, {
        actor,
        command,
        auditEventId: auditEventId(),
        occurredAt: readOccurredAt(now),
      }));
    },
  });
}
