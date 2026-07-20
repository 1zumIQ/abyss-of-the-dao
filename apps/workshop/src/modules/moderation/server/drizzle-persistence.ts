import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopModerationAuditCodec,
  workshopModerationAuditDataSchemaV1,
  workshopPackageModerationMutationSchemaV1,
  workshopPackageModerationStateSchemaV1,
  type WorkshopModerationAuditDataV1,
} from '@/modules/moderation/domain';
import type {
  RegistryPackageWithdrawalReservationPersistence,
} from '@/modules/registry/server';
import {
  workshopPackageAuditEvents,
  workshopPackageReleases,
  workshopPackages,
} from '@/platform/database/schema';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';

import type {
  WorkshopModerationPersistence,
  WorkshopModerationPersistenceResult,
} from './persistence';

type WorkshopPackageModerationRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  deletedByProfileId: string | null;
  updatedAt: Date;
}>;

const notFound = Object.freeze({
  ok: false,
  code: 'PACKAGE_NOT_FOUND',
} as const);
const stateConflict = Object.freeze({
  ok: false,
  code: 'PACKAGE_STATE_CONFLICT',
} as const);
const integrityFailure = Object.freeze({
  ok: false,
  code: 'MODERATION_DATA_INTEGRITY_FAILED',
} as const);

async function lockPublishedPackage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<WorkshopPackageModerationRow | null> {
  const [row] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
    deletedAt: workshopPackages.deletedAt,
    deletedByProfileId: workshopPackages.deletedByProfileId,
    updatedAt: workshopPackages.updatedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )).for('update');

  if (!row || row.firstPublishedAt === null || row.packageId === null) return null;
  const [release] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.packageRecordId,
    packageRecordId,
  )).limit(1);
  if (!release) return null;
  return row;
}

function projectState(row: WorkshopPackageModerationRow) {
  return workshopPackageModerationStateSchemaV1.parse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedByProfileId: row.deletedByProfileId,
    updatedAt: row.updatedAt.toISOString(),
  });
}

function deletionState(row: WorkshopPackageModerationRow) {
  return Object.freeze({
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedByProfileId: row.deletedByProfileId,
  });
}

function matchesExpectedState(
  row: WorkshopPackageModerationRow,
  expectedDeletedAt: string | null,
  expectedUpdatedAt: string,
): boolean {
  const deletedAtMatches = expectedDeletedAt === null
    ? row.deletedAt === null
    : row.deletedAt?.getTime() === Date.parse(expectedDeletedAt);
  return deletedAtMatches && row.updatedAt.getTime() === Date.parse(expectedUpdatedAt);
}

function transitionTime(observedAt: string, previousUpdatedAt: Date): Date {
  return new Date(Math.max(
    Date.parse(observedAt),
    previousUpdatedAt.getTime() + 1,
  ));
}

function encodeAuditDetails(data: WorkshopModerationAuditDataV1): unknown {
  const envelope = workshopModerationAuditCodec.encode(
    workshopModerationAuditDataSchemaV1.parse(data),
  );
  requireCanonicalJson(envelope);
  return envelope;
}

async function insertAudit(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    eventId: string;
    packageRecordId: string;
    actorProfileId: string;
    eventType: 'package_soft_deleted' | 'package_restored';
    occurredAt: Date;
    details: WorkshopModerationAuditDataV1;
  }>,
): Promise<void> {
  await transaction.insert(workshopPackageAuditEvents).values({
    eventId: input.eventId,
    packageRecordId: input.packageRecordId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    detailsEnvelope: encodeAuditDetails(input.details),
    occurredAt: input.occurredAt,
  });
}

function auditDetails(
  action: 'soft_delete' | 'restore',
  row: WorkshopPackageModerationRow,
  next: WorkshopPackageModerationRow,
  actorProfileId: string,
  reason: string,
): WorkshopModerationAuditDataV1 {
  return workshopModerationAuditDataSchemaV1.parse({
    action,
    actor: { profileId: actorProfileId },
    target: {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
    },
    before: deletionState(row),
    after: deletionState(next),
    reason,
  });
}

