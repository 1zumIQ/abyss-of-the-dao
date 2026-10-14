import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from './GalleryQuickToggles';

describe('GalleryQuickToggles', () => {
  it('keeps the favorites action icon-only and toggles its pressed state', async () => {
    const user = userEvent.setup();
    const onFavoritesOnlyChange = vi.fn();

    render(
      <FavoritesOnlyButton
        id="favorites"
        favoritesOnly={false}
        onFavoritesOnlyChange={onFavoritesOnlyChange}
        label="Favorites only"
      />,
    );

    const button = screen.getByRole('button', { name: "Favorites only" });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).toHaveTextContent('');

    await user.click(button);
    expect(onFavoritesOnlyChange).toHaveBeenCalledWith(true);
  });

  it('keeps the female portrait action icon-only and toggles its own preference', async () => {
    const user = userEvent.setup();
    const onActiveChange = vi.fn();

    render(
      <PortraitVariantButton
        id="portrait"
        active={false}
        onActiveChange={onActiveChange}
        disabled={false}
      />,
    );

    const button = screen.getByRole('button', { name: "Switch to the female portrait" });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).not.toHaveTextContent(/立绘|男版|女版/);

    await user.click(button);
    expect(onActiveChange).toHaveBeenCalledWith(true);
  });

  it('toggles the special preference without changing the female preference', async () => {
    const user = userEvent.setup();
    const onSpecialChange = vi.fn();
    const { rerender } = render(
      <>
        <PortraitVariantButton
          id="female-portrait"
          active
          onActiveChange={vi.fn()}
          disabled={false}
        />
        <SpecialPortraitButton
          id="special-portrait"
          active={false}
          onActiveChange={onSpecialChange}
          disabled={false}
        />
      </>,
    );

    expect(screen.getByRole('button', { name: "Female portraits shown by default" })).toHaveAttribute('aria-pressed', 'true');
    const button = screen.getByRole('button', { name: "Switch to special portraits" });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(button).not.toHaveTextContent(/特殊|立绘/);

    await user.click(button);
    expect(onSpecialChange).toHaveBeenLastCalledWith(true);

    rerender(
      <>
        <PortraitVariantButton
          id="female-portrait"
          active
          onActiveChange={vi.fn()}
          disabled={false}
        />
        <SpecialPortraitButton
          id="special-portrait"
          active
          onActiveChange={onSpecialChange}
          disabled={false}
        />
      </>,
    );
    expect(screen.getByRole('button', { name: "Female portraits shown by default" })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: "Special portraits shown by default" }));
    expect(onSpecialChange).toHaveBeenLastCalledWith(false);
  });
});
