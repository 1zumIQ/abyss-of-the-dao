/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useDirectoryQueryState } from './use-directory-query-state';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NuqsTestingAdapter searchParams="">
      {children}
    </NuqsTestingAdapter>
  );
}

describe('useDirectoryQueryState', () => {
  it('defaults to the unfiltered first page when no URL state is present', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), { wrapper });

    expect(result.current.query).toEqual({
      query: null,
      type: 'all',
      tag: null,
      cursor: null,
      limit: 30,
    });
  });

  it('decodes valid URL state and normalizes the search query', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams="?query=%20%20cafe%CC%81%20%20snow%20%20&type=mod&tag=visual">
          {children}
        </NuqsTestingAdapter>
      ),
    });

    expect(result.current.query).toEqual({
      query: 'café snow',
      type: 'mod',
      tag: 'visual',
      cursor: null,
      limit: 30,
    });
  });

  it('falls back to defaults for oversized, unsupported, or malformed values', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams={`?query=${'x'.repeat(257)}&type=unsupported&tag=unknown`}>
          {children}
        </NuqsTestingAdapter>
      ),
    });

    expect(result.current.query).toEqual({
      query: null,
      type: 'all',
      tag: null,
      cursor: null,
      limit: 30,
    });
  });

  it('writes each filter to the URL without touching the others', async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter
          searchParams="?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=story"
          hasMemory
          onUrlUpdate={onUrlUpdate}
        >
          {children}
        </NuqsTestingAdapter>
      ),
    });

    await act(async () => {
      result.current.setType('dlc');
    });
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '?query=角色卡&type=dlc&tag=story',
      });
    });

    await act(async () => {
      result.current.setQuery('新查询');
    });
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '?query=新查询&type=dlc&tag=story',
      });
    });

    await act(async () => {
      result.current.setTag('visual');
    });
    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '?query=新查询&type=dlc&tag=visual',
      });
    });
  });

  it('removes keys from the URL when setting default values', async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter
          searchParams="?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=character"
          onUrlUpdate={onUrlUpdate}
        >
          {children}
        </NuqsTestingAdapter>
      ),
    });

    await act(async () => {
      result.current.setQuery(null);
      result.current.setType('all');
      result.current.setTag(null);
    });

    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '',
      });
    });
  });
});
