import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';

import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { and, eq, isNull } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { v7 as uuidv7 } from 'uuid';

import { deriveDiscordSubjectKeyCandidates, derivePublisherId } from '@daoyuan/workshop-governance/identity/server';
import { readWorkshopIdentityKeyConfig } from '@daoyuan/workshop-governance/identity/server/config';
import { WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE, workshopPublisherAdministrationAuditCodec } from '@daoyuan/workshop-governance/identity/domain';
import { workshopProfileUsage, workshopPublisherProfiles, workshopRoleGrants, workshopSecurityAuditEvents } from '@daoyuan/database/workshop/schema';

export type NotificationTestAccount = Readonly<{
  subject: string;
  cookie: Readonly<{ name: string; value: string; url: string; httpOnly: boolean; sameSite: 'Lax' }>;
}>;

// These synthetic subjects belong only to this Preview browser suite. Reusing
// them avoids accumulating permanent profile identities and role history.
const subjects = { admin: '9001792044846182609', member: '9001792044847035318' } as const;

/** Preview fixtures use real sessions and RBAC; both profiles are banned afterward. */
export async function createNotificationTestAccounts() {
  const preview = parseEnv(await readFile(new URL('../../../../.env.cloudflare.preview', import.meta.url), 'utf8'));
  if ((preview.DAOYUAN_ENVIRONMENT ?? 'preview') !== 'preview' || !preview.STORAGE_PREVIEW_DATABASE_URL) {
    throw new Error('Notification browser tests require Workshop .env.cloudflare.preview and its Preview database URL.');
  }
  const config = readAuthSessionRuntimeConfig({ ...preview, DAOYUAN_ENVIRONMENT: 'development' });
  const identityKeys = readWorkshopIdentityKeyConfig(preview);
  const client = new Client({ connectionString: preview.STORAGE_PREVIEW_DATABASE_URL });
  await client.connect();
  const database = drizzle(client);
  const profileIds: string[] = [];
  type Transaction = Parameters<Parameters<typeof database.transaction>[0]>[0];

  async function setFixtureStatus(transaction: Transaction, profile: typeof workshopPublisherProfiles.$inferSelect, status: 'active' | 'banned') {
    if (profile.status === status) return;
    const roles = (await transaction.select({ role: workshopRoleGrants.role }).from(workshopRoleGrants)
      .where(and(eq(workshopRoleGrants.profileId, profile.profileId), isNull(workshopRoleGrants.revokedAt))))
      .map((grant) => grant.role).sort();
    const before = { status: profile.status, roles, securityRevision: profile.securityRevision };
    const after = { status, roles, securityRevision: profile.securityRevision + 1 };
    const occurredAt = new Date();
    const mutationId = uuidv7();
    await transaction.update(workshopPublisherProfiles).set({
      status, securityRevision: after.securityRevision, updatedAt: occurredAt,
    }).where(eq(workshopPublisherProfiles.profileId, profile.profileId));
    await transaction.insert(workshopSecurityAuditEvents).values({
      eventId: mutationId, eventType: WORKSHOP_PUBLISHER_STATUS_AUDIT_EVENT_TYPE,
      actorProfileId: null, subjectProfileId: profile.profileId, occurredAt,
      detailsEnvelope: workshopPublisherAdministrationAuditCodec.encode({
        action: 'status_changed', mutationId, publisherId: profile.publisherId, before, after,
        reason: status === 'active' ? 'Activate the reusable notification browser test account.' : 'Disable the notification browser test account after testing.',
      }),
    });
  }

  async function cleanup() {
    // The suite outlives an idle connection, and a lost ban would leave the admin fixture active.
    const cleanupClient = new Client({ connectionString: preview.STORAGE_PREVIEW_DATABASE_URL });
    await cleanupClient.connect();
    try {
      await drizzle(cleanupClient).transaction(async (transaction) => {
        for (const profileId of profileIds) {
          // Shipped triggers make profile identity and role history permanent.
          // Banning the exact fixture accounts removes all effective privileges.
          const [profile] = await transaction.select().from(workshopPublisherProfiles)
            .where(eq(workshopPublisherProfiles.profileId, profileId));
          if (profile) await setFixtureStatus(transaction, profile, 'banned');
        }
      });
    } finally {
      await cleanupClient.end();
    }
  }

  async function create(admin: boolean): Promise<NotificationTestAccount> {
    const subject = admin ? subjects.admin : subjects.member;
    const username = `notification_test_${subject.slice(-8)}`;
    const candidate = deriveDiscordSubjectKeyCandidates(subject, identityKeys)[0]!;
    const publisherId = derivePublisherId(subject, identityKeys);
    const session = await createDiscordSessionToken({
      id: subject, username, displayName: username, avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const profileId = await database.transaction(async (transaction) => {
      const [existing] = await transaction.select().from(workshopPublisherProfiles)
        .where(eq(workshopPublisherProfiles.discordSubjectKey, candidate.discordSubjectKey));
      if (existing && (existing.publisherId !== publisherId || existing.lastKnownUsername !== username)) {
        throw new Error('Notification fixture identity does not match its existing Preview profile.');
      }
      const id = existing?.profileId ?? uuidv7();
      if (existing) {
        await setFixtureStatus(transaction, existing, 'active');
      } else {
        await transaction.insert(workshopPublisherProfiles).values({
          profileId: id,
          discordSubjectKey: candidate.discordSubjectKey,
          publisherId,
          lastKnownUsername: username,
          lastKnownDisplayName: username,
          publicDisplayName: username,
        });
        await transaction.insert(workshopProfileUsage).values({ profileId: id });
      }
      if (admin) {
        const [grant] = await transaction.select({ id: workshopRoleGrants.roleGrantId }).from(workshopRoleGrants)
          .where(and(eq(workshopRoleGrants.profileId, id), eq(workshopRoleGrants.role, 'admin'), isNull(workshopRoleGrants.revokedAt)));
        if (!grant) await transaction.insert(workshopRoleGrants).values({
          roleGrantId: uuidv7(), profileId: id, role: 'admin', grantSource: 'operator',
        });
      }
      return id;
    });
    profileIds.push(profileId);
    return {
      subject,
      cookie: { name: config.primaryCookieName, value: session.token, url: 'http://127.0.0.1:3000', httpOnly: true, sameSite: 'Lax' },
    };
  }

  try {
    const admin = await create(true);
    const member = await create(false);
    return { admin, member, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  } finally {
    await client.end();
  }
}
