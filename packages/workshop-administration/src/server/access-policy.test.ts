import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  readAsWikiModerator,
  requireCardManifestAdministrationAccess,
  requireNotificationAdministrationAccess,
  requireScriptReviewAdministrationAccess,
  requireWikiContentAdministrationAccess,
} from './access-policy';

const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const SESSION_SECRET = Buffer.alloc(32, 7).toString('base64');
const environment = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
});
/** The session is issued and verified at the same moment. */
const now = () => new Date('2026-08-10T00:00:00Z');

async function primarySessionRequest(): Promise<Request> {
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'reader',
    displayName: 'Reader',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environment), DAOYUAN_WIKI_LEGAL_VERSION, now());
  return new Request(
    'https://preview.example.com/workshop/api/admin/card-manifests',
    { headers: { Cookie: `daoyuan-session-development=${token}` } },
  );
}

function profileWithRoles(...roles: ('admin' | 'moderator')[]) {
  return { readActor: vi.fn(async () => ({
    profileId,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    roles,
    status: 'active' as const,
  })) };
}

describe('Workshop administration access policy', () => {
  it('requires a primary session before looking up notification administration authority', async () => {
    const requestIdentity = { readActor: vi.fn(async () => null) };
    await expect(requireNotificationAdministrationAccess(new Request('https://example.com/workshop/api/admin/notifications'), requestIdentity, environment, now)).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(requestIdentity.readActor).not.toHaveBeenCalled();
  });

  it('uses the current actor to authorize an active notification administrator', async () => {
    const request = await primarySessionRequest();
    const requestIdentity = profileWithRoles('admin');
    await expect(requireNotificationAdministrationAccess(
      request,
      requestIdentity,
      environment,
      now,
    )).resolves.toBe(`pub_v1_${'a'.repeat(32)}`);
    expect(requestIdentity.readActor).toHaveBeenCalledWith(request, environment);
  });

  it.each(['moderator', 'admin'] as const)('returns the authorized Wiki %s profile', async (role) => {
    await expect(requireWikiContentAdministrationAccess(await primarySessionRequest(), profileWithRoles(role), environment, now))
      .resolves.toBe(profileId);
  });

  it('denies Wiki moderation to a profile without the capability', async () => {
    await expect(requireWikiContentAdministrationAccess(await primarySessionRequest(), profileWithRoles(), environment, now))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('checks Wiki permissions in the actor snapshot before reading private content', async () => {
    const actor = await profileWithRoles().readActor();
    const read = vi.fn(async () => 'private');

    await expect(readAsWikiModerator(await primarySessionRequest(), {
      withExistingActor: async (_request, run) => ({ actor, result: await run(actor, {}) }),
    }, environment, read, now)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(read).not.toHaveBeenCalled();
  });

  it('shows Script Review administration only to an active administrator', async () => {
    const request = await primarySessionRequest();
    await expect(requireScriptReviewAdministrationAccess(request, profileWithRoles('admin'), environment, now))
      .resolves.toBeUndefined();
    await expect(requireScriptReviewAdministrationAccess(request, profileWithRoles('moderator'), environment, now))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it.each([
    ['card manifests', requireCardManifestAdministrationAccess],
    ['notifications', requireNotificationAdministrationAccess],
  ] as const)('forbids an account without a Workshop profile from managing %s', async (_area, authorize) => {
    const request = await primarySessionRequest();
    const requestIdentity = { readActor: vi.fn(async () => null) };

    await expect(authorize(request, requestIdentity, environment, now)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(requestIdentity.readActor).toHaveBeenCalledOnce();
  });
});
