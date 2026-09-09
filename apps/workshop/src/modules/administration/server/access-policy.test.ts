import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requireCardManifestAdministrationAccess } from './access-policy';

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
