/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { VirtualizedPackageMasonry } from './VirtualizedPackageMasonry';

const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');

const items: PublicPackageListItemV1[] = Array.from({ length: 200 }, (_, index) => ({
  packageId: `dlc:daoyuan.masonry_${index}`,
  type: 'dlc',
  publisher: null,
  thumbnail: null,
  latestRelease: {
    version: '1.0.0', displayName: `Masonry ${index}`, summary: 'A package',
    tags: [], publishedAt: '2026-09-12T00:00:00.000Z',
  },
}));
const mountedCards = () => screen.getAllByRole('heading', { name: /^Masonry / });

async function scrollTo(y: number) {
  await act(async () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
    fireEvent.scroll(window);
  });
}

async function renderMasonry() {
  const view = render(<VirtualizedPackageMasonry items={items} downloadCounts={new Map()} />);
  // The virtualizer enables itself after mount and then measures; the first card shows once it has.
  await screen.findByRole('heading', { name: 'Masonry 0' });
  return view;
}

beforeEach(() => {
  // jsdom has no layout: give every element a 900x400 box so the window virtualizer can measure.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 400));
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400);
});

afterEach(() => {
  // Unmounting stops the virtualizer, which cancels TanStack's scroll debounce timer.
  cleanup();
  vi.restoreAllMocks();
  if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
});

describe('VirtualizedPackageMasonry', () => {
  it('mounts only a bounded window of cards from the top', async () => {
    await renderMasonry();

    expect(screen.getByRole('heading', { name: 'Masonry 0' })).toBeInTheDocument();
    expect(mountedCards().length).toBeLessThan(items.length);
  });

  it('unmounts the first cards and stays bounded when scrolling down', async () => {
    await renderMasonry();

    await scrollTo(8_000);

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Masonry 0' })).not.toBeInTheDocument());
    expect(mountedCards().length).toBeLessThan(items.length);
  });

  it('remounts the first card with its package link when scrolling back up', async () => {
    await renderMasonry();
    await scrollTo(8_000);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Masonry 0' })).not.toBeInTheDocument());

    await scrollTo(0);

    expect(await screen.findByRole('heading', { name: 'Masonry 0' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Masonry 0' })).toHaveAttribute('href', '/workshop/packages/dlc%3Adaoyuan.masonry_0');
  });

  it('shows only the new items when the item list is replaced', async () => {
    const view = await renderMasonry();

    view.rerender(<VirtualizedPackageMasonry items={items.slice(-1)} downloadCounts={new Map()} />);

    expect(await screen.findByRole('heading', { name: 'Masonry 199' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Masonry 0' })).not.toBeInTheDocument();
  });

  it('rerenders a mounted card when its release or its action slot changes', async () => {
    const updated = { ...items[199], latestRelease: { ...items[199].latestRelease, displayName: 'Updated package' } };
    const view = render(<VirtualizedPackageMasonry items={items.slice(-1)} downloadCounts={new Map()}
      renderAction={() => <button type="button">Install update</button>} />);
    await screen.findByRole('heading', { name: 'Masonry 199' });

    view.rerender(<VirtualizedPackageMasonry items={[updated]} downloadCounts={new Map()}
      renderAction={() => <button type="button">Install update</button>} />);
    expect(await screen.findByRole('heading', { name: 'Updated package' })).toBeInTheDocument();
    view.rerender(<VirtualizedPackageMasonry items={[updated]} downloadCounts={new Map()}
      renderAction={() => <button type="button" disabled>Installed</button>} />);

    expect(screen.getByRole('button', { name: 'Installed' })).toBeDisabled();
  });
});
