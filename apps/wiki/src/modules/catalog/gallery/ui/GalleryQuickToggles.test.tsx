import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import {
  FavoritesOnlyButton,
  PortraitVariantButton,
  SpecialPortraitButton,
} from './GalleryQuickToggles';

describe('GalleryQuickToggles', () => {
  it('toggles the favorites filter through its accessible action', async () => {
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

    await user.click(button);
    expect(onFavoritesOnlyChange).toHaveBeenCalledWith(true);
  });

  it('toggles the female portrait preference through its accessible action', async () => {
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

    await user.click(button);
    expect(onActiveChange).toHaveBeenCalledWith(true);
  });

  it('emits the next special preference from either controlled state', async () => {
    const user = userEvent.setup();
    const onSpecialChange = vi.fn();
    const { rerender } = render(
      <SpecialPortraitButton
        id="special-portrait"
        active={false}
        onActiveChange={onSpecialChange}
        disabled={false}
      />,
    );

    const button = screen.getByRole('button', { name: "Switch to special portraits" });
    expect(button).toHaveAttribute('aria-pressed', 'false');

    await user.click(button);
    expect(onSpecialChange).toHaveBeenLastCalledWith(true);

    rerender(
      <SpecialPortraitButton
        id="special-portrait"
        active
        onActiveChange={onSpecialChange}
        disabled={false}
      />,
    );
    const activeButton = screen.getByRole('button', { name: "Special portraits shown by default" });
    expect(activeButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(activeButton);
    expect(onSpecialChange).toHaveBeenLastCalledWith(false);
  });
});
