import 'server-only';

import { workshopPublisherProfiles } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { and, eq, sql } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { WorkshopProfileStatus } from '@daoyuan/workshop-governance/identity/domain';

/**
 * Serializes every writer of role grants or profile status. It is taken before
 * any profile lock, and the last-administrator check relies on it.
 */
export const lockRoleGrantMutations = Effect.fn('governance.lock-role-grant-mutations')(function* (
  transaction: WorkshopDatabaseTransaction,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.execute(sql.raw(
    'LOCK TABLE "public"."workshop_role_grants" IN SHARE ROW EXCLUSIVE MODE',
  )));
});

/** The revision after one security change, or null when it has no safe successor. */
export function nextSecurityRevision(current: number): number | null {
  return Number.isSafeInteger(current) && current >= 0 && current < Number.MAX_SAFE_INTEGER
    ? current + 1
    : null;
}

/** Moves the profile to `next` if it still holds the revision the caller read; false when it does not. */
export const advanceSecurityRevision = Effect.fn('governance.advance-security-revision')(function* (
  transaction: WorkshopDatabaseTransaction,
  target: Readonly<{ profileId: string; securityRevision: number }>,
  next: Readonly<{ securityRevision: number; occurredAt: Date; status?: WorkshopProfileStatus }>,
): Effect.fn.Return<boolean, unknown> {
  const [updated] = yield* awaitPort(transaction
    .update(workshopPublisherProfiles)
    .set({
      ...(next.status === undefined ? {} : { status: next.status }),
      securityRevision: next.securityRevision,
      updatedAt: next.occurredAt,
    })
    .where(and(
      eq(workshopPublisherProfiles.profileId, target.profileId),
      eq(workshopPublisherProfiles.securityRevision, target.securityRevision),
    ))
    .returning({ securityRevision: workshopPublisherProfiles.securityRevision }));
  return updated?.securityRevision === next.securityRevision;
});
