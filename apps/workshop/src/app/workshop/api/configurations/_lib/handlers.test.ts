import { describe, expect, it, jest } from '@jest/globals';

import {
  MAX_WORKSHOP_CONFIGURATION_BYTES,
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
  WorkshopConfigurationError,
} from '@/modules/configuration/domain';
import type { ResolverIssueV1 } from '@/modules/resolution/domain';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import {
  createWorkshopConfigurationHttpHandlers,
  type WorkshopConfigurationHttpRequestService,
} from './handlers';
import { WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES } from './http';

const publicSiteOrigin = 'https://daoyuan.example';
const configurationId = '01890d57-02d8-7cc1-98a1-123456789ab2';
const configurationPath = `/workshop/api/configurations/${configurationId}`;
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: publicSiteOrigin,
});

const createCommand = Object.freeze({
  schemaVersion: 1 as const,
  data: { cardDataName: 'unknown card' },
});

const cardNameIssue: ResolverIssueV1 = {
  code: 'CARD_NAME_UNRECOGNIZED',
  message: 'The card name has no supported DaoYuan version',
  decisionTrail: [],
  dependencyPath: [],
  cardDataName: 'unknown card',
};

function request(
  pathname: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  headers: HeadersInit = {},
): Request {
  return new Request(`${publicSiteOrigin}${pathname}`, {
    method,
    headers: body === undefined
      ? headers
      : {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: publicSiteOrigin,
          ...headers,
        },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function serviceWith(
  overrides: Partial<WorkshopConfigurationHttpRequestService> = {},
): WorkshopConfigurationHttpRequestService {
  const unexpected = async (): Promise<never> => {
    throw new Error('Unexpected Workshop configuration request operation');
  };
  return {
    list: unexpected,
    get: unexpected,
    bootstrap: unexpected,
    create: unexpected,
    patch: unexpected,
    delete: unexpected,
    planUpgrade: unexpected,
    applyUpgrade: unexpected,
    ...overrides,
  };
}

function largePatchCommand(policyCount: number) {
  return {
    schemaVersion: 1 as const,
    data: {
      configurationId,
      expectedRevision: 6,
      rootIntent: {
        schemaVersion: 1 as const,
        data: {
          cardDataName: '《道渊》v5.2',
          enabledComponentIds: [],
          disabledComponentIds: [],
          packages: [],
          candidateSelections: [],
          disabledPackages: [],
          entryPolicies: Array.from({ length: policyCount }, (_, index) => ({
            ownerId: `mod:pub_v1_${index.toString(16).padStart(32, '0')}.snow`,
            policy: { kind: 'reset-to-defaults' as const },
          })),
        },
      },
    },
  };
}

describe('Workshop configuration HTTP handlers', () => {
  it('fails closed before mutation guards, parameters, input, or services', async () => {
    const getRequestService = jest.fn<() => WorkshopConfigurationHttpRequestService>();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE',
        PUBLIC_SITE_ORIGIN: 'not a valid origin',
      },
      getRequestService,
    });
    const parameters = Promise.reject(new Error('must not be observed'));
    const mutation = request(
      `${configurationPath}?unexpected=1`,
      'PATCH',
      { malformed: true },
      { Origin: 'https://foreign.example' },
    );

    const response = await handlers.patch(mutation, parameters);

    expect(response.status).toBe(404);
    expect(mutation.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'NOT_FOUND', issues: [] },
    });
    await parameters.catch(() => undefined);
  });

  it('rejects cross-origin mutations before parameters, query, body, or services', async () => {
    const getRequestService = jest.fn<() => WorkshopConfigurationHttpRequestService>();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService,
    });
    const parameters = Promise.reject(new Error('must not be observed'));
    const mutation = request(
      `${configurationPath}?unexpected=1`,
      'PATCH',
      { malformed: true },
      { Origin: 'https://foreign.example' },
    );

    const response = await handlers.patch(mutation, parameters);

    expect(response.status).toBe(403);
    expect(mutation.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'FORBIDDEN', issues: [] },
    });
    await parameters.catch(() => undefined);
  });

  it('returns a private no-store list envelope', async () => {
    const list = jest.fn<WorkshopConfigurationHttpRequestService['list']>(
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

    const response = await handlers.list(request('/workshop/api/configurations', 'GET'));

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

  it('returns every structured resolver issue for a valid but unsatisfiable create', async () => {
    const create = jest.fn<WorkshopConfigurationHttpRequestService['create']>(async () => {
      throw new WorkshopConfigurationError(
        'CONFIGURATION_RESOLUTION_FAILED',
        'The configuration cannot be resolved',
        [cardNameIssue],
      );
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ create }),
    });

    const response = await handlers.create(request(
      '/workshop/api/configurations',
      'POST',
      createCommand,
    ));

    expect(response.status).toBe(422);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(create).toHaveBeenCalledWith(expect.any(Request), createCommand, environment);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_RESOLUTION_FAILED',
        message: 'The Workshop configuration has unresolved dependencies or conflicts',
        issues: [cardNameIssue],
      },
    });
  });

  it('rejects malformed list pagination before calling services', async () => {
    const list = jest.fn<WorkshopConfigurationHttpRequestService['list']>();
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
      const response = await handlers.list(request(
        `/workshop/api/configurations${query}`,
        'GET',
      ));
      expect(response.status).toBe(400);
    }
    expect(list).not.toHaveBeenCalled();
  });

  it('returns a versioned CAS deletion result and private no-store headers', async () => {
    const deleteConfiguration = jest.fn<
      WorkshopConfigurationHttpRequestService['delete']
    >(async () => ({ configurationId, deletedRevision: 6 }));
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ delete: deleteConfiguration }),
    });
    const command = {
      schemaVersion: 1 as const,
      data: { configurationId, expectedRevision: 6 },
    };

    const response = await handlers.delete(
      request(configurationPath, 'DELETE', command),
      Promise.resolve({ configurationId }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(deleteConfiguration).toHaveBeenCalledWith(
      expect.any(Request),
      command,
      environment,
    );
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: { configurationId, deletedRevision: 6 },
    });
  });

  it('rejects a deletion whose path and command identities differ', async () => {
    const deleteConfiguration = jest.fn<
      WorkshopConfigurationHttpRequestService['delete']
    >();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ delete: deleteConfiguration }),
    });

    const response = await handlers.delete(
      request(configurationPath, 'DELETE', {
        schemaVersion: 1,
        data: {
          configurationId: '01890d57-02d8-7cc1-98a1-123456789ab3',
          expectedRevision: 0,
        },
      }),
      Promise.resolve({ configurationId }),
    );

    expect(response.status).toBe(400);
    expect(deleteConfiguration).not.toHaveBeenCalled();
  });

  it('exposes the authoritative current revision without leaking internal errors', async () => {
    const patch = jest.fn<WorkshopConfigurationHttpRequestService['patch']>(async () => {
      throw new WorkshopConfigurationError(
        'CONFIGURATION_REVISION_CONFLICT',
        'database compare-and-swap failed',
        [],
        { currentRevision: 7 },
      );
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ patch }),
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        configurationId,
        expectedRevision: 6,
        rootIntent: {
          schemaVersion: 1 as const,
          data: {
            cardDataName: '《道渊》v5.2',
            enabledComponentIds: [],
            disabledComponentIds: [],
            packages: [],
            candidateSelections: [],
            disabledPackages: [],
            entryPolicies: [],
          },
        },
      },
    };

    const response = await handlers.patch(
      request(configurationPath, 'PATCH', command),
      Promise.resolve({ configurationId }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_REVISION_CONFLICT',
        message: 'The Workshop configuration revision is stale',
        issues: [],
        currentRevision: 7,
      },
    });
  });

  it('accepts a schema-valid PATCH above the shared 64 KiB command limit', async () => {
    const patch = jest.fn<WorkshopConfigurationHttpRequestService['patch']>(async () => {
      throw new WorkshopConfigurationError(
        'CONFIGURATION_NOT_FOUND',
        'The requested Workshop configuration does not exist',
      );
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ patch }),
    });
    const command = largePatchCommand(900);
    const body = JSON.stringify(command);
    const rootIntentBytes = Buffer.byteLength(JSON.stringify(command.data.rootIntent), 'utf8');
    const requestBytes = Buffer.byteLength(body, 'utf8');
    expect(rootIntentBytes).toBeLessThanOrEqual(MAX_WORKSHOP_CONFIGURATION_BYTES);
    expect(requestBytes).toBeGreaterThan(WORKSHOP_API_JSON_MAX_BYTES);
    expect(requestBytes).toBeLessThan(WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES);

    const response = await handlers.patch(new Request(
      `${publicSiteOrigin}${configurationPath}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: publicSiteOrigin,
        },
        body,
      },
    ), Promise.resolve({ configurationId }));

    expect(response.status).toBe(404);
    expect(patch).toHaveBeenCalledWith(expect.any(Request), command, environment);
  });

  it('rejects PATCH bodies above the bounded 1 MiB configuration envelope limit', async () => {
    const patch = jest.fn<WorkshopConfigurationHttpRequestService['patch']>();
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ patch }),
    });
    const body = JSON.stringify(largePatchCommand(12_000));
    expect(Buffer.byteLength(body, 'utf8'))
      .toBeGreaterThan(WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES);

    const response = await handlers.patch(new Request(
      `${publicSiteOrigin}${configurationPath}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: publicSiteOrigin,
        },
        body,
      },
    ), Promise.resolve({ configurationId }));

    expect(response.status).toBe(413);
    expect(patch).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'PAYLOAD_TOO_LARGE', issues: [] },
    });
  });

  it('maps unexpected service failures to a stable response', async () => {
    const list = jest.fn<WorkshopConfigurationHttpRequestService['list']>(async () => {
      throw new Error('connection string and stack must remain private');
    });
    const handlers = createWorkshopConfigurationHttpHandlers({
      environment,
      getRequestService: () => serviceWith({ list }),
    });

    const response = await handlers.list(request('/workshop/api/configurations', 'GET'));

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
