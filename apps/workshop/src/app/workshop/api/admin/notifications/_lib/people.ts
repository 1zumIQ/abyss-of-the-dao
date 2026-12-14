import 'server-only';

import { and, eq, ilike, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { workshopPublisherProfiles, workshopRoleGrants } from '@daoyuan/database/workshop/schema';
import type { NotificationPeopleDirectory } from '@daoyuan/notifications/administration/server';
import { workshopAdminSearchPattern } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The most profiles one search resolves to Discord accounts. */
const PEOPLE_SEARCH_LIMIT = 100;

const profileColumns = {
  discordId: workshopPublisherProfiles.discordAccountId,
  publisherId: workshopPublisherProfiles.publisherId,
  displayName: workshopPublisherProfiles.lastKnownDisplayName,
  username: workshopPublisherProfiles.lastKnownUsername,
};

type ProfileRow = Readonly<{ discordId: string | null; publisherId: string; displayName: string; username: string }>;

function toPerson(row: ProfileRow) {
  return row.discordId === null
    ? null
    : { discordId: row.discordId, publisherId: row.publisherId, displayName: row.displayName, username: row.username };
}

/**
 * Workshop profiles as notification administration names them: a Discord account by the
 * display name and @username administration lists show. Profiles without a recorded Discord
 * account cannot receive or be shown as recipients.
 */
export function createWorkshopNotificationPeople(database: WorkshopDatabaseExecutor): NotificationPeopleDirectory & Readonly<{
  /** The administrator behind a publisher ID, to name them as a sender. */
  byPublisherId(publisherId: string): Promise<Readonly<{ publisherId: string; displayName: string; username: string }> | null>;
}> {
  return Object.freeze({
    byDiscordIds(discordIds) {
      return runPromise(Effect.gen(function* () {
        if (discordIds.length === 0) return [];
        const rows = yield* portStep(() => database((db) => db.select(profileColumns).from(workshopPublisherProfiles)
          .where(inArray(workshopPublisherProfiles.discordAccountId, [...discordIds]))));
        return rows.map(toPerson).filter((person) => person !== null);
      }));
    },

    search(text) {
      return runPromise(Effect.gen(function* () {
        const pattern = workshopAdminSearchPattern(text.replace(/^@/u, ''));
        const rows = yield* portStep(() => database((db) => db.select(profileColumns).from(workshopPublisherProfiles)
          .where(and(
            isNotNull(workshopPublisherProfiles.discordAccountId),
            or(
              ilike(workshopPublisherProfiles.lastKnownDisplayName, pattern),
              ilike(workshopPublisherProfiles.lastKnownUsername, pattern),
            ),
          ))
          .orderBy(workshopPublisherProfiles.lastKnownDisplayName)
          .limit(PEOPLE_SEARCH_LIMIT)));
        return rows.map(toPerson).filter((person) => person !== null);
      }));
    },

    roleMembers(role) {
      return runPromise(Effect.gen(function* () {
        const rows = yield* portStep(() => database((db) => db.selectDistinct(profileColumns).from(workshopPublisherProfiles)
          .innerJoin(workshopRoleGrants, eq(workshopRoleGrants.profileId, workshopPublisherProfiles.profileId))
          .where(and(
            eq(workshopRoleGrants.role, role),
            isNull(workshopRoleGrants.revokedAt),
            eq(workshopPublisherProfiles.status, 'active'),
            isNotNull(workshopPublisherProfiles.discordAccountId),
          ))
          .orderBy(workshopPublisherProfiles.lastKnownDisplayName, workshopPublisherProfiles.publisherId)));
        return rows.map(toPerson).filter((person) => person !== null);
      }));
    },

    byPublisherId(publisherId) {
      return runPromise(Effect.gen(function* () {
        const [row] = yield* portStep(() => database((db) => db.select(profileColumns).from(workshopPublisherProfiles)
          .where(eq(workshopPublisherProfiles.publisherId, publisherId)).limit(1)));
        return row ? { publisherId: row.publisherId, displayName: row.displayName, username: row.username } : null;
      }));
    },
  });
}
