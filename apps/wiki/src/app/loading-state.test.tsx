import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import VersionLoading from './(route-modal)/[version]/(gallery)/loading';
import FortuneLoading from './[version]/fortunes/loading';
import { CatalogShellLoadingState } from './composition/CatalogRouteLoading';
import { GalleryLoadingState } from '@/modules/catalog/gallery/ui';
import { CharacterModalLoadingState } from '@/modules/catalog/modal/loading';

describe('route loading states', () => {
  it('loads the opening thumbnail even without a mounted gallery image', () => {
    const portrait = {
      url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/loading-handoff.webp',
      width: 900,
      height: 1200,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    };
    const { container } = render(
      <CharacterModalLoadingState
        image={{ portrait }}
      />,
    );
    screen.getByRole('dialog', { name: '人物详情' });
    const thumbnail = container.querySelector<HTMLImageElement>('[data-image-layer="thumbnail"]');
    const original = container.querySelector<HTMLImageElement>('[data-image-layer="original"]');
    expect(thumbnail).toHaveAttribute('src', portrait.url);
    expect(original).toHaveAttribute('src', portrait.url);
  });

  it('keeps a portrait skeleton when opening metadata has no portrait', () => {
    render(<CharacterModalLoadingState />);

    expect(screen.getByTestId('modal-loading-portrait')).toBeInTheDocument();
    expect(screen.getByTestId('modal-loading-portrait-skeleton')).toBeInTheDocument();
  });

  it('cancels an optimistic modal only after a complete backdrop press', () => {
    const onCancel = vi.fn();
    const { container } = render(<CharacterModalLoadingState onCancel={onCancel} />);
    const backdrop = container.querySelector('.l-modal-backdrop');
    const dialog = screen.getByRole('dialog', { name: '人物详情' });

    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerCancel(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    fireEvent.click(backdrop as Element);
    expect(onCancel).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop as Element);
    fireEvent.pointerUp(backdrop as Element);
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(backdrop as Element);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('renders a loading status for the gallery route', () => {
    render(<VersionLoading />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders a loading status for the hydration loading stage', () => {
    render(<GalleryLoadingState stageOnly />);

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('renders the fortune loading state under the 气运库 region', () => {
    render(<FortuneLoading />);

    expect(screen.getByRole('main', { name: '气运库' })).toBeInTheDocument();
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
