import 'server-only';

import type { z } from 'zod';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopModerationAuditCodec,
  workshopModerationAuditDataSchemaV1,
  workshopPackageModerationMutationSchemaV1,
  workshopPackageModerationStateSchemaV1,
  WorkshopModerationError,
  type RestoreWorkshopPackageCommandDataV1,
  type SoftDeleteWorkshopPackageCommandDataV1,
  type WorkshopModerationAuditDataV1,
  type WorkshopPackageModerationMutationV1,
  type WorkshopPackageModerationStateV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import {
  workshopPackageAuditEvents,
  workshopPackageReleases,
  workshopPackages,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  eq,
  isNotNull,
  isNull,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopModerationPersistence,
  WorkshopModerationPersistenceResult,
  WorkshopRestorePackageRecord,
  WorkshopSoftDeletePackageRecord,
} from './persistence';
import type { WorkshopModerationRegistryAvailability } from './registry-availability';
import {
  lockPublishedPackage,
  packageModerationRowProjection,
  type WorkshopPackageModerationRow,
} from './published-package-row';


type WorkshopPackageModerationAction = 'soft_delete' | 'restore';
type WorkshopPackageModerationRecord =
  | WorkshopSoftDeletePackageRecord
  | WorkshopRestorePackageRecord;
type WorkshopPackageModerationCommand =
  | SoftDeleteWorkshopPackageCommandDataV1
  | RestoreWorkshopPackageCommandDataV1;

const notFound = Object.freeze({
  ok: false,
  code: 'PACKAGE_NOT_FOUND',
} as const);
const stateConflict = Object.freeze({
  ok: false,
  code: 'PACKAGE_STATE_CONFLICT',
} as const);
const mutationIdConflict = Object.freeze({
  ok: false,
  code: 'MUTATION_ID_CONFLICT',
} as const);
const integrityFailure = Object.freeze({
  ok: false,
  code: 'MODERATION_DATA_INTEGRITY_FAILED',
} as const);

function abortClaimedMutation(options?: ErrorOptions): never {
  throw new WorkshopModerationError(
    'MODERATION_DATA_INTEGRITY_FAILED',
    'The claimed Workshop moderation mutation could not be committed',
    options,
  );
}


function projectState(
  row: WorkshopPackageModerationRow,
): z.ZodSafeParseResult<WorkshopPackageModerationStateV1>
  | Readonly<{ success: false; error: Error }> {
  function invalid(reason:
    | 'missing_package_identity'
    | 'invalid_availability_revision'
    | 'availability_revision_parity_mismatch'
    | 'availability_predates_creation'
  ) {
    return {
      success: false as const,
      error: Object.assign(new Error(`Package moderation state failed invariant: ${reason}`), {
        reason, packageRecordId: row.packageRecordId,
      }),
    };
  }
  const deleted = row.deletedAt !== null;
  if (row.packageId === null) return invalid('missing_package_identity');
  if (!Number.isSafeInteger(row.availabilityRevision) || row.availabilityRevision < 0) {
    return invalid('invalid_availability_revision');
  }
  if ((row.availabilityRevision % 2 === 1) !== deleted) {
    return invalid('availability_revision_parity_mismatch');
  }
  if (row.availabilityUpdatedAt.getTime() < row.createdAt.getTime()) {
    return invalid('availability_predates_creation');
  }
  const parsed = workshopPackageModerationStateSchemaV1.safeParse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    availability: deleted ? 'withdrawn' : 'available',
    availabilityRevision: row.availabilityRevision,
    availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
    deletedAt: row.deletedAt?.toISOString() ?? null,
    deletedByProfileId: row.deletedByProfileId,
    updatedAt: row.updatedAt.toISOString(),
  });
  if (!parsed.success) Object.assign(parsed.error, { packageRecordId: row.packageRecordId });
  return parsed;
}

