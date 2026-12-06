import 'server-only';

import {
  WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE,
  WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
  WorkshopPublisherAdministrationError,
  requireWorkshopCapability,
  workshopActorSchema,
  workshopAdminSearchPattern,
  workshopPublisherAdministrationAuditCodec,
  workshopPublisherListReadModelSchemaV1,
  workshopPublisherDetailReadModelSchemaV1,
  workshopPublisherPunishmentHistoryReadModelSchemaV1,
  workshopPublisherRoleHistoryReadModelSchemaV1,
  workshopPublisherWorkSchemaV1,
  workshopSecurityAuditCodec,
  type WorkshopActor,
  type WorkshopPublisherAdminMutationResultV1,
  type WorkshopPublisherAdministrationAuditDataV1,
  type WorkshopPublisherReferenceV1,
  type WorkshopPublisherSecurityStateV1,
  type WorkshopRole,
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

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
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
import { wouldRemoveLastActiveWorkshopAdministrator } from '../last-active-administrator';

const BOOTSTRAP_ADMIN_EVENT_TYPE = 'workshop.bootstrap_admin' as const;

type ProfileRow = Readonly<{
  profileId: string;
  publisherId: string;
  securityRevision: number;
  username: string;
  displayName: string;
  status: 'active' | 'banned';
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

const canonicalRoleOrder = Object.freeze({
  moderator: 0,
  admin: 1,
} satisfies Record<WorkshopRole, number>);

function canonicalRoles(roles: Iterable<WorkshopRole>): WorkshopRole[] {
  return [...new Set(roles)].sort(
    (left, right) => canonicalRoleOrder[left] - canonicalRoleOrder[right],
  );
}

function nextSecurityRevision(current: number): number {
  if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
    throw integrityFailure('Workshop publisher security revision is invalid');
  }
  return current + 1;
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

async function readRolesByProfile(
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Promise<ReadonlyMap<string, WorkshopRole[]>> {
  if (profileIds.length === 0) return new Map();
  const rows = await transaction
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
  const roles = new Map<string, WorkshopRole[]>();
  for (const row of rows) {
    const current = roles.get(row.profileId) ?? [];
    current.push(row.role);
    roles.set(row.profileId, current);
  }
  for (const [profileId, values] of roles) {
    roles.set(profileId, canonicalRoles(values));
  }
  return roles;
}

async function readCurrentAdmin(
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
): Promise<WorkshopActor> {
  const rows = await transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
      role: workshopRoleGrants.role,
    })
    .from(workshopPublisherProfiles)
    .leftJoin(
      workshopRoleGrants,
      and(
        eq(workshopRoleGrants.profileId, workshopPublisherProfiles.profileId),
        isNull(workshopRoleGrants.revokedAt),
      ),
    )
    .where(eq(workshopPublisherProfiles.profileId, actorProfileId))
    .orderBy(asc(workshopRoleGrants.role));
  const profile = rows[0];
  if (!profile) {
    throw new WorkshopPublisherAdministrationError(
      'PUBLISHER_NOT_FOUND',
      'The Workshop administrator profile does not exist',
    );
  }
  const actor = workshopActorSchema.parse({
    profileId: profile.profileId,
    publisherId: profile.publisherId,
    status: profile.status,
    roles: canonicalRoles(rows.flatMap(({ role }) => role ? [role] : [])),
  });
  requireWorkshopCapability(actor, 'manage_roles');
  return actor;
}

async function readPackageCounts(
  transaction: WorkshopDatabaseTransaction,
  profileIds: readonly string[],
): Promise<ReadonlyMap<string, Readonly<{
  packageCount: number;
  publishedPackageCount: number;
  releaseCount: number;
}>>> {
  if (profileIds.length === 0) return new Map();
  const packageRows = await transaction
    .select({
      profileId: workshopPackages.ownerProfileId,
      packageCount: sql<number>`count(*)::integer`,
      publishedPackageCount: sql<number>`count(*) filter (
        where ${workshopPackages.firstPublishedAt} is not null
      )::integer`,
    })
    .from(workshopPackages)
    .where(inArray(workshopPackages.ownerProfileId, profileIds))
    .groupBy(workshopPackages.ownerProfileId);
  const releaseRows = await transaction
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
    .groupBy(workshopPackages.ownerProfileId);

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
}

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
    roles: canonicalRoles(roles),
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
    lastSeenAt: profile.lastSeenAt.toISOString(),
    packageCount: counts?.packageCount ?? 0,
    publishedPackageCount: counts?.publishedPackageCount ?? 0,
    releaseCount: counts?.releaseCount ?? 0,
  });
}

