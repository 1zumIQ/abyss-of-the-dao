/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  useDirectoryQueryState,
  useRegistryCursorState,
} from './use-directory-query-state';

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NuqsTestingAdapter searchParams="">
      {children}
    </NuqsTestingAdapter>
  );
}

describe('useDirectoryQueryState', () => {
  it('defaults to the first page when no URL state is present', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), { wrapper });

    expect(result.current.query).toEqual({
      query: null,
      type: 'all',
      tag: null,
      cursor: null,
      limit: 30,
    });
    expect(result.current.isDefault).toBe(true);
  });

  it('decodes valid URL state and normalizes the search query', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams="?query=%20%20cafe%CC%81%20%20snow%20%20&type=mod&tag=visual&cursor=cursor_value">
          {children}
        </NuqsTestingAdapter>
      ),
    });

    expect(result.current.query).toEqual({
      query: 'café snow',
      type: 'mod',
      tag: 'visual',
      cursor: 'cursor_value',
      limit: 30,
    });
    expect(result.current.isDefault).toBe(false);
  });

  it('falls back to defaults for oversized, unsupported, or malformed values', () => {
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams={`?query=${'x'.repeat(257)}&type=unsupported&tag=unknown&cursor=%21%21%21`}>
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
    expect(result.current.isDefault).toBe(true);
  });

  it('clears the keyset cursor when the filter scope changes', async () => {
    const onUrlUpdate = vi.fn();
    const { result } = renderHook(() => useDirectoryQueryState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter
          searchParams="?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=story&cursor=cursor_value"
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
          searchParams="?query=%E8%A7%92%E8%89%B2%E5%8D%A1&type=mod&tag=character&cursor=cursor_value"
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
      result.current.setCursor(null);
    });

    await waitFor(() => {
      expect(onUrlUpdate.mock.calls.at(-1)?.[0]).toMatchObject({
        queryString: '',
      });
    });
  });
});

describe('useRegistryCursorState', () => {
  it('reads the cursor key and falls back to null for malformed values', () => {
    const valid = renderHook(() => useRegistryCursorState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams="?cursor=cursor_value">
          {children}
        </NuqsTestingAdapter>
      ),
    });
    expect(valid.result.current.cursor).toBe('cursor_value');

    const invalid = renderHook(() => useRegistryCursorState(), {
      wrapper: ({ children }) => (
        <NuqsTestingAdapter searchParams="?cursor=%21%21%21">
          {children}
        </NuqsTestingAdapter>
      ),
    });
    expect(invalid.result.current.cursor).toBe(null);
  });
});