function matchesExpectedState(
  state: WorkshopPackageModerationStateV1,
  command: WorkshopPackageModerationCommand,
): boolean {
  return state.availability === command.expectedAvailability
    && state.availabilityRevision === command.expectedAvailabilityRevision
    && Date.parse(state.availabilityUpdatedAt)
      === Date.parse(command.expectedAvailabilityUpdatedAt);
}

function transitionTime(
  observedAt: string,
  row: WorkshopPackageModerationRow,
): Date {
  return new Date(Math.max(
    Date.parse(observedAt),
    row.updatedAt.getTime() + 1,
    row.availabilityUpdatedAt.getTime() + 1,
  ));
}

function mutationResult(
  command: WorkshopPackageModerationCommand,
  state: WorkshopPackageModerationStateV1,
  changed: boolean,
): WorkshopPackageModerationMutationV1 {
  return workshopPackageModerationMutationSchemaV1.parse({
    sourceCommandSchemaVersion: 1,
    mutationId: command.mutationId,
    changed,
    state,
  });
}

function commandLineage(
  command: WorkshopPackageModerationCommand,
): WorkshopModerationAuditDataV1['commandLineage'] {
  return {
    sourceCommandSchemaVersion: 1,
    mutationId: command.mutationId,
    expectedAvailability: command.expectedAvailability,
    expectedAvailabilityRevision: command.expectedAvailabilityRevision,
    expectedAvailabilityUpdatedAt: command.expectedAvailabilityUpdatedAt,
  };
}

function auditState(
  state: WorkshopPackageModerationStateV1,
): WorkshopModerationAuditDataV1['before'] {
  return Object.freeze({
    availability: state.availability,
    availabilityRevision: state.availabilityRevision,
    availabilityUpdatedAt: state.availabilityUpdatedAt,
    deletedAt: state.deletedAt,
    deletedByProfileId: state.deletedByProfileId,
    updatedAt: state.updatedAt,
  });
}

const insertAudit = Effect.fn('governance.insert-audit')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    eventId: string;
    packageRecordId: string;
    actorProfileId: string;
    eventType: 'package_soft_deleted' | 'package_restored';
    occurredAt: Date;
    details: WorkshopModerationAuditDataV1;
  }>,
): Effect.fn.Return<boolean, unknown> {
  const insertion = transaction.insert(workshopPackageAuditEvents).values({
    eventId: input.eventId,
    packageRecordId: input.packageRecordId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    detailsEnvelope: { schemaVersion: workshopModerationAuditCodec.schemaVersion, data: input.details },
    occurredAt: input.occurredAt,
  });
  const [inserted] = yield* awaitPort(insertion.onConflictDoNothing({
    target: workshopPackageAuditEvents.eventId,
  }).returning({ eventId: workshopPackageAuditEvents.eventId }));
  return inserted !== undefined;
});

