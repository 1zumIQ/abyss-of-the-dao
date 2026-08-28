import 'server-only';

import {
  hasWorkshopCapability,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  listWorkshopPackageReleaseGovernanceQuerySchemaV1,
  restoreWorkshopPackageReleaseCommandCodec,
  workshopModerationPackageRecordIdSchema,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  workshopPackageReleaseModerationMutationSchemaV1,
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
  type WorkshopPackageReleaseModerationMutationV1,
  type WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';

import type {
  WorkshopPackageReleaseModerationPersistence,
  WorkshopPackageReleaseModerationPersistenceResult,
  WorkshopPackageReleaseReadPersistence,
} from './release-persistence';

const failureMessages = Object.freeze({
  RELEASE_NOT_FOUND: 'The requested published Workshop release does not exist',
  RELEASE_STATE_CONFLICT: 'The Workshop release moderation state has changed',
  MUTATION_ID_CONFLICT: 'The Workshop release moderation mutation ID is already in use',
  RELEASE_MODERATION_DATA_INTEGRITY_FAILED:
    'Workshop release moderation data is inconsistent',
} as const);

export type WorkshopPackageReleaseModerationClock = () => Date;

export type WorkshopPackageReleaseModerationCommit = Readonly<{
  mutation: WorkshopPackageReleaseModerationMutationV1;
  registryRequestId: string | null;
}>;

export type WorkshopPackageReleaseReadService<Transaction> = Readonly<{
  readPackageReleases: (
    actor: WorkshopActor,
    transaction: Transaction,
    packageRecordId: unknown,
    query: unknown,
  ) => Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null>;
}>;

export type WorkshopPackageReleaseModerationService<Transaction> = Readonly<{
  yankRelease: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageReleaseModerationCommit>;
  restoreRelease: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: unknown,
  ) => Promise<WorkshopPackageReleaseModerationCommit>;
}>;

function requireHiddenModerationCapability(actor: WorkshopActor): void {
  if (!hasWorkshopCapability(actor, 'moderate_packages')) {
    throw new WorkshopReleaseModerationError(
      'RELEASE_NOT_FOUND',
      failureMessages.RELEASE_NOT_FOUND,
    );
  }
}

export function createWorkshopPackageReleaseReadService<Transaction>(
  persistence: WorkshopPackageReleaseReadPersistence<Transaction>,
): WorkshopPackageReleaseReadService<Transaction> {
  return Object.freeze({
    async readPackageReleases(actor, transaction, rawPackageRecordId, rawQuery) {
      requireWorkshopCapability(actor, 'moderate_packages');
      const packageRecordId = workshopModerationPackageRecordIdSchema.parse(
        rawPackageRecordId,
      );
      const query = listWorkshopPackageReleaseGovernanceQuerySchemaV1.parse(
        rawQuery,
      );
      const result = await persistence.readPackageReleases(
        transaction,
        packageRecordId,
        query,
      );
      return result === null
        ? null
        : workshopPackageReleaseGovernanceReadModelSchemaV1.parse(result);
    },
  });
}

function readOccurredAt(now: WorkshopPackageReleaseModerationClock): string {
  const value = now();
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new WorkshopReleaseModerationError(
      'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
      failureMessages.RELEASE_MODERATION_DATA_INTEGRITY_FAILED,
    );
  }
  return value.toISOString();
}

function unwrapPersistenceResult(
  result: WorkshopPackageReleaseModerationPersistenceResult,
): WorkshopPackageReleaseModerationCommit {
  if (result.ok) {
    return Object.freeze({
      mutation: workshopPackageReleaseModerationMutationSchemaV1.parse(
        result.value,
      ),
      registryRequestId: result.registryRequestId,
    });
  }
  throw new WorkshopReleaseModerationError(
    result.code,
    failureMessages[result.code],
  );
}

export function createWorkshopPackageReleaseModerationService<Transaction>(
  persistence: WorkshopPackageReleaseModerationPersistence<Transaction>,
  now: WorkshopPackageReleaseModerationClock = () => new Date(),
): WorkshopPackageReleaseModerationService<Transaction> {
  return Object.freeze({
    async yankRelease(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = yankWorkshopPackageReleaseCommandCodec.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.yankRelease(transaction, {
        actor,
        command,
        createOccurredAt: () => readOccurredAt(now),
      }));
    },

    async restoreRelease(actor, transaction, rawCommand) {
      requireHiddenModerationCapability(actor);
      const command = restoreWorkshopPackageReleaseCommandCodec.decode(rawCommand).data;
      return unwrapPersistenceResult(await persistence.restoreRelease(transaction, {
        actor,
        command,
        createOccurredAt: () => readOccurredAt(now),
      }));
    },
  });
}
