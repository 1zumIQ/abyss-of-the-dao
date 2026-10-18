import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fortuneDescriptionsCodec,
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
} from '@/modules/catalog/client-data/domain';
import { WikiCatalogDataProvider } from './provider';
import { useWikiCatalogData } from './use-wiki-catalog-data';

const GENERATED_AT = '2026-07-27T00:00:00.000Z';
const REVISION = `sha256:${'d'.repeat(64)}`;
const PATHNAME = `/api/v1/catalog/v52/fortunes/descriptions?revision=${REVISION}`;

function wrapper({ children }: { children: ReactNode }) {
  return <WikiCatalogDataProvider>{children}</WikiCatalogDataProvider>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useWikiCatalogData', () => {
  it('preloads an immutable URL once and lets the enabled hook consume it', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      }),
    ), {
      headers: {
        [WIKI_CATALOG_PROJECTION_REVISION_HEADER]: REVISION,
        'Content-Type': 'application/json',
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { result, rerender } = renderHook(
      ({ enabled }) => useWikiCatalogData(
        PATHNAME,
        fortuneDescriptionsCodec,
        {
          sourceVersion: 'v52',
          generatedAt: GENERATED_AT,
          revision: REVISION,
        },
        enabled,
      ),
      {
        initialProps: { enabled: false },
        wrapper,
      },
    );

    expect(result.current.data).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    act(() => result.current.preload());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.data?.descriptions).toEqual([
      { id: 1, description: '大吉' },
    ]));

    act(() => result.current.preload());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not preload a resource that SWR already loaded', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      }),
    ), {
      headers: {
        [WIKI_CATALOG_PROJECTION_REVISION_HEADER]: REVISION,
        'Content-Type': 'application/json',
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(
      () => useWikiCatalogData(
        PATHNAME,
        fortuneDescriptionsCodec,
        {
          sourceVersion: 'v52',
          generatedAt: GENERATED_AT,
          revision: REVISION,
        },
        true,
      ),
      { wrapper },
    );

    await waitFor(() => expect(result.current.data).toBeDefined());
    act(() => result.current.preload());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
