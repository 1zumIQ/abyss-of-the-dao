import { notFound, redirect } from 'next/navigation';

type VersionCatchAllPageModule = {
  default: (props: {
    params: Promise<{
      version: string;
      catchAll: string[];
    }>;
  }) => Promise<unknown>;
};

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}));

describe('version catch-all route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('redirects legacy split lore entry paths to the canonical stable lore URL', async () => {
    let routeModule: VersionCatchAllPageModule | null = null;

    try {
      routeModule = await import('./page');
    } catch {
      routeModule = null;
    }

    expect(routeModule).not.toBeNull();
    if (!routeModule) return;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['lore', '其它底层机制', '1-秘境', '遗迹生成'],
      }),
    })).rejects.toThrow(
      'NEXT_REDIRECT:/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90',
    );

    expect(redirect).toBeDefined();
    expect(redirectMock).toHaveBeenCalledWith(
      '/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90',
    );
  });

  it('redirects legacy percent-encoded slash lore entry paths to the canonical stable lore URL', async () => {
    let routeModule: VersionCatchAllPageModule | null = null;

    try {
      routeModule = await import('./page');
    } catch {
      routeModule = null;
    }

    expect(routeModule).not.toBeNull();
    if (!routeModule) return;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['lore', '其它底层机制', '1-秘境%2F遗迹生成'],
      }),
    })).rejects.toThrow(
      'NEXT_REDIRECT:/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90',
    );

    expect(redirect).toBeDefined();
    expect(redirectMock).toHaveBeenCalledWith(
      '/v52/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90',
    );
  });

  it('falls through to not found for unrelated catch-all paths', async () => {
    let routeModule: VersionCatchAllPageModule | null = null;

    try {
      routeModule = await import('./page');
    } catch {
      routeModule = null;
    }

    expect(routeModule).not.toBeNull();
    if (!routeModule) return;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['unknown', 'path'],
      }),
    })).rejects.toThrow('NEXT_NOT_FOUND');

    expect(notFound).toBeDefined();
    expect(notFoundMock).toHaveBeenCalled();
  });
});
