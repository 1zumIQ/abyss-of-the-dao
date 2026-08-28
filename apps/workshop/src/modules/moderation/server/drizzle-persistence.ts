import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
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
} from '@/modules/moderation/domain';
import type {
  RegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server';
import {
  workshopPackageAuditEvents,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
} from '@/platform/database/schema';
import {
  and,
  eq,
  isNotNull,
  isNull,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';

import type {
  WorkshopModerationPersistence,
  WorkshopModerationPersistenceResult,
  WorkshopRestorePackageRecord,
  WorkshopSoftDeletePackageRecord,
} from './persistence';

type WorkshopPackageModerationRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: 'dlc' | 'mod';
  ownerProfileId: string | null;
  firstPublishedAt: Date | null;
  deletedAt: Date | null;
  deletedByProfileId: string | null;
  availabilityRevision: number;
  availabilityUpdatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}>;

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

function abortClaimedMutation(): never {
  throw new WorkshopModerationError(
    'MODERATION_DATA_INTEGRITY_FAILED',
    'The claimed Workshop moderation mutation could not be committed',
  );
}

const rowProjection = Object.freeze({
  packageRecordId: workshopPackages.packageRecordId,
  packageId: workshopPackages.packageId,
  packageType: workshopPackages.type,
  ownerProfileId: workshopPackages.ownerProfileId,
  firstPublishedAt: workshopPackages.firstPublishedAt,
  deletedAt: workshopPackages.deletedAt,
  deletedByProfileId: workshopPackages.deletedByProfileId,
  availabilityRevision: workshopPackages.availabilityRevision,
  availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
  createdAt: workshopPackages.createdAt,
  updatedAt: workshopPackages.updatedAt,
});

type LockedPublishedPackage =
  | Readonly<{ status: 'found'; row: WorkshopPackageModerationRow }>
  | Readonly<{ status: 'not_found' }>
  | Readonly<{ status: 'integrity' }>;

async function lockPublishedPackage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<LockedPublishedPackage> {
  const [hint] = await transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  ));
  if (!hint || hint.firstPublishedAt === null || hint.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    (hint.packageType === 'mod' && hint.ownerProfileId === null)
    || (hint.packageType === 'dlc' && hint.ownerProfileId !== null)
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  const owner = hint.ownerProfileId === null
    ? null
    : (await transaction.select({
        profileId: workshopPublisherProfiles.profileId,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        hint.ownerProfileId,
      )).for('update'))[0] ?? null;
  if (hint.packageType === 'mod' && owner === null) {
    return Object.freeze({ status: 'integrity' });
  }

  const [row] = await transaction.select(rowProjection)
    .from(workshopPackages)
    .where(eq(workshopPackages.packageRecordId, packageRecordId))
    .for('update');

  if (!row || row.firstPublishedAt === null || row.packageId === null) {
    return Object.freeze({ status: 'not_found' });
  }
  if (
    row.packageType !== hint.packageType
    || row.ownerProfileId !== (owner?.profileId ?? null)
    || row.packageType === 'mod' && row.ownerProfileId === null
  ) {
    return Object.freeze({ status: 'integrity' });
  }
  const [release] = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
  }).from(workshopPackageReleases).where(eq(
    workshopPackageReleases.packageRecordId,
    packageRecordId,
  )).limit(1);
  return release
    ? Object.freeze({ status: 'found', row })
    : Object.freeze({ status: 'not_found' });
}

