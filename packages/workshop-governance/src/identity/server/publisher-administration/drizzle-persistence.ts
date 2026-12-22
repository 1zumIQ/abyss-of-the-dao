import 'server-only';

import {
  WORKSHOP_BOOTSTRAP_ADMIN_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
  WorkshopPublisherAdministrationError,
  requireWorkshopCapability,
  workshopActorSchema,
  workshopPublisherAdministrationAuditCodec,
  workshopPublisherListReadModelSchemaV1,
  workshopPublisherDetailReadModelSchemaV1,
  workshopPublisherPunishmentHistoryReadModelSchemaV1,
  workshopPublisherRoleHistoryReadModelSchemaV1,
  workshopPublisherWorkSchemaV1,
  workshopSecurityAuditCodec,
  type ListWorkshopAdminHistoryQueryV1,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherAdministrationAuditDataV1,
  type WorkshopProfileStatus,
  type WorkshopPublisherSecurityStateV1,
  type WorkshopRole,
  canonicalWorkshopRoles,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPackageReleases,
  workshopPackages,
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  timestampMilliseconds,
  workshopContainsPattern,
  type WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  WorkshopOperatorRoleGrantError,
  type WorkshopOperatorRoleGrantPersistence,
  type WorkshopOperatorRoleGrantRecord,
} from '../operator-role-grant';
import type {
  WorkshopPublisherAdministrationAuditReplay,
  WorkshopPublisherAdministrationPersistence,
  WorkshopPublisherRoleMutationRecord,
  WorkshopPublisherStatusMutationRecord,
} from './persistence';
import { readWorkshopCurrentActor } from '../drizzle-read-only-profile-persistence';
import { wouldRemoveLastActiveWorkshopAdministrator } from '../last-active-administrator';
import { latestReleaseOfPackage } from '../latest-release';
import { publisherReferenceColumns } from '../publisher-reference';
import {
  advanceSecurityRevision,
  lockRoleGrantMutations,
  nextSecurityRevision,
} from '../security-revision';

type ProfileRow = Readonly<{
  profileId: string;
  publisherId: string;
  securityRevision: number;
  username: string;
  displayName: string;
  status: WorkshopProfileStatus;
  createdAt: Date;
  updatedAt: Date;
  lastSeenAt: Date;
}>;

type InternalRoleMutationRecord = Readonly<
  | (WorkshopPublisherRoleMutationRecord & {
      actorProfileId: string;
      grantSource: 'admin';
    })
  | (WorkshopOperatorRoleGrantRecord & {
      action: 'grant';
      actorProfileId: null;
      expectedAssigned: false;
      grantSource: 'operator';
    })
>;

function requireNextSecurityRevision(current: number): number {
  const next = nextSecurityRevision(current);
  if (next === null) throw integrityFailure('Workshop publisher security revision is invalid');
  return next;
}

function integrityFailure(message: string): WorkshopPublisherAdministrationError {
  return new WorkshopPublisherAdministrationError(
    'ADMIN_DATA_INTEGRITY_FAILED',
    message,
  );
}

function notFound(): WorkshopPublisherAdministrationError {
  return new WorkshopPublisherAdministrationError(
    'PUBLISHER_NOT_FOUND',
    'The Workshop publisher does not exist',
  );
}

function stateConflict(message: string): WorkshopPublisherAdministrationError {
  return new WorkshopPublisherAdministrationError('ADMIN_STATE_CONFLICT', message);
}

/** Each profile's active roles in canonical order; a profile without a grant is absent. */
function groupRolesByProfile(
  grants: readonly Readonly<{ profileId: string; role: WorkshopRole }>[],
): ReadonlyMap<string, readonly WorkshopRole[]> {
  const roles = new Map<string, WorkshopRole[]>();
  for (const { profileId, role } of grants) {
    roles.set(profileId, canonicalWorkshopRoles([...(roles.get(profileId) ?? []), role]));
  }
  return roles;
}

function selectActiveRoleGrants(
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
) {
  return transaction
    .select({
      profileId: workshopRoleGrants.profileId,
      role: workshopRoleGrants.role,
    })
    .from(workshopRoleGrants)
    .where(and(
      inArray(workshopRoleGrants.profileId, profileIds),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .orderBy(asc(workshopRoleGrants.profileId), asc(workshopRoleGrants.role));
}

const readRolesByProfile = Effect.fn('governance.read-roles-by-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Effect.fn.Return<ReturnType<typeof groupRolesByProfile>, unknown> {
  return profileIds.length === 0
    ? new Map()
    : groupRolesByProfile(yield* awaitPort(selectActiveRoleGrants(transaction, profileIds)));
});

/** Re-reads the administrator in this transaction and requires the role capability. */
const requireCurrentAdmin = Effect.fn('governance.require-current-admin')(function* (
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
): Effect.fn.Return<void, unknown> {
  const [profile] = yield* awaitPort(transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.profileId, actorProfileId)));
  if (!profile) {
    throw new WorkshopPublisherAdministrationError(
      'PUBLISHER_NOT_FOUND',
      'The Workshop administrator profile does not exist',
    );
  }
  requireWorkshopCapability(yield* readWorkshopCurrentActor(transaction, profile), 'manage_roles');
});

