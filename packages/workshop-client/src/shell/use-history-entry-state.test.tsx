/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { useHistoryEntryState } from './use-history-entry-state';

const tabs = ['entries', 'assets', 'styles'] as const;
type Tab = (typeof tabs)[number];
const decodeTab = (value: unknown): Tab | null => (
  tabs.find((tab) => tab === value) ?? null
);

function useTab() {
  return useHistoryEntryState<Tab>('review-tab', 'entries', decodeTab);
}

describe('useHistoryEntryState', () => {
  beforeEach(() => {
    window.history.replaceState({ router: 'kept' }, '', '/page');
  });

  it('records the value on the current entry beside the router state, leaving the address alone', () => {
    const { result } = renderHook(useTab);

    act(() => result.current[1]('styles'));

    expect(result.current[0]).toBe('styles');
    expect(window.history.state).toMatchObject({ router: 'kept' });
    expect(window.location.pathname).toBe('/page');
  });

  it('resumes the recorded value when the page remounts on the same entry', () => {
    const first = renderHook(useTab);
    act(() => first.result.current[1]('assets'));
    first.unmount();

    expect(renderHook(useTab).result.current[0]).toBe('assets');
  });

  it('starts from the initial value on a new entry and rejects malformed records', () => {
    const first = renderHook(useTab);
    act(() => first.result.current[1]('assets'));
    first.unmount();
    window.history.pushState({}, '', '/page');
    expect(renderHook(useTab).result.current[0]).toBe('entries');

    window.history.replaceState({ __daoyuanWorkshopEntryStateV1: { 'review-tab': 'unknown' } }, '', '/page');
    expect(renderHook(useTab).result.current[0]).toBe('entries');
  });

  it('rewrites the address with the value when asked, and reset does not record', () => {
    const { result } = renderHook(useTab);

    act(() => result.current[1]('styles', { url: '/page?tab=styles' }));
    expect(window.location.search).toBe('?tab=styles');

    act(() => result.current[2]('entries'));
    expect(result.current[0]).toBe('entries');
    expect(window.history.state.__daoyuanWorkshopEntryStateV1['review-tab']).toBe('styles');
  });
});