const readExactReplay = Effect.fn('governance.read-exact-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageModerationAction,
  record: WorkshopPackageModerationRecord,
): Effect.fn.Return<WorkshopModerationPersistenceResult | null, unknown> {
  const [event] = yield* awaitPort(transaction.select({
    eventType: workshopPackageAuditEvents.eventType,
    packageRecordId: workshopPackageAuditEvents.packageRecordId,
    canonicalPackageId: workshopPackages.packageId,
    actorProfileId: workshopPackageAuditEvents.actorProfileId,
    detailsEnvelope: workshopPackageAuditEvents.detailsEnvelope,
    occurredAt: workshopPackageAuditEvents.occurredAt,
  }).from(workshopPackageAuditEvents).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopPackageAuditEvents.packageRecordId,
    ),
  ).where(eq(workshopPackageAuditEvents.eventId, record.command.mutationId)));
  if (!event) return null;

  const decoded = workshopModerationAuditCodec.safeDecode(event.detailsEnvelope);
  if (!decoded.success) {
    return mutationIdConflict;
  }
  const data = decoded.data.data;
  const expectedEventType = action === 'soft_delete'
    ? 'package_soft_deleted'
    : 'package_restored';
  const lineage = data.commandLineage;
  if (
    event.eventType !== expectedEventType
    || event.packageRecordId !== record.command.packageRecordId
    || event.actorProfileId !== record.actor.profileId
    || event.occurredAt.toISOString() !== data.after.availabilityUpdatedAt
    || data.eventId !== record.command.mutationId
    || data.action !== action
    || data.actor.profileId !== record.actor.profileId
    || data.target.packageRecordId !== record.command.packageRecordId
    || data.target.packageId !== event.canonicalPackageId
    || data.reason !== record.command.reason
    || lineage.mutationId !== record.command.mutationId
    || lineage.expectedAvailability !== record.command.expectedAvailability
    || lineage.expectedAvailabilityRevision
      !== record.command.expectedAvailabilityRevision
    || lineage.expectedAvailabilityUpdatedAt
      !== record.command.expectedAvailabilityUpdatedAt
  ) {
    return mutationIdConflict;
  }

  const replayState = workshopPackageModerationStateSchemaV1.safeParse({
    packageRecordId: data.target.packageRecordId,
    packageId: data.target.packageId,
    ...data.after,
  });
  if (!replayState.success) return mutationIdConflict;
  return {
    ok: true,
    value: mutationResult(record.command, replayState.data, true),
    registryRequestId: null,
  };
});

function nextAvailabilityRevision(current: number): number | null {
  const next = current + 1;
  return Number.isSafeInteger(next) ? next : null;
}

function timestampMilliseconds(column: SQLWrapper) {
  return sql<Date>`date_trunc('milliseconds', ${column})`;
}

function updateConditions(
  action: WorkshopPackageModerationAction,
  row: WorkshopPackageModerationRow,
  command: WorkshopPackageModerationCommand,
) {
  const conditions = [
    eq(workshopPackages.packageRecordId, row.packageRecordId),
    isNotNull(workshopPackages.firstPublishedAt),
  ];
  conditions.push(
    eq(workshopPackages.availabilityRevision, command.expectedAvailabilityRevision),
    eq(
      timestampMilliseconds(workshopPackages.availabilityUpdatedAt),
      new Date(command.expectedAvailabilityUpdatedAt),
    ),
  );
  if (action === 'soft_delete') {
    conditions.push(
      isNull(workshopPackages.deletedAt),
      isNull(workshopPackages.deletedByProfileId),
    );
  } else {
    conditions.push(
      isNotNull(workshopPackages.deletedAt),
      eq(workshopPackages.deletedByProfileId, row.deletedByProfileId!),
    );
  }
  return conditions;
}

