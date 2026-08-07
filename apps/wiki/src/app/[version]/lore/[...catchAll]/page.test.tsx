import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notFound, redirect } from 'next/navigation';

type VersionLoreCatchAllPageModule = {
  default: (props: {
    params: Promise<{
      version: string;
      catchAll: string[];
    }>;
  }) => Promise<unknown>;
};

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}); });

describe('version lore catch-all route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('redirects legacy split lore entry paths to the canonical stable lore URL', async () => {
    const routeModule = await import('./page') as VersionLoreCatchAllPageModule;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['其它底层机制', '1-秘境', '遗迹生成'],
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
    const routeModule = await import('./page') as VersionLoreCatchAllPageModule;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['其它底层机制', '1-秘境%2F遗迹生成'],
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
    const routeModule = await import('./page') as VersionLoreCatchAllPageModule;

    await expect(routeModule.default({
      params: Promise.resolve({
        version: 'v52',
        catchAll: ['unknown'],
      }),
    })).rejects.toThrow('NEXT_NOT_FOUND');

    expect(notFound).toBeDefined();
    expect(notFoundMock).toHaveBeenCalled();
  });
});