const readPackageCounts = Effect.fn('governance.read-package-counts')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Effect.fn.Return<ReadonlyMap<string, Readonly<{
  packageCount: number;
  publishedPackageCount: number;
  releaseCount: number;
}>>, unknown> {
  if (profileIds.length === 0) return new Map();
  const packageRows = yield* awaitPort(transaction
    .select({
      profileId: workshopPackages.ownerProfileId,
      packageCount: sql<number>`count(*)::integer`,
      publishedPackageCount: sql<number>`count(*) filter (
        where ${workshopPackages.firstPublishedAt} is not null
      )::integer`,
    })
    .from(workshopPackages)
    .where(inArray(workshopPackages.ownerProfileId, profileIds))
    .groupBy(workshopPackages.ownerProfileId));
  const releaseRows = yield* awaitPort(transaction
    .select({
      profileId: workshopPackages.ownerProfileId,
      releaseCount: sql<number>`count(${workshopPackageReleases.releaseId})::integer`,
    })
    .from(workshopPackages)
    .leftJoin(
      workshopPackageReleases,
      eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
    )
    .where(inArray(workshopPackages.ownerProfileId, profileIds))
    .groupBy(workshopPackages.ownerProfileId));

  const counts = new Map<string, {
    packageCount: number;
    publishedPackageCount: number;
    releaseCount: number;
  }>();
  for (const row of packageRows) {
    if (!row.profileId) continue;
    counts.set(row.profileId, {
      packageCount: row.packageCount,
      publishedPackageCount: row.publishedPackageCount,
      releaseCount: 0,
    });
  }
  for (const row of releaseRows) {
    if (!row.profileId) continue;
    const current = counts.get(row.profileId) ?? {
      packageCount: 0,
      publishedPackageCount: 0,
      releaseCount: 0,
    };
    current.releaseCount = row.releaseCount;
    counts.set(row.profileId, current);
  }
  return counts;
});

function summaryFromRow(
  profile: ProfileRow,
  roles: readonly WorkshopRole[],
  counts: Readonly<{
    packageCount: number;
    publishedPackageCount: number;
    releaseCount: number;
  }> | undefined,
) {
  return Object.freeze({
    publisherId: profile.publisherId,
    securityRevision: profile.securityRevision,
    username: profile.username,
    displayName: profile.displayName,
    status: profile.status,
    roles: [...roles],
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    lastSeenAt: profile.lastSeenAt.toISOString(),
    packageCount: counts?.packageCount ?? 0,
    publishedPackageCount: counts?.publishedPackageCount ?? 0,
    releaseCount: counts?.releaseCount ?? 0,
  });
}

const readTargetProfile = Effect.fn('governance.read-target-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  publisherId: string,
  lockForShare = false,
): Effect.fn.Return<ProfileRow | null, unknown> {
  const query = transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      securityRevision: workshopPublisherProfiles.securityRevision,
      username: workshopPublisherProfiles.lastKnownUsername,
      displayName: workshopPublisherProfiles.lastKnownDisplayName,
      status: workshopPublisherProfiles.status,
      createdAt: workshopPublisherProfiles.createdAt,
      updatedAt: workshopPublisherProfiles.updatedAt,
      lastSeenAt: workshopPublisherProfiles.lastSeenAt,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.publisherId, publisherId));
  const [profile] = lockForShare ? (yield* awaitPort(query.for('share'))) : (yield* awaitPort(query));
  return profile ?? null;
});

const lockMutationContext = Effect.fn('governance.lock-mutation-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
  targetPublisherId: string,
) {
  const profiles = yield* awaitPort(transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      securityRevision: workshopPublisherProfiles.securityRevision,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(or(
      eq(workshopPublisherProfiles.profileId, actorProfileId),
      eq(workshopPublisherProfiles.publisherId, targetPublisherId),
    ))
    .orderBy(asc(workshopPublisherProfiles.profileId))
    .for(WORKSHOP_PROFILE_ROW_LOCK));
  const actorProfile = profiles.find(({ profileId }) => profileId === actorProfileId);
  if (!actorProfile) throw notFound();
  const targetProfile = profiles.find(
    ({ publisherId }) => publisherId === targetPublisherId,
  );

  const profileIds = profiles.map(({ profileId }) => profileId);
  const rolesByProfile = groupRolesByProfile(
    yield* awaitPort(selectActiveRoleGrants(transaction, profileIds).for('update')),
  );
  const actor = workshopActorSchema.parse({
    profileId: actorProfile.profileId,
    publisherId: actorProfile.publisherId,
    status: actorProfile.status,
    roles: rolesByProfile.get(actorProfileId) ?? [],
  });
  requireWorkshopCapability(actor, 'manage_roles');
  if (!targetProfile) throw notFound();
  return Object.freeze({
    actor,
    targetProfile,
    targetRoles: rolesByProfile.get(targetProfile.profileId) ?? [],
  });
});

