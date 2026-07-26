import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { GalleryScrollTopButton } from './GalleryScrollTopButton';

describe('GalleryScrollTopButton', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('appears away from the page top and scrolls smoothly back', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<GalleryScrollTopButton />);

    expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();

    window.scrollY = 80;
    fireEvent.scroll(window);

    const button = await screen.findByRole('button', { name: '返回顶部' });
    expect(button).toHaveClass('c-mobile-topbar__action', 'c-gallery-scroll-top');
    fireEvent.click(button);

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });

    window.scrollY = 0;
    fireEvent.scroll(window);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '返回顶部' })).not.toBeInTheDocument();
    });
  });
});