const mutatePackage = Effect.fn('governance.mutate-package')(function* (
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageModerationAction,
  record: WorkshopPackageModerationRecord,
  registryGovernance: WorkshopModerationRegistryAvailability<
    WorkshopDatabaseTransaction
  >,
): Effect.fn.Return<WorkshopModerationPersistenceResult, unknown> {
  const lockedPackage = yield* lockPublishedPackage(
    transaction,
    record.actor,
    record.command.packageRecordId,
  );
  if (lockedPackage.status === 'not_found') return notFound;
  if (lockedPackage.status === 'integrity') return integrityFailure;
  const [release] = yield* awaitPort(transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.packageRecordId,
    record.command.packageRecordId,
  )).limit(1));
  if (!release) return notFound;
  const { row } = lockedPackage;
  const replay = yield* readExactReplay(transaction, action, record);
  if (replay) return replay;
  const beforeProjection = projectState(row);
  if (!beforeProjection.success) return { ...integrityFailure, cause: beforeProjection.error };
  const before = beforeProjection.data;
  if (!matchesExpectedState(before, record.command)) return stateConflict;

  const changing = action === 'soft_delete'
    ? before.availability === 'available'
    : before.availability === 'withdrawn';
  if (!changing) {
    return stateConflict;
  }

  const reservation = yield* awaitPort(registryGovernance
    .lockPackageWithdrawalReservation(transaction, row.packageRecordId));
  if (reservation.status === 'blocked') return stateConflict;
  if (reservation.status === 'integrity') {
    return {
      ...integrityFailure,
      cause: Object.assign(new Error(
        'Registry package withdrawal reservation is inconsistent',
        { cause: reservation.cause },
      ), {
        requestId: reservation.requestId,
        requestStatus: reservation.requestStatus,
        snapshotStatus: reservation.snapshotStatus,
      }),
    };
  }

  const availabilityRevision = nextAvailabilityRevision(row.availabilityRevision);
  if (availabilityRevision === null) return integrityFailure;
  const occurredAt = transitionTime(record.createOccurredAt(), row);
  const withdrawing = action === 'soft_delete';
  const afterProjection = projectState({
    ...row,
    deletedAt: withdrawing ? occurredAt : null,
    deletedByProfileId: withdrawing ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
    updatedAt: occurredAt,
  });
  if (!afterProjection.success) return { ...integrityFailure, cause: afterProjection.error };
  const projectedAfter = afterProjection.data;
  const details = workshopModerationAuditDataSchemaV1.parse({
    sourceAuditSchemaVersion: 1,
    eventId: record.command.mutationId,
    action,
    commandLineage: commandLineage(record.command),
    actor: { profileId: record.actor.profileId },
    target: {
      packageRecordId: before.packageRecordId,
      packageId: before.packageId,
    },
    before: auditState(before),
    after: auditState(projectedAfter),
    reason: record.command.reason,
  });
  const claimed = yield* insertAudit(transaction, {
    eventId: record.command.mutationId,
    packageRecordId: before.packageRecordId,
    actorProfileId: record.actor.profileId,
    eventType: withdrawing ? 'package_soft_deleted' : 'package_restored',
    occurredAt,
    details,
  });
  if (!claimed) {
    return (yield* readExactReplay(transaction, action, record))
      ?? mutationIdConflict;
  }

  const [updated] = yield* awaitPort(transaction.update(workshopPackages).set({
    deletedAt: withdrawing ? occurredAt : null,
    deletedByProfileId: withdrawing ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
    updatedAt: occurredAt,
  }).where(and(...updateConditions(action, row, record.command)))
    .returning(packageModerationRowProjection));
  if (!updated) {
    abortClaimedMutation();
  }
  const persistedProjection = projectState(updated);
  if (!persistedProjection.success) abortClaimedMutation({ cause: persistedProjection.error });
  const after = persistedProjection.data;
  if (
    after.availabilityRevision !== projectedAfter.availabilityRevision
    || after.availabilityUpdatedAt !== projectedAfter.availabilityUpdatedAt
    || after.deletedAt !== projectedAfter.deletedAt
    || after.deletedByProfileId !== projectedAfter.deletedByProfileId
    || after.updatedAt !== projectedAfter.updatedAt
  ) {
    abortClaimedMutation();
  }
  const prepared = yield* awaitPort(registryGovernance.prepareCurrentPackageAvailability(
    transaction,
    row.packageRecordId,
  ));
  return {
    ok: true,
    value: mutationResult(record.command, after, true),
    registryRequestId: prepared.requestId,
  };
});

export function createDrizzleWorkshopModerationPersistence(
  registryGovernance: WorkshopModerationRegistryAvailability<
    WorkshopDatabaseTransaction
  >,
): WorkshopModerationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    softDeletePackage(transaction, record) {
      return runPromise(mutatePackage(
        transaction,
        'soft_delete',
        record,
        registryGovernance,
      ));
    },

    restorePackage(transaction, record) {
      return runPromise(mutatePackage(
        transaction,
        'restore',
        record,
        registryGovernance,
      ));
    },
  });
}
