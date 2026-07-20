import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CharacterCard } from './CharacterCard';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      as,
      prefetch,
      children,
      ...props
    }: {
      href: string;
      as?: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href: as ?? href,
      'data-prefetch': String(prefetch),
      ...props,
    }, children),
  };
});

const character = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '玄天界',
  realm: '元婴期',
  realmTier: '元婴期',
  image: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/林若悠.portrait.abcdef.webp',
  imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/林若悠.thumb.123456.webp',
  cardSummary: '玉灵宫圣女',
  searchText: '林若悠 玉灵宫圣女 玉灵宫 元婴期',
} satisfies GalleryCharacter;

describe('CharacterCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses imageThumb for gallery previews while preserving the full image on the record', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.imageThumb);
  });

  it('keeps applause standalone until the weekly rank is available', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    const favoriteButton = screen.getByRole('button', { name: '收藏 林若悠' });
    const applauseButton = screen.getByRole('button', { name: '为 林若悠 点赞' });

    expect(favoriteButton).toHaveClass(
      'c-character-action-button',
      'c-character-action-button--compact',
      'c-favorite-button--bookmark',
      'c-character-card__favorite',
    );
    expect(applauseButton).toHaveClass(
      'c-character-action-button',
      'c-character-action-button--compact',
      'c-applause-button',
    );
    const applausePill = applauseButton.closest('.c-character-card__applause-pill');
    expect(applausePill).toHaveAttribute('data-state', 'loading');
    expect(applausePill).toHaveAttribute('data-has-rank', 'false');
    expect(applausePill?.querySelector('.c-applause-rank-badge')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '排名加载中' })).not.toBeInTheDocument();
  });

  it('fills the gallery bookmark marker when the character is collected', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    const favoriteButton = screen.getByRole('button', { name: '取消收藏 林若悠' });
    expect(favoriteButton).toHaveClass('c-favorite-button--bookmark', 'is-active');
    expect(favoriteButton.querySelector('svg')).toHaveAttribute('data-bookmark-marker', 'true');
  });

  it('marks male characters that support female portraits', () => {
    const maleWithFemalePortrait = {
      ...character,
      name: '韩立',
      aliases: [],
      gender: '男',
      image: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/韩立.portrait.abcdef.webp',
      imageThumb: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/韩立.thumb.123456.webp',
      portraitVariants: {
        female: {
          image: 'https://cdn.daoyuan.mayuworld.com/characters/v51/images/韩立.portrait.fedcba.webp',
        },
      },
    } satisfies GalleryCharacter;

    render(
      <CharacterCard
        character={maleWithFemalePortrait}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    const symbol = screen.getByLabelText('性别：男，可切换女性画像');
    expect(symbol).toHaveTextContent('♂');
    expect(symbol).toHaveTextContent('♀');
    expect(symbol).toHaveClass('c-character-gender-symbol--portrait-variant');
  });

  it('uses female portrait assets when requested by the gallery default', () => {
    const maleWithFemalePortrait = {
      ...character,
      name: '韩立',
      aliases: [],
      gender: '男',
      image: 'han-male.webp',
      imageThumb: 'han-male-thumb.webp',
      portraitVariants: {
        female: {
          image: 'han-female.webp',
          imageThumb: 'han-female-thumb.webp',
        },
      },
    } satisfies GalleryCharacter;

    render(
      <CharacterCard
        character={maleWithFemalePortrait}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitVariant="female"
      />,
    );

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female-thumb.webp');

    fireEvent.error(screen.getByRole('img', { name: '韩立' }));

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', 'han-female.webp');
  });

  it('falls back to the default portrait when female assets are requested but unsupported', () => {
    render(
      <CharacterCard
        character={character}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitVariant="female"
      />,
    );

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.imageThumb);
  });

  it('falls back to the full portrait when the thumbnail fails', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    fireEvent.error(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.image);
  });

  it('prefetches only after intent without observing the viewport or switching portraits', () => {
    vi.stubGlobal('IntersectionObserver', vi.fn(function MockIntersectionObserver() {
      return {
        disconnect: vi.fn(),
        observe: vi.fn(),
        root: null,
        rootMargin: '0px',
        takeRecords: vi.fn(() => []),
        thresholds: [],
        unobserve: vi.fn(),
      } as IntersectionObserver;
    }));
    const prefetchMock = vi.fn();

    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        onIntentPrefetch={prefetchMock}
      />,
    );

    const link = screen.getByRole('link', { name: '查看 林若悠 详情' });
    expect(window.IntersectionObserver).not.toHaveBeenCalled();
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.imageThumb);

    fireEvent.mouseEnter(link);
    fireEvent.touchStart(link);
    fireEvent.focus(link);

    expect(link).toHaveAttribute('data-prefetch', 'null');
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith(character);
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', character.imageThumb);
  });

  it('can prefetch hidden modal routes while preserving the canonical browser href', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        routeTarget={{
          href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
          displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
        }}
      />,
    );

    expect(screen.getByRole('link', { name: '查看 林若悠 详情' })).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
  });

  it('waits for fresh intent when a reused card receives a new route target', () => {
    const prefetchMock = vi.fn();
    const props = {
      character,
      version: 'v51' as const,
      favorite: false,
      onToggleFavorite: vi.fn(),
      onOpen: vi.fn(),
      onIntentPrefetch: prefetchMock,
    };
    const { rerender } = render(
      <CharacterCard
        {...props}
        routeTarget={{
          href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=first',
          displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=first',
        }}
      />,
    );

    fireEvent.mouseEnter(screen.getByRole('link', { name: '查看 林若悠 详情' }));
    expect(screen.getByRole('link', { name: '查看 林若悠 详情' })).toHaveAttribute('data-prefetch', 'null');

    rerender(
      <CharacterCard
        {...props}
        routeTarget={{
          href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
          displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
        }}
      />,
    );

    const updatedLink = screen.getByRole('link', { name: '查看 林若悠 详情' });
    expect(updatedLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.focus(updatedLink);

    expect(updatedLink).toHaveAttribute('data-prefetch', 'null');
    expect(prefetchMock).toHaveBeenCalledTimes(2);
  });
});
