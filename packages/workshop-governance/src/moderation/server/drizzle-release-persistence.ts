import 'server-only';

import type { z } from 'zod';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageReleaseModerationAuditCodec,
  workshopPackageReleaseModerationAuditDataSchemaV1,
  workshopPackageReleaseModerationMutationSchemaV1,
  workshopPackageReleaseModerationStateSchemaV1,
  WorkshopReleaseModerationError,
  type RestoreWorkshopPackageReleaseCommandDataV1,
  type WorkshopPackageReleaseModerationAuditDataV1,
  type WorkshopPackageReleaseModerationMutationV1,
  type WorkshopPackageReleaseModerationStateV1,
  type YankWorkshopPackageReleaseCommandDataV1,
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
  WorkshopPackageReleaseModerationPersistence,
  WorkshopPackageReleaseModerationPersistenceResult,
  WorkshopRestorePackageReleaseRecord,
  WorkshopYankPackageReleaseRecord,
} from './persistence';
import type { WorkshopModerationRegistryAvailability } from './registry-availability';
import { lockPublishedPackage } from './published-package-row';

type WorkshopPackageReleaseModerationAction = 'yank' | 'restore';
type WorkshopPackageReleaseModerationRecord =
  | WorkshopYankPackageReleaseRecord
  | WorkshopRestorePackageReleaseRecord;
type WorkshopPackageReleaseModerationCommand =
  | YankWorkshopPackageReleaseCommandDataV1
  | RestoreWorkshopPackageReleaseCommandDataV1;

type WorkshopPackageReleaseModerationRow = Readonly<{
  packageRecordId: string;
  packageId: string;
  releaseId: string;
  version: string;
  publishedAt: Date;
  yankedAt: Date | null;
  yankedByProfileId: string | null;
  availabilityRevision: number;
  availabilityUpdatedAt: Date;
}>;

type ReplayRead =
  | Readonly<{ kind: 'exact'; mutation: WorkshopPackageReleaseModerationMutationV1 }>
  | Readonly<{ kind: 'conflict' }>;

const notFound = Object.freeze({
  ok: false,
  code: 'RELEASE_NOT_FOUND',
} as const);
const stateConflict = Object.freeze({
  ok: false,
  code: 'RELEASE_STATE_CONFLICT',
} as const);
const mutationIdConflict = Object.freeze({
  ok: false,
  code: 'MUTATION_ID_CONFLICT',
} as const);
const integrityFailure = Object.freeze({
  ok: false,
  code: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
} as const);

function abortClaimedMutation(message: string, options?: ErrorOptions): never {
  throw new WorkshopReleaseModerationError(
    'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
    message,
    options,
  );
}

const releaseRowProjection = Object.freeze({
  packageRecordId: workshopPackageReleases.packageRecordId,
  releaseId: workshopPackageReleases.releaseId,
  version: workshopPackageReleases.version,
  publishedAt: workshopPackageReleases.publishedAt,
  yankedAt: workshopPackageReleases.yankedAt,
  yankedByProfileId: workshopPackageReleases.yankedByProfileId,
  availabilityRevision: workshopPackageReleases.availabilityRevision,
  availabilityUpdatedAt: workshopPackageReleases.availabilityUpdatedAt,
});

const lockRelease = Effect.fn('governance.lock-release')(function* (
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  releaseId: string,
): Effect.fn.Return<WorkshopPackageReleaseModerationRow | null, unknown> {
  const [release] = yield* awaitPort(transaction.select({
    ...releaseRowProjection,
    packageId: workshopPackages.packageId,
  })
    .from(workshopPackageReleases)
    .innerJoin(
      workshopPackages,
      eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
    )
    .where(and(
      eq(workshopPackageReleases.packageRecordId, packageRecordId),
      eq(workshopPackageReleases.releaseId, releaseId),
    ))
    .limit(1)
    .for('update', { of: workshopPackageReleases }));
  return release?.packageId ? { ...release, packageId: release.packageId } : null;
});

