/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { messages } from './messages';
import { ReviewErrorNote, ReviewSection } from './ReviewSection';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

describe('ReviewSection', () => {
  it('is a region named by its heading that holds its actions and content', () => {
    render(
      <ReviewSection
        actions={<button type="button">Refresh</button>}
        anchorId="review-section-assets"
        title="Image asset"
      >
        <p>Gallery content</p>
      </ReviewSection>,
    );

    const section = screen.getByRole('region', { name: 'Image asset' });
    expect(within(section).getByRole('heading', { level: 2, name: 'Image asset' })).toBeVisible();
    expect(within(section).getByRole('button', { name: 'Refresh' })).toBeVisible();
    expect(within(section).getByText('Gallery content')).toBeVisible();
  });

  it.each([
    { count: 3, shown: true },
    { count: null, shown: false },
  ])('shows the item total only when a count is given ($count)', ({ count, shown }) => {
    render(
      <ReviewSection anchorId="review-section-entries" count={count} title="Entries">
        <p>Entry list</p>
      </ReviewSection>,
    );

    const section = screen.getByRole('region', { name: 'Entries' });
    const total = within(section).queryByText(new RegExp(`3 ${t('reviewdecision.items')}$`, 'u'));
    expect(total !== null).toBe(shown);
  });

  it('marks the region busy while its content reloads', () => {
    render(
      <ReviewSection anchorId="review-section-diff" busy title="Diff">
        <p>Diff rows</p>
      </ReviewSection>,
    );

    expect(screen.getByRole('region', { name: 'Diff' })).toHaveAttribute('aria-busy', 'true');
  });
});

describe('ReviewErrorNote', () => {
  it('reports the load failure and reloads on request', () => {
    const onRetry = vi.fn();
    render(<ReviewErrorNote onRetry={onRetry} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(t('reviewshowcaseerrornote.thisContentCouldNotBeLoaded'));
    fireEvent.click(within(alert).getByRole('button', { name: t('reviewshowcaseerrornote.reload') }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
