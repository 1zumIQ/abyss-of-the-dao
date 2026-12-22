import 'server-only';

import {
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopProfileStatus } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

type WorkshopAdministratorState = Readonly<{
  status: WorkshopProfileStatus;
  hasAdminRole: boolean;
}>;

export function removesActiveWorkshopAdministrator(
  transition: Readonly<{
    before: WorkshopAdministratorState;
    after: WorkshopAdministratorState;
  }>,
): boolean {
  const activeBefore = transition.before.status === 'active'
    && transition.before.hasAdminRole;
  const activeAfter = transition.after.status === 'active'
    && transition.after.hasAdminRole;
  return activeBefore && !activeAfter;
}

/**
 * Evaluates the last-admin invariant after the caller took
 * lockRoleGrantMutations. Error and transport mapping remain with the calling application.
 */
export const wouldRemoveLastActiveWorkshopAdministrator = Effect.fn('governance.would-remove-last-active-workshop-administrator')(function* (
  transaction: WorkshopDatabaseTransaction,
  transition: Readonly<{
    before: WorkshopAdministratorState;
    after: WorkshopAdministratorState;
  }>,
): Effect.fn.Return<boolean, unknown> {
  if (!removesActiveWorkshopAdministrator(transition)) return false;
  const [row] = yield* awaitPort(transaction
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
    )));
  return (row?.count ?? 0) <= 1;
});
