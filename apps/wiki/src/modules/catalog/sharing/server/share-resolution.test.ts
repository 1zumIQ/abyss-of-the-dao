import { resolveShareLandingFromSearchParams } from './share-resolution';
import { LEGACY_SHARE_VERSION_KEY } from '@/modules/catalog/sharing/domain';
import type { ShareStore } from './share-repository';

function fakeStore(payload: Awaited<ReturnType<ShareStore['get']>>): ShareStore {
  return {
    create: jest.fn(),
    get: jest.fn(async () => payload),
  };
}

describe('share route resolution', () => {
  it('builds direct share landing payloads from detail route query params', async () => {
    await expect(resolveShareLandingFromSearchParams({
      routeName: '林若悠',
      routeVersion: 'v51',
      searchParams: {
        rev: '1',
        message: '  这段很关键  ',
        fragment: '  身份：玉灵宫圣女  ',
      },
      store: fakeStore(null),
    })).resolves.toEqual({
      name: '林若悠',
      version: 'v51',
      rev: 2,
      message: '这段很关键',
      fragment: '身份：玉灵宫圣女',
    });
  });

  it('builds direct share landing payloads from portrait-only query params', async () => {
    await expect(resolveShareLandingFromSearchParams({
      routeName: '韩立',
      routeVersion: 'v52',
      searchParams: {
        portrait: 'female',
      },
      store: fakeStore(null),
    })).resolves.toEqual({
      name: '韩立',
      version: 'v52',
      rev: 1,
      portrait: 'female',
    });
  });

  it('preserves literal plus signs in direct share landing payloads', async () => {
    await expect(resolveShareLandingFromSearchParams({
      routeName: '林若悠',
      routeVersion: 'v49',
      searchParams: {
        rev: '2',
        message: 'C++ A+B',
        fragment: '功法/能力：C++ A+B',
      },
      store: fakeStore(null),
    })).resolves.toEqual({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: 'C++ A+B',
      fragment: '功法/能力：C++ A+B',
    });
  });

  it('builds short share landing payloads from stored payloads matching the detail route', async () => {
    const store = fakeStore({
      schemaVersion: 1,
      name: '林若悠',
      version: 'v49',
      rev: 2,
      portrait: 'female',
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
      createdAt: '2026-06-13T00:00:00.000Z',
    });

    await expect(resolveShareLandingFromSearchParams({
      routeName: '林若悠',
      routeVersion: 'v49',
      searchParams: { share: 'frag123xyz' },
      store,
    })).resolves.toEqual({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      portrait: 'female',
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });
    expect(store.get).toHaveBeenCalledWith('frag123xyz');
  });

  it('uses the legacy concrete version for stored short share payloads without a version', async () => {
    const store = fakeStore({
      schemaVersion: 1,
      name: '林若悠',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
      createdAt: '2026-06-13T00:00:00.000Z',
    });

    await expect(resolveShareLandingFromSearchParams({
      routeName: '林若悠',
      routeVersion: LEGACY_SHARE_VERSION_KEY,
      searchParams: { share: 'legacy123' },
      store,
    })).resolves.toEqual({
      name: '林若悠',
      version: LEGACY_SHARE_VERSION_KEY,
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });
  });

  it('ignores short share payloads for a different route target', async () => {
    await expect(resolveShareLandingFromSearchParams({
      routeName: '乔梦玉',
      routeVersion: 'v49',
      searchParams: { share: 'frag123xyz' },
      store: fakeStore({
        schemaVersion: 1,
        name: '林若悠',
        version: 'v49',
        rev: 2,
        fragment: '功法/能力：空明幻体',
        createdAt: '2026-06-13T00:00:00.000Z',
      }),
    })).resolves.toBeUndefined();
  });

  it('ignores short share payloads for the same character on a different route version', async () => {
    await expect(resolveShareLandingFromSearchParams({
      routeName: '林若悠',
      routeVersion: 'v51',
      searchParams: { share: 'frag123xyz' },
      store: fakeStore({
        schemaVersion: 1,
        name: '林若悠',
        version: 'v49',
        rev: 2,
        fragment: '功法/能力：空明幻体',
        createdAt: '2026-06-13T00:00:00.000Z',
      }),
    })).resolves.toBeUndefined();
  });
});
