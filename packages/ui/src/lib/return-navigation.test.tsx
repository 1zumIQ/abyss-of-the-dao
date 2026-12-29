/** @vitest-environment jsdom */

import { stubNavigationHistory } from '@daoyuan/config/testing/next-navigation';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { returnToEarlierEntry, traverseToEarlierEntry } from './return-navigation';

function renderReturnLink(destination: string) {
  render(<a href={destination} onClick={returnToEarlierEntry}>Return</a>);
  return screen.getByRole('link', { name: 'Return' });
}

describe('return navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('finds the nearest earlier entry of the destination, ignoring its query and later entries', () => {
    const go = stubNavigationHistory([
      '/workshop/dashboard?stat=drafts',
      '/workshop/dashboard?stat=review&offset=40',
      '/workshop/drafts/draft-1/basic',
      '/workshop/drafts/draft-1/entries',
      '/workshop/dashboard',
    ], 3);

    expect(traverseToEarlierEntry('/workshop/dashboard')).toBe(true);
    expect(go).toHaveBeenCalledWith(-2);
    expect(traverseToEarlierEntry('/workshop/admin/packages')).toBe(false);
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('traverses to the earlier entry on a plain click', () => {
    const go = stubNavigationHistory(['/workshop/admin/packages?packageType=mod', '/workshop/admin/packages/p', '/workshop/admin/packages/p?cursorPublishedAt=x']);
    const link = renderReturnLink('/workshop/admin/packages');

    expect(fireEvent.click(link)).toBe(false);
    expect(go).toHaveBeenCalledWith(-2);
  });

  it('leaves modified clicks to the browser', () => {
    const go = stubNavigationHistory(['/workshop/admin/packages', '/workshop/admin/packages/p']);

    expect(fireEvent.click(renderReturnLink('/workshop/admin/packages'), { ctrlKey: true })).toBe(true);
    expect(go).not.toHaveBeenCalled();
  });

  it('follows the link when the browser does not expose session entries', () => {
    expect(fireEvent.click(renderReturnLink('/workshop/admin/packages'))).toBe(true);
  });
});