async function readTargetProfile(
  transaction: WorkshopDatabaseTransaction,
  publisherId: string,
  lockForShare = false,
): Promise<ProfileRow | null> {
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
  const [profile] = lockForShare ? await query.for('share') : await query;
  return profile ?? null;
}

async function lockAdministrationMutations(
  transaction: WorkshopDatabaseTransaction,
): Promise<void> {
  await transaction.execute(sql.raw(
    'LOCK TABLE "public"."workshop_role_grants" IN SHARE ROW EXCLUSIVE MODE',
  ));
}

async function lockMutationContext(
  transaction: WorkshopDatabaseTransaction,
  actorProfileId: string,
  targetPublisherId: string,
) {
  const profiles = await transaction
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
    .for(WORKSHOP_PROFILE_ROW_LOCK);
  const actorProfile = profiles.find(({ profileId }) => profileId === actorProfileId);
  if (!actorProfile) throw notFound();
  const targetProfile = profiles.find(
    ({ publisherId }) => publisherId === targetPublisherId,
  );

  const profileIds = profiles.map(({ profileId }) => profileId);
  const roleRows = profileIds.length === 0
    ? []
    : await transaction
        .select({
          profileId: workshopRoleGrants.profileId,
          role: workshopRoleGrants.role,
        })
        .from(workshopRoleGrants)
        .where(and(
          inArray(workshopRoleGrants.profileId, profileIds),
          isNull(workshopRoleGrants.revokedAt),
        ))
        .orderBy(asc(workshopRoleGrants.profileId), asc(workshopRoleGrants.role))
        .for('update');
  const rolesByProfile = new Map<string, WorkshopRole[]>();
  for (const row of roleRows) {
    const values = rolesByProfile.get(row.profileId) ?? [];
    values.push(row.role);
    rolesByProfile.set(row.profileId, values);
  }
  const actor = workshopActorSchema.parse({
    profileId: actorProfile.profileId,
    publisherId: actorProfile.publisherId,
    status: actorProfile.status,
    roles: canonicalRoles(rolesByProfile.get(actorProfileId) ?? []),
  });
  requireWorkshopCapability(actor, 'manage_roles');
  if (!targetProfile) throw notFound();
  return Object.freeze({
    actor,
    targetProfile,
    targetRoles: canonicalRoles(rolesByProfile.get(targetProfile.profileId) ?? []),
  });
}

async function hasHistoricalBootstrapGrant(
  transaction: WorkshopDatabaseTransaction,
): Promise<boolean> {
  const [grant] = await transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(eq(workshopRoleGrants.grantSource, 'bootstrap'))
    .limit(1);
  return grant !== undefined;
}

async function lockOperatorRoleGrantContext(
  transaction: WorkshopDatabaseTransaction,
  targetPublisherId: string,
) {
  if (!await hasHistoricalBootstrapGrant(transaction)) {
    throw new WorkshopOperatorRoleGrantError(
      'BOOTSTRAP_REQUIRED',
      'The first Workshop administrator must be bootstrapped before operator grants',
    );
  }
  const [targetProfile] = await transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      securityRevision: workshopPublisherProfiles.securityRevision,
      status: workshopPublisherProfiles.status,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.publisherId, targetPublisherId))
    .for(WORKSHOP_PROFILE_ROW_LOCK);
  if (!targetProfile) {
    throw new WorkshopOperatorRoleGrantError(
      'TARGET_PROFILE_NOT_FOUND',
      'The target Workshop publisher profile does not exist',
    );
  }
  const roles = await readRolesByProfile(transaction, [targetProfile.profileId]);
  return Object.freeze({
    actor: null,
    targetProfile,
    targetRoles: canonicalRoles(roles.get(targetProfile.profileId) ?? []),
  });
}

