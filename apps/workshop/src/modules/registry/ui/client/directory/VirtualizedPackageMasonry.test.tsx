/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { VirtualizedPackageMasonry } from './VirtualizedPackageMasonry';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');

afterEach(async () => {
  // TanStack's 150ms scroll debounce can outlive jsdom unless it settles here.
  await flushPendingUpdates(200);
  vi.restoreAllMocks();
  if (originalScrollY) Object.defineProperty(window, 'scrollY', originalScrollY);
});

describe('VirtualizedPackageMasonry', () => {
  it('bounds mounted cards and reveals the appropriate results when scrolling down and back', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 900, 400));
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(400);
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
    const view = render(<VirtualizedPackageMasonry items={items} downloadCounts={new Map()} />);
    await flushPendingUpdates();
    expect(screen.getByRole('heading', { name: 'Masonry 0' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: /^Masonry / }).length).toBeLessThan(items.length);

    await act(async () => {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 8_000 });
      fireEvent.scroll(window);
    });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Masonry 0' })).not.toBeInTheDocument());
    expect(screen.getAllByRole('heading', { name: /^Masonry / }).length).toBeLessThan(items.length);

    await act(async () => {
      Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 });
      fireEvent.scroll(window);
    });
    await screen.findByRole('heading', { name: 'Masonry 0' });
    expect(screen.getByRole('link', { name: 'Masonry 0' })).toHaveAttribute('href', '/workshop/packages/dlc%3Adaoyuan.masonry_0');
    view.rerender(<VirtualizedPackageMasonry items={items.slice(-1)} downloadCounts={new Map()} />);
    await screen.findByRole('heading', { name: 'Masonry 199' });
    expect(screen.queryByRole('heading', { name: 'Masonry 0' })).not.toBeInTheDocument();
    const updated = { ...items[199], latestRelease: { ...items[199].latestRelease, displayName: 'Updated package' } };
    view.rerender(<VirtualizedPackageMasonry items={[updated]} downloadCounts={new Map()}
      renderAction={() => <button type="button">Install update</button>} />);
    await screen.findByRole('heading', { name: 'Updated package' });
    expect(screen.getByRole('button', { name: 'Install update' })).toBeEnabled();
    view.rerender(<VirtualizedPackageMasonry items={[updated]} downloadCounts={new Map()}
      renderAction={() => <button type="button" disabled>Installed</button>} />);
    expect(screen.getByRole('button', { name: 'Installed' })).toBeDisabled();
  });
});
