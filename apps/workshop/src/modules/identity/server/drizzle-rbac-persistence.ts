import 'server-only';

import {
  workshopSecurityAuditCodec,
  type WorkshopSecurityAuditData,
} from '@/modules/identity/domain';
import {
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import { withWorkshopDb } from '@/platform/database';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { and, eq, sql } from 'drizzle-orm';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminRecord,
  WorkshopRbacFailure,
  WorkshopRbacFailureCode,
} from './rbac-persistence';
import type { WorkshopDatabaseTransaction } from './drizzle-profile-persistence';

type WorkshopTransaction = WorkshopDatabaseTransaction;

const failure = (code: WorkshopRbacFailureCode): WorkshopRbacFailure => ({
  ok: false,
  code,
});

function nextSecurityRevision(current: number): number {
  if (!Number.isSafeInteger(current) || current < 0 || current >= Number.MAX_SAFE_INTEGER) {
    throw new Error('Workshop security revision is outside the supported range');
  }
  return current + 1;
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
    throw new Error('Workshop security revision changed during bootstrap');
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

export function createDrizzleAdminBootstrapPersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopAdminBootstrapPersistence {
  return Object.freeze({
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