function projectState(
  row: WorkshopPackageReleaseModerationRow,
): z.ZodSafeParseResult<WorkshopPackageReleaseModerationStateV1> {
  const parsed = workshopPackageReleaseModerationStateSchemaV1.safeParse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    releaseId: row.releaseId,
    version: row.version,
    publishedAt: row.publishedAt.toISOString(),
    availability: row.yankedAt === null ? 'available' : 'yanked',
    availabilityRevision: row.availabilityRevision,
    availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
    yankedAt: row.yankedAt?.toISOString() ?? null,
    yankedByProfileId: row.yankedByProfileId,
  });
  if (!parsed.success) Object.assign(parsed.error, {
    packageRecordId: row.packageRecordId, releaseId: row.releaseId,
  });
  return parsed;
}

function matchesExpectedState(
  state: WorkshopPackageReleaseModerationStateV1,
  command: WorkshopPackageReleaseModerationCommand,
): boolean {
  return state.availability === command.expectedAvailability
    && state.availabilityRevision === command.expectedAvailabilityRevision
    && Date.parse(state.availabilityUpdatedAt)
      === Date.parse(command.expectedAvailabilityUpdatedAt);
}

function nextAvailabilityRevision(current: number): number | null {
  const next = current + 1;
  return Number.isSafeInteger(next) ? next : null;
}

function transitionTime(
  observedAt: string,
  row: WorkshopPackageReleaseModerationRow,
): Date {
  return new Date(Math.max(
    Date.parse(observedAt),
    row.publishedAt.getTime(),
    row.availabilityUpdatedAt.getTime() + 1,
  ));
}

function mutationResult(
  command: WorkshopPackageReleaseModerationCommand,
  state: WorkshopPackageReleaseModerationStateV1,
): WorkshopPackageReleaseModerationMutationV1 {
  return workshopPackageReleaseModerationMutationSchemaV1.parse({
    mutationId: command.mutationId,
    changed: true,
    state,
  });
}

function auditState(
  state: WorkshopPackageReleaseModerationStateV1,
): WorkshopPackageReleaseModerationAuditDataV1['before'] {
  return Object.freeze({
    availability: state.availability,
    availabilityRevision: state.availabilityRevision,
    availabilityUpdatedAt: state.availabilityUpdatedAt,
    yankedAt: state.yankedAt,
    yankedByProfileId: state.yankedByProfileId,
  });
}

function sameInstant(left: string, right: string): boolean {
  return Date.parse(left) === Date.parse(right);
}

const readReplay = Effect.fn('governance.read-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageReleaseModerationAction,
  record: WorkshopPackageReleaseModerationRecord,
): Effect.fn.Return<ReplayRead | null, unknown> {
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
  ).where(eq(
    workshopPackageAuditEvents.eventId,
    record.command.mutationId,
  )).limit(1));
  if (!event) return null;

  const decoded = workshopPackageReleaseModerationAuditCodec.safeDecode(
    event.detailsEnvelope,
  );
  if (!decoded.success) return { kind: 'conflict' };
  const details = decoded.data.data;
  const expectedEventType = action === 'yank'
    ? 'package_release_yanked'
    : 'package_release_restored';
  if (
    event.eventType !== expectedEventType
    || event.packageRecordId !== record.command.packageRecordId
    || event.actorProfileId !== record.actor.profileId
    || event.canonicalPackageId === null
    || details.mutationId !== record.command.mutationId
    || details.action !== action
    || details.actor.profileId !== record.actor.profileId
    || details.target.packageRecordId !== record.command.packageRecordId
    || details.target.packageId !== event.canonicalPackageId
    || details.target.releaseId !== record.command.releaseId
    || details.reason !== record.command.reason
    || details.before.availability !== record.command.expectedAvailability
    || details.before.availabilityRevision
      !== record.command.expectedAvailabilityRevision
    || !sameInstant(
      details.before.availabilityUpdatedAt,
      record.command.expectedAvailabilityUpdatedAt,
    )
    || !sameInstant(
      event.occurredAt.toISOString(),
      details.after.availabilityUpdatedAt,
    )
  ) {
    return { kind: 'conflict' };
  }

  // Publication facts are immutable authority and intentionally not duplicated
  // inside the moderation audit envelope.
  const [release] = yield* awaitPort(transaction.select({
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    publishedAt: workshopPackageReleases.publishedAt,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, details.target.packageRecordId),
    eq(workshopPackageReleases.releaseId, details.target.releaseId),
  )).limit(1));
  if (
    !release
    || release.packageId !== details.target.packageId
    || release.version !== details.target.version
  ) {
    return { kind: 'conflict' };
  }
  const replayState = workshopPackageReleaseModerationStateSchemaV1.safeParse({
    packageRecordId: details.target.packageRecordId,
    packageId: details.target.packageId,
    releaseId: details.target.releaseId,
    version: details.target.version,
    publishedAt: release.publishedAt.toISOString(),
    ...details.after,
  });
  return replayState.success
    ? { kind: 'exact', mutation: mutationResult(record.command, replayState.data) }
    : { kind: 'conflict' };
});

