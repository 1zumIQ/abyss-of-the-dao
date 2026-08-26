import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  workshopPackageReleaseModerationAuditCodec,
  workshopPackageReleaseModerationAuditDataSchemaV1,
  workshopPackageReleaseGovernanceItemSchemaV1,
  workshopPackageReleaseGovernancePackageSchemaV1,
  workshopPackageReleaseGovernanceReadModelSchemaV1,
  workshopPackageReleaseModerationMutationSchemaV1,
  workshopPackageReleaseModerationStateSchemaV1,
  WorkshopReleaseModerationError,
  type RestoreWorkshopPackageReleaseCommandDataV1,
  type WorkshopPackageReleaseModerationAuditDataV1,
  type WorkshopPackageReleaseModerationMutationV1,
  type WorkshopPackageReleaseModerationStateV1,
  type YankWorkshopPackageReleaseCommandDataV1,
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
  desc,
  eq,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';

import type {
  WorkshopPackageReleaseModerationPersistence,
  WorkshopPackageReleaseModerationPersistenceResult,
  WorkshopPackageReleaseReadPersistence,
  WorkshopRestorePackageReleaseRecord,
  WorkshopYankPackageReleaseRecord,
} from './release-persistence';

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

function abortClaimedMutation(message: string): never {
  throw new WorkshopReleaseModerationError(
    'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
    message,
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

const packageFirstPublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.firstPublishedAt}
)`.mapWith(workshopPackages.firstPublishedAt);

const packageAvailabilityUpdatedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackages.availabilityUpdatedAt}
)`.mapWith(workshopPackages.availabilityUpdatedAt);

const releasePublishedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackageReleases.publishedAt}
)`.mapWith(workshopPackageReleases.publishedAt);

const releaseAvailabilityUpdatedAtMilliseconds = sql<Date>`date_trunc(
  'milliseconds', ${workshopPackageReleases.availabilityUpdatedAt}
)`.mapWith(workshopPackageReleases.availabilityUpdatedAt);

const releaseYankedAtMilliseconds = sql<Date | null>`date_trunc(
  'milliseconds', ${workshopPackageReleases.yankedAt}
)`.mapWith(workshopPackageReleases.yankedAt);

function releaseCursorCondition(cursor: Readonly<{
  publishedAt: string;
  releaseId: string;
}> | null): SQL | undefined {
  if (!cursor) return undefined;
  const publishedAt = new Date(cursor.publishedAt);
  return or(
    lt(releasePublishedAtMilliseconds, publishedAt),
    and(
      eq(releasePublishedAtMilliseconds, publishedAt),
      lt(workshopPackageReleases.releaseId, cursor.releaseId),
    ),
  );
}

async function readPackageReleases(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  query: Parameters<
    WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction>[
      'readPackageReleases'
    ]
  >[2],
) {
  const [packageRow] = await transaction.select({
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    ownerPublisherId: workshopPackages.publisherId,
    firstPublishedAt: packageFirstPublishedAtMilliseconds,
    deletedAt: workshopPackages.deletedAt,
    availabilityRevision: workshopPackages.availabilityRevision,
    availabilityUpdatedAt: packageAvailabilityUpdatedAtMilliseconds,
  }).from(workshopPackages).innerJoin(
    workshopPackageReleases,
    eq(
      workshopPackageReleases.packageRecordId,
      workshopPackages.packageRecordId,
    ),
  ).where(and(
    eq(workshopPackages.packageRecordId, packageRecordId),
    isNotNull(workshopPackages.firstPublishedAt),
    isNotNull(workshopPackages.packageId),
  )).limit(1);
  if (
    packageRow === undefined
    || packageRow.packageId === null
    || packageRow.firstPublishedAt === null
  ) {
    return null;
  }

  const releaseRows = await transaction.select({
    releaseId: workshopPackageReleases.releaseId,
    version: workshopPackageReleases.version,
    publishedAt: releasePublishedAtMilliseconds,
    yankedAt: releaseYankedAtMilliseconds,
    availabilityRevision: workshopPackageReleases.availabilityRevision,
    availabilityUpdatedAt: releaseAvailabilityUpdatedAtMilliseconds,
  }).from(workshopPackageReleases).where(and(
    eq(workshopPackageReleases.packageRecordId, packageRecordId),
    releaseCursorCondition(query.cursor),
  )).orderBy(
    desc(releasePublishedAtMilliseconds),
    desc(workshopPackageReleases.releaseId),
  ).limit(query.limit + 1);

  const packageSummary = workshopPackageReleaseGovernancePackageSchemaV1.parse({
    packageRecordId: packageRow.packageRecordId,
    packageId: packageRow.packageId,
    packageType: packageRow.packageType,
    ownerPublisherId: packageRow.ownerPublisherId,
    firstPublishedAt: packageRow.firstPublishedAt.toISOString(),
    availability: packageRow.deletedAt === null ? 'available' : 'withdrawn',
    availabilityRevision: packageRow.availabilityRevision,
    availabilityUpdatedAt: packageRow.availabilityUpdatedAt.toISOString(),
  });
  const page = releaseRows.slice(0, query.limit).map((row) => (
    workshopPackageReleaseGovernanceItemSchemaV1.parse({
      releaseId: row.releaseId,
      version: row.version,
      publishedAt: row.publishedAt.toISOString(),
      availability: row.yankedAt === null ? 'available' : 'yanked',
      availabilityRevision: row.availabilityRevision,
      availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
      yankedAt: row.yankedAt?.toISOString() ?? null,
    })
  ));
  const last = releaseRows.length > query.limit ? page.at(-1) : undefined;

  return workshopPackageReleaseGovernanceReadModelSchemaV1.parse({
    package: packageSummary,
    items: page,
    nextCursor: last
      ? { publishedAt: last.publishedAt, releaseId: last.releaseId }
      : null,
  });
}

async function lockPublishedPackage(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
): Promise<string | null> {
  const [hint] = await transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )).limit(1);
  if (!hint?.firstPublishedAt || !hint.packageId) return null;
  if (
    (hint.packageType === 'mod' && hint.ownerProfileId === null)
    || (hint.packageType === 'dlc' && hint.ownerProfileId !== null)
  ) {
    return null;
  }
  const owner = hint.ownerProfileId === null
    ? null
    : (await transaction.select({
        profileId: workshopPublisherProfiles.profileId,
      }).from(workshopPublisherProfiles).where(eq(
        workshopPublisherProfiles.profileId,
        hint.ownerProfileId,
      )).limit(1).for('update'))[0] ?? null;
  if (hint.packageType === 'mod' && owner === null) return null;

  const [pkg] = await transaction.select({
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageId: workshopPackages.packageId,
    firstPublishedAt: workshopPackages.firstPublishedAt,
  }).from(workshopPackages).where(eq(
    workshopPackages.packageRecordId,
    packageRecordId,
  )).limit(1).for('update');
  if (
    !pkg?.firstPublishedAt
    || !pkg.packageId
    || pkg.packageType !== hint.packageType
    || pkg.ownerProfileId !== (owner?.profileId ?? null)
  ) {
    return null;
  }
  return pkg.packageId;
}

async function lockRelease(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  releaseId: string,
): Promise<WorkshopPackageReleaseModerationRow | null> {
  const [release] = await transaction.select({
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
    .for('update', { of: workshopPackageReleases });
  return release?.packageId ? { ...release, packageId: release.packageId } : null;
}

function projectState(
  row: WorkshopPackageReleaseModerationRow,
): WorkshopPackageReleaseModerationStateV1 | null {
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
  return parsed.success ? parsed.data : null;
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

function encodeAuditDetails(
  details: WorkshopPackageReleaseModerationAuditDataV1,
): unknown {
  const envelope = workshopPackageReleaseModerationAuditCodec.encode(
    workshopPackageReleaseModerationAuditDataSchemaV1.parse(details),
  );
  requireCanonicalJson(envelope);
  return envelope;
}

function sameInstant(left: string, right: string): boolean {
  return Date.parse(left) === Date.parse(right);
}

async function readReplay(
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageReleaseModerationAction,
  record: WorkshopPackageReleaseModerationRecord,
): Promise<ReplayRead | null> {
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
  ).where(eq(
    workshopPackageAuditEvents.eventId,
    record.command.mutationId,
  )).limit(1);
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
  const [release] = await transaction.select({
    packageId: workshopPackages.packageId,
    version: workshopPackageReleases.version,
    publishedAt: workshopPackageReleases.publishedAt,
  }).from(workshopPackageReleases).innerJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPackageReleases.packageRecordId),
  ).where(and(
    eq(workshopPackageReleases.packageRecordId, details.target.packageRecordId),
    eq(workshopPackageReleases.releaseId, details.target.releaseId),
  )).limit(1);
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
}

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

async function mutateRelease(
  transaction: WorkshopDatabaseTransaction,
  action: WorkshopPackageReleaseModerationAction,
  record: WorkshopPackageReleaseModerationRecord,
  producer: RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction>,
): Promise<WorkshopPackageReleaseModerationPersistenceResult> {
  const initialReplay = await readReplay(transaction, action, record);
  if (initialReplay?.kind === 'conflict') return mutationIdConflict;
  if (initialReplay?.kind === 'exact') {
    return {
      ok: true,
      value: initialReplay.mutation,
      registryRequestId: null,
    };
  }

  const canonicalPackageId = await lockPublishedPackage(
    transaction,
    record.command.packageRecordId,
  );
  if (canonicalPackageId === null) {
    return notFound;
  }
  const row = await lockRelease(
    transaction,
    record.command.packageRecordId,
    record.command.releaseId,
  );
  if (row === null || row.packageId !== canonicalPackageId) {
    return notFound;
  }
  const before = projectState(row);
  if (!before) return integrityFailure;

  const replay = await readReplay(transaction, action, record);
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
  const projectedAfter = projectState({
    ...row,
    yankedAt: yanking ? occurredAt : null,
    yankedByProfileId: yanking ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
  });
  if (!projectedAfter) return integrityFailure;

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
  const [claimed] = await transaction.insert(workshopPackageAuditEvents).values({
    eventId: record.command.mutationId,
    packageRecordId: before.packageRecordId,
    eventType: yanking ? 'package_release_yanked' : 'package_release_restored',
    actorProfileId: record.actor.profileId,
    detailsEnvelope: encodeAuditDetails(details),
    occurredAt,
  }).onConflictDoNothing({
    target: workshopPackageAuditEvents.eventId,
  }).returning({ eventId: workshopPackageAuditEvents.eventId });
  if (!claimed) {
    const claimedReplay = await readReplay(transaction, action, record);
    if (claimedReplay?.kind === 'exact') {
      return {
        ok: true,
        value: claimedReplay.mutation,
        registryRequestId: null,
      };
    }
    return mutationIdConflict;
  }

  const [updated] = await transaction.update(workshopPackageReleases).set({
    yankedAt: yanking ? occurredAt : null,
    yankedByProfileId: yanking ? record.actor.profileId : null,
    availabilityRevision,
    availabilityUpdatedAt: occurredAt,
  }).where(and(...updateConditions(action, row, record.command)))
    .returning(releaseRowProjection);
  if (!updated) {
    abortClaimedMutation('The claimed Workshop release mutation lost its CAS token');
  }
  const after = projectState({ ...updated, packageId: row.packageId });
  if (!after || !sameAuthority(after, projectedAfter)) {
    abortClaimedMutation('The claimed Workshop release mutation produced invalid authority');
  }

  const prepared = await producer.prepareCurrentReleaseAvailability(
    transaction,
    {
      packageRecordId: after.packageRecordId,
      releaseId: after.releaseId,
    },
  );
  const expectedKind = yanking ? 'release_yanked' : 'release_restored';
  if (prepared.kind !== expectedKind) {
    abortClaimedMutation('Registry prepared the wrong Workshop release mutation');
  }
  return {
    ok: true,
    value: mutationResult(record.command, after),
    registryRequestId: prepared.requestId,
  };
}

export function createDrizzleWorkshopPackageReleaseModerationPersistence(
  producer: RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseModerationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    yankRelease(transaction, record) {
      return mutateRelease(transaction, 'yank', record, producer);
    },

    restoreRelease(transaction, record) {
      return mutateRelease(transaction, 'restore', record, producer);
    },
  });
}

export function createDrizzleWorkshopPackageReleaseReadPersistence():
WorkshopPackageReleaseReadPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({ readPackageReleases });
}