async function readAuditReplay(
  transaction: WorkshopDatabaseTransaction,
  mutationId: string,
): Promise<(WorkshopPublisherAdministrationAuditReplay & Readonly<{
  eventType: string;
}>) | null> {
  const [event] = await transaction
    .select({
      eventType: workshopSecurityAuditEvents.eventType,
      actorProfileId: workshopSecurityAuditEvents.actorProfileId,
      subjectProfileId: workshopSecurityAuditEvents.subjectProfileId,
      detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
      occurredAt: workshopSecurityAuditEvents.occurredAt,
    })
    .from(workshopSecurityAuditEvents)
    .where(eq(workshopSecurityAuditEvents.eventId, mutationId));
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
}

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

async function insertAdministrationAudit(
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
  await transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.mutationId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.subjectProfileId,
    detailsEnvelope: workshopPublisherAdministrationAuditCodec.encode(input.data),
    occurredAt: input.occurredAt,
  });
}

function historyCursorCondition(
  cursor: Readonly<{ occurredAt: string; eventId: string }> | null,
) {
  if (!cursor) return undefined;
  const occurredAt = new Date(cursor.occurredAt);
  const occurredAtMilliseconds = sql<Date>`date_trunc(
    'milliseconds', ${workshopSecurityAuditEvents.occurredAt}
  )`;
  return or(
    lt(occurredAtMilliseconds, occurredAt),
    and(
      eq(occurredAtMilliseconds, occurredAt),
      lt(workshopSecurityAuditEvents.eventId, cursor.eventId),
    ),
  );
}

/** The operator of a history event as a page names them, or null when no account acted. */
function actorReference(row: Readonly<{
  actorPublisherId: string | null;
  actorDisplayName: string | null;
  actorUsername: string | null;
}>): WorkshopPublisherReferenceV1 | null {
  if (row.actorPublisherId === null) return null;
  if (row.actorDisplayName === null || row.actorUsername === null) {
    throw integrityFailure('Workshop history operator profile is incomplete');
  }
  return Object.freeze({
    publisherId: row.actorPublisherId,
    displayName: row.actorDisplayName,
    username: row.actorUsername,
  });
}

/**
 * A work's most recently published release, which names it, as the Works list reads it. The
 * window counts every release of the work before the limit keeps the latest.
 */
function latestReleaseOfEachPackage(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    publishedAt: sql<Date>`date_trunc(
      'milliseconds', ${workshopPackageReleases.publishedAt}
    )`.mapWith(workshopPackageReleases.publishedAt).as('latest_published_at'),
    releaseCount: sql<number>`(count(*) over ())::integer`.as('release_count'),
  }).from(workshopPackageReleases).where(
    eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
  ).orderBy(
    desc(workshopPackageReleases.publishedAt),
    desc(workshopPackageReleases.releaseId),
  ).limit(1).as('latest_release');
}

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

