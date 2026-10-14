/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReleaseImageGallery } from './ReleaseImageGallery';

const images = [
  {
    url: 'https://workshop-content.example/a.webp',
    label: '封面',
    width: 640,
    height: 960,
  },
  {
    url: 'https://workshop-content.example/b.webp',
    label: '插图',
    width: 800,
    height: 600,
  },
  {
    url: 'https://workshop-content.example/c.webp',
    label: '封底',
    width: 640,
    height: 960,
  },
] as const;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ReleaseImageGallery', () => {
  it('bounds thumbnail resources before the viewport can be measured', () => {
    const largeGallery = Array.from({ length: 1000 }, (_, index) => ({
      ...images[0],
      url: `https://workshop-content.example/${index}.webp`,
      label: `图片 ${index + 1}`,
    }));
    const initialDocument = new DOMParser().parseFromString(
      renderToString(<ReleaseImageGallery images={largeGallery} />),
      'text/html',
    );
    const thumbnails = initialDocument.querySelectorAll('img');

    expect(thumbnails.length).toBeGreaterThan(0);
    expect(thumbnails.length).toBeLessThan(25);
    expect(initialDocument.body.textContent).toContain('图片 1');
    expect(initialDocument.body.textContent).not.toContain('图片 1000');

    // A hidden zero-size viewport must not mount the full image collection.
    const { container } = render(<ReleaseImageGallery images={largeGallery} />);
    expect(container.querySelectorAll('img').length).toBeLessThan(25);
  });

  it('opens the lightbox from a thumbnail and browses with buttons', () => {
    render(<ReleaseImageGallery images={[...images]} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '插图' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('插图');
    expect(screen.getByText('800 × 600')).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封底');
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Next image" })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Previous image" }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('插图');
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
  });

  it('switches images with the arrow keys and closes with Escape', () => {
    render(<ReleaseImageGallery images={[...images]} />);

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('button', { name: "Previous image" })).toBeDisabled();

    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('插图');

    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封面');

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('does not retain transition images when reduced motion is preferred', () => {
    let reducedMotion = false;
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const mediaQuery = {
      get matches() {
        return reducedMotion;
      },
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addEventListener: (
        _type: string,
        listener: (event: MediaQueryListEvent) => void,
      ) => listeners.add(listener),
      removeEventListener: (
        _type: string,
        listener: (event: MediaQueryListEvent) => void,
      ) => listeners.delete(listener),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as MediaQueryList;
    vi.stubGlobal('matchMedia', vi.fn(() => mediaQuery));

    render(<ReleaseImageGallery images={[...images]} />);

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    expect(screen.getByRole('dialog').querySelectorAll('img')).toHaveLength(2);

    reducedMotion = true;
    const preferenceChange = { matches: true } as MediaQueryListEvent;
    act(() => {
      listeners.forEach((listener) => listener(preferenceChange));
    });
    expect(screen.getByRole('dialog').querySelectorAll('img')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封底');
    expect(screen.getByRole('dialog').querySelectorAll('img')).toHaveLength(1);
  });

  it('keeps lightbox navigation off while a neighbouring slot is not loaded', () => {
    // With three slots and an unread middle slot, the lightbox cannot navigate across the missing slot.
    render(<ReleaseImageGallery images={[images[0], null, images[2]]} />);

    expect(screen.getByRole('button', { name: '封面' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '插图' }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    // An unread adjacent slot prevents forward navigation.
    expect(screen.getByRole('button', { name: "Next image" })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Close image preview" }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '封底' }));
    expect(screen.getByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Previous image" })).toBeDisabled();
  });

  it('omits browsing controls for a single image', () => {
    render(<ReleaseImageGallery images={[images[0]]} />);

    fireEvent.click(screen.getByRole('button', { name: '封面' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('封面');
    expect(screen.queryByRole('button', { name: "Next image" }))
      .not.toBeInTheDocument();
  });
});
