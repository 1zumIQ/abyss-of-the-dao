import 'server-only';

import {
  WorkshopIdentityError,
  workshopProfileIdSchema,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  verifiedAuthSessionSchema,
  type VerifiedAuthSession,
} from '@daoyuan/auth/contracts';
import { v7 as uuidv7 } from 'uuid';

import type { WorkshopIdentityKeyConfig } from './config';
import {
  deriveDiscordSubjectKeyCandidates,
  derivePublisherId,
} from './identifiers';
import type {
  WorkshopProfileMutation,
  WorkshopProfilePersistence,
  WorkshopProfileResolution,
} from './profile-persistence';

export type WorkshopProfileIdGenerator = () => string;
export type WorkshopIdentityClock = () => Date;

export type WorkshopIdentityMutationOutcome<Result> = WorkshopProfileResolution & Readonly<{
  result: Result;
}>;

export type WorkshopIdentityService<Transaction> = Readonly<{
  readActor: (
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
  ) => Promise<WorkshopActor | null>;
  withMutationActor: <Result>(
    session: VerifiedAuthSession,
    config: WorkshopIdentityKeyConfig,
    mutation: WorkshopProfileMutation<Transaction, Result>,
  ) => Promise<WorkshopIdentityMutationOutcome<Result>>;
}>;

export function createWorkshopIdentityService<Transaction>(
  persistence: WorkshopProfilePersistence<Transaction>,
  generateProfileId: WorkshopProfileIdGenerator = uuidv7,
  now: WorkshopIdentityClock = () => new Date(),
): WorkshopIdentityService<Transaction> {
  return Object.freeze({
    async readActor(rawSession, config) {
      const session = verifiedAuthSessionSchema.parse(rawSession);
      const resolution = await persistence.findProfile({
        candidates: deriveDiscordSubjectKeyCandidates(session.principal.subject, config),
        identitySnapshot: session.identitySnapshot,
        observedAt: now(),
      });
      return resolution?.actor ?? null;
    },

    async withMutationActor(rawSession, config, mutation) {
      const session = verifiedAuthSessionSchema.parse(rawSession);
      const outcome = await persistence.withMutationProfile({
        candidates: deriveDiscordSubjectKeyCandidates(session.principal.subject, config),
        identitySnapshot: session.identitySnapshot,
        observedAt: now(),
        profileId: workshopProfileIdSchema.parse(generateProfileId()),
        publisherId: derivePublisherId(session.principal.subject, config),
      }, async (actor, transaction) => {
        if (actor.status !== 'active') {
          throw new WorkshopIdentityError(
            'PROFILE_BANNED',
            'The Workshop publisher profile is not active',
          );
        }
        return mutation(actor, transaction);
      });
      return Object.freeze({
        ...outcome.resolution,
        result: outcome.result,
      });
    },
  });
}
