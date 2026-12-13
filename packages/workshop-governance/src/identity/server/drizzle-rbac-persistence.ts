import 'server-only';

import {
  workshopSecurityAuditCodec,
  type WorkshopSecurityAuditData,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, inTransaction, onDatabase } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminRecord,
  WorkshopRbacFailure,
  WorkshopRbacFailureCode,
} from './rbac-persistence';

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

const advanceSecurityRevision = Effect.fn('governance.advance-security-revision')(function* (
  transaction: WorkshopTransaction,
  target: Readonly<{ profileId: string; securityRevision: number }>,
  occurredAt: Date,
): Effect.fn.Return<void, unknown> {
  const securityRevision = nextSecurityRevision(target.securityRevision);
  const [updated] = yield* awaitPort(transaction
    .update(workshopPublisherProfiles)
    .set({ securityRevision, updatedAt: occurredAt })
    .where(and(
      eq(workshopPublisherProfiles.profileId, target.profileId),
      eq(workshopPublisherProfiles.securityRevision, target.securityRevision),
    ))
    .returning({ securityRevision: workshopPublisherProfiles.securityRevision }));
  if (updated?.securityRevision !== securityRevision) {
    throw new Error('Workshop security revision changed during bootstrap');
  }
});

const inspectBootstrapAdminTarget = Effect.fn('governance.inspect-bootstrap-admin-target')(function* (
  transaction: WorkshopTransaction,
  targetPublisherId: string,
  lockTarget: boolean,
) {
  const [historicalAdminGrant] = yield* awaitPort(transaction
    .select({ roleGrantId: workshopRoleGrants.roleGrantId })
    .from(workshopRoleGrants)
    .where(eq(workshopRoleGrants.role, 'admin'))
    .limit(1));
  if (historicalAdminGrant) return failure('BOOTSTRAP_ALREADY_COMPLETED');

  const targetQuery = transaction
    .select({
      profileId: workshopPublisherProfiles.profileId,
      status: workshopPublisherProfiles.status,
      securityRevision: workshopPublisherProfiles.securityRevision,
    })
    .from(workshopPublisherProfiles)
    .where(eq(workshopPublisherProfiles.publisherId, targetPublisherId));
  const [targetProfile] = yield* awaitPort(lockTarget ? targetQuery.for(WORKSHOP_PROFILE_ROW_LOCK) : targetQuery);
  if (!targetProfile) return failure('TARGET_PROFILE_NOT_FOUND');
  if (targetProfile.status !== 'active') return failure('PROFILE_BANNED');
  return { ok: true as const, value: targetProfile };
});

const insertSecurityAudit = Effect.fn('governance.insert-security-audit')(function* (
  transaction: WorkshopTransaction,
  input: Readonly<{
    eventId: string;
    actorProfileId: string | null;
    occurredAt: Date;
    data: WorkshopSecurityAuditData;
  }>,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.eventId,
    eventType: `workshop.${input.data.action}`,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.data.subjectProfileId,
    detailsEnvelope: workshopSecurityAuditCodec.encode(input.data),
    occurredAt: input.occurredAt,
  }));
});

export function createDrizzleAdminBootstrapPersistence(
  execute: WorkshopDatabaseExecutor,
): WorkshopAdminBootstrapPersistence {
  return Object.freeze({
    bootstrapAdmin(record: WorkshopBootstrapAdminRecord) {
      return runPromise(onDatabase(execute, (database) => inTransaction(database, (transaction) => Effect.gen(function* () {
          yield* awaitPort(transaction.execute(sql.raw(
            'LOCK TABLE "public"."workshop_role_grants" IN SHARE ROW EXCLUSIVE MODE',
          )));

          const target = yield* inspectBootstrapAdminTarget(
            transaction,
            record.targetPublisherId,
            true,
          );
          if (!target.ok) return target;
          const targetProfile = target.value;

          yield* awaitPort(transaction.insert(workshopRoleGrants).values({
            roleGrantId: record.roleGrantId,
            profileId: targetProfile.profileId,
            role: 'admin',
            grantSource: 'bootstrap',
            grantedAt: record.occurredAt,
            grantedByProfileId: null,
          }));
          yield* advanceSecurityRevision(transaction, targetProfile, record.occurredAt);
          yield* insertSecurityAudit(transaction, {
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
        }))));
    },

    inspectBootstrapAdmin(targetPublisherId: string) {
      return runPromise(onDatabase(execute, (database) => inTransaction(database, (transaction) => Effect.gen(function* () {
        const target = yield* inspectBootstrapAdminTarget(
          transaction,
          targetPublisherId,
          false,
        );
        if (!target.ok) return target;
        return {
          ok: true as const,
          value: { targetProfileId: target.value.profileId },
        };
      }))));
    },
  });
}
