import 'server-only';

import {
  workshopProfileIdSchema,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { workshopPublisherProfiles } from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { eq } from 'drizzle-orm';

import { readWorkshopCurrentActor } from './drizzle-read-only-profile-persistence';
import { runProfileTransaction } from './profile-transaction';

/**
 * The configured operator Profile as seen by one request. Only `administrator`
 * grants operator authority; the other outcomes name why it was refused.
 */
export type WorkshopOperatorProfileResolution =
  | Readonly<{ kind: 'administrator'; actor: WorkshopActor }>
  | Readonly<{ kind: 'missing' }>
  | Readonly<{ kind: 'inactive'; actor: WorkshopActor }>
  | Readonly<{ kind: 'not-administrator'; actor: WorkshopActor }>;

export type WorkshopOperatorProfileReader = Readonly<{
  readAdministrator: (profileId: string) => Promise<WorkshopOperatorProfileResolution>;
}>;

/**
 * Resolves a Profile by its id with its current role grants. Callers run it on
 * every operator request; a revoked grant or ban takes effect immediately.
 */
export function createDrizzleWorkshopOperatorProfileReader(
  execute: WorkshopDatabaseExecutor,
): WorkshopOperatorProfileReader {
  return Object.freeze({
    async readAdministrator(rawProfileId) {
      const profileId = workshopProfileIdSchema.parse(rawProfileId);
      return execute((database) => runProfileTransaction(
        database,
        async (transaction): Promise<WorkshopOperatorProfileResolution> => {
          const [profile] = await transaction
            .select({
              profileId: workshopPublisherProfiles.profileId,
              publisherId: workshopPublisherProfiles.publisherId,
              status: workshopPublisherProfiles.status,
            })
            .from(workshopPublisherProfiles)
            .where(eq(workshopPublisherProfiles.profileId, profileId));
          if (!profile) return Object.freeze({ kind: 'missing' });
          const actor = await readWorkshopCurrentActor(transaction, profile);
          if (actor.status !== 'active') return Object.freeze({ kind: 'inactive', actor });
          if (!actor.roles.includes('admin')) {
            return Object.freeze({ kind: 'not-administrator', actor });
          }
          return Object.freeze({ kind: 'administrator', actor });
        },
        {
          isolationLevel: 'repeatable read',
          accessMode: 'read only',
        },
      ));
    },
  });
}
