import { describe, expect, it, vi } from 'vitest';

import {
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
} from '@/modules/configuration/domain';

import {
  createWorkshopConfigurationHttpHandlers,
  type WorkshopConfigurationHttpRequestService,
} from './handlers';

const publicSiteOrigin = 'https://daoyuan.example';
const configurationId = '01890d57-02d8-7cc1-98a1-123456789ab2';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: publicSiteOrigin,
});

function request(pathname: string): Request {
  return new Request(`${publicSiteOrigin}${pathname}`, { method: 'GET' });
}

function serviceWith(
  overrides: Partial<WorkshopConfigurationHttpRequestService> = {},
): WorkshopConfigurationHttpRequestService {
  const unexpected = async (): Promise<never> => {
    throw new Error('Unexpected Workshop configuration read operation');
  };
  return { list: unexpected, get: unexpected, ...overrides };
}

describe('Workshop configuration read HTTP handlers', () => {
  it('fails closed before parameters or services when the zone is disabled', async () => {
    const getRequestService = vi.fn<() => WorkshopConfigurationHttpRequestService>();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
      getRequestService,
    });
    const parameters = Promise.reject(new Error('must not be observed'));

    const response = await handlers.get(
      request(`/workshop/api/configurations/${configurationId}`),
      parameters,
    );

    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'NOT_FOUND', issues: [] },
    });
    await parameters.catch(() => undefined);
  });

  it('returns the existing private no-store list envelope', async () => {
    const list = vi.fn<WorkshopConfigurationHttpRequestService['list']>(
      async () => ({
        configurations: [],
        nextCursor: null,
        quota: {
          activeConfigurationCount: 0,
          persistedEnvelopeBytes: 0,
          maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
          maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
          exceeded: false,
        },
      }),
    );
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ list }),
    });

    const response = await handlers.list(request('/workshop/api/configurations'));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        configurations: [],
        nextCursor: null,
        quota: {
          activeConfigurationCount: 0,
          persistedEnvelopeBytes: 0,
          maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
          maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
          exceeded: false,
        },
      },
    });
  });

  it('rejects malformed list pagination before calling services', async () => {
    const list = vi.fn<WorkshopConfigurationHttpRequestService['list']>();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ list }),
    });

    for (const query of [
      '?limit=0',
      '?limit=51',
      '?limit=1e1',
      '?limit=20&limit=30',
      '?cursor=',
      '?unexpected=1',
    ]) {
      const response = await handlers.list(request(`/workshop/api/configurations${query}`));
      expect(response.status).toBe(400);
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('preserves the detail GET service contract and private headers', async () => {
    const get = vi.fn<WorkshopConfigurationHttpRequestService['get']>(async () => {
      throw new Error('read sentinel');
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ get }),
    });
    const input = request(`/workshop/api/configurations/${configurationId}`);

    const response = await handlers.get(input, Promise.resolve({ configurationId }));

    expect(get).toHaveBeenCalledWith(input, configurationId, environment);
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('maps unexpected list failures without leaking service details', async () => {
    const list = vi.fn<WorkshopConfigurationHttpRequestService['list']>(async () => {
      throw new Error('connection string and stack must remain private');
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ list }),
    });

    const response = await handlers.list(request('/workshop/api/configurations'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The Workshop configuration service is temporarily unavailable',
        issues: [],
      },
    });
  });
});
