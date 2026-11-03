import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopOperatorProfileResolution,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';

import * as whoamiRoute from '../whoami/route';
import { createWorkshopOperatorWhoamiHandler } from './whoami';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const endpoint = 'https://workshop.example/workshop/api/operator/whoami';

const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
  DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
});

const actor = Object.freeze({
  profileId,
  publisherId,
  status: 'active' as const,
  roles: ['admin' as const],
}) satisfies WorkshopActor;

function handler(
  resolve: (profileId: string) => Promise<WorkshopOperatorProfileResolution>,
  overrides: Readonly<Record<string, string | undefined>> = {},
) {
  const readAdministrator = vi.fn(resolve);
  return {
    readAdministrator,
    whoami: createWorkshopOperatorWhoamiHandler({
      environment: { ...environment, ...overrides },
      profiles: { readAdministrator },
    }),
  };
}

function request(authorization = `Bearer ${operatorToken}`): Request {
  return new Request(endpoint, { headers: authorization ? { authorization } : {} });
}

describe('Workshop operator whoami route', () => {
  it('exports only a dynamic Node GET handler', () => {
    expect(whoamiRoute.runtime).toBe('nodejs');
    expect(whoamiRoute.dynamic).toBe('force-dynamic');
    expect(Object.keys(whoamiRoute).sort()).toEqual(['GET', 'dynamic', 'runtime']);
  });

  it('returns the configured active administrator, its permissions and the environment', async () => {
    const { whoami, readAdministrator } = handler(async () => ({ kind: 'administrator', actor }));

    const response = await whoami(request());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      data: {
        environment: 'preview',
        operator: { profileId, publisherId, roles: ['admin'] },
        permissions: ['identity.read'],
      },
    });
    expect(readAdministrator).toHaveBeenCalledWith(profileId);
  });

  it.each<[WorkshopOperatorProfileResolution]>([
    [{ kind: 'missing' }],
    [{ kind: 'inactive', actor: { ...actor, status: 'banned' } }],
    [{ kind: 'not-administrator', actor: { ...actor, roles: ['moderator'] } }],
  ])('refuses operator authority for a %o Profile', async (resolution) => {
    const { whoami } = handler(async () => resolution);

    const response = await whoami(request());

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      schemaVersion: 1,
      data: { code: 'OPERATOR_PROFILE_FORBIDDEN' },
    });
  });

  it('never reads the Profile for an unauthenticated or disabled request', async () => {
    const unauthenticated = handler(async () => ({ kind: 'administrator', actor }));
    const rejected = await unauthenticated.whoami(request('Bearer wrong'));
    expect(rejected.status).toBe(401);
    expect(await rejected.json()).toMatchObject({ data: { code: 'UNAUTHORIZED' } });

    const disabled = handler(async () => ({ kind: 'administrator', actor }), {
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: undefined,
    });
    const missing = await disabled.whoami(request());
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe('');

    expect(unauthenticated.readAdministrator).not.toHaveBeenCalled();
    expect(disabled.readAdministrator).not.toHaveBeenCalled();
  });

  it('reports an unavailable Profile store as a retryable 503', async () => {
    const { whoami } = handler(async () => {
      throw new Error('database unavailable');
    });

    const response = await whoami(request());

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
  });
});
