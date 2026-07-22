import 'server-only';

import {
  requireWorkshopCapability,
  workshopSecurityAuditCodec,
  WorkshopIdentityError,
  type WorkshopActor,
  type WorkshopSecurityAuditData,
} from '@/modules/identity/domain';
import {
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopSecurityAuditEvents,
} from '@/platform/database/schema';
import {
  withWorkshopDb,
  type WorkshopDatabase,
  type WorkshopDatabaseExecutor,
} from '@/platform/database/server';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminRecord,
  WorkshopGrantRoleRecord,
  WorkshopRbacFailure,
  WorkshopRbacFailureCode,
  WorkshopRbacPersistence,
  WorkshopRevokeRoleRecord,
  WorkshopStatusMutationRecord,
} from './rbac-persistence';

type WorkshopTransaction = Parameters<Parameters<WorkshopDatabase['transaction']>[0]>[0];

const failure = (code: WorkshopRbacFailureCode): WorkshopRbacFailure => ({
  ok: false,
  code,
});

async function lockAdminMutationContext(
  transaction: WorkshopTransaction,
  actorProfileId: string,
  targetPublisherId: string,
) {
  await transaction.execute(sql.raw(
    'LOCK TABLE "public"."workshop_role_grants" IN SHARE ROW EXCLUSIVE MODE',
  ));
  const profiles = await transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      publisherId: workshopPublisherProfiles.publisherId,
      status: workshopPublisherProfiles.status,
      securityRevision: workshopPublisherProfiles.securityRevision,
    })
    .from(workshopPublisherProfiles)
    .where(or(
      eq(workshopPublisherProfiles.profileId, actorProfileId),
      eq(workshopPublisherProfiles.publisherId, targetPublisherId),
    ))
    .orderBy(asc(workshopPublisherProfiles.profileId))
    .for('update');

  const actorProfile = profiles.find((profile) => profile.profileId === actorProfileId);
  if (!actorProfile) return failure('FORBIDDEN');

  const activeRoleRows = await transaction
    .select({ role: workshopRoleGrants.role })
    .from(workshopRoleGrants)
    .where(and(
      eq(workshopRoleGrants.profileId, actorProfileId),
      isNull(workshopRoleGrants.revokedAt),
    ))
    .orderBy(asc(workshopRoleGrants.role))
    .for('update');
  const actor: WorkshopActor = {
    ...actorProfile,
    roles: activeRoleRows.map(({ role }) => role),
  };

  try {
    requireWorkshopCapability(actor, 'manage_roles');
  } catch (error) {
    if (error instanceof WorkshopIdentityError && error.code === 'PROFILE_BANNED') {
      return failure('PROFILE_BANNED');
    }
    if (error instanceof WorkshopIdentityError && error.code === 'FORBIDDEN') {
      return failure('FORBIDDEN');
    }
    throw error;
  }

  const targetProfile = profiles.find(
    (profile) => profile.publisherId === targetPublisherId,
  );
  if (!targetProfile) return failure('TARGET_PROFILE_NOT_FOUND');
  return { ok: true as const, actor, targetProfile };
}

function nextSecurityRevision(current: number): number {
  if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
    throw new Error('Workshop security revision is outside the supported range');
  }
  return current + 1;
}

async function countActiveAdmins(transaction: WorkshopTransaction): Promise<number> {
  const [row] = await transaction
    .select({ count: sql<number>`count(*)::integer` })
    .from(workshopRoleGrants)
    .innerJoin(
      workshopPublisherProfiles,
      eq(workshopPublisherProfiles.profileId, workshopRoleGrants.profileId),
    )
    .where(and(
      eq(workshopRoleGrants.role, 'admin'),
      isNull(workshopRoleGrants.revokedAt),
      eq(workshopPublisherProfiles.status, 'active'),
    ));
  return row?.count ?? 0;
}

async function advanceSecurityRevision(
  transaction: WorkshopTransaction,
  target: Readonly<{ profileId: string; securityRevision: number }>,
  occurredAt: Date,
): Promise<void> {
  const securityRevision = nextSecurityRevision(target.securityRevision);
  const [updated] = await transaction
    .update(workshopPublisherProfiles)
    .set({ securityRevision, updatedAt: occurredAt })
    .where(and(
      eq(workshopPublisherProfiles.profileId, target.profileId),
      eq(workshopPublisherProfiles.securityRevision, target.securityRevision),
    ))
    .returning({ securityRevision: workshopPublisherProfiles.securityRevision });
  if (updated?.securityRevision !== securityRevision) {
    throw new Error('Workshop security revision changed during the legacy RBAC mutation');
  }
}

