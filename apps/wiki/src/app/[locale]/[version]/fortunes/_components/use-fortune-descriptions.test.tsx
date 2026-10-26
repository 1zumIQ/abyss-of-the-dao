import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fortuneDescriptionsPath } from '@/shared/catalog/projection-contracts';
import { useFortuneDescriptions } from "./use-fortune-descriptions";

const useWikiCatalogDataMock = vi.hoisted(() => vi.fn());

vi.mock('@/shared/catalog/http', () => ({
  isRetryableWikiCatalogDataError: (error: { kind?: string } | undefined) => (
    error?.kind === 'network' || error?.kind === 'http'
  ),
}));
vi.mock('@/shared/catalog/use-wiki-catalog-data', () => ({
  useWikiCatalogData: useWikiCatalogDataMock,
}));

const generatedAt = '2026-07-03T00:00:00.000Z';
const revision = `sha256:${'a'.repeat(64)}`;
const expectedFortuneIds = [1, 2, 3] as const;

function renderDescriptions(enabled: boolean) {
  return renderHook(() => useFortuneDescriptions({
    version: 'v52',
    revision,
    expectedFortuneIds,
    enabled,
  }));
}

describe('useFortuneDescriptions', () => {
  beforeEach(() => {
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });
  });

  it('keeps the immutable request disabled until the feature needs descriptions', () => {
    const { result } = renderDescriptions(false);

    expect(result.current.state).toEqual({ status: 'idle' });
    expect(useWikiCatalogDataMock).toHaveBeenCalledWith(
      fortuneDescriptionsPath('v52', revision),
      expect.any(Object),
      { sourceVersion: 'v52', revision },
      false,
    );
  });

  it('uses a revision-bound key and indexes a complete response by id', () => {
    useWikiCatalogDataMock.mockReturnValue({
      data: {
        sourceVersion: 'v52',
        generatedAt,
        descriptions: [
          { id: 1, description: '甲' },
          { id: 2, description: '乙' },
          { id: 3, description: '丙' },
        ],
      },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });

    const { result } = renderDescriptions(true);

    expect(useWikiCatalogDataMock.mock.calls[0]?.[0])
      .toBe(fortuneDescriptionsPath('v52', revision));
    expect(useWikiCatalogDataMock.mock.calls[0]?.[3]).toBe(true);
    expect(result.current.state.status).toBe('ready');
    if (result.current.state.status !== 'ready') throw new Error('Expected ready state');
    expect(result.current.state.byFortuneId).toEqual(new Map([
      [1, '甲'],
      [2, '乙'],
      [3, '丙'],
    ]));
  });

  it.each([
    {
      name: 'missing id',
      descriptions: [
        { id: 1, description: '甲' },
        { id: 2, description: '乙' },
      ],
    },
    {
      name: 'unexpected id',
      descriptions: [
        { id: 1, description: '甲' },
        { id: 2, description: '乙' },
        { id: 3, description: '丙' },
        { id: 4, description: '丁' },
      ],
    },
  ])('fails closed for a response with $name', ({ descriptions }) => {
    useWikiCatalogDataMock.mockReturnValue({
      data: { sourceVersion: 'v52', generatedAt, descriptions },
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
      preload: vi.fn(),
    });

    const { result } = renderDescriptions(true);

    expect(result.current.state).toEqual({
      status: 'error',
      recoverable: false,
    });
  });

  it('exposes a manual retry and reports its validating state as loading', () => {
    const mutate = vi.fn();
    const preload = vi.fn();
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: new Error('unavailable'),
      isLoading: true,
      isValidating: true,
      mutate,
      preload,
    });

    const { result } = renderDescriptions(true);

    expect(result.current.state).toEqual({ status: 'loading' });
    act(() => result.current.preload());
    expect(preload).toHaveBeenCalledTimes(1);
    act(() => result.current.retry());
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});