const hasHistoricalBootstrapGrant = Effect.fn('governance.has-historical-bootstrap-grant')(function* (
  transaction: WorkshopDatabaseTransaction,
): Effect.fn.Return<boolean, unknown> {
  const [grant] = yield* awaitPort(transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(eq(workshopRoleGrants.grantSource, 'bootstrap'))
    .limit(1));
  return grant !== undefined;
});

const lockOperatorRoleGrantContext = Effect.fn('governance.lock-operator-role-grant-context')(function* (
  transaction: WorkshopDatabaseTransaction,
  targetPublisherId: string,
) {
  if (!(yield* hasHistoricalBootstrapGrant(transaction))) {
    throw new WorkshopOperatorRoleGrantError(
      'BOOTSTRAP_REQUIRED',
      'The first Workshop administrator must be bootstrapped before operator grants',
    );
  }
  const [targetProfile] = yield* awaitPort(transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      securityRevision: workshopPublisherProfiles.securityRevision,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.publisherId, targetPublisherId))
    .for(WORKSHOP_PROFILE_ROW_LOCK));
  if (!targetProfile) {
    throw new WorkshopOperatorRoleGrantError(
      'TARGET_PROFILE_NOT_FOUND',
      'The target Workshop publisher profile does not exist',
    );
  }
  const roles = yield* readRolesByProfile(transaction, [targetProfile.profileId]);
  return Object.freeze({
    actor: null,
    targetProfile,
    targetRoles: roles.get(targetProfile.profileId) ?? [],
  });
});

const readAuditReplay = Effect.fn('governance.read-audit-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  mutationId: string,
): Effect.fn.Return<(WorkshopPublisherAdministrationAuditReplay & Readonly<{
  eventType: string;
}>) | null, unknown> {
  const [event] = yield* awaitPort(transaction
    .select({
      eventType: workshopSecurityAuditEvents.eventType,
      actorProfileId: workshopSecurityAuditEvents.actorProfileId,
      subjectProfileId: workshopSecurityAuditEvents.subjectProfileId,
      detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
      occurredAt: workshopSecurityAuditEvents.occurredAt,
    })
    .from(workshopSecurityAuditEvents)
    .where(eq(workshopSecurityAuditEvents.eventId, mutationId)));
  if (!event) return null;
  const decoded = workshopPublisherAdministrationAuditCodec.safeDecode(
    event.detailsEnvelope,
  );
  if (!decoded.success || decoded.data.data.mutationId !== mutationId) {
    throw new WorkshopPublisherAdministrationError(
      'MUTATION_ID_CONFLICT',
      'The Workshop administration mutation ID is already in use',
    );
  }
  return Object.freeze({ ...event, data: decoded.data.data });
});

function replayResult(
  replay: WorkshopPublisherAdministrationAuditReplay,
): WorkshopPublisherAdminMutationResultV1 {
  const securityRevision = replay.data.after.securityRevision;
  if (securityRevision <= 0) {
    throw integrityFailure('Workshop publisher administration replay is invalid');
  }
  return Object.freeze({
    mutationId: replay.data.mutationId,
    publisherId: replay.data.publisherId,
    securityRevision,
    status: replay.data.after.status,
    roles: [...replay.data.after.roles],
    occurredAt: replay.occurredAt.toISOString(),
  });
}

function assertStatusReplay(
  replay: WorkshopPublisherAdministrationAuditReplay & Readonly<{ eventType: string }>,
  record: WorkshopPublisherStatusMutationRecord,
): WorkshopPublisherAdminMutationResultV1 {
  const data = replay.data;
  if (
    replay.eventType !== WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE
    || replay.actorProfileId !== record.actorProfileId
    || replay.subjectProfileId === null
    || data.action !== 'status_changed'
    || data.publisherId !== record.publisherId
    || data.reason !== record.reason
    || data.before.securityRevision !== record.expectedSecurityRevision
    || data.before.status !== record.expectedStatus
    || data.after.status !== record.status
  ) {
    throw new WorkshopPublisherAdministrationError(
      'MUTATION_ID_CONFLICT',
      'The Workshop administration mutation ID was used for another command',
    );
  }
  return replayResult(replay);
}