function timestampMilliseconds(column: SQLWrapper) {
  return sql<Date>`date_trunc('milliseconds', ${column})`;
}

function updateConditions(
  action: WorkshopPackageReleaseModerationAction,
  row: WorkshopPackageReleaseModerationRow,
  command: WorkshopPackageReleaseModerationCommand,
) {
  const conditions = [
    eq(workshopPackageReleases.packageRecordId, row.packageRecordId),
    eq(workshopPackageReleases.releaseId, row.releaseId),
    eq(
      workshopPackageReleases.availabilityRevision,
      command.expectedAvailabilityRevision,
    ),
    eq(
      timestampMilliseconds(workshopPackageReleases.availabilityUpdatedAt),
      new Date(command.expectedAvailabilityUpdatedAt),
    ),
  ];
  if (action === 'yank') {
    conditions.push(
      isNull(workshopPackageReleases.yankedAt),
      isNull(workshopPackageReleases.yankedByProfileId),
    );
  } else {
    conditions.push(
      isNotNull(workshopPackageReleases.yankedAt),
      eq(workshopPackageReleases.yankedByProfileId, row.yankedByProfileId!),
    );
  }
  return conditions;
}

function sameAuthority(
  left: WorkshopPackageReleaseModerationStateV1,
  right: WorkshopPackageReleaseModerationStateV1,
): boolean {
  return left.availability === right.availability
    && left.availabilityRevision === right.availabilityRevision
    && sameInstant(left.availabilityUpdatedAt, right.availabilityUpdatedAt)
    && left.yankedByProfileId === right.yankedByProfileId;
}

