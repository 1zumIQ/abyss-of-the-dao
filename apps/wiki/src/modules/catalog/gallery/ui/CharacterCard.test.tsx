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
  portrait: {
    url: '/portraits/lin.webp',
    width: 1024,
    height: 1536,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  cardSummary: '玉灵宫圣女',
} satisfies GalleryCharacter;

function expectOptimizedPortrait(name: string, expectedUrl: string) {
  const source = screen.getByRole('img', { name }).getAttribute('src') ?? '';
  const parsed = new URL(source, window.location.origin);

  expect(parsed.pathname).toBe('/_next/image');
  expect(parsed.searchParams.get('url')).toBe(expectedUrl);
  expect(parsed.searchParams.get('q')).toBe('75');
}

describe('CharacterCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the canonical portrait through responsive thumbnail delivery', () => {
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expectOptimizedPortrait('林若悠', character.portrait.url);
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
      portrait: {
        url: '/portraits/han.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      femalePortrait: {
        url: '/portraits/han-female.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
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

  it('uses female portrait assets when the female preference is enabled', () => {
    const maleWithFemalePortrait = {
      ...character,
      name: '韩立',
      aliases: [],
      gender: '男',
      portrait: {
        url: '/portraits/han-male.webp',
        width: 900,
        height: 1300,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      femalePortrait: {
        url: '/portraits/han-female.webp',
        width: 900,
        height: 1300,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    } satisfies GalleryCharacter;

    render(
      <CharacterCard
        character={maleWithFemalePortrait}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: true, special: false }}
      />,
    );

    expectOptimizedPortrait('韩立', '/portraits/han-female.webp');

    fireEvent.error(screen.getByRole('img', { name: '韩立' }));

    expect(screen.getByRole('img', { name: '韩立' })).toHaveTextContent('韩立');
  });

  it('falls back to the default portrait when female assets are requested but unsupported', () => {
    render(
      <CharacterCard
        character={character}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: true, special: false }}
      />,
    );

    expectOptimizedPortrait('林若悠', character.portrait.url);
  });

  it('uses a special portrait when requested and falls back when unavailable', () => {
    const characterWithSpecialPortrait = {
      ...character,
      specialPortrait: {
        url: '/portraits/lin-special.webp',
        width: 1600,
        height: 900,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    } satisfies GalleryCharacter;
    const { rerender } = render(
      <CharacterCard
        character={characterWithSpecialPortrait}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: false, special: true }}
      />,
    );

    expectOptimizedPortrait('林若悠', characterWithSpecialPortrait.specialPortrait.url);
    expect(screen.getByRole('img', { name: '林若悠' }).getAttribute('sizes'))
      .toContain('2.666667');

    rerender(
      <CharacterCard
        character={character}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: false, special: true }}
      />,
    );
    expectOptimizedPortrait('林若悠', character.portrait.url);
  });

  it('uses special before female for a character that supports both variants', () => {
    const characterWithBothPortraits = {
      ...character,
      name: '双立绘角色',
      gender: '男',
      femalePortrait: {
        url: '/portraits/both-female.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      specialPortrait: {
        url: '/portraits/both-special.webp',
        width: 1024,
        height: 1536,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
    } satisfies GalleryCharacter;

    render(
      <CharacterCard
        character={characterWithBothPortraits}
        version="v52"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: true, special: true }}
      />,
    );

    expectOptimizedPortrait('双立绘角色', characterWithBothPortraits.specialPortrait.url);
  });

  it('falls back to the text avatar when the canonical portrait fails', () => {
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

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveTextContent('林若');
  });

  it('reports the exact route only after intent without observing the viewport or switching portraits', () => {
    const onRouteIntent = vi.fn();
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
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        onRouteIntent={onRouteIntent}
      />,
    );

    const link = screen.getByRole('link', { name: '查看 林若悠 详情' });
    expect(window.IntersectionObserver).not.toHaveBeenCalled();
    expect(link).toHaveAttribute('data-prefetch', 'false');
    expectOptimizedPortrait('林若悠', character.portrait.url);

    fireEvent.mouseEnter(link);
    fireEvent.touchStart(link);
    fireEvent.focus(link);

    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(onRouteIntent).toHaveBeenCalledWith({
      href: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expectOptimizedPortrait('林若悠', character.portrait.url);
  });

  it('reports hidden modal routes while preserving the canonical browser href', () => {
    const onRouteIntent = vi.fn();
    render(
      <CharacterCard
        character={character}
        version="v51"
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        onRouteIntent={onRouteIntent}
        routeTarget={{
          href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
          displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
        }}
      />,
    );

    const link = screen.getByRole('link', { name: '查看 林若悠 详情' });
    expect(link).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );

    fireEvent.mouseEnter(link);

    expect(onRouteIntent).toHaveBeenCalledWith({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
  });

  it('waits for fresh intent when a reused card receives a new route target', () => {
    const onRouteIntent = vi.fn();
    const props = {
      character,
      version: 'v51' as const,
      favorite: false,
      onToggleFavorite: vi.fn(),
      onOpen: vi.fn(),
      onRouteIntent,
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
    expect(onRouteIntent).toHaveBeenLastCalledWith({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=first',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=first',
    });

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

    expect(onRouteIntent).toHaveBeenLastCalledWith({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
    });
  });
});
