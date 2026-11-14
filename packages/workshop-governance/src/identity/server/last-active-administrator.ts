import 'server-only';

import {
  workshopPublisherProfiles,
  workshopRoleGrants,
} from '@daoyuan/database/workshop/schema';
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

type WorkshopAdministratorState = Readonly<{
  status: 'active' | 'banned';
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
 * Evaluates the last-admin invariant after the caller has serialized role
 * mutations. Error and transport mapping remain with the calling application.
 */
export async function wouldRemoveLastActiveWorkshopAdministrator(
  transaction: WorkshopDatabaseTransaction,
  transition: Readonly<{
    before: WorkshopAdministratorState;
    after: WorkshopAdministratorState;
  }>,
): Promise<boolean> {
  if (!removesActiveWorkshopAdministrator(transition)) return false;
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
  return (row?.count ?? 0) <= 1;
}