async function mutatePublisherRole(
  transaction: WorkshopDatabaseTransaction,
  record: InternalRoleMutationRecord,
): Promise<WorkshopPublisherAdminMutationResultV1> {
  let replay = await readAuditReplay(transaction, record.mutationId);
  if (replay?.actorProfileId === record.actorProfileId) {
    return assertRoleReplay(replay, record);
  }
  await lockAdministrationMutations(transaction);
  replay = await readAuditReplay(transaction, record.mutationId);
  if (replay?.actorProfileId === record.actorProfileId) {
    return assertRoleReplay(replay, record);
  }
  const context = record.grantSource === 'admin'
    ? await lockMutationContext(
        transaction,
        record.actorProfileId,
        record.publisherId,
      )
    : await lockOperatorRoleGrantContext(transaction, record.publisherId);
  if (replay) return assertRoleReplay(replay, record);
  if (context.targetProfile.securityRevision !== record.expectedSecurityRevision) {
    throw stateConflict(
      'The Workshop publisher security revision changed before this command',
    );
  }
  const [activeGrant] = await transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(and(
      eq(workshopRoleGrants.profileId, context.targetProfile.profileId),
      eq(workshopRoleGrants.role, record.role),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .for('update');
  const assigned = activeGrant !== undefined;
  if (assigned !== record.expectedAssigned) {
    throw stateConflict('The Workshop publisher role changed before this command');
  }
  if (record.action === 'grant' && assigned) {
    throw stateConflict('The Workshop publisher role is already assigned');
  }
  if (record.action === 'revoke' && !activeGrant) {
    throw stateConflict('The Workshop publisher role is not assigned');
  }
  const targetHasAdminRole = context.targetRoles.includes('admin');
  if (await wouldRemoveLastActiveWorkshopAdministrator(transaction, {
    before: {
      status: context.targetProfile.status,
      hasAdminRole: targetHasAdminRole,
    },
    after: {
      status: context.targetProfile.status,
      hasAdminRole: targetHasAdminRole
        && !(record.action === 'revoke' && record.role === 'admin'),
    },
  })) {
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
  const securityRevision = nextSecurityRevision(
    context.targetProfile.securityRevision,
  );
  let effectiveRoleGrantId: string;
  if (record.action === 'grant') {
    effectiveRoleGrantId = record.createRoleGrantId();
    await transaction.insert(workshopRoleGrants).values({
      roleGrantId: effectiveRoleGrantId,
      profileId: context.targetProfile.profileId,
      role: record.role,
      grantSource: record.grantSource,
      grantedAt: occurredAt,
      grantedByProfileId: context.actor?.profileId ?? null,
    });
  } else {
    if (!context.actor) {
      throw integrityFailure('Workshop role revocation requires an administrator actor');
    }
    effectiveRoleGrantId = activeGrant!.roleGrantId;
    await transaction
      .update(workshopRoleGrants)
      .set({
        revokedAt: occurredAt,
        revokedByProfileId: context.actor.profileId,
      })
      .where(eq(workshopRoleGrants.roleGrantId, activeGrant!.roleGrantId));
  }
  const afterRoles = canonicalRoles(
    record.action === 'grant'
      ? [...context.targetRoles, record.role]
      : context.targetRoles.filter((role) => role !== record.role),
  );
  const after = Object.freeze({
    securityRevision,
    status: context.targetProfile.status,
    roles: afterRoles,
  } satisfies WorkshopPublisherSecurityStateV1);
  const [updated] = await transaction
    .update(workshopPublisherProfiles)
    .set({
      securityRevision,
      updatedAt: occurredAt,
    })
    .where(and(
      eq(workshopPublisherProfiles.profileId, context.targetProfile.profileId),
      eq(
        workshopPublisherProfiles.securityRevision,
        context.targetProfile.securityRevision,
      ),
    ))
    .returning({ securityRevision: workshopPublisherProfiles.securityRevision });
  if (updated?.securityRevision !== securityRevision) {
    throw stateConflict(
      'The Workshop publisher security revision changed before this command',
    );
  }
  const auditAction = record.action === 'grant'
    ? 'role_granted' as const
    : 'role_revoked' as const;
  await insertAdministrationAudit(transaction, {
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
}

export function createDrizzlePublisherAdministrationPersistence():
WorkshopPublisherAdministrationPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopPublisherAdministrationPersistence<
    WorkshopDatabaseTransaction
  > = {
    async listPublishers(transaction, actorProfileId, query) {
      await readCurrentAdmin(transaction, actorProfileId);
      const searchPattern = query.search ? workshopAdminSearchPattern(query.search) : null;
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
      const rows = await transaction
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
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const profileIds = page.map(({ profileId }) => profileId);
      const [roles, counts] = await Promise.all([
        readRolesByProfile(transaction, profileIds),
        readPackageCounts(transaction, profileIds),
      ]);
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
    },

    async getPublisher(transaction, actorProfileId, publisherId) {
      await readCurrentAdmin(transaction, actorProfileId);
      const profile = await readTargetProfile(transaction, publisherId, true);
      if (!profile) return null;
      const [roles, counts] = await Promise.all([
        readRolesByProfile(transaction, [profile.profileId]),
        readPackageCounts(transaction, [profile.profileId]),
      ]);
      return workshopPublisherDetailReadModelSchemaV1.parse({
        ...summaryFromRow(
          profile,
          roles.get(profile.profileId) ?? [],
          counts.get(profile.profileId),
        ),
        viewerIsTarget: profile.profileId === actorProfileId,
      });
    },

    async listWorks(transaction, actorProfileId, publisherId, query) {
      await readCurrentAdmin(transaction, actorProfileId);
      const target = await readTargetProfile(transaction, publisherId, true);
      if (!target) return null;
      const latestRelease = latestReleaseOfEachPackage(transaction);
      const cursor = query.cursor;
      const rows = await transaction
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
        .limit(query.limit + 1);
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
    },

    async listPunishments(transaction, actorProfileId, publisherId, query) {
      await readCurrentAdmin(transaction, actorProfileId);
      const target = await readTargetProfile(transaction, publisherId, true);
      if (!target) return null;
      const actorProfile = alias(workshopPublisherProfiles, 'punishment_actor_profile');
      const rows = await transaction
        .select({
          eventId: workshopSecurityAuditEvents.eventId,
          eventType: workshopSecurityAuditEvents.eventType,
          actorPublisherId: actorProfile.publisherId,
          actorDisplayName: actorProfile.lastKnownDisplayName,
          actorUsername: actorProfile.lastKnownUsername,
          detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
          occurredAt: workshopSecurityAuditEvents.occurredAt,
        })
        .from(workshopSecurityAuditEvents)
        .leftJoin(
          actorProfile,
          eq(actorProfile.profileId, workshopSecurityAuditEvents.actorProfileId),
        )
        .where(and(
          eq(workshopSecurityAuditEvents.subjectProfileId, target.profileId),
          eq(
            workshopSecurityAuditEvents.eventType,
            WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
          ),
          historyCursorCondition(query.cursor),
        ))
        .orderBy(
          desc(sql<Date>`date_trunc(
            'milliseconds', ${workshopSecurityAuditEvents.occurredAt}
          )`),
          desc(workshopSecurityAuditEvents.eventId),
        )
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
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
          actor: actorReference(event),
          previousStatus: data.before.status,
          nextStatus: data.after.status,
          reason: data.reason,
          occurredAt: event.occurredAt.toISOString(),
        });
      });
      const cursorSource = rows.length > query.limit ? page.at(-1) : undefined;
      return workshopPublisherPunishmentHistoryReadModelSchemaV1.parse({
        publisherId,
        securityRevision: target.securityRevision,
        items,
        nextCursor: cursorSource ? Object.freeze({
          occurredAt: cursorSource.occurredAt.toISOString(),
          eventId: cursorSource.eventId,
        }) : null,
      });
    },

    async listRoleHistory(transaction, actorProfileId, publisherId, query) {
      await readCurrentAdmin(transaction, actorProfileId);
      const target = await readTargetProfile(transaction, publisherId, true);
      if (!target) return null;
      const roles = await readRolesByProfile(transaction, [target.profileId]);
      const actorProfile = alias(workshopPublisherProfiles, 'role_history_actor_profile');
      const rows = await transaction
        .select({
          eventId: workshopSecurityAuditEvents.eventId,
          eventType: workshopSecurityAuditEvents.eventType,
          actorPublisherId: actorProfile.publisherId,
          actorDisplayName: actorProfile.lastKnownDisplayName,
          actorUsername: actorProfile.lastKnownUsername,
          detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
          occurredAt: workshopSecurityAuditEvents.occurredAt,
        })
        .from(workshopSecurityAuditEvents)
        .leftJoin(
          actorProfile,
          eq(actorProfile.profileId, workshopSecurityAuditEvents.actorProfileId),
        )
        .where(and(
          eq(workshopSecurityAuditEvents.subjectProfileId, target.profileId),
          inArray(workshopSecurityAuditEvents.eventType, [
            WORKSHOP_PUBLISHER_ROLE_GRANTED_AUDIT_EVENT_TYPE,
            WORKSHOP_PUBLISHER_ROLE_REVOKED_AUDIT_EVENT_TYPE,
            BOOTSTRAP_ADMIN_EVENT_TYPE,
          ]),
          historyCursorCondition(query.cursor),
        ))
        .orderBy(
          desc(sql<Date>`date_trunc(
            'milliseconds', ${workshopSecurityAuditEvents.occurredAt}
          )`),
          desc(workshopSecurityAuditEvents.eventId),
        )
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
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
            actor: actorReference(event),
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
          actor: actorReference(event),
          action: 'bootstrap' as const,
          role: data.role,
          reason: null,
          beforeRoles: null,
          afterRoles: null,
          occurredAt: event.occurredAt.toISOString(),
        });
      });
      const cursorSource = rows.length > query.limit ? page.at(-1) : undefined;
      return workshopPublisherRoleHistoryReadModelSchemaV1.parse({
        publisherId,
        securityRevision: target.securityRevision,
        currentRoles: canonicalRoles(roles.get(target.profileId) ?? []),
        items,
        nextCursor: cursorSource ? Object.freeze({
          occurredAt: cursorSource.occurredAt.toISOString(),
          eventId: cursorSource.eventId,
        }) : null,
      });
    },

    async setStatus(transaction, record) {
      let replay = await readAuditReplay(transaction, record.mutationId);
      if (replay?.actorProfileId === record.actorProfileId) {
        return assertStatusReplay(replay, record);
      }
      await lockAdministrationMutations(transaction);
      replay = await readAuditReplay(transaction, record.mutationId);
      if (replay?.actorProfileId === record.actorProfileId) {
        return assertStatusReplay(replay, record);
      }
      const context = await lockMutationContext(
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
      if (await wouldRemoveLastActiveWorkshopAdministrator(transaction, {
        before: {
          status: context.targetProfile.status,
          hasAdminRole: targetHasAdminRole,
        },
        after: {
          status: record.status,
          hasAdminRole: targetHasAdminRole,
        },
      })) {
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
      const securityRevision = nextSecurityRevision(
        context.targetProfile.securityRevision,
      );
      const after = Object.freeze({
        securityRevision,
        status: record.status,
        roles: [...context.targetRoles],
      } satisfies WorkshopPublisherSecurityStateV1);
      const [updated] = await transaction
        .update(workshopPublisherProfiles)
        .set({
          status: record.status,
          securityRevision,
          updatedAt: occurredAt,
        })
        .where(and(
          eq(workshopPublisherProfiles.profileId, context.targetProfile.profileId),
          eq(
            workshopPublisherProfiles.securityRevision,
            context.targetProfile.securityRevision,
          ),
        ))
        .returning({ securityRevision: workshopPublisherProfiles.securityRevision });
      if (updated?.securityRevision !== securityRevision) {
        throw stateConflict(
          'The Workshop publisher security revision changed before this command',
        );
      }
      await insertAdministrationAudit(transaction, {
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
    },

    async mutateRole(transaction, record) {
      return mutatePublisherRole(transaction, {
        ...record,
        grantSource: 'admin',
      });
    },
  };
  return Object.freeze(persistence);
}

export function createDrizzleOperatorRoleGrantPersistence(): WorkshopOperatorRoleGrantPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    async inspectRoleGrant(
      transaction: WorkshopDatabaseTransaction,
      targetPublisherId: string,
    ) {
      const target = await readTargetProfile(
        transaction,
        targetPublisherId,
        false,
      );
      if (!target) return null;
      const roles = await readRolesByProfile(transaction, [target.profileId]);
      return Object.freeze({
        bootstrapCompleted: await hasHistoricalBootstrapGrant(transaction),
        profileId: target.profileId,
        publisherId: target.publisherId,
        roles: canonicalRoles(roles.get(target.profileId) ?? []),
        securityRevision: target.securityRevision,
        status: target.status,
      });
    },

    grantRole(
      transaction: WorkshopDatabaseTransaction,
      record: WorkshopOperatorRoleGrantRecord,
    ) {
      return mutatePublisherRole(transaction, {
        ...record,
        action: 'grant',
        actorProfileId: null,
        expectedAssigned: false,
        grantSource: 'operator',
      });
    },
  });
}