export function createDrizzleWorkshopModerationPersistence(
  withdrawalReservations: RegistryPackageWithdrawalReservationPersistence<
    WorkshopDatabaseTransaction
  >,
):
  WorkshopModerationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async softDeletePackage(transaction, record): Promise<WorkshopModerationPersistenceResult> {
      const row = await lockPublishedPackage(transaction, record.command.data.packageRecordId);
      if (!row) return notFound;
      if ((row.deletedAt === null) !== (row.deletedByProfileId === null)) {
        return integrityFailure;
      }
      if (!matchesExpectedState(
        row,
        record.command.data.expectedDeletedAt,
        record.command.data.expectedUpdatedAt,
      )) {
        return stateConflict;
      }
      if (row.deletedAt !== null) {
        return {
          ok: true,
          value: workshopPackageModerationMutationSchemaV1.parse({
            value: projectState(row),
            changed: false,
          }),
        };
      }

      const reservation = await withdrawalReservations
        .lockPackageWithdrawalReservation(transaction, row.packageRecordId);
      if (reservation.status === 'blocked') return stateConflict;
      if (reservation.status === 'integrity') return integrityFailure;

      const occurredAt = transitionTime(record.occurredAt, row.updatedAt);
      const [updated] = await transaction.update(workshopPackages).set({
        deletedAt: occurredAt,
        deletedByProfileId: record.actor.profileId,
        updatedAt: occurredAt,
      }).where(and(
        eq(workshopPackages.packageRecordId, row.packageRecordId),
        isNotNull(workshopPackages.firstPublishedAt),
        isNull(workshopPackages.deletedAt),
        eq(
          workshopPackages.updatedAt,
          new Date(record.command.data.expectedUpdatedAt),
        ),
      )).returning({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        firstPublishedAt: workshopPackages.firstPublishedAt,
        deletedAt: workshopPackages.deletedAt,
        deletedByProfileId: workshopPackages.deletedByProfileId,
        updatedAt: workshopPackages.updatedAt,
      });
      if (!updated || updated.packageId === null) return stateConflict;

      await insertAudit(transaction, {
        eventId: record.auditEventId,
        packageRecordId: row.packageRecordId,
        actorProfileId: record.actor.profileId,
        eventType: 'package_soft_deleted',
        occurredAt,
        details: auditDetails(
          'soft_delete',
          row,
          updated,
          record.actor.profileId,
          record.command.data.reason,
        ),
      });

      return {
        ok: true,
        value: workshopPackageModerationMutationSchemaV1.parse({
          value: projectState(updated),
          changed: true,
        }),
      };
    },

    async restorePackage(transaction, record): Promise<WorkshopModerationPersistenceResult> {
      const row = await lockPublishedPackage(transaction, record.command.data.packageRecordId);
      if (!row) return notFound;
      if ((row.deletedAt === null) !== (row.deletedByProfileId === null)) {
        return integrityFailure;
      }
      if (!matchesExpectedState(
        row,
        record.command.data.expectedDeletedAt,
        record.command.data.expectedUpdatedAt,
      )) {
        return stateConflict;
      }
      if (row.deletedAt === null) {
        return {
          ok: true,
          value: workshopPackageModerationMutationSchemaV1.parse({
            value: projectState(row),
            changed: false,
          }),
        };
      }

      const deletedByProfileId = row.deletedByProfileId;
      if (deletedByProfileId === null) return integrityFailure;
      const expectedDeletedAt = new Date(record.command.data.expectedDeletedAt!);

      const occurredAt = transitionTime(record.occurredAt, row.updatedAt);
      const [updated] = await transaction.update(workshopPackages).set({
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: occurredAt,
      }).where(and(
        eq(workshopPackages.packageRecordId, row.packageRecordId),
        eq(workshopPackages.deletedAt, expectedDeletedAt),
        eq(workshopPackages.deletedByProfileId, deletedByProfileId),
        eq(
          workshopPackages.updatedAt,
          new Date(record.command.data.expectedUpdatedAt),
        ),
      )).returning({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        firstPublishedAt: workshopPackages.firstPublishedAt,
        deletedAt: workshopPackages.deletedAt,
        deletedByProfileId: workshopPackages.deletedByProfileId,
        updatedAt: workshopPackages.updatedAt,
      });
      if (!updated || updated.packageId === null) return stateConflict;

      await insertAudit(transaction, {
        eventId: record.auditEventId,
        packageRecordId: row.packageRecordId,
        actorProfileId: record.actor.profileId,
        eventType: 'package_restored',
        occurredAt,
        details: auditDetails(
          'restore',
          row,
          updated,
          record.actor.profileId,
          record.command.data.reason,
        ),
      });

      return {
        ok: true,
        value: workshopPackageModerationMutationSchemaV1.parse({
          value: projectState(updated),
          changed: true,
        }),
      };
    },
  });
}
