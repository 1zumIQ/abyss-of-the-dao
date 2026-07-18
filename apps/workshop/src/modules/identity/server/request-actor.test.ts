import type { WorkshopActor } from '@/modules/identity/domain';
import {
  createDiscordSessionToken,
} from '@daoyuan/auth/session/server';
import type { VerifiedAuthSession } from '@daoyuan/auth/contracts';
import {
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';
import { describe, expect, it, jest } from '@jest/globals';

import {
  WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES,
  WorkshopIdentityKeyIndependenceError,
} from './index';
import {
  WorkshopIdentityKeyConfigurationError,
  type WorkshopIdentityKeyConfig,
} from './config';
import type {
  WorkshopIdentityMutationOutcome,
  WorkshopIdentityService,
} from './profile-service';
import {
  commitWorkshopProfileMutation,
  type WorkshopProfileMutation,
} from './profile-persistence';
import { createWorkshopRequestIdentity } from './request-actor';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const sessionSecret = Buffer.alloc(32, 4);

function environment(
  lookupSecret = Buffer.alloc(32, 1),
): Readonly<Record<string, string>> {
  return {
    VERCEL_ENV: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: sessionSecret.toString('base64'),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring]: JSON.stringify({
      schemaVersion: 1,
      data: {
        active: { keyVersion: 2, key: lookupSecret.toString('base64') },
        retained: [{ keyVersion: 1, key: Buffer.alloc(32, 2).toString('base64') }],
      },
    }),
    [WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey]: JSON.stringify({
      schemaVersion: 1,
      data: { keyVersion: 3, key: Buffer.alloc(32, 3).toString('base64') },
    }),
  };
}

async function tokenFor(environmentValues: Readonly<Record<string, string>>) {
  return createDiscordSessionToken({
    id: '123456789012345678',
    username: 'snow',
    displayName: 'Snow',
    avatarHash: null,
  }, readAuthSessionRuntimeConfig(environmentValues));
}

function createFakeService() {
  const readActor = jest.fn(async (
    _session: VerifiedAuthSession,
    _config: WorkshopIdentityKeyConfig,
  ) => actor);
  let mutationCallCount = 0;
  const service: WorkshopIdentityService<object> = {
    readActor,
    async withMutationActor<Result>(
      _session: VerifiedAuthSession,
      _config: WorkshopIdentityKeyConfig,
      mutation: WorkshopProfileMutation<object, Result>,
    ): Promise<WorkshopIdentityMutationOutcome<Result>> {
      mutationCallCount += 1;
      const decision = await mutation(actor, {});
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
  return {
    readActor,
    mutationCallCount: () => mutationCallCount,
    service,
  };
}

describe('Workshop request identity composition', () => {
  it('ignores an embed-only session and does not require identity config for public reads', async () => {
    const configEnvironment = environment();
    const { token } = await tokenFor(configEnvironment);
    const request = new Request('http://127.0.0.1:3001/workshop', {
      headers: { Cookie: `daoyuan-embed-session-development=${token}` },
    });
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.readActor(request, {
      VERCEL_ENV: configEnvironment.VERCEL_ENV,
      DAOYUAN_AUTH_SESSION_SECRET: configEnvironment.DAOYUAN_AUTH_SESSION_SECRET,
    })).resolves.toBeNull();
    expect(fake.readActor).not.toHaveBeenCalled();
  });

  it('accepts only the shared primary cookie and passes a minimal verified session onward', async () => {
    const configEnvironment = environment();
    const { token } = await tokenFor(configEnvironment);
    const request = new Request('http://127.0.0.1:3001/workshop', {
      headers: { Cookie: `daoyuan-session-development=${token}` },
    });
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.readActor(request, configEnvironment)).resolves.toEqual(actor);
    expect(fake.readActor).toHaveBeenCalledWith(
      {
        principal: { provider: 'discord', subject: '123456789012345678' },
        identitySnapshot: {
          username: 'snow',
          displayName: 'Snow',
          avatarHash: null,
        },
      },
      expect.objectContaining({
        discordSubjectLookup: expect.any(Object),
        publisher: expect.any(Object),
      }),
    );
  });

  it('does not fall back to a valid embed cookie when the primary cookie is corrupt', async () => {
    const configEnvironment = environment();
    const { token } = await tokenFor(configEnvironment);
    const request = new Request('http://127.0.0.1:3001/workshop', {
      headers: {
        Cookie: `daoyuan-session-development=corrupt; daoyuan-embed-session-development=${token}`,
      },
    });
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.readActor(request, configEnvironment)).resolves.toBeNull();
    expect(fake.readActor).not.toHaveBeenCalled();
  });

  it('fails an unauthenticated mutation before reading Workshop identity keys', async () => {
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.withMutationActor(
      new Request('http://127.0.0.1:3001/workshop/api/drafts'),
      async () => commitWorkshopProfileMutation('unused'),
      {
        VERCEL_ENV: 'development',
        DAOYUAN_AUTH_SESSION_SECRET: sessionSecret.toString('base64'),
      },
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(fake.mutationCallCount()).toBe(0);
  });

  it('rejects session key reuse before touching profile persistence', async () => {
    const configEnvironment = environment(sessionSecret);
    const { token } = await tokenFor(configEnvironment);
    const request = new Request('http://127.0.0.1:3001/workshop', {
      headers: { Cookie: `daoyuan-session-development=${token}` },
    });
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.readActor(request, configEnvironment)).rejects.toBeInstanceOf(
      WorkshopIdentityKeyIndependenceError,
    );
    expect(fake.readActor).not.toHaveBeenCalled();
  });

  it('fails closed when an authenticated request has no valid identity key config', async () => {
    const configEnvironment = environment();
    const { token } = await tokenFor(configEnvironment);
    const request = new Request('http://127.0.0.1:3001/workshop', {
      headers: { Cookie: `daoyuan-session-development=${token}` },
    });
    const fake = createFakeService();
    const requestIdentity = createWorkshopRequestIdentity(fake.service);

    await expect(requestIdentity.readActor(request, {
      VERCEL_ENV: configEnvironment.VERCEL_ENV,
      DAOYUAN_AUTH_SESSION_SECRET: configEnvironment.DAOYUAN_AUTH_SESSION_SECRET,
    })).rejects.toBeInstanceOf(WorkshopIdentityKeyConfigurationError);
    expect(fake.readActor).not.toHaveBeenCalled();
  });
});
