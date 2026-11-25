import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  requireCardManifestAdministrationAccess,
  requireNotificationAdministrationAccess,
  requireScriptReviewAdministrationAccess,
  requireWikiContentAdministrationAccess,
} from './access-policy';

const SESSION_SECRET = Buffer.alloc(32, 7).toString('base64');
const environment = Object.freeze({
  VERCEL_ENV: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-10T00:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

async function primarySessionRequest(): Promise<Request> {
  const { token } = await createDiscordSessionToken({
    id: '123456789012345678',
    username: 'reader',
    displayName: 'Reader',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environment), DAOYUAN_WIKI_LEGAL_VERSION);
  return new Request(
    'https://preview.daoyuan.mayuworld.com/workshop/api/admin/card-manifests',
    { headers: { Cookie: `daoyuan-session-development=${token}` } },
  );
}

describe('Workshop administration access policy', () => {
  it('requires a primary session before looking up notification administration authority', async () => {
    const requestIdentity = { readActor: vi.fn(async () => null) };
    await expect(requireNotificationAdministrationAccess(new Request('https://example.com/workshop/api/admin/notifications'), requestIdentity, environment)).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(requestIdentity.readActor).not.toHaveBeenCalled();
  });

  it('uses the current actor to authorize an active notification administrator', async () => {
    const request = await primarySessionRequest();
    const requestIdentity = { readActor: vi.fn(async () => ({
      profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
      publisherId: `pub_v1_${'a'.repeat(32)}`,
      roles: ['admin'] as ('admin' | 'moderator')[],
      status: 'active' as const,
    })) };

    await expect(requireNotificationAdministrationAccess(
      request,
      requestIdentity,
      environment,
    )).resolves.toBeUndefined();
    expect(requestIdentity.readActor).toHaveBeenCalledWith(request, environment);
  });
  it('opens Wiki content operations to moderators and administrators only', async () => {
    const request = await primarySessionRequest();
    const actor = (roles: ('admin' | 'moderator')[]) => ({ readActor: vi.fn(async () => ({
      profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
      publisherId: `pub_v1_${'a'.repeat(32)}`,
      roles,
      status: 'active' as const,
    })) });

    await expect(requireWikiContentAdministrationAccess(request, actor(['moderator']), environment)).resolves.toBeUndefined();
    await expect(requireWikiContentAdministrationAccess(request, actor(['admin']), environment)).resolves.toBeUndefined();
    await expect(requireWikiContentAdministrationAccess(request, actor([]), environment))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('shows Script Review administration only to an active administrator', async () => {
    const request = await primarySessionRequest();
    const actor = (roles: ('admin' | 'moderator')[]) => ({ readActor: vi.fn(async () => ({
      profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
      publisherId: `pub_v1_${'a'.repeat(32)}`,
      roles,
      status: 'active' as const,
    })) });

    await expect(requireScriptReviewAdministrationAccess(request, actor(['admin']), environment)).resolves.toBeUndefined();
    await expect(requireScriptReviewAdministrationAccess(request, actor(['moderator']), environment))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('treats an authenticated account without a Workshop profile as forbidden', async () => {
    const request = await primarySessionRequest();
    const requestIdentity = { readActor: vi.fn(async () => null) };

    await expect(requireCardManifestAdministrationAccess(
      request,
      requestIdentity,
      environment,
    )).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(requestIdentity.readActor).toHaveBeenCalledOnce();
  });
});
