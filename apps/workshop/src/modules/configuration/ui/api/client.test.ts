import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  createWorkshopConfiguration,
  deleteWorkshopConfiguration,
  listWorkshopConfigurations,
  patchWorkshopConfiguration,
  searchConfigurationTargets,
  shouldRefreshAfterConfigurationMutation,
  WorkshopConfigurationApiError,
  WorkshopConfigurationRequestError,
} from './client';

const CONFIGURATION_ID = '01890d57-02d8-7cc1-98a1-123456789abc';

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Workshop configuration browser client', () => {
  it('preserves structured CAS conflicts and sends same-origin no-store mutations', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 1,
      data: {
        code: 'CONFIGURATION_REVISION_CONFLICT',
        message: 'The configuration revision changed',
        issues: [],
        currentRevision: 9,
      },
    }, { status: 409 }));

    const request = patchWorkshopConfiguration({
      configurationId: CONFIGURATION_ID,
      expectedRevision: 8,
      rootIntent: {
        cardDataName: '《道渊》 v5.2',
        enabledComponentIds: [],
        disabledComponentIds: [],
        packages: [],
        candidateSelections: [],
        disabledPackages: [],
        entryPolicies: [],
      },
    });

    await expect(request).rejects.toEqual(expect.objectContaining({
      name: 'WorkshopConfigurationApiError',
      status: 409,
      code: 'CONFIGURATION_REVISION_CONFLICT',
      currentRevision: 9,
    } satisfies Partial<WorkshopConfigurationApiError>));
    expect(fetchMock).toHaveBeenCalledWith(
      `/workshop/api/configurations/${CONFIGURATION_ID}`,
      expect.objectContaining({
        method: 'PATCH',
        credentials: 'same-origin',
        cache: 'no-store',
      }),
    );
  });

  it('marks an incompatible successful mutation response as uncertain', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 1,
      data: { unexpected: true },
    }));

    const request = createWorkshopConfiguration('《道渊》 v5.2');

    await expect(request).rejects.toEqual(expect.objectContaining({
      name: 'WorkshopConfigurationRequestError',
      uncertain: true,
    } satisfies Partial<WorkshopConfigurationRequestError>));
  });

  it('sends a same-origin no-store CAS deletion and decodes its result', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 1,
      data: { configurationId: CONFIGURATION_ID, deletedRevision: 3 },
    }));

    await expect(deleteWorkshopConfiguration({
      configurationId: CONFIGURATION_ID,
      expectedRevision: 3,
    })).resolves.toEqual({ configurationId: CONFIGURATION_ID, deletedRevision: 3 });
    expect(fetchMock).toHaveBeenCalledWith(
      `/workshop/api/configurations/${CONFIGURATION_ID}`,
      expect.objectContaining({
        method: 'DELETE',
        credentials: 'same-origin',
        cache: 'no-store',
      }),
    );
  });

  it('passes bounded pagination to the list endpoint', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 1,
      data: {
        configurations: [],
        nextCursor: null,
        quota: {
          activeConfigurationCount: 0,
          persistedEnvelopeBytes: 0,
          maxActiveConfigurations: 50,
          maxPersistedEnvelopeBytes: 16 * 1024 * 1024,
          exceeded: false,
        },
      },
    }));

    await expect(listWorkshopConfigurations({ limit: 12 })).resolves.toMatchObject({
      configurations: [],
      nextCursor: null,
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/workshop/api/configurations?limit=12',
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
  });

  it('keeps lazy Registry target search browser-safe and pagination-compatible', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 1,
      data: {
        targets: [{
          kind: 'component',
          targetId: 'daoyuan.core',
          displayName: '道渊核心',
          availableVersions: ['5.2.0'],
          availableVersionsTruncated: false,
          knownCoreDependencyPath: [],
          packageRecordId: 'private',
        }],
        nextCursor: null,
        databaseCursor: 'private',
      },
      internal: true,
    }));

    await expect(searchConfigurationTargets('  core  ')).resolves.toEqual([{
      kind: 'component',
      targetId: 'daoyuan.core',
      displayName: '道渊核心',
      availableVersions: ['5.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    }]);
    expect(fetchMock).toHaveBeenCalledWith(
      '/workshop/api/registry/targets?query=core',
      expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
    );
  });

  it('fails closed on a future Registry target response', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      schemaVersion: 2,
      data: { targets: [], nextCursor: null },
    }));

    await expect(searchConfigurationTargets('core')).rejects.toEqual(
      expect.objectContaining({
        name: 'WorkshopConfigurationRequestError',
        uncertain: false,
      } satisfies Partial<WorkshopConfigurationRequestError>),
    );
  });

  it('fails closed when a server error does not match the versioned envelope', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      error: 'legacy-response',
    }, { status: 503 }));

    const request = createWorkshopConfiguration('《道渊》 v5.2');

    await expect(request).rejects.toEqual(expect.objectContaining({
      name: 'WorkshopConfigurationRequestError',
      message: 'Workshop 配置服务暂时不可用',
      uncertain: true,
    } satisfies Partial<WorkshopConfigurationRequestError>));
  });

  it('reconciles only uncertain, stale, or server-side mutation outcomes', () => {
    expect(shouldRefreshAfterConfigurationMutation(
      new WorkshopConfigurationRequestError('offline', true),
    )).toBe(true);
    expect(shouldRefreshAfterConfigurationMutation(
      new WorkshopConfigurationApiError(409, 'CONFIGURATION_REVISION_CONFLICT', 'stale'),
    )).toBe(true);
    expect(shouldRefreshAfterConfigurationMutation(
      new WorkshopConfigurationApiError(409, 'UPGRADE_PLAN_STALE', 'stale'),
      ['UPGRADE_PLAN_STALE'],
    )).toBe(true);
    expect(shouldRefreshAfterConfigurationMutation(
      new WorkshopConfigurationApiError(422, 'UPGRADE_PLAN_EMPTY', 'empty'),
    )).toBe(false);
  });
});
