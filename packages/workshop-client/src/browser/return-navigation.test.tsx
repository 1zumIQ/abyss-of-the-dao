/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { returnToEarlierEntry, returnTraversalDelta } from './return-navigation';

function listSessionEntries(paths: readonly string[], currentIndex: number) {
  const entries = paths.map((path, index) => ({ index, url: new URL(path, window.location.origin).href }));
  Object.defineProperty(window, 'navigation', {
    configurable: true,
    value: { currentEntry: entries[currentIndex], entries: () => entries },
  });
}

function renderReturnLink(destination: string) {
  render(<a href={destination} onClick={(event) => { returnToEarlierEntry(event, destination); }}>Return</a>);
  return screen.getByRole('link', { name: 'Return' });
}

describe('return navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'navigation');
  });

  it('finds the nearest earlier entry of the destination, ignoring its query and later entries', () => {
    listSessionEntries([
      '/workshop/dashboard?stat=drafts',
      '/workshop/dashboard?stat=review&offset=40',
      '/workshop/drafts/draft-1/basic',
      '/workshop/drafts/draft-1/entries',
      '/workshop/dashboard',
    ], 3);

    expect(returnTraversalDelta('/workshop/dashboard')).toBe(-2);
    expect(returnTraversalDelta('/workshop/admin/packages')).toBeNull();
  });

  it('traverses to the earlier entry on a plain click', () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    listSessionEntries(['/workshop/admin/packages?packageType=mod', '/workshop/admin/packages/p', '/workshop/admin/packages/p?cursorPublishedAt=x'], 2);
    const link = renderReturnLink('/workshop/admin/packages');

    expect(fireEvent.click(link)).toBe(false);
    expect(go).toHaveBeenCalledWith(-2);
  });

  it.each([
    ['a modified click', () => {
      listSessionEntries(['/workshop/admin/packages', '/workshop/admin/packages/p'], 1);
      return { ctrlKey: true };
    }],
    ['a session without a navigation history', () => ({})],
  ])('leaves %s to normal navigation', (_case, arrange) => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const click = arrange();
    const link = renderReturnLink('/workshop/admin/packages');

    expect(fireEvent.click(link, click)).toBe(true);
    expect(go).not.toHaveBeenCalled();
  });
});