function assertRoleReplay(
  replay: WorkshopPublisherAdministrationAuditReplay & Readonly<{ eventType: string }>,
  record: InternalRoleMutationRecord,
): WorkshopPublisherAdminMutationResultV1 {
  const data = replay.data;
  const expectedAction = record.action === 'grant' ? 'role_granted' : 'role_revoked';
  const expectedEventType = record.action === 'grant'
    ? WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE
    : WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE;
  if (
    replay.eventType !== expectedEventType
    || replay.actorProfileId !== record.actorProfileId
    || replay.subjectProfileId === null
    || data.action !== expectedAction
    || data.publisherId !== record.publisherId
    || data.reason !== record.reason
    || data.before.securityRevision !== record.expectedSecurityRevision
    || data.role !== record.role
    || data.before.roles.includes(record.role) !== record.expectedAssigned
    || data.after.roles.includes(record.role) !== (record.action === 'grant')
  ) {
    throw new WorkshopPublisherAdministrationError(
      'MUTATION_ID_CONFLICT',
      'The Workshop administration mutation ID was used for another command',
    );
  }
  return replayResult(replay);
}

const insertAdministrationAudit = Effect.fn('governance.insert-administration-audit')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    mutationId: string;
    eventType: string;
    actorProfileId: string | null;
    subjectProfileId: string;
    occurredAt: Date;
    data: WorkshopPublisherAdministrationAuditDataV1;
  }>,
) {
  yield* awaitPort(transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.mutationId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.subjectProfileId,
    detailsEnvelope: workshopPublisherAdministrationAuditCodec.encode(input.data),
    occurredAt: input.occurredAt,
  }));
});

const occurredAtMilliseconds = timestampMilliseconds(workshopSecurityAuditEvents.occurredAt);

function historyCursorCondition(cursor: ListWorkshopAdminHistoryQueryV1['cursor']) {
  if (!cursor) return undefined;
  const occurredAt = new Date(cursor.occurredAt);
  return or(
    lt(occurredAtMilliseconds, occurredAt),
    and(
      eq(occurredAtMilliseconds, occurredAt),
      lt(workshopSecurityAuditEvents.eventId, cursor.eventId),
    ),
  );
}

const readHistoryPage = Effect.fn('governance.read-publisher-history')(function* (
  transaction: WorkshopDatabaseTransaction,
  profileId: string,
  query: ListWorkshopAdminHistoryQueryV1,
  eventTypes: readonly string[],
) {
  const actor = alias(workshopPublisherProfiles, 'history_actor_profile');
  const rows = yield* awaitPort(transaction.select({
    eventId: workshopSecurityAuditEvents.eventId,
    eventType: workshopSecurityAuditEvents.eventType,
    // The operator as a page names them; null when no account acted.
    actor: publisherReferenceColumns(actor),
    detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
    occurredAt: workshopSecurityAuditEvents.occurredAt,
  }).from(workshopSecurityAuditEvents)
    .leftJoin(actor, eq(actor.profileId, workshopSecurityAuditEvents.actorProfileId))
    .where(and(
      eq(workshopSecurityAuditEvents.subjectProfileId, profileId),
      inArray(workshopSecurityAuditEvents.eventType, [...eventTypes]),
      historyCursorCondition(query.cursor),
    ))
    .orderBy(desc(occurredAtMilliseconds), desc(workshopSecurityAuditEvents.eventId))
    .limit(query.limit + 1));
  const page = rows.slice(0, query.limit);
  const last = rows.length > query.limit ? page.at(-1) : undefined;
  return { page, nextCursor: last ? { occurredAt: last.occurredAt.toISOString(), eventId: last.eventId } : null };
});

function workFromRow(row: Readonly<{
  packageRecordId: string;
  packageId: string;
  packageType: 'dlc' | 'mod';
  title: string;
  latestVersion: string;
  releaseCount: number;
  lastPublishedAt: Date;
  availabilityRevision: number;
  availabilityUpdatedAt: Date;
  deletedAt: Date | null;
}>) {
  const item = workshopPublisherWorkSchemaV1.safeParse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    packageType: row.packageType,
    title: row.title,
    latestVersion: row.latestVersion,
    releaseCount: row.releaseCount,
    lastPublishedAt: row.lastPublishedAt.toISOString(),
    availability: row.deletedAt === null ? 'available' : 'withdrawn',
    availabilityRevision: row.availabilityRevision,
    availabilityUpdatedAt: row.availabilityUpdatedAt.toISOString(),
  });
  if (!item.success) {
    throw integrityFailure('Workshop publisher work is invalid');
  }
  return Object.freeze(item.data);
}

