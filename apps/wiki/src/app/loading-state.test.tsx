import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/react';
import { resolve } from 'node:path';
import ModalRouteLoading from './@modal/(.)[version]/characters/[name]/loading';
import VersionLoading from './[version]/(gallery)/loading';
import { CharacterModalLoadingState } from '@/modules/catalog/modal/loading';

describe('route loading states', () => {
  it('keeps route skeleton implementations out of the client-shared state view module', () => {
    const stateViewsSource = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/ui/StateViews.tsx'), 'utf8');
    const galleryLoadingSource = readFileSync(resolve(process.cwd(), 'src/app/[version]/(gallery)/loading.tsx'), 'utf8');
    const modalLoadingSource = readFileSync(resolve(process.cwd(), 'src/app/@modal/(.)[version]/characters/[name]/loading.tsx'), 'utf8');

    expect(stateViewsSource).not.toContain('CharacterModalLoadingState');
    expect(stateViewsSource).not.toContain('GalleryLoadingState');
    expect(galleryLoadingSource).toContain('@/modules/catalog/gallery/ui');
    expect(modalLoadingSource).toContain('@/modules/catalog/modal/loading');
  });

  it('keeps gallery loading scoped away from standalone character detail routes', () => {
    const parentVersionLoadingPath = resolve(process.cwd(), 'src/app/[version]/loading.tsx');
    const characterLoadingPath = resolve(process.cwd(), 'src/app/[version]/characters/[name]/loading.tsx');

    expect(existsSync(parentVersionLoadingPath)).toBe(false);
    expect(existsSync(characterLoadingPath)).toBe(false);
  });

  it('keeps the intercepted modal loading shell aligned with the real modal layout', () => {
    const { container } = render(<ModalRouteLoading />);
    const dialog = screen.getByRole('dialog', { name: '人物详情' });

    expect(dialog).toHaveClass('c-character-modal');
    expect(dialog).toHaveClass('c-character-modal--route');
    expect(dialog).toHaveClass('c-character-modal--loading');
    expect(dialog).toHaveClass('is-idle');
    expect(dialog).not.toHaveClass('c-character-modal--state');
    expect(container.querySelector('.c-character-modal__media')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__content')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__summary')).not.toBeNull();
    expect(container.querySelector('.c-loading-skeleton--gender')).toHaveClass('c-character-gender-symbol');
    expect(container.querySelector('.c-info-grid')).not.toBeNull();
    expect(container.querySelector('.c-info-grid > .c-info-grid__alias')).not.toBeNull();
    expect(container.querySelector('.c-info-grid > .c-info-grid__gender')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__absolute-controls')).not.toBeNull();
    expect(container.querySelector('.c-character-modal__mobile-scroll-arrow-container--loading')).not.toBeNull();
  });

  it('applies image-size-derived modal variables to optimistic loading shells', () => {
    const { container } = render(
      <CharacterModalLoadingState
        imageThumb="https://cdn.example.com/lin.thumb.webp"
        imageSize={{ width: 900, height: 1200 }}
      />,
    );
    const dialog = screen.getByRole('dialog', { name: '人物详情' });
    const media = container.querySelector<HTMLElement>('.c-character-modal__media');

    expect(dialog).toHaveStyle({
      '--modal-media-aspect': '0.75',
      '--modal-image-aspect': '0.75',
      '--modal-image-height-ratio': '1.333',
    });
    expect(media).toHaveStyle({
      '--modal-media-aspect': '0.75',
      '--modal-image-aspect': '0.75',
      '--modal-image-height-ratio': '1.333',
    });
    expect(media).toHaveClass('c-character-modal__media--opening');
    expect(container.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute(
      'src',
      'https://cdn.example.com/lin.thumb.webp',
    );
  });

  it('cancels an optimistic modal only after a complete backdrop press', () => {
    const onCancel = vi.fn();
    const { container } = render(<CharacterModalLoadingState onCancel={onCancel} />);
    const backdrop = container.querySelector('.l-modal-backdrop');
    const dialog = screen.getByRole('dialog', { name: '人物详情' });

    expect(backdrop).not.toBeNull();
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

  it('renders the gallery loading state with the same page shell as the home gallery', () => {
    const { container } = render(<VersionLoading />);

    expect(container.querySelector('.l-app-shell')).not.toBeNull();
    expect(container.querySelector('.c-gallery-loading__page')).not.toBeNull();
    expect(container.querySelector('.c-gallery-loading__stage')).not.toBeNull();
    expect(container.querySelector('.c-gallery-loading__sigil')).not.toBeNull();
    expect(container.querySelectorAll('.c-gallery-loading__sigil-ring')).toHaveLength(2);
    expect(container.querySelector('.c-gallery-loading__sigil-core')).not.toBeNull();
    expect(container.querySelector('.c-page-header')).not.toBeNull();
    expect(container.querySelector('.c-filter-panel')).not.toBeNull();
    expect(container.querySelector('.l-character-grid')).not.toBeNull();
    expect(container.querySelectorAll('.c-character-card--loading')).toHaveLength(8);
    expect(container.querySelectorAll('.c-character-card--loading .c-character-card__open-btn')).toHaveLength(8);
    expect(container.querySelectorAll('.c-loading-skeleton--favorite-bookmark')).toHaveLength(8);
    expect(container.querySelector('.c-state-view')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('正在铺开人物谱卷');
  });
});
