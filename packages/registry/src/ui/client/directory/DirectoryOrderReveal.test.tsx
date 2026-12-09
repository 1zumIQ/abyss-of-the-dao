/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registryMessages } from '@daoyuan/registry/messages';
import { REVEAL_WINDOW_MS } from '@daoyuan/ui/reveal';

import { DirectoryOrderReveal } from './DirectoryOrderReveal';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);
const ITEM_COUNT = 120;
const countsLabel = t('loading_download_counts');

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

function endRevealWindow(ms = REVEAL_WINDOW_MS) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

// The exiting skeleton is aria-hidden, so it has no role to query; its screen-reader text is the only handle.
const exitingSkeleton = (label = t('arranging_directory_content')) => screen.queryByText(label);

describe('directory order reveal', () => {
  // The reveal window is `useRevealPhase` from @daoyuan/ui/reveal, which
  // still waits on `window.setTimeout` (another workstream's package), so the
  // window is ended on Vitest's fake timers until that hook takes a runner.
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

  it('reveals the grid while the skeleton exits when the order resolves', () => {
    const view = renderReveal(true);

    view.rerender(reveal(false));

    expect(screen.getByText('grid content')).toBeVisible();
    expect(exitingSkeleton()).toBeInTheDocument();
  });

  it('drops the skeleton once the reveal window ends', () => {
    const view = renderReveal(true);
    view.rerender(reveal(false));

    endRevealWindow();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(exitingSkeleton()).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();
  });

  it('does not replay the skeleton when rerendered after the reveal settles', () => {
    const view = renderReveal(true);
    view.rerender(reveal(false));
    endRevealWindow();

    view.rerender(reveal(false));

    expect(exitingSkeleton()).not.toBeInTheDocument();
  });

  it('skips the skeleton entirely on pure client mounts with the seed already present', () => {
    renderReveal(false);

    expect(screen.getByText('grid content')).toBeVisible();
    expect(exitingSkeleton()).not.toBeInTheDocument();
  });

  it('re-enters the skeleton with its reason when the wait returns', () => {
    const view = renderReveal(false);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Waiting again for counts or collection continuation restores the skeleton and hides the grid.
    view.rerender(reveal(true, countsLabel));

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText(countsLabel)).toBeInTheDocument();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });

  it('reveals again and removes the re-entered skeleton when the wait clears', () => {
    const view = renderReveal(false);
    view.rerender(reveal(true, countsLabel));

    view.rerender(reveal(false, countsLabel));
    expect(screen.getByText('grid content')).toBeVisible();
    expect(exitingSkeleton(countsLabel)).toBeInTheDocument();
    endRevealWindow();

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByText('grid content')).toBeVisible();
  });

  it('hides the grid again when the wait returns mid-window', () => {
    const view = renderReveal(true);
    view.rerender(reveal(false));

    view.rerender(reveal(true, countsLabel));

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });

  it('restarts the reveal window when a mid-window wait clears', () => {
    const view = renderReveal(true);
    view.rerender(reveal(false));
    view.rerender(reveal(true, countsLabel));

    view.rerender(reveal(false));
    expect(screen.getByText('grid content')).toBeVisible();
    endRevealWindow(REVEAL_WINDOW_MS - 1);
    expect(exitingSkeleton()).toBeInTheDocument();
    endRevealWindow(1);

    expect(exitingSkeleton()).not.toBeInTheDocument();
  });

  it('ships the skeleton and a hidden grid in the SSR markup', () => {
    const markup = renderToStaticMarkup(reveal(true));

    render(<div dangerouslySetInnerHTML={{ __html: markup }} />);

    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.getByText('grid content')).not.toBeVisible();
  });
});
