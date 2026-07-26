import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fortuneDescriptionsPath } from '@/modules/catalog/client-data/domain';
import { useFortuneDescriptions } from './use-fortune-descriptions';

const useWikiCatalogDataMock = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/client-data/client', () => ({
  isRetryableWikiCatalogDataError: (error: { kind?: string } | undefined) => (
    error?.kind === 'network' || error?.kind === 'http'
  ),
  useWikiCatalogData: useWikiCatalogDataMock,
}));

const generatedAt = '2026-07-03T00:00:00.000Z';
const revision = `sha256:${'a'.repeat(64)}`;
const expectedFortuneIds = [1, 2, 3] as const;

function renderDescriptions(enabled: boolean) {
  return renderHook(() => useFortuneDescriptions({
    version: 'v52',
    generatedAt,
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
      isValidating: false,
      mutate: vi.fn(),
    });
  });

  it('keeps the immutable request disabled until the feature needs descriptions', () => {
    const { result } = renderDescriptions(false);

    expect(result.current.state).toEqual({ status: 'idle' });
    expect(useWikiCatalogDataMock).toHaveBeenCalledWith(
      null,
      fortuneDescriptionsPath('v52', revision),
      expect.any(Object),
      { sourceVersion: 'v52', generatedAt, revision },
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
      isValidating: false,
      mutate: vi.fn(),
    });

    const { result } = renderDescriptions(true);

    expect(useWikiCatalogDataMock.mock.calls[0]?.[0]).toEqual([
      'wiki-catalog-data',
      'fortunes',
      'descriptions',
      'v52',
      revision,
    ]);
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
      isValidating: false,
      mutate: vi.fn(),
    });

    const { result } = renderDescriptions(true);

    expect(result.current.state).toEqual({
      status: 'error',
      recoverable: false,
    });
  });

  it('exposes a manual retry and reports its validating state as loading', () => {
    const mutate = vi.fn();
    useWikiCatalogDataMock.mockReturnValue({
      data: undefined,
      error: new Error('unavailable'),
      isValidating: true,
      mutate,
    });

    const { result } = renderDescriptions(true);

    expect(result.current.state).toEqual({ status: 'loading' });
    act(() => result.current.retry());
    expect(mutate).toHaveBeenCalledTimes(1);
  });
});