function projectState(
  row: WorkshopPackageModerationRow,
): WorkshopPackageModerationStateV1 | null {
  const deleted = row.deletedAt !== null;
  if (
    row.packageId === null
    || !Number.isSafeInteger(row.availabilityRevision)
    || row.availabilityRevision < 0
    || (row.availabilityRevision % 2 === 1) !== deleted
    || row.availabilityUpdatedAt.getTime() < row.createdAt.getTime()
  ) {
    return null;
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
  return parsed.success ? parsed.data : null;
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
): Promise<boolean> {
  const insertion = transaction.insert(workshopPackageAuditEvents).values({
    eventId: input.eventId,
    packageRecordId: input.packageRecordId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    detailsEnvelope: encodeAuditDetails(input.details),
    occurredAt: input.occurredAt,
  });
  const [inserted] = await insertion.onConflictDoNothing({
    target: workshopPackageAuditEvents.eventId,
  }).returning({ eventId: workshopPackageAuditEvents.eventId });
  return inserted !== undefined;
}

async function readExactReplay(
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageModerationAction,
  record: WorkshopPackageModerationRecord,
): Promise<WorkshopModerationPersistenceResult | null> {
  const [event] = await transaction.select({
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
  ).where(eq(workshopPackageAuditEvents.eventId, record.command.mutationId));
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
}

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

async function mutatePackage(
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageModerationAction,
  record: WorkshopPackageModerationRecord,
  registryGovernance: RegistryAvailabilityGovernanceProducer<
    WorkshopDatabaseTransaction
  >,
): Promise<WorkshopModerationPersistenceResult> {
  const lockedPackage = await lockPublishedPackage(
    transaction,
    record.command.packageRecordId,
  );
  if (lockedPackage.status === 'not_found') return notFound;
  if (lockedPackage.status === 'integrity') return integrityFailure;
  const { row } = lockedPackage;
  const replay = await readExactReplay(transaction, action, record);
  if (replay) return replay;
  const before = projectState(row);
  if (!before) return integrityFailure;
  if (!matchesExpectedState(before, record.command)) return stateConflict;

  const changing = action === 'soft_delete'
    ? before.availability === 'available'
    : before.availability === 'withdrawn';
  if (!changing) {
    return stateConflict;
  }

  const reservation = await registryGovernance
    .lockPackageWithdrawalReservation(transaction, row.packageRecordId);
  if (reservation.status === 'blocked') return stateConflict;
  if (reservation.status === 'integrity') return integrityFailure;

  const availabilityRevision = nextAvailabilityRevision(row.availabilityRevision);
  if (availabilityRevision === null) return integrityFailure;
  const occurredAt = transitionTime(record.createOccurredAt(), row);
  const withdrawing = action === 'soft_delete';
  const projectedAfter = projectState({
    ...row,
    deletedAt: withdrawing ? occurredAt : null,
    deletedByProfileId: withdrawing ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
    updatedAt: occurredAt,
  });
  if (!projectedAfter) return integrityFailure;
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
  const claimed = await insertAudit(transaction, {
    eventId: record.command.mutationId,
    packageRecordId: before.packageRecordId,
    actorProfileId: record.actor.profileId,
    eventType: withdrawing ? 'package_soft_deleted' : 'package_restored',
    occurredAt,
    details,
  });
  if (!claimed) {
    return await readExactReplay(transaction, action, record)
      ?? mutationIdConflict;
  }

  const [updated] = await transaction.update(workshopPackages).set({
    deletedAt: withdrawing ? occurredAt : null,
    deletedByProfileId: withdrawing ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
    updatedAt: occurredAt,
  }).where(and(...updateConditions(action, row, record.command)))
    .returning(rowProjection);
  if (!updated) {
    abortClaimedMutation();
  }
  const after = projectState(updated);
  if (!after) {
    abortClaimedMutation();
  }
  if (
    after.availabilityRevision !== projectedAfter.availabilityRevision
    || after.availabilityUpdatedAt !== projectedAfter.availabilityUpdatedAt
    || after.deletedAt !== projectedAfter.deletedAt
    || after.deletedByProfileId !== projectedAfter.deletedByProfileId
    || after.updatedAt !== projectedAfter.updatedAt
  ) {
    abortClaimedMutation();
  }
  const prepared = await registryGovernance.prepareCurrentPackageAvailability(
    transaction,
    row.packageRecordId,
  );
  return {
    ok: true,
    value: mutationResult(record.command, after, true),
    registryRequestId: prepared.requestId,
  };
}

export function createDrizzleWorkshopModerationPersistence(
  registryGovernance: RegistryAvailabilityGovernanceProducer<
    WorkshopDatabaseTransaction
  >,
): WorkshopModerationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    softDeletePackage(transaction, record) {
      return mutatePackage(
        transaction,
        'soft_delete',
        record,
        registryGovernance,
      );
    },

    restorePackage(transaction, record) {
      return mutatePackage(
        transaction,
        'restore',
        record,
        registryGovernance,
      );
    },
  });
}
