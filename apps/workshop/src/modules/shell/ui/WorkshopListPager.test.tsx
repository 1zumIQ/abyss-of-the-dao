/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WorkshopListPager } from './WorkshopListPager';

describe('WorkshopListPager', () => {
  it('renders nothing for a single page without a caption', () => {
    render(
      <WorkshopListPager
        nextAvailable={false}
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.queryByRole('button', { name: "Previous page" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Next page" })).not.toBeInTheDocument();
  });

  it('keeps a captioned single page visible with both directions disabled', () => {
    render(
      <WorkshopListPager
        caption="Showing up to 12 / 12"
        nextAvailable={false}
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.getByText('Showing up to 12 / 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Previous page" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Next page" })).toBeDisabled();
  });

  it('disables only the unavailable direction and fires the other one', () => {
    const onNext = vi.fn();
    const onPrevious = vi.fn();
    render(
      <WorkshopListPager
        nextAvailable
        onNext={onNext}
        onPrevious={onPrevious}
        previousAvailable={false}
      />,
    );

    expect(screen.getByRole('button', { name: "Previous page" })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: "Next page" }));
    expect(onNext).toHaveBeenCalledOnce();
    expect(onPrevious).not.toHaveBeenCalled();
  });

  it('disables both directions while a page read is pending', () => {
    render(
      <WorkshopListPager
        nextAvailable
        onNext={() => undefined}
        onPrevious={() => undefined}
        pending
        previousAvailable
      />,
    );

    expect(screen.getByRole('button', { name: "Previous page" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Next page" })).toBeDisabled();
  });

  it('uses segment wording for text fragment paging', () => {
    render(
      <WorkshopListPager
        labels="segment"
        nextAvailable
        onNext={() => undefined}
        onPrevious={() => undefined}
        previousAvailable={false}
      />,
    );

    expect(screen.getByRole('button', { name: "Previous section" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Next section" })).toBeEnabled();
  });
});
