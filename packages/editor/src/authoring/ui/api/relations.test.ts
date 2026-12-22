import { afterEach, describe, expect, it, vi } from 'vitest';

import { searchRegistryTargets } from './relations';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public Registry target search', () => {
  it('normalizes the query and reads validated targets with anonymous HTTP caching', async () => {
    const target = {
      kind: 'core',
      targetId: 'daoyuan.core',
      availableVersions: ['5.2.0'],
      availableVersionsTruncated: false,
      knownCoreDependencyPath: [],
    };
    const fetch = vi.fn(async () => Response.json({
      schemaVersion: 2,
      data: { targets: [{ ...target, sameVersionAddition: true }], nextCursor: null },
    }));
    vi.stubGlobal('fetch', fetch);

    await expect(searchRegistryTargets('  cafe\u0301  ')).resolves.toEqual([target]);
    expect(fetch).toHaveBeenCalledWith('/workshop/api/registry/targets?query=caf%C3%A9', {
      cache: 'default',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
    });
  });

  it('rejects an incompatible target response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      schemaVersion: 1,
      data: { targets: [], nextCursor: null },
    })));

    await expect(searchRegistryTargets('core')).rejects.toMatchObject({
      reason: 'response-incompatible', status: 200,
    });
  });

  it('rejects a card component target, which the v2 search no longer offers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      schemaVersion: 2,
      data: {
        targets: [{
          kind: 'component', targetId: 'daoyuan.realm.xuantian', displayName: 'Xuantian',
          availableVersions: ['5.2.0'], availableVersionsTruncated: false, knownCoreDependencyPath: [],
        }],
        nextCursor: null,
      },
    })));

    await expect(searchRegistryTargets('xuantian')).rejects.toMatchObject({ reason: 'response-incompatible', status: 200 });
  });

  it('preserves HTTP failure and retry information', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE', message: 'Registry unavailable' },
    }, { status: 503, headers: { 'Retry-After': '4' } })));

    await expect(searchRegistryTargets('core')).rejects.toMatchObject({
      reason: 'http-status',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      retryAfterMilliseconds: 4_000,
    });
  });
});
