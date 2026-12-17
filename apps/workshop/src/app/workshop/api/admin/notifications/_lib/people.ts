import 'server-only';

import { and, eq, ilike, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { workshopContainsPattern, type WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { workshopPublisherProfiles, workshopRoleGrants } from '@daoyuan/database/workshop/schema';
import { NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT } from '@daoyuan/notifications/contracts';
import type { NotificationPeopleDirectory, NotificationPerson } from '@daoyuan/notifications/administration/server';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const profileColumns = {
  discordId: workshopPublisherProfiles.discordAccountId,
  publisherId: workshopPublisherProfiles.publisherId,
  displayName: workshopPublisherProfiles.lastKnownDisplayName,
  username: workshopPublisherProfiles.lastKnownUsername,
};

type ProfileRow = Omit<NotificationPerson, 'discordId'> & { discordId: string | null };

function hasDiscordId(row: ProfileRow): row is NotificationPerson {
  return row.discordId !== null;
}

/**
 * Workshop profiles as notification administration names them: a Discord account by the
 * display name and @username administration lists show. Profiles without a recorded Discord
 * account cannot receive or be shown as recipients.
 */
export function createWorkshopNotificationPeople(database: WorkshopDatabaseExecutor): NotificationPeopleDirectory & Readonly<{
  /** The administrator behind a publisher ID, to name them as a sender. */
  byPublisherId(publisherId: string): Promise<Omit<NotificationPerson, 'discordId'> | null>;
}> {
  return Object.freeze({
    byDiscordIds(discordIds) {
      return runPromise(Effect.gen(function* () {
        if (discordIds.length === 0) return [];
        const rows = yield* portStep(() => database((db) => db.select(profileColumns).from(workshopPublisherProfiles)
          .where(inArray(workshopPublisherProfiles.discordAccountId, [...discordIds]))));
        return rows.filter(hasDiscordId);
      }));
    },

    search(text) {
      return runPromise(Effect.gen(function* () {
        const pattern = workshopContainsPattern(text.replace(/^@/u, ''));
        const rows = yield* portStep(() => database((db) => db.select(profileColumns).from(workshopPublisherProfiles)
          .where(and(
            isNotNull(workshopPublisherProfiles.discordAccountId),
            or(
              ilike(workshopPublisherProfiles.lastKnownDisplayName, pattern),
              ilike(workshopPublisherProfiles.lastKnownUsername, pattern),
            ),
          ))
          .orderBy(workshopPublisherProfiles.lastKnownDisplayName)
          .limit(NOTIFICATION_ADMIN_RECIPIENT_SEARCH_LIMIT)));
        return rows.filter(hasDiscordId);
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
        return rows.filter(hasDiscordId);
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
