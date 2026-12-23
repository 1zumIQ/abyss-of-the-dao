import 'server-only';

import {
  WORKSHOP_BOOTSTRAP_ADMIN_AUDIT_EVENT_TYPE,
  workshopSecurityAuditCodec,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PROFILE_ROW_LOCK,
  workshopPublisherProfiles,
  workshopRoleGrants,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { eq } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, inTransaction, onDatabase } from '@daoyuan/effect-kit/ports';

import type {
  WorkshopAdminBootstrapPersistence,
  WorkshopBootstrapAdminRecord,
  WorkshopRbacFailure,
  WorkshopRbacFailureCode,
} from './rbac-persistence';
import {
  advanceSecurityRevision,
  lockRoleGrantMutations,
  nextSecurityRevision,
} from './security-revision';

type WorkshopTransaction = WorkshopDatabaseTransaction;

const failure = (code: WorkshopRbacFailureCode): WorkshopRbacFailure => ({
  ok: false,
  code,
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

export function createDrizzleAdminBootstrapPersistence(
  execute: WorkshopDatabaseExecutor,
): WorkshopAdminBootstrapPersistence {
  return Object.freeze({
    bootstrapAdmin(record: WorkshopBootstrapAdminRecord) {
      return runPromise(onDatabase(execute, (database) => inTransaction(database, (transaction) => Effect.gen(function* () {
          yield* lockRoleGrantMutations(transaction);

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
          const securityRevision = nextSecurityRevision(targetProfile.securityRevision);
          if (securityRevision === null) {
            throw new Error('Workshop security revision is outside the supported range');
          }
          if (!(yield* advanceSecurityRevision(transaction, targetProfile, {
            securityRevision,
            occurredAt: record.occurredAt,
          }))) {
            throw new Error('Workshop security revision changed during bootstrap');
          }
          yield* awaitPort(transaction.insert(workshopSecurityAuditEvents).values({
            eventId: record.auditEventId,
            eventType: WORKSHOP_BOOTSTRAP_ADMIN_AUDIT_EVENT_TYPE,
            actorProfileId: null,
            subjectProfileId: targetProfile.profileId,
            detailsEnvelope: workshopSecurityAuditCodec.encode({
              action: 'bootstrap_admin',
              role: 'admin',
              roleGrantId: record.roleGrantId,
              subjectProfileId: targetProfile.profileId,
            }),
            occurredAt: record.occurredAt,
          }));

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
