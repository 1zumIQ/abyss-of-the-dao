import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { GalleryLoadingState } from '@/features/gallery/components/GalleryLoadingState';
import FortuneLoading from './[locale]/[version]/fortunes/loading';
import { CatalogShellLoadingState } from './composition/CatalogRouteLoading';
import { CharacterModalLoadingState } from '@/features/modal/loading/ModalLoadingStates';

describe('route loading states', () => {
  it('starts loading the opening portrait without a mounted gallery image', () => {
    const portrait = {
      url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/loading-handoff.webp',
      width: 900,
      height: 1200,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    };
    render(
      <CharacterModalLoadingState
        image={{ portrait }}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: "Character details" });
    expect(dialog).toHaveAttribute('aria-busy', 'true');
    expect(within(dialog).getAllByAltText('').map((image) => image.getAttribute('src')))
      .toContain(portrait.url);
  });

  it('keeps the details busy without inventing a portrait when metadata is absent', () => {
    render(<CharacterModalLoadingState />);

    expect(screen.getByRole('dialog', { name: "Character details" }))
      .toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByAltText('')).not.toBeInTheDocument();
  });

  it('allows cancelling an optimistic opening through its close control', () => {
    const onCancel = vi.fn();
    render(<CharacterModalLoadingState onCancel={onCancel} />);

    fireEvent.click(screen.getByRole('button', { name: "Cancel opening details" }));

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('renders a loading status for the gallery route', () => {
    render(<GalleryLoadingState />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the fortune loading state under the fortune library region', () => {
    render(<FortuneLoading />);

    expect(screen.getByRole('main', { name: "Fortune library" })).toBeInTheDocument();
    const status = screen.getByRole('status');
    expect(status).toBeInTheDocument();
    expect(status.closest('[aria-busy="true"]')).toBeNull();
  });

  it('provides a lore loading status while its directory data suspends', () => {
    render(<CatalogShellLoadingState section="lore" />);

    const status = screen.getByRole('status');
    expect(status).toBeInTheDocument();
    expect(status.closest('[aria-busy="true"]')).toBeNull();
  });

});
