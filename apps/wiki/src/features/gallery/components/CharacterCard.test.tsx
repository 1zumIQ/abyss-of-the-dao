import { readFileSync } from 'node:fs';
import { declaredWidth, styledNumber } from '@daoyuan/config/testing/image-sizes';
import { resolveGridGeometry } from '@daoyuan/ui/grid-geometry';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { CharacterCardApplausePill } from '@daoyuan/applause/ui';
import { messages as applauseMessages } from '@daoyuan/applause/ui/messages';
import { translate } from '@daoyuan/i18n/core';
import { CharacterCard } from "./CharacterCard";
import type { GalleryCharacter } from '@/features/gallery/gallery';

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      as,
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      as?: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href: as ?? href,
      ...props,
    }, children),
  };
});

const character = {
  id: 1,
  entryId: 'wiki:1',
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

function expectPortraitSource(name: string, expectedUrl: string) {
  expect(screen.getByRole('img', { name })).toHaveAttribute('src', expectedUrl);
}

describe('CharacterCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('the width that an eager portrait declares', () => {
    const [gallery, mobile, topbar] = ['./gallery.css', './mobile.css', '../../../shared/styles/topbar.css'].map((path) => readFileSync(`${import.meta.dirname}/${path}`, 'utf8'));
    const PHONE = 45 * 16;
    const PANEL = styledNumber(topbar, '  .c-gallery-page', '--desktop-filter-width') * 16;
    /** What the stylesheets make of a viewport. The page keeps 1rem at each side, and one more between the panel and the cards. */
    const cardWidth = (viewport: number, open: boolean, bar = 0) => {
      const phone = viewport <= PHONE;
      const [styles, beside] = phone ? [mobile, 20] : [gallery, 32 + (open ? PANEL + 16 : 0)];
      const token = (name: string) => styledNumber(styles, '.c-character-virtual-grid', name) * 16;
      return resolveGridGeometry({ width: viewport - bar - beside, cardMinPx: token('--character-grid-card-min'), gapPx: token('--character-grid-gap') }).columnWidth;
    };
    const declared = () => {
      render(<CharacterCard character={character} source={{ kind: 'builtin', version: 'v51' }} favorite={false} onToggleFavorite={() => undefined} onOpen={() => undefined} imageLoading="eager" />);
      return declaredWidth(screen.getByRole('img', { name: character.name }));
    };
    const widths = Array.from({ length: 2560 - 320 + 1 }, (_, index) => 320 + index);

    it('is never less than that of a card, beside the filter panel or without it', () => {
      const width = declared();
      const soft = widths.filter((viewport) => [true, false].some((open) => width(viewport) < cardWidth(viewport, open) - 1));
      expect(soft).toEqual([]);
    });

    it('allows for a scroll bar on desktops', () => {
      const width = declared();
      const soft = widths.filter((viewport) => viewport > 1000 && [true, false].some((open) => width(viewport) < cardWidth(viewport, open, 15) - 1));
      expect(soft).toEqual([]);
    });

    it.each([320, 390, 430, 768, 810, 820, 1024, 1180, 1280, 1440, 1512, 1728, 1920])('is that of a card beside the filter panel on a screen of %i', (viewport) => {
      expect(declared()(viewport) / cardWidth(viewport, true)).toBeLessThan(1.05);
    });
  });

  it('keeps applause standalone until the weekly rank is available', () => {
    render(
      <CharacterCard
        CardApplause={CharacterCardApplausePill}
        character={character}
        source={{ kind: 'builtin', version: 'v51' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: translate(applauseMessages, 'en', 'applaudCharacter', { p0: character.name }) })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: "Loading rank" })).not.toBeInTheDocument();
  });

  it('switches the favorite action to cancel when the character is collected', () => {
    render(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v51' }}
        favorite
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: "Remove 林若悠 from favorites" })).toBeInTheDocument();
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
        source={{ kind: 'builtin', version: 'v51' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    const symbol = screen.getByLabelText("Gender: male, female portrait available");
    expect(symbol).toHaveTextContent('♂');
    expect(symbol).toHaveTextContent('♀');
  });

  it('uses the female preference only for characters with a supported portrait', () => {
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

    const { rerender } = render(
      <CharacterCard
        character={maleWithFemalePortrait}
        source={{ kind: 'builtin', version: 'v52' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: true, special: false }}
      />,
    );

    expectPortraitSource('韩立', '/portraits/han-female.webp');

    fireEvent.error(screen.getByRole('img', { name: '韩立' }));

    expect(screen.getByRole('img', { name: '韩立' })).toHaveTextContent('韩立');

    rerender(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v52' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female: true, special: false }}
      />,
    );

    expectPortraitSource('林若悠', character.portrait.url);
  });

  it.each([false, true])('uses a special portrait with female preference %s and falls back when unavailable', (female) => {
    const characterWithSpecialPortrait = {
      ...character,
      gender: '男',
      femalePortrait: {
        ...character.portrait,
        url: '/portraits/lin-female.webp',
      },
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
        source={{ kind: 'builtin', version: 'v52' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female, special: true }}
      />,
    );

    expectPortraitSource('林若悠', characterWithSpecialPortrait.specialPortrait.url);

    rerender(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v52' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        portraitPreferences={{ female, special: true }}
      />,
    );
    expectPortraitSource('林若悠', character.portrait.url);
  });

  it('falls back to the text avatar when the canonical portrait fails', () => {
    render(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v51' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
      />,
    );

    fireEvent.error(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveTextContent('林若');
  });

  it('reports the exact route on intent while preserving the portrait', () => {
    const onRouteIntent = vi.fn();

    render(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v51' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        onRouteIntent={onRouteIntent}
      />,
    );

    const link = screen.getByRole('link', { name: "View 林若悠 details" });
    expect(onRouteIntent).not.toHaveBeenCalled();

    expectPortraitSource('林若悠', character.portrait.url);

    fireEvent.mouseEnter(link);

    expect(onRouteIntent).toHaveBeenCalledWith({
      href: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expectPortraitSource('林若悠', character.portrait.url);
  });

  it.each(['value', 'factory'] as const)('reports hidden modal routes while preserving the canonical browser href (%s)', (source) => {
    const onRouteIntent = vi.fn();
    const target = {
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    } as const;
    render(
      <CharacterCard
        character={character}
        source={{ kind: 'builtin', version: 'v51' }}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onOpen={vi.fn()}
        onRouteIntent={onRouteIntent}
        {...(source === 'factory' ? { getRouteTarget: () => target } : { routeTarget: target })}
      />,
    );

    const link = screen.getByRole('link', { name: "View 林若悠 details" });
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
      source: { kind: 'builtin', version: 'v51' } as const,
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

    fireEvent.mouseEnter(screen.getByRole('link', { name: "View 林若悠 details" }));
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

    const updatedLink = screen.getByRole('link', { name: "View 林若悠 details" });

    fireEvent.focus(updatedLink);

    expect(onRouteIntent).toHaveBeenLastCalledWith({
      href: '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
      displayPath: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=second',
    });
  });
});