const mutatePublisherRole = Effect.fn('governance.mutate-publisher-role')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: InternalRoleMutationRecord,
): Effect.fn.Return<WorkshopPublisherAdminMutationResultV1, unknown> {
  let replay = yield* readAuditReplay(transaction, record.mutationId);
  if (replay?.actorProfileId === record.actorProfileId) {
    return assertRoleReplay(replay, record);
  }
  yield* lockRoleGrantMutations(transaction);
  replay = yield* readAuditReplay(transaction, record.mutationId);
  if (replay?.actorProfileId === record.actorProfileId) {
    return assertRoleReplay(replay, record);
  }
  const context = record.grantSource === 'admin'
    ? (yield* lockMutationContext(
        transaction,
        record.actorProfileId,
        record.publisherId,
      ))
    : (yield* lockOperatorRoleGrantContext(transaction, record.publisherId));
  if (replay) return assertRoleReplay(replay, record);
  if (context.targetProfile.securityRevision !== record.expectedSecurityRevision) {
    throw stateConflict(
      'The Workshop publisher security revision changed before this command',
    );
  }
  const [activeGrant] = yield* awaitPort(transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(and(
      eq(workshopRoleGrants.profileId, context.targetProfile.profileId),
      eq(workshopRoleGrants.role, record.role),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .for('update'));
  const assigned = activeGrant !== undefined;
  if (assigned !== record.expectedAssigned) {
    throw stateConflict('The Workshop publisher role changed before this command');
  }
  const targetHasAdminRole = context.targetRoles.includes('admin');
  if ((yield* wouldRemoveLastActiveWorkshopAdministrator(transaction, {
    before: {
      status: context.targetProfile.status,
      hasAdminRole: targetHasAdminRole,
    },
    after: {
      status: context.targetProfile.status,
      hasAdminRole: targetHasAdminRole
        && !(record.action === 'revoke' && record.role === 'admin'),
    },
  }))) {
    throw new WorkshopPublisherAdministrationError(
      'LAST_ACTIVE_ADMIN',
      'The last active Workshop administrator role cannot be revoked',
    );
  }

  const occurredAt = record.createOccurredAt();
  const before: WorkshopPublisherSecurityStateV1 = Object.freeze({
    securityRevision: context.targetProfile.securityRevision,
    status: context.targetProfile.status,
    roles: [...context.targetRoles],
  });
  const securityRevision = requireNextSecurityRevision(
    context.targetProfile.securityRevision,
  );
  let effectiveRoleGrantId: string;
  if (record.action === 'grant') {
    effectiveRoleGrantId = record.createRoleGrantId();
    yield* awaitPort(transaction.insert(workshopRoleGrants).values({
      roleGrantId: effectiveRoleGrantId,
      profileId: context.targetProfile.profileId,
      role: record.role,
      grantSource: record.grantSource,
      grantedAt: occurredAt,
      grantedByProfileId: context.actor?.profileId ?? null,
    }));
  } else {
    if (!context.actor) {
      throw integrityFailure('Workshop role revocation requires an administrator actor');
    }
    effectiveRoleGrantId = activeGrant!.roleGrantId;
    yield* awaitPort(transaction
      .update(workshopRoleGrants)
      .set({
        revokedAt: occurredAt,
        revokedByProfileId: context.actor.profileId,
      })
      .where(eq(workshopRoleGrants.roleGrantId, activeGrant!.roleGrantId)));
  }
  const afterRoles = canonicalWorkshopRoles(
    record.action === 'grant'
      ? [...context.targetRoles, record.role]
      : context.targetRoles.filter((role) => role !== record.role),
  );
  const after = Object.freeze({
    securityRevision,
    status: context.targetProfile.status,
    roles: afterRoles,
  } satisfies WorkshopPublisherSecurityStateV1);
  if (!(yield* advanceSecurityRevision(transaction, context.targetProfile, { securityRevision, occurredAt }))) {
    throw stateConflict(
      'The Workshop publisher security revision changed before this command',
    );
  }
  const auditAction = record.action === 'grant'
    ? 'role_granted' as const
    : 'role_revoked' as const;
  yield* insertAdministrationAudit(transaction, {
    mutationId: record.mutationId,
    eventType: record.action === 'grant'
      ? WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE
      : WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE,
    actorProfileId: context.actor?.profileId ?? null,
    subjectProfileId: context.targetProfile.profileId,
    occurredAt,
    data: {
      action: auditAction,
      mutationId: record.mutationId,
      publisherId: record.publisherId,
      role: record.role,
      roleGrantId: effectiveRoleGrantId,
      reason: record.reason,
      before,
      after,
    },
  });
  return Object.freeze({
    mutationId: record.mutationId,
    publisherId: record.publisherId,
    ...after,
    occurredAt: occurredAt.toISOString(),
  });
});

export function createDrizzlePublisherAdministrationPersistence():
WorkshopPublisherAdministrationPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopPublisherAdministrationPersistence<
    WorkshopDatabaseTransaction
  > = {
    listPublishers(transaction, actorProfileId, query) {
      return runPromise(Effect.gen(function* () {
        yield* requireCurrentAdmin(transaction, actorProfileId);
        const searchPattern = query.search ? workshopContainsPattern(query.search) : null;
        const conditions = [
          searchPattern === null
            ? undefined
            : or(
                ilike(workshopPublisherProfiles.lastKnownDisplayName, searchPattern),
                ilike(workshopPublisherProfiles.lastKnownUsername, searchPattern),
                ilike(workshopPublisherProfiles.publisherId, searchPattern),
              ),
          query.status === 'all'
            ? undefined
            : eq(workshopPublisherProfiles.status, query.status),
          query.cursor
            ? gt(workshopPublisherProfiles.publisherId, query.cursor)
            : undefined,
          query.role === 'all'
            ? undefined
            : exists(
                transaction
                  .select({ roleGrantId: workshopRoleGrants.roleGrantId })
                  .from(workshopRoleGrants)
                  .where(and(
                    eq(workshopRoleGrants.profileId, workshopPublisherProfiles.profileId),
                    eq(workshopRoleGrants.role, query.role),
                    isNull(workshopRoleGrants.revokedAt),
                  )),
              ),
        ].filter((condition) => condition !== undefined);
        const rows = yield* awaitPort(transaction
          .select({
            profileId: workshopPublisherProfiles.profileId,
            publisherId: workshopPublisherProfiles.publisherId,
            securityRevision: workshopPublisherProfiles.securityRevision,
            username: workshopPublisherProfiles.lastKnownUsername,
            displayName: workshopPublisherProfiles.lastKnownDisplayName,
            status: workshopPublisherProfiles.status,
            createdAt: workshopPublisherProfiles.createdAt,
            updatedAt: workshopPublisherProfiles.updatedAt,
            lastSeenAt: workshopPublisherProfiles.lastSeenAt,
          })
          .from(workshopPublisherProfiles)
          .where(conditions.length === 0 ? undefined : and(...conditions))
          .orderBy(asc(workshopPublisherProfiles.publisherId))
          .limit(query.limit + 1));
        const page = rows.slice(0, query.limit);
        const profileIds = page.map(({ profileId }) => profileId);
        const [roles, counts] = yield* Effect.all([readRolesByProfile(transaction, profileIds), readPackageCounts(transaction, profileIds)], { concurrency: 'unbounded' });
        return workshopPublisherListReadModelSchemaV1.parse({
          items: page.map((profile) => summaryFromRow(
            profile,
            roles.get(profile.profileId) ?? [],
            counts.get(profile.profileId),
          )),
          nextCursor: rows.length > query.limit
            ? page.at(-1)?.publisherId ?? null
            : null,
        });
      }));
    },

    getPublisher(transaction, actorProfileId, publisherId) {
      return runPromise(Effect.gen(function* () {
        yield* requireCurrentAdmin(transaction, actorProfileId);
        const profile = yield* readTargetProfile(transaction, publisherId, true);
        if (!profile) return null;
        const [roles, counts] = yield* Effect.all([readRolesByProfile(transaction, [profile.profileId]), readPackageCounts(transaction, [profile.profileId])], { concurrency: 'unbounded' });
        return workshopPublisherDetailReadModelSchemaV1.parse({
          ...summaryFromRow(
            profile,
            roles.get(profile.profileId) ?? [],
            counts.get(profile.profileId),
          ),
          viewerIsTarget: profile.profileId === actorProfileId,
        });
      }));
    },

    listWorks(transaction, actorProfileId, publisherId, query) {
      return runPromise(Effect.gen(function* () {
        yield* requireCurrentAdmin(transaction, actorProfileId);
        const target = yield* readTargetProfile(transaction, publisherId, true);
        if (!target) return null;
        const latestRelease = latestReleaseOfPackage(transaction);
        const cursor = query.cursor;
        const rows = yield* awaitPort(transaction
          .select({
            packageRecordId: workshopPackages.packageRecordId,
            packageId: workshopPackages.packageId,
            packageType: workshopPackages.type,
            title: latestRelease.displayName,
            latestVersion: latestRelease.version,
            releaseCount: latestRelease.releaseCount,
            lastPublishedAt: latestRelease.publishedAt,
            availabilityRevision: workshopPackages.availabilityRevision,
            availabilityUpdatedAt: workshopPackages.availabilityUpdatedAt,
            deletedAt: workshopPackages.deletedAt,
          })
          .from(workshopPackages)
          .innerJoinLateral(latestRelease, sql`true`)
          .where(and(
            eq(workshopPackages.ownerProfileId, target.profileId),
            cursor
              ? or(
                  lt(latestRelease.publishedAt, new Date(cursor.lastPublishedAt)),
                  and(
                    eq(latestRelease.publishedAt, new Date(cursor.lastPublishedAt)),
                    gt(workshopPackages.packageId, cursor.packageId),
                  ),
                )
              : undefined,
          ))
          .orderBy(desc(latestRelease.publishedAt), asc(workshopPackages.packageId))
          .limit(query.limit + 1));
        const items = rows.slice(0, query.limit).map(workFromRow);
        const last = rows.length > query.limit ? items.at(-1) : undefined;
        return Object.freeze({
          publisherId,
          items,
          nextCursor: last ? Object.freeze({
            lastPublishedAt: last.lastPublishedAt,
            packageId: last.packageId,
          }) : null,
        });
      }));
    },

    listPunishments(transaction, actorProfileId, publisherId, query) {
      return runPromise(Effect.gen(function* () {
        yield* requireCurrentAdmin(transaction, actorProfileId);
        const target = yield* readTargetProfile(transaction, publisherId, true);
        if (!target) return null;
        const { page, nextCursor } = yield* readHistoryPage(transaction, target.profileId, query, [
          WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
        ]);
        const items = page.map((event) => {
          const decoded = workshopPublisherAdministrationAuditCodec.safeDecode(
            event.detailsEnvelope,
          );
          if (
            !decoded.success
            || decoded.data.data.action !== 'status_changed'
            || decoded.data.data.mutationId !== event.eventId
            || decoded.data.data.publisherId !== publisherId
          ) {
            throw integrityFailure('Workshop publisher punishment history is invalid');
          }
          const data = decoded.data.data;
          return Object.freeze({
            eventId: event.eventId,
            actor: event.actor,
            previousStatus: data.before.status,
            nextStatus: data.after.status,
            reason: data.reason,
            occurredAt: event.occurredAt.toISOString(),
          });
        });
        return workshopPublisherPunishmentHistoryReadModelSchemaV1.parse({
          publisherId,
          securityRevision: target.securityRevision,
          items,
          nextCursor,
        });
      }));
    },

    listRoleHistory(transaction, actorProfileId, publisherId, query) {
      return runPromise(Effect.gen(function* () {
        yield* requireCurrentAdmin(transaction, actorProfileId);
        const target = yield* readTargetProfile(transaction, publisherId, true);
        if (!target) return null;
        const roles = yield* readRolesByProfile(transaction, [target.profileId]);
        const { page, nextCursor } = yield* readHistoryPage(transaction, target.profileId, query, [
          WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
          WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE,
          WORKSHOP_BOOTSTRAP_ADMIN_AUDIT_EVENT_TYPE,
        ]);
        const items = page.map((event) => {
          if (
            event.eventType === WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE
            || event.eventType === WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE
          ) {
            const decoded = workshopPublisherAdministrationAuditCodec.safeDecode(
              event.detailsEnvelope,
            );
            if (
              !decoded.success
              || decoded.data.data.action === 'status_changed'
              || (
                event.eventType === WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE
                && decoded.data.data.action !== 'role_granted'
              )
              || (
                event.eventType === WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE
                && decoded.data.data.action !== 'role_revoked'
              )
              || decoded.data.data.mutationId !== event.eventId
              || decoded.data.data.publisherId !== publisherId
            ) {
              throw integrityFailure('Workshop publisher role history is invalid');
            }
            const data = decoded.data.data;
            return Object.freeze({
              eventId: event.eventId,
              actor: event.actor,
              action: data.action === 'role_granted' ? 'granted' as const : 'revoked' as const,
              role: data.role,
              reason: data.reason,
              beforeRoles: [...data.before.roles],
              afterRoles: [...data.after.roles],
              occurredAt: event.occurredAt.toISOString(),
            });
          }
          const bootstrap = workshopSecurityAuditCodec.safeDecode(event.detailsEnvelope);
          if (
            !bootstrap.success
            || bootstrap.data.data.action !== 'bootstrap_admin'
            || bootstrap.data.data.subjectProfileId !== target.profileId
          ) {
            throw integrityFailure('Workshop bootstrap role history is invalid');
          }
          const data = bootstrap.data.data;
          return Object.freeze({
            eventId: event.eventId,
            actor: event.actor,
            action: 'bootstrap' as const,
            role: data.role,
            reason: null,
            beforeRoles: null,
            afterRoles: null,
            occurredAt: event.occurredAt.toISOString(),
          });
        });
        return workshopPublisherRoleHistoryReadModelSchemaV1.parse({
          publisherId,
          securityRevision: target.securityRevision,
          currentRoles: roles.get(target.profileId) ?? [],
          items,
          nextCursor,
        });
      }));
    },

    setStatus(transaction, record) {
      return runPromise(Effect.gen(function* () {
        let replay = yield* readAuditReplay(transaction, record.mutationId);
        if (replay?.actorProfileId === record.actorProfileId) {
          return assertStatusReplay(replay, record);
        }
        yield* lockRoleGrantMutations(transaction);
        replay = yield* readAuditReplay(transaction, record.mutationId);
        if (replay?.actorProfileId === record.actorProfileId) {
          return assertStatusReplay(replay, record);
        }
        const context = yield* lockMutationContext(
          transaction,
          record.actorProfileId,
          record.publisherId,
        );
        if (replay) {
          return assertStatusReplay(replay, record);
        }
        if (context.targetProfile.securityRevision !== record.expectedSecurityRevision) {
          throw stateConflict(
            'The Workshop publisher security revision changed before this command',
          );
        }
        if (context.targetProfile.status !== record.expectedStatus) {
          throw stateConflict('The Workshop publisher status changed before this command');
        }
        const targetHasAdminRole = context.targetRoles.includes('admin');
        if ((yield* wouldRemoveLastActiveWorkshopAdministrator(transaction, {
          before: {
            status: context.targetProfile.status,
            hasAdminRole: targetHasAdminRole,
          },
          after: {
            status: record.status,
            hasAdminRole: targetHasAdminRole,
          },
        }))) {
          throw new WorkshopPublisherAdministrationError(
            'LAST_ACTIVE_ADMIN',
            'The last active Workshop administrator cannot be banned',
          );
        }
        const occurredAt = record.createOccurredAt();
        const before: WorkshopPublisherSecurityStateV1 = Object.freeze({
          securityRevision: context.targetProfile.securityRevision,
          status: context.targetProfile.status,
          roles: [...context.targetRoles],
        });
        const securityRevision = requireNextSecurityRevision(
          context.targetProfile.securityRevision,
        );
        const after = Object.freeze({
          securityRevision,
          status: record.status,
          roles: [...context.targetRoles],
        } satisfies WorkshopPublisherSecurityStateV1);
        if (!(yield* advanceSecurityRevision(transaction, context.targetProfile, {
          status: record.status,
          securityRevision,
          occurredAt,
        }))) {
          throw stateConflict(
            'The Workshop publisher security revision changed before this command',
          );
        }
        yield* insertAdministrationAudit(transaction, {
          mutationId: record.mutationId,
          eventType: WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
          actorProfileId: context.actor.profileId,
          subjectProfileId: context.targetProfile.profileId,
          occurredAt,
          data: {
            action: 'status_changed',
            mutationId: record.mutationId,
            publisherId: record.publisherId,
            reason: record.reason,
            before,
            after,
          },
        });
        return Object.freeze({
          mutationId: record.mutationId,
          publisherId: record.publisherId,
          ...after,
          occurredAt: occurredAt.toISOString(),
        });
      }));
    },

    mutateRole(transaction, record) {
      return runPromise(Effect.gen(function* () {
        return yield* mutatePublisherRole(transaction, {
          ...record,
          grantSource: 'admin',
        });
      }));
    },
  };
  return Object.freeze(persistence);
}

export function createDrizzleOperatorRoleGrantPersistence(): WorkshopOperatorRoleGrantPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    inspectRoleGrant(
      transaction: WorkshopDatabaseTransaction,
      targetPublisherId: string,
    ) {
      return runPromise(Effect.gen(function* () {
        const target = yield* readTargetProfile(
          transaction,
          targetPublisherId,
          false,
        );
        if (!target) return null;
        const roles = yield* readRolesByProfile(transaction, [target.profileId]);
        return Object.freeze({
          bootstrapCompleted: yield* hasHistoricalBootstrapGrant(transaction),
          profileId: target.profileId,
          publisherId: target.publisherId,
          roles: roles.get(target.profileId) ?? [],
          securityRevision: target.securityRevision,
          status: target.status,
        });
      }));
    },

    grantRole(
      transaction: WorkshopDatabaseTransaction,
      record: WorkshopOperatorRoleGrantRecord,
    ) {
      return runPromise(mutatePublisherRole(transaction, {
        ...record,
        action: 'grant',
        actorProfileId: null,
        expectedAssigned: false,
        grantSource: 'operator',
      }));
    },
  });
}
