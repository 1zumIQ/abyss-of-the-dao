/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { ReleaseImageGallery } from './ReleaseImageGallery';

const t = (key: keyof typeof releasePresentationMessages.en) => translate(releasePresentationMessages, 'en', key);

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

const largeGallery = Array.from({ length: 1000 }, (_, index) => ({
  ...images[0],
  url: `https://workshop-content.example/${index}.webp`,
  label: `图片 ${index + 1}`,
}));

function openAt(label: string): HTMLElement {
  fireEvent.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog');
}

describe('ReleaseImageGallery virtualization', () => {
  it('server-renders only a bounded first window of thumbnails', () => {
    const serverMarkup = document.createElement('div');
    serverMarkup.innerHTML = renderToString(<ReleaseImageGallery images={largeGallery} />);
    document.body.append(serverMarkup);
    const page = within(serverMarkup);

    const thumbnails = page.getAllByRole('button', { name: /^图片 \d+$/u });
    expect(thumbnails.length).toBeGreaterThan(0);
    expect(thumbnails.length).toBeLessThan(25);
    expect(page.getByRole('button', { name: '图片 1' })).toBeInTheDocument();
    expect(page.queryByRole('button', { name: '图片 1000' })).not.toBeInTheDocument();
    serverMarkup.remove();
  });

  it('mounts a bounded window of thumbnails in a zero-size viewport', () => {
    render(<ReleaseImageGallery images={largeGallery} />);

    expect(screen.queryAllByRole('button', { name: /^图片 \d+$/u }).length).toBeLessThan(25);
  });
});

describe('ReleaseImageGallery lightbox', () => {
  it('opens at the chosen thumbnail with its size and position', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const dialog = openAt('插图');

    expect(dialog).toHaveAccessibleName('插图');
    expect(dialog).toHaveAccessibleDescription('800 × 600');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
  });

  it('moves to the next image and stops at the last', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('插图');

    fireEvent.click(within(dialog).getByRole('button', { name: t('next_image') }));

    expect(dialog).toHaveAccessibleName('封底');
    expect(within(dialog).getByText('3 / 3')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: t('next_image') })).toBeDisabled();
  });

  it('keeps focus in the dialog when the focused button reaches the last image', async () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('插图');
    const next = within(dialog).getByRole('button', { name: t('next_image') });
    next.focus();

    fireEvent.keyDown(next, { key: 'ArrowRight' });

    expect(dialog).toHaveAccessibleName('封底');
    expect(next).toBeDisabled();
    // A disabled button would drop focus, and the arrow keys, out of the dialog.
    await waitFor(() => expect(dialog).toHaveFocus());
    fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    expect(dialog).toHaveAccessibleName('插图');
  });

  it('moves back to the previous image', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('封底');

    fireEvent.click(within(dialog).getByRole('button', { name: t('previous_image') }));

    expect(dialog).toHaveAccessibleName('插图');
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
  });

  it('cannot move before the first image', () => {
    render(<ReleaseImageGallery images={[...images]} />);

    const dialog = openAt('封面');

    expect(within(dialog).getByRole('button', { name: t('previous_image') })).toBeDisabled();
  });

  it.each([
    ['ArrowRight', '封面', '插图'],
    ['ArrowLeft', '封底', '插图'],
  ])('switches images with %s', (key, from, to) => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt(from);

    fireEvent.keyDown(dialog, { key });

    expect(screen.getByRole('dialog')).toHaveAccessibleName(to);
  });

  it('closes with Escape', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('封面');

    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('settles on the latest image after rapid navigation and reversal', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('封面');

    act(() => {
      fireEvent.keyDown(dialog, { key: 'ArrowRight' });
      fireEvent.keyDown(dialog, { key: 'ArrowRight' });
      fireEvent.keyDown(dialog, { key: 'ArrowLeft' });
    });

    expect(dialog).toHaveAccessibleName('插图');
    expect(within(dialog).getAllByRole('img')).toHaveLength(1);
    expect(within(dialog).getByRole('img', { name: '插图' })).toHaveAttribute('src', images[1].url);
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
  });

  it('closes during pending navigation and reopens at the selected thumbnail', () => {
    render(<ReleaseImageGallery images={[...images]} />);
    const dialog = openAt('封面');

    act(() => {
      fireEvent.keyDown(dialog, { key: 'ArrowRight' });
      fireEvent.keyDown(dialog, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.keyDown(openAt('封底'), { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog')).toHaveAccessibleName('插图');
    expect(within(screen.getByRole('dialog')).getByText('2 / 3')).toBeInTheDocument();
  });

  it('omits browsing controls for a single image', () => {
    render(<ReleaseImageGallery images={[images[0]]} />);

    const dialog = openAt('封面');

    expect(dialog).toHaveAccessibleName('封面');
    expect(within(dialog).queryByRole('button', { name: t('next_image') })).not.toBeInTheDocument();
  });
});

describe('ReleaseImageGallery unloaded slots', () => {
  const withUnreadMiddle = [images[0], null, images[2]];

  it('shows no thumbnail for an unloaded slot', () => {
    render(<ReleaseImageGallery images={withUnreadMiddle} />);

    expect(screen.getByRole('button', { name: '封面' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '插图' })).not.toBeInTheDocument();
  });

  it.each([
    ['封面', '1 / 3', 'next_image'],
    ['封底', '3 / 3', 'previous_image'],
  ] as const)('keeps %s from navigating into the unloaded neighbour', (label, position, blocked) => {
    render(<ReleaseImageGallery images={withUnreadMiddle} />);

    const dialog = openAt(label);

    expect(within(dialog).getByText(position)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: t(blocked) })).toBeDisabled();
  });

  it('closes from the close button', () => {
    render(<ReleaseImageGallery images={withUnreadMiddle} />);
    const dialog = openAt('封面');

    fireEvent.click(within(dialog).getByRole('button', { name: t('close_image_preview') }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
