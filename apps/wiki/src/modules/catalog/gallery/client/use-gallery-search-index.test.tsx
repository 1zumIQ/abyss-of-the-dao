import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gallerySearchIndexPath } from '@/modules/catalog/client-data/domain';
import { useGallerySearchIndex } from './use-gallery-search-index';

const useWikiCatalogDataMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/client-data/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/modules/catalog/client-data/client')
  >();
  return {
    ...actual,
    useWikiCatalogData: useWikiCatalogDataMock,
  };
});

const generatedAt = '2026-07-27T00:00:00.000Z';
const revision = `sha256:${'b'.repeat(64)}`;
const expectedCharacterIds = [2, 139, 251] as const;

function renderSearchIndex(
  enabled: boolean,
  ids: readonly number[] = expectedCharacterIds,
) {
  return renderHook(() => useGallerySearchIndex({
    version: 'v51',
    generatedAt,
    revision,
    expectedCharacterIds: ids,
    enabled,
  }));
}

describe('useGallerySearchIndex', () => {
  beforeEach(() => {
    useWikiCatalogDataMock.mockReset();
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });
  });

  it('keeps the immutable request disabled until a normalized query is active', () => {
    const { result } = renderSearchIndex(false);

    expect(result.current.state).toEqual({ status: 'idle' });
    expect(useWikiCatalogDataMock).toHaveBeenCalledWith(
      gallerySearchIndexPath('v51', revision),
      expect.any(Object),
      { sourceVersion: 'v51', generatedAt, revision },
      false,
    );
  });

  it('uses a revision-bound key and indexes a complete response by character id', () => {
    useWikiCatalogDataMock.mockReturnValue({
      data: {
        sourceVersion: 'v51',
        generatedAt,
        entries: [
          { id: 2, searchText: '林若悠 空明幻体' },
          { id: 139, searchText: '韩立 阵天宗' },
          { id: 251, searchText: '乔梦玉 阵天宗宗主' },
        ],
      },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });

    const { result } = renderSearchIndex(true);

    expect(useWikiCatalogDataMock.mock.calls[0]?.[0])
      .toBe(gallerySearchIndexPath('v51', revision));
    expect(useWikiCatalogDataMock.mock.calls[0]?.[3]).toBe(true);
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status !== 'ready') {
      throw new Error('Expected ready state');
    }
    expect(result.current.state.searchTextByCharacterId).toEqual(new Map([
      [2, '林若悠 空明幻体'],
      [139, '韩立 阵天宗'],
      [251, '乔梦玉 阵天宗宗主'],
    ]));
  });

  it.each([
    {
      name: 'missing id',
      entries: [
        { id: 2, searchText: '林若悠' },
        { id: 139, searchText: '韩立' },
      ],
    },
    {
      name: 'unexpected id',
      entries: [
        { id: 2, searchText: '林若悠' },
        { id: 139, searchText: '韩立' },
        { id: 251, searchText: '乔梦玉' },
        { id: 999, searchText: '未知人物' },
      ],
    },
  ])('fails closed for a response with $name', ({ entries }) => {
    useWikiCatalogDataMock.mockReturnValue({
      data: { sourceVersion: 'v51', generatedAt, entries },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });

    const { result } = renderSearchIndex(true);

    expect(result.current.state).toEqual({
      status: 'error',
      recoverable: false,
    });
  });

  it.each([
    ['network', null, true],
    ['http', 503, true],
    ['http', 404, false],
    ['identity', null, false],
    ['decode', null, false],
  ] as const)('classifies a %s error with status %s for feature-level recovery', (
    kind,
    status,
    recoverable,
  ) => {
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: { kind, status },
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });

    const { result } = renderSearchIndex(true);

    expect(result.current.state).toEqual({
      status: 'error',
      recoverable,
    });
  });

  it('exposes a manual retry and reports revalidation as loading', () => {
    const mutate = vi.fn();
    const preload = vi.fn();
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: { kind: 'network' },
      isLoading: true,
      isValidating: true,
      mutate,
      preload,
    });

    const { result } = renderSearchIndex(true);

    expect(result.current.state).toEqual({ status: 'loading' });
    act(() => result.current.preload());
    expect(preload).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});