async function inspectBootstrapAdminTarget(
  transaction: WorkshopTransaction,
  targetPublisherId: string,
  lockTarget: boolean,
) {
  const [historicalAdminGrant] = await transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(eq(workshopRoleGrants.role, 'admin'))
    .limit(1);
  if (historicalAdminGrant) return failure('BOOTSTRAP_ALREADY_COMPLETED');

  const targetQuery = transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      status: workshopPublisherProfiles.status,
      securityRevision: workshopPublisherProfiles.securityRevision,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.publisherId, targetPublisherId));
  const [targetProfile] = lockTarget ? await targetQuery.for('update') : await targetQuery;
  if (!targetProfile) return failure('TARGET_PROFILE_NOT_FOUND');
  if (targetProfile.status !== 'active') return failure('PROFILE_BANNED');
  return { ok: true as const, value: targetProfile };
}

async function insertSecurityAudit(
  transaction: WorkshopTransaction,
  input: Readonly<{
    eventId: string;
    actorProfileId: string | null;
    occurredAt: Date;
    data: WorkshopSecurityAuditData;
  }>,
): Promise<void> {
  await transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.eventId,
    eventType: `workshop.${input.data.action}`,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.data.subjectProfileId,
    detailsEnvelope: workshopSecurityAuditCodec.encode(input.data),
    occurredAt: input.occurredAt,
  });
}

export function createDrizzleWorkshopRbacPersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopRbacPersistence {
  return Object.freeze({
    async grantRole(record: WorkshopGrantRoleRecord) {
      return execute((database) => database.transaction(async (transaction) => {
        const context = await lockAdminMutationContext(
          transaction,
          record.actorProfileId,
          record.targetPublisherId,
        );
        if (!context.ok) return context;

        const [existingGrant] = await transaction
          .select({ roleGrantId: workshopRoleGrants.roleGrantId })
          .from(workshopRoleGrants)
          .where(and(
            eq(workshopRoleGrants.profileId, context.targetProfile.profileId),
            eq(workshopRoleGrants.role, record.role),
            isNull(workshopRoleGrants.revokedAt),
          ))
          .for('update');
        if (existingGrant) {
          return {
            ok: true as const,
            value: {
              targetProfileId: context.targetProfile.profileId,
              role: record.role,
              roleGrantId: existingGrant.roleGrantId,
              changed: false,
            },
          };
        }

        await transaction.insert(workshopRoleGrants).values({
          roleGrantId: record.roleGrantId,
          profileId: context.targetProfile.profileId,
          role: record.role,
          grantSource: 'admin',
          grantedAt: record.occurredAt,
          grantedByProfileId: context.actor.profileId,
        });
        await advanceSecurityRevision(
          transaction,
          context.targetProfile,
          record.occurredAt,
        );
        await insertSecurityAudit(transaction, {
          eventId: record.auditEventId,
          actorProfileId: context.actor.profileId,
          occurredAt: record.occurredAt,
          data: {
            action: 'role_granted',
            role: record.role,
            roleGrantId: record.roleGrantId,
            subjectProfileId: context.targetProfile.profileId,
          },
        });

        return {
          ok: true as const,
          value: {
            targetProfileId: context.targetProfile.profileId,
            role: record.role,
            roleGrantId: record.roleGrantId,
            changed: true,
          },
        };
      }));
    },

    async revokeRole(record: WorkshopRevokeRoleRecord) {
      return execute((database) => database.transaction(async (transaction) => {
        const context = await lockAdminMutationContext(
          transaction,
          record.actorProfileId,
          record.targetPublisherId,
        );
        if (!context.ok) return context;

        const [activeGrant] = await transaction
          .select({ roleGrantId: workshopRoleGrants.roleGrantId })
          .from(workshopRoleGrants)
          .where(and(
            eq(workshopRoleGrants.profileId, context.targetProfile.profileId),
            eq(workshopRoleGrants.role, record.role),
            isNull(workshopRoleGrants.revokedAt),
          ))
          .for('update');
        if (!activeGrant) {
          return {
            ok: true as const,
            value: {
              targetProfileId: context.targetProfile.profileId,
              role: record.role,
              roleGrantId: null,
              changed: false,
            },
          };
        }
        if (
          record.role === 'admin'
          && context.targetProfile.status === 'active'
          && await countActiveAdmins(transaction) <= 1
        ) {
          return failure('FORBIDDEN');
        }

        await transaction.update(workshopRoleGrants).set({
          revokedAt: record.occurredAt,
          revokedByProfileId: context.actor.profileId,
        }).where(eq(workshopRoleGrants.roleGrantId, activeGrant.roleGrantId));
        await advanceSecurityRevision(
          transaction,
          context.targetProfile,
          record.occurredAt,
        );
        await insertSecurityAudit(transaction, {
          eventId: record.auditEventId,
          actorProfileId: context.actor.profileId,
          occurredAt: record.occurredAt,
          data: {
            action: 'role_revoked',
            role: record.role,
            roleGrantId: activeGrant.roleGrantId,
            subjectProfileId: context.targetProfile.profileId,
          },
        });

        return {
          ok: true as const,
          value: {
            targetProfileId: context.targetProfile.profileId,
            role: record.role,
            roleGrantId: activeGrant.roleGrantId,
            changed: true,
          },
        };
      }));
    },

    async setProfileStatus(record: WorkshopStatusMutationRecord) {
      return execute((database) => database.transaction(async (transaction) => {
        const context = await lockAdminMutationContext(
          transaction,
          record.actorProfileId,
          record.targetPublisherId,
        );
        if (!context.ok) return context;
        if (context.targetProfile.status === record.status) {
          return {
            ok: true as const,
            value: {
              targetProfileId: context.targetProfile.profileId,
              status: record.status,
              changed: false,
            },
          };
        }
        const [targetAdminGrant] = await transaction
          .select({ roleGrantId: workshopRoleGrants.roleGrantId })
          .from(workshopRoleGrants)
          .where(and(
            eq(workshopRoleGrants.profileId, context.targetProfile.profileId),
            eq(workshopRoleGrants.role, 'admin'),
            isNull(workshopRoleGrants.revokedAt),
          ));
        if (
          record.status === 'banned'
          && context.targetProfile.status === 'active'
          && targetAdminGrant
          && await countActiveAdmins(transaction) <= 1
        ) {
          return failure('FORBIDDEN');
        }

        const securityRevision = nextSecurityRevision(
          context.targetProfile.securityRevision,
        );
        const [updated] = await transaction
          .update(workshopPublisherProfiles)
          .set({
            status: record.status,
            securityRevision,
            updatedAt: record.occurredAt,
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
          throw new Error('Workshop security revision changed during status mutation');
        }
        await insertSecurityAudit(transaction, {
          eventId: record.auditEventId,
          actorProfileId: context.actor.profileId,
          occurredAt: record.occurredAt,
          data: {
            action: 'profile_status_changed',
            previousStatus: context.targetProfile.status,
            nextStatus: record.status,
            subjectProfileId: context.targetProfile.profileId,
          },
        });

        return {
          ok: true as const,
          value: {
            targetProfileId: context.targetProfile.profileId,
            status: record.status,
            changed: true,
          },
        };
      }));
    },

    async bootstrapAdmin(record: WorkshopBootstrapAdminRecord) {
      return execute((database) => database.transaction(async (transaction) => {
        await transaction.execute(sql.raw(
          'LOCK TABLE "public"."workshop_role_grants" IN SHARE ROW EXCLUSIVE MODE',
        ));

        const target = await inspectBootstrapAdminTarget(
          transaction,
          record.targetPublisherId,
          true,
        );
        if (!target.ok) return target;
        const targetProfile = target.value;

        await transaction.insert(workshopRoleGrants).values({
          roleGrantId: record.roleGrantId,
          profileId: targetProfile.profileId,
          role: 'admin',
          grantSource: 'bootstrap',
          grantedAt: record.occurredAt,
          grantedByProfileId: null,
        });
        await advanceSecurityRevision(transaction, targetProfile, record.occurredAt);
        await insertSecurityAudit(transaction, {
          eventId: record.auditEventId,
          actorProfileId: null,
          occurredAt: record.occurredAt,
          data: {
            action: 'bootstrap_admin',
            role: 'admin',
            roleGrantId: record.roleGrantId,
            subjectProfileId: targetProfile.profileId,
          },
        });

        return {
          ok: true as const,
          value: {
            targetProfileId: targetProfile.profileId,
            roleGrantId: record.roleGrantId,
          },
        };
      }));
    },
  });
}

/** Public composition for deployment tooling cannot grant, revoke, or ban. */
export function createDrizzleWorkshopAdminBootstrapPersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopAdminBootstrapPersistence {
  const persistence = createDrizzleWorkshopRbacPersistence(execute);
  return Object.freeze({
    bootstrapAdmin: persistence.bootstrapAdmin,
    inspectBootstrapAdmin(targetPublisherId: string) {
      return execute((database) => database.transaction(async (transaction) => {
        const target = await inspectBootstrapAdminTarget(
          transaction,
          targetPublisherId,
          false,
        );
        if (!target.ok) return target;
        return {
          ok: true as const,
          value: { targetProfileId: target.value.profileId },
        };
      }));
    },
  });
}
