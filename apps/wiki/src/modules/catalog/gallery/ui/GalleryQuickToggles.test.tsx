import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FavoritesOnlyButton, PortraitVariantButton } from './GalleryQuickToggles';

describe('GalleryQuickToggles', () => {
  it('keeps the favorites action icon-only and toggles its pressed state', async () => {
    const user = userEvent.setup();
    const onFavoritesOnlyChange = vi.fn();

    render(
      <FavoritesOnlyButton
        id="favorites"
        favoritesOnly={false}
        onFavoritesOnlyChange={onFavoritesOnlyChange}
        label="只看收藏"
      />,
    );

    const button = screen.getByRole('button', { name: '只看收藏' });
    expect(button).toHaveAttribute('id', 'favorites');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveTextContent('');

    await user.click(button);
    expect(onFavoritesOnlyChange).toHaveBeenCalledWith(true);
  });

  it('keeps the portrait action icon-only and flips the requested default variant', async () => {
    const user = userEvent.setup();
    const onDefaultPortraitVariantChange = vi.fn();

    render(
      <PortraitVariantButton
        id="portrait"
        defaultPortraitVariant="male"
        onDefaultPortraitVariantChange={onDefaultPortraitVariantChange}
        disabled={false}
      />,
    );

    const button = screen.getByRole('button', { name: '立绘默认显示男版' });
    expect(button).toHaveAttribute('id', 'portrait');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).not.toHaveTextContent(/立绘|男版|女版/);

    await user.click(button);
    expect(onDefaultPortraitVariantChange).toHaveBeenCalledWith('female');
  });
});
