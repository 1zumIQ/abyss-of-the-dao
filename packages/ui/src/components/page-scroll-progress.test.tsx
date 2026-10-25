// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageScrollProgress } from './page-scroll-progress';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

afterEach(async () => {
  await flushPendingUpdates();
  vi.restoreAllMocks();
  document.documentElement.scrollTop = 0;
});

describe('PageScrollProgress', () => {
  it('tracks page position, ignores sidebar scrolling, and updates after layout changes', async () => {
    let height = 1000;
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => height);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(200);
    render(<><PageScrollProgress label="目录浏览进度" /><aside aria-label="分类" /></>);
    const progress = screen.getByRole('progressbar', { name: '目录浏览进度' });
    expect(progress).toHaveAttribute('aria-valuenow', '0');

    act(() => {
      document.documentElement.scrollTop = 400;
      fireEvent.scroll(window);
    });
    await waitFor(() => expect(progress).toHaveAttribute('aria-valuenow', '50'));
    fireEvent.scroll(screen.getByRole('complementary', { name: '分类' }));
    await flushPendingUpdates();
    expect(progress).toHaveAttribute('aria-valuenow', '50');

    act(() => {
      height = 600;
      fireEvent.resize(window);
    });
    await waitFor(() => expect(progress).toHaveAttribute('aria-valuenow', '100'));
  });

  it('does not present a scroll indicator when all content fits', () => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(500);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(500);
    render(<PageScrollProgress />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