const mutateRelease = Effect.fn('governance.mutate-release')(function* (
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageReleaseModerationAction,
  record: WorkshopPackageReleaseModerationRecord,
  producer: WorkshopModerationRegistryAvailability<WorkshopDatabaseTransaction>,
): Effect.fn.Return<WorkshopPackageReleaseModerationPersistenceResult, unknown> {
  const initialReplay = yield* readReplay(transaction, action, record);
  if (initialReplay?.kind === 'conflict') return mutationIdConflict;
  if (initialReplay?.kind === 'exact') {
    return {
      ok: true,
      value: initialReplay.mutation,
      registryRequestId: null,
    };
  }

  const lockedPackage = yield* lockPublishedPackage(
    transaction,
    record.actor,
    record.command.packageRecordId,
  );
  if (lockedPackage.status !== 'found') {
    return notFound;
  }
  const row = yield* lockRelease(
    transaction,
    record.command.packageRecordId,
    record.command.releaseId,
  );
  if (row === null || row.packageId !== lockedPackage.row.packageId) {
    return notFound;
  }
  const beforeProjection = projectState(row);
  if (!beforeProjection.success) return { ...integrityFailure, cause: beforeProjection.error };
  const before = beforeProjection.data;

  const replay = yield* readReplay(transaction, action, record);
  if (replay?.kind === 'conflict') return mutationIdConflict;
  if (replay?.kind === 'exact') {
    return {
      ok: true,
      value: replay.mutation,
      registryRequestId: null,
    };
  }

  if (!matchesExpectedState(before, record.command)) return stateConflict;
  const changing = action === 'yank'
    ? before.availability === 'available'
    : before.availability === 'yanked';
  if (!changing) return stateConflict;

  const availabilityRevision = nextAvailabilityRevision(
    before.availabilityRevision,
  );
  if (availabilityRevision === null) return integrityFailure;
  const occurredAt = transitionTime(record.createOccurredAt(), row);
  const yanking = action === 'yank';
  const afterProjection = projectState({
    ...row,
    yankedAt: yanking ? occurredAt : null,
    yankedByProfileId: yanking ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
  });
  if (!afterProjection.success) return { ...integrityFailure, cause: afterProjection.error };
  const projectedAfter = afterProjection.data;

  const details = workshopPackageReleaseModerationAuditDataSchemaV1.parse({
    mutationId: record.command.mutationId,
    action,
    actor: { profileId: record.actor.profileId },
    target: {
      packageRecordId: before.packageRecordId,
      packageId: before.packageId,
      releaseId: before.releaseId,
      version: before.version,
    },
    before: auditState(before),
    after: auditState(projectedAfter),
    reason: record.command.reason,
  });
  const [claimed] = yield* awaitPort(transaction.insert(workshopPackageAuditEvents).values({
    eventId: record.command.mutationId,
    packageRecordId: before.packageRecordId,
    eventType: yanking ? 'package_release_yanked' : 'package_release_restored',
    actorProfileId: record.actor.profileId,
    detailsEnvelope: { schemaVersion: workshopPackageReleaseModerationAuditCodec.schemaVersion, data: details },
    occurredAt,
  }).onConflictDoNothing({
    target: workshopPackageAuditEvents.eventId,
  }).returning({ eventId: workshopPackageAuditEvents.eventId }));
  if (!claimed) {
    const claimedReplay = yield* readReplay(transaction, action, record);
    if (claimedReplay?.kind === 'exact') {
      return {
        ok: true,
        value: claimedReplay.mutation,
        registryRequestId: null,
      };
    }
    return mutationIdConflict;
  }

  const [updated] = yield* awaitPort(transaction.update(workshopPackageReleases).set({
    yankedAt: yanking ? occurredAt : null,
    yankedByProfileId: yanking ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
  }).where(and(...updateConditions(action, row, record.command)))
    .returning(releaseRowProjection));
  if (!updated) {
    abortClaimedMutation('The claimed Workshop release mutation lost its CAS token');
  }
  const persistedProjection = projectState({ ...updated, packageId: row.packageId });
  if (!persistedProjection.success) {
    abortClaimedMutation(
      'The claimed Workshop release mutation produced invalid authority',
      { cause: persistedProjection.error },
    );
  }
  const after = persistedProjection.data;
  if (!sameAuthority(after, projectedAfter)) {
    abortClaimedMutation('The claimed Workshop release mutation produced invalid authority');
  }

  const prepared = yield* awaitPort(producer.prepareCurrentReleaseAvailability(
    transaction,
    {
      packageRecordId: after.packageRecordId,
      releaseId: after.releaseId,
    },
  ));
  const expectedKind = yanking ? 'release_yanked' : 'release_restored';
  if (prepared.kind !== expectedKind) {
    abortClaimedMutation('Registry prepared the wrong Workshop release mutation');
  }
  return {
    ok: true,
    value: mutationResult(record.command, after),
    registryRequestId: prepared.requestId,
  };
});

export function createDrizzleWorkshopPackageReleaseModerationPersistence(
  producer: WorkshopModerationRegistryAvailability<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseModerationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    yankRelease(transaction, record) {
      return runPromise(mutateRelease(transaction, 'yank', record, producer));
    },

    restoreRelease(transaction, record) {
      return runPromise(mutateRelease(transaction, 'restore', record, producer));
    },
  });
}
