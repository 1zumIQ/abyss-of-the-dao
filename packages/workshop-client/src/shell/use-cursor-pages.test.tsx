/** @vitest-environment jsdom */

import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, renderHook } from '@testing-library/react';
import type { Route } from 'next';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useCursorPages } from './use-cursor-pages';

type TestLanes = Readonly<{
  list: Readonly<{ at: string }> | null;
}>;

const firstCursor = { at: '2026-07-19T00:00:00.000Z' };
const secondCursor = { at: '2026-07-20T00:00:00.000Z' };

function hrefFor(cursors: TestLanes): Route {
  return cursors.list ? `/test?cursor=${cursors.list.at}` : '/test';
}

describe('useCursorPages', () => {
  let replaceState: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    replaceState = vi.spyOn(window.history, 'replaceState');
  });

  it('starts on the server-parsed cursor without touching the address bar', () => {
    const hook = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: firstCursor },
      hrefFor,
    }));

    expect(hook.result.current.cursors.list).toEqual(firstCursor);
    expect(hook.result.current.canPrevious('list')).toBe(false);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('counts pages from the first page, and not from a later page a link opened on', () => {
    const fromStart = renderHook(() => useCursorPages<TestLanes>({ initial: { list: null }, hrefFor }));
    expect(fromStart.result.current.pageIndex('list')).toBe(0);
    act(() => fromStart.result.current.advance('list', firstCursor));
    act(() => fromStart.result.current.advance('list', secondCursor));
    expect(fromStart.result.current.pageIndex('list')).toBe(2);
    act(() => fromStart.result.current.previous('list'));
    expect(fromStart.result.current.pageIndex('list')).toBe(1);
    fromStart.unmount();
    window.history.replaceState(null, '', '/');

    const fromLink = renderHook(() => useCursorPages<TestLanes>({ initial: { list: firstCursor }, hrefFor }));
    expect(fromLink.result.current.pageIndex('list')).toBeNull();
  });

  it('advances by pushing the next cursor and syncs the route', () => {
    const hook = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: firstCursor },
      hrefFor,
    }));

    act(() => hook.result.current.advance('list', secondCursor));

    expect(hook.result.current.cursors.list).toEqual(secondCursor);
    expect(hook.result.current.canPrevious('list')).toBe(true);
    expect(replaceState).toHaveBeenCalledWith(
      expect.anything(),
      '',
      '/test?cursor=2026-07-20T00:00:00.000Z',
    );
  });

  it('pops back to the previous cursor and re-syncs the route', () => {
    const hook = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: firstCursor },
      hrefFor,
    }));

    act(() => hook.result.current.advance('list', secondCursor));
    act(() => hook.result.current.previous('list'));

    expect(hook.result.current.cursors.list).toEqual(firstCursor);
    expect(hook.result.current.canPrevious('list')).toBe(false);
    expect(replaceState).toHaveBeenLastCalledWith(
      expect.anything(),
      '',
      '/test?cursor=2026-07-19T00:00:00.000Z',
    );
  });

  it('treats going back on the first page as a no-op', () => {
    const hook = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: firstCursor },
      hrefFor,
    }));

    act(() => hook.result.current.previous('list'));

    expect(hook.result.current.cursors.list).toEqual(firstCursor);
    expect(replaceState).not.toHaveBeenCalled();
  });

  it('resets every lane when the server-parsed query changes', () => {
    type TwoLanes = Readonly<{ alpha: string | null; beta: string | null }>;
    const hook = renderHook(
      ({ initial }: { initial: TwoLanes }) => useCursorPages<TwoLanes>({
        initial,
        hrefFor: (cursors) => `/test?alpha=${cursors.alpha}&beta=${cursors.beta}` as Route,
      }),
      { initialProps: { initial: { alpha: 'a1', beta: 'b1' } } },
    );

    act(() => hook.result.current.advance('alpha', 'a2'));
    expect(hook.result.current.cursors).toEqual({ alpha: 'a2', beta: 'b1' });

    act(() => {
      hook.rerender({ initial: { alpha: 'a1', beta: 'b2' } });
    });

    expect(hook.result.current.cursors).toEqual({ alpha: 'a1', beta: 'b2' });
    expect(hook.result.current.canPrevious('alpha')).toBe(false);
  });

  it('keeps the address unchanged when no route builder is provided', () => {
    window.history.replaceState(null, '', '/in-memory');
    replaceState.mockClear();
    const hook = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: firstCursor },
    }));

    act(() => hook.result.current.advance('list', secondCursor));

    expect(hook.result.current.cursors.list).toEqual(secondCursor);
    expect(window.location.pathname).toBe('/in-memory');
    expect(window.location.search).toBe('');
  });

  it('restores the page and Previous when the list remounts on its history entry', () => {
    window.history.replaceState(null, '', '/test');
    const first = renderHook(() => useCursorPages<TestLanes>({ initial: { list: null }, hrefFor }));
    act(() => first.result.current.advance('list', secondCursor));
    first.unmount();

    // Returning renders the server-parsed cursor from the URL the list left behind.
    const returned = renderHook(() => useCursorPages<TestLanes>({ initial: { list: secondCursor }, hrefFor }));

    expect(returned.result.current.cursors.list).toEqual(secondCursor);
    expect(returned.result.current.canPrevious('list')).toBe(true);
    act(() => returned.result.current.previous('list'));
    expect(window.location.search).toBe('');
  });

  it('keeps the localized list address through both paging directions', () => {
    window.history.replaceState(null, '', '/workshop/zh/review');
    const { result } = renderHook(() => useCursorPages<TestLanes>({
      initial: { list: null },
      hrefFor: ({ list }) => list ? `/workshop/review?cursor=${list.at}` : '/workshop/review',
    }), {
      wrapper: ({ children }) => <LocaleProvider initialLocale="zh" localeAddress="/workshop">{children}</LocaleProvider>,
    });

    act(() => result.current.advance('list', firstCursor));
    expect(window.location.pathname).toBe('/workshop/zh/review');
    expect(window.location.search).toBe(`?cursor=${firstCursor.at}`);
    act(() => result.current.previous('list'));
    expect(window.location.pathname).toBe('/workshop/zh/review');
    expect(window.location.search).toBe('');
  });

  it('restores in-memory pages when the list remounts on its history entry', () => {
    window.history.replaceState(null, '', '/in-memory');
    const first = renderHook(() => useCursorPages<TestLanes>({ initial: { list: firstCursor } }));
    act(() => first.result.current.advance('list', secondCursor));
    first.unmount();

    const returned = renderHook(() => useCursorPages<TestLanes>({ initial: { list: firstCursor } }));

    expect(returned.result.current.cursors.list).toEqual(secondCursor);
    expect(returned.result.current.canPrevious('list')).toBe(true);
  });

  it('starts fresh on a new history entry', () => {
    window.history.replaceState(null, '', '/in-memory');
    const first = renderHook(() => useCursorPages<TestLanes>({ initial: { list: firstCursor } }));
    act(() => first.result.current.advance('list', secondCursor));
    first.unmount();
    window.history.pushState(null, '', '/in-memory');

    const fresh = renderHook(() => useCursorPages<TestLanes>({ initial: { list: firstCursor } }));

    expect(fresh.result.current.cursors.list).toEqual(firstCursor);
    expect(fresh.result.current.canPrevious('list')).toBe(false);
  });
});
