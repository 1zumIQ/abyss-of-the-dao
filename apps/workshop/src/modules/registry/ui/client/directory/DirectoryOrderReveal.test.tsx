/** @vitest-environment jsdom */

import { act, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REVEAL_WINDOW_MS } from '@daoyuan/ui/reveal';

import { DirectoryOrderReveal } from './DirectoryOrderReveal';

const ITEM_COUNT = 120;

function reveal(orderPending: boolean, label?: string, itemCount = ITEM_COUNT) {
  return (
    <DirectoryOrderReveal orderPending={orderPending} itemCount={itemCount} label={label}>
      <div>grid content</div>
    </DirectoryOrderReveal>
  );
}

function renderReveal(orderPending: boolean) {
  return render(reveal(orderPending));
}

describe('directory order reveal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides the grid behind the skeleton while the order is pending', () => {
    renderReveal(true);

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });

  it('reveals the grid when the order resolves and drops the skeleton after the window', () => {
    const view = renderReveal(true);

    view.rerender(reveal(false));

    expect(screen.getByText('grid content')).toBeVisible();
    // Locate the exiting aria-hidden reveal skeleton by its screen-reader text.
    expect(screen.getByText("Arranging directory content")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(REVEAL_WINDOW_MS);
    });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();

    // Rerendering after settlement does not replay the skeleton.
    view.rerender(reveal(false));
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
  });

  it('skips the skeleton entirely on pure client mounts with the seed already present', () => {
    renderReveal(false);

    expect(screen.getByText('grid content')).toBeVisible();
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
  });

  it('re-enters the skeleton when the wait returns and reveals again when it clears', () => {
    const view = renderReveal(false);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Waiting again for counts or collection continuation restores the skeleton and hides the grid.
    view.rerender(reveal(true, "Loading download counts…"));
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText("Loading download counts…")).toBeInTheDocument();
    expect(screen.getByText('grid content')).not.toBeVisible();

    // Unblocking reveals the grid and exits the skeleton, removing it when the window ends.
    view.rerender(reveal(false, "Loading download counts…"));
    expect(screen.getByText('grid content')).toBeVisible();
    expect(screen.getByText("Loading download counts…")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(REVEAL_WINDOW_MS);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();
  });

  it('restarts the reveal cleanly when the wait returns mid-window', () => {
    const view = renderReveal(true);
    view.rerender(reveal(false));
    expect(screen.getByText('grid content')).toBeVisible();

    // Waiting within the window hides the grid and returns the skeleton to pending state.
    view.rerender(reveal(true, "Loading download counts…"));
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();

    // Unblocking restarts the timer; the skeleton unmounts only after the window ends.
    view.rerender(reveal(false));
    expect(screen.getByText('grid content')).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(REVEAL_WINDOW_MS - 1);
    });
    // Locate the exiting aria-hidden skeleton within the window by its screen-reader text.
    expect(screen.getByText("Arranging directory content")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText("Arranging directory content")).not.toBeInTheDocument();
  });

  it('ships the skeleton and a hidden grid in the SSR markup', () => {
    const markup = renderToStaticMarkup(reveal(true));

    render(<div dangerouslySetInnerHTML={{ __html: markup }} />);
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });
});
