import 'server-only';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { WORKSHOP_PROFILE_ROW_LOCK, workshopPublisherProfiles } from '@daoyuan/database/workshop/schema';
import { asc, inArray } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { readWorkshopCurrentActor } from './drizzle-read-only-profile-persistence';

/**
 * Locks the actor and another Profile in profile ID order, the first Profile
 * lock of a caller-locked mutation that can touch someone else's Profile, and
 * returns the actor as re-read under that lock. The mutation must check its
 * capability against this actor. Returns null when the actor's row no longer
 * matches; the other Profile's existence is the caller's to judge.
 */
export const lockWorkshopActorWithProfile = Effect.fn('governance.lock-workshop-actor-with-profile')(function* (
  transaction: WorkshopDatabaseTransaction,
  actor: Pick<WorkshopActor, 'profileId' | 'publisherId'>,
  otherProfileId: string | null,
): Effect.fn.Return<Readonly<{ actor: WorkshopActor; otherProfileFound: boolean }> | null, unknown> {
  const profiles = yield* awaitPort(transaction.select({
    profileId: workshopPublisherProfiles.profileId,
    publisherId: workshopPublisherProfiles.publisherId,
    status: workshopPublisherProfiles.status,
  }).from(workshopPublisherProfiles).where(inArray(
    workshopPublisherProfiles.profileId,
    otherProfileId === null ? [actor.profileId] : [actor.profileId, otherProfileId],
  )).orderBy(asc(workshopPublisherProfiles.profileId)).for(WORKSHOP_PROFILE_ROW_LOCK));
  const actorProfile = profiles.find(({ profileId }) => profileId === actor.profileId);
  if (actorProfile?.publisherId !== actor.publisherId) return null;
  return Object.freeze({
    actor: yield* readWorkshopCurrentActor(transaction, actorProfile),
    otherProfileFound: profiles.some(({ profileId }) => profileId === otherProfileId),
  });
});
