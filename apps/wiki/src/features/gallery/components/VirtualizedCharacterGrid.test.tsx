import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor, type RenderResult } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { act, useState, type ReactElement } from 'react';
import { GRID_REFLOW_DURATION } from '@daoyuan/ui/live-grid-reflow';
import { AppEntranceOverlay } from '@daoyuan/ui/app-entrance';
import { APPLAUSE_FEATURED_TOP_LIMIT } from '@daoyuan/applause/domain';
import { VirtualizedCharacterGrid } from "./VirtualizedCharacterGrid";
import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import type { GalleryCharacter } from '@/features/gallery/gallery';

const mockUseWindowVirtualizer = vi.hoisted(() => vi.fn());

type MockWindowVirtualizerOptions = {
  count: number;
  estimateSize: (index: number) => number;
  getItemKey: (index: number) => string | number;
  scrollMargin?: number;
};

type MockVirtualItem = {
  index: number;
  key: string | number;
  start: number;
  size: number;
};

vi.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: (options: MockWindowVirtualizerOptions) => (
    mockUseWindowVirtualizer(options)
  ),
}));

function createMockWindowVirtualizer(
  options: MockWindowVirtualizerOptions,
  virtualItems: MockVirtualItem[] = [{
    index: 0,
    key: options.getItemKey(0),
    start: options.scrollMargin ?? 0,
    size: options.estimateSize(0),
  }],
) {
  return {
    getTotalSize: () => options.count * options.estimateSize(0),
    getVirtualItems: () => virtualItems,
    measure: vi.fn(),
    measureElement: vi.fn(),
    options: {
      scrollMargin: options.scrollMargin ?? 0,
    },
  };
}

/** Renders inside an async act so the window virtualizer's enable, queued one
 * microtask after mount, commits before the test goes on. */
async function renderSettled(ui: ReactElement): Promise<RenderResult> {
  let view: RenderResult | undefined;
  await act(async () => {
    view = render(ui);
  });
  return view!;
}

function makeCharacter(index: number): GalleryCharacter {
  const name = `测试角色${String(index).padStart(2, '0')}`;

  return {
    id: index,
    entryId: `wiki:${index}`,
    name,
    aliases: [],
    affiliation: '玉灵宫',
    gender: index % 2 === 0 ? '男' : '女',
    world: '玄天界',
    realm: '筑基初期',
    realmTier: '筑基期',
    portrait: {
      url: `/portraits/${name}.webp`,
      width: 720,
      height: 1080,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    },
    cardSummary: '测试身份',
  };
}

function makeCharacters(count: number): GalleryCharacter[] {
  return Array.from({ length: count }, (_, index) => makeCharacter(index + 1));
}

type RecordedAnimation = { target: Element | null; duration: number | undefined };

/** jsdom implements neither `Element.animate` nor `getAnimations`; recording the
 * calls is what makes "did this reorder tween the cards" observable. */
const animationRecorderCleanups: (() => void)[] = [];

function installAnimationRecorder({ playing = false }: { playing?: boolean } = {}) {
  const animations: RecordedAnimation[] = [];
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'animate');
  // A tween that never finishes keeps `motions` populated, which is how a
  // back-to-back reorder sees an animation already in flight.
  const finished = playing ? new Promise<never>(() => undefined) : Promise.resolve();

  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value(this: Element, _keyframes: unknown, options?: number | KeyframeAnimationOptions) {
      const raw = typeof options === 'number' ? options : options?.duration;
      animations.push({ target: this, duration: typeof raw === 'number' ? raw : undefined });
      return { finished, cancel: () => undefined } as unknown as Animation;
    },
  });
  animationRecorderCleanups.push(() => {
    if (original) Object.defineProperty(HTMLElement.prototype, 'animate', original);
    else Reflect.deleteProperty(HTMLElement.prototype, 'animate');
  });

  // Each card is an article.
  const onCards = () => animations.filter((entry) => entry.target instanceof HTMLElement && entry.target.tagName === 'ARTICLE');

  return {
    animations,
    /** Reorder tweens only: the fade-in of a card entering the window is a
     * different animation, and the two are asserted separately. */
    cardAnimations() {
      return onCards().filter((entry) => entry.duration === GRID_REFLOW_DURATION);
    },
    allCardAnimations: onCards,
  };
}

/** The reorder tween only runs under `prefers-reduced-motion: no-preference`,
 * which jsdom has no media query engine for. */
function installMotionPreference(matches = true): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: no-preference)' ? matches : false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

/** jsdom lays nothing out, so the box metrics a FLIP reads are all zero.
 * `orderAware` stacks the cards in document order instead, which is what makes a
 * reordered card's target frame differ from the previous one. */
function installCardBoxes({ orderAware = false }: { orderAware?: boolean } = {}): void {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(194);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(427);
  if (!orderAware) return;
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function offsetTop(this: HTMLElement) {
    const cards = Array.from(document.getElementsByTagName('article'));
    const index = cards.indexOf(this);
    return (index < 0 ? 0 : index) * 500;
  });
}

function installLayoutMocks(initialGridWidth = 1248) {
  let gridWidth = initialGridWidth;

  installSynchronousAnimationFrame();
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({
    getPropertyValue: (property: string) => {
      if (element instanceof HTMLElement && element.classList.contains('c-character-virtual-grid')) {
        if (property === '--character-grid-card-min') return '11.125rem';
        if (property === '--character-grid-gap') return '1rem';
        if (property === '--character-card-body-height') return '7.75rem';
        if (property === '--featured-row-padding-block-start') return '1.125rem';
        if (property === '--featured-row-padding-block-end') return '0.5rem';
      }

      return '';
    },
  } as CSSStyleDeclaration));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('aria-label') === 'Character list'
      ? new DOMRect(0, 226, gridWidth, 494)
      : this.tagName === 'ARTICLE'
        ? new DOMRect(0, 0, 194.66, 427)
      : new DOMRect();
  });

  return {
    setGridWidth(width: number, notify = true) {
      gridWidth = width;
      if (notify) window.dispatchEvent(new Event('resize'));
    },
  };
}

describe('VirtualizedCharacterGrid', () => {
  beforeEach(() => {
    mockUseWindowVirtualizer.mockImplementation(createMockWindowVirtualizer);
  });

  afterEach(() => {
    for (const cleanup of animationRecorderCleanups.splice(0)) cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute('data-app-entrance');
  });

  it('server-renders an aria-busy grid before columns are measured', () => {
    const markup = renderToString(
      <VirtualizedCharacterGrid
        characters={[]}
        source={{ kind: 'builtin', version: 'v49' }}
        favoriteIds={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'loading' }}
      />,
    );

    expect(markup).toContain('aria-busy="true"');
  });



  it('keeps static characters visible and the grid busy while featured data loads', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        source={{ kind: 'builtin', version: 'v50' }}
        favoriteIds={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'loading' }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: "View 测试角色01 details" })).toBeInTheDocument();
    });
    expect(screen.getByRole('region', { name: "Character list" })).toHaveAttribute('aria-busy', 'true');
  });

  it('exposes the current-week feature row as a labelled group', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        source={{ kind: 'builtin', version: 'v50' }}
        favoriteIds={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'current' }}
      />,
    );

    await screen.findByRole('group', { name: "This week’s top 6, 6 characters" });
  });

  it('updates the Top number from the measured responsive column count', async () => {
    const layout = installLayoutMocks();

    function ResponsiveFeaturedGrid() {
      const [columnCount, setColumnCount] = useState<number>();

      return (
        <VirtualizedCharacterGrid
          characters={makeCharacters(8)}
          source={{ kind: 'builtin', version: 'v50' }}
          favoriteIds={new Set()}
          onToggleFavorite={() => undefined}
          onOpen={() => undefined}
          featuredRow={columnCount
            ? { state: 'ready', count: columnCount, source: 'current' }
            : { state: 'loading' }}
          onColumnCountChange={setColumnCount}
        />
      );
    }

    render(<ResponsiveFeaturedGrid />);

    await screen.findByRole('group', { name: "This week’s top 6, 6 characters" });

    act(() => {
      layout.setGridWidth(400);
    });

    await screen.findByRole('group', { name: "This week’s top 2, 2 characters" });
  });

  it('exposes the previous-week feature row as a labelled group', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        source={{ kind: 'builtin', version: 'v52' }}
        favoriteIds={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
      />,
    );

    await screen.findByRole('group', { name: "Last week’s top 6, 6 characters" });
  });

  it('limits the weekly group to its ten-character cap when a row has more columns', async () => {
    installLayoutMocks(2200);
    render(<VirtualizedCharacterGrid characters={makeCharacters(24)} source={{ kind: 'builtin', version: 'v52' }}
      favoriteIds={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined}
      featuredRow={{ state: 'ready', count: APPLAUSE_FEATURED_TOP_LIMIT, source: 'previous' }} />);
    const group = await screen.findByRole('group', { name: `Last week’s top ${APPLAUSE_FEATURED_TOP_LIMIT}, ${APPLAUSE_FEATURED_TOP_LIMIT} characters` });
    expect(within(group).getAllByRole('link')).toHaveLength(APPLAUSE_FEATURED_TOP_LIMIT);
    expect(within(group).queryByRole('link', { name: /测试角色11/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /测试角色11/ })).toBeInTheDocument();
  });

  it('keeps first-screen cards visible until the virtualizer publishes visible rows', async () => {
    installLayoutMocks();
    mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => (
      createMockWindowVirtualizer(options, [])
    ));

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        source={{ kind: 'builtin', version: 'v52' }}
        favoriteIds={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('link', { name: "View 测试角色01 details" })).toBeInTheDocument();
    });
  });

  it('keeps the first-screen cards mounted when the virtual window takes over', async () => {
    installLayoutMocks();
    mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => (
      createMockWindowVirtualizer(options, [])
    ));
    const characters = makeCharacters(24);
    const grid = () => (
      <VirtualizedCharacterGrid characters={characters} source={{ kind: 'builtin', version: 'v52' }}
        favoriteIds={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined} />
    );
    const view = await renderSettled(grid());
    const staticCard = screen.getByRole('link', { name: 'View 测试角色01 details' });

    mockUseWindowVirtualizer.mockImplementation(createMockWindowVirtualizer);
    await act(async () => {
      view.rerender(grid());
    });

    // The same element: the card was neither unmounted nor recreated.
    expect(screen.getByRole('link', { name: 'View 测试角色01 details' })).toBe(staticCard);
  });

  it('holds the document entrance until the static screen becomes a visible virtual window', async () => {
    installLayoutMocks();
    document.documentElement.setAttribute('data-app-entrance', 'pending');
    mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => (
      createMockWindowVirtualizer(options, [])
    ));
    const characters = makeCharacters(24);
    const content = () => <>
      <AppEntranceOverlay brand="Daoyuan" label="Loading gallery"
        stages={{ resources: 'Loading resources', startup: 'Starting up', content: 'Preparing content' }} />
      <VirtualizedCharacterGrid characters={characters} source={{ kind: 'builtin', version: 'v52' }}
        favoriteIds={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined} />
    </>;
    const view = await renderSettled(content());
    expect(document.documentElement).toHaveAttribute('data-app-entrance', 'pending');
    mockUseWindowVirtualizer.mockImplementation(createMockWindowVirtualizer);
    await act(async () => {
      view.rerender(content());
    });
    expect(document.documentElement).toHaveAttribute('data-app-entrance', 'entering');
    expect(screen.getByRole('link', { name: 'View 测试角色01 details' })).toBeInTheDocument();
  });






  describe('order changes', () => {
    const gridProps = {
      source: { kind: 'builtin', version: 'v52' } as const,
      favoriteIds: new Set<string>(),
      onToggleFavorite: () => undefined,
      onOpen: () => undefined,
    };
    /** Moves the first row's characters into a new order while keeping every
     * mounted card the same character. */
    const permutedHead = (characters: GalleryCharacter[]) => (
      [...characters.slice(0, 6)].reverse().concat(characters.slice(6))
    );
    const firstCardName = () => within(screen.getAllByRole('article')[0]!).getByRole('heading').textContent;

    it('captures the settled entrance baseline before the first sort without another grid render', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes({ orderAware: true });
      const recorder = installAnimationRecorder();
      document.documentElement.setAttribute('data-app-entrance', 'entering');
      const characters = makeCharacters(24);
      const view = await renderSettled(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      const reordered = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={reordered} />);
      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);

      // Clearing the entrance state lets the grid capture its baseline from a
      // mutation observer, which delivers on the next microtask.
      await act(async () => {
        document.documentElement.removeAttribute('data-app-entrance');
      });
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      expect(recorder.cardAnimations().length).toBeGreaterThan(0);
    });

    it('still tweens when the next reorder lands while the previous tween plays', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes({ orderAware: true });
      const recorder = installAnimationRecorder({ playing: true });
      const characters = makeCharacters(24);
      const view = await renderSettled(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);

      recorder.animations.length = 0;
      const once = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={once} />);
      expect(recorder.cardAnimations().length).toBeGreaterThan(0);

      recorder.animations.length = 0;
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={permutedHead(once)} />);

      expect(recorder.cardAnimations().length).toBeGreaterThan(0);
    });

    it('leaves the cards alone when the array is rebuilt in the same order', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = await renderSettled(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);

      recorder.animations.length = 0;
      // Favorites rebuild candidates and sorting results without changing their order.
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={[...characters]} />);

      expect(firstCardName()).toBe(characters[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);
    });

    it('skips the tween while the gallery is frozen behind a modal', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = await renderSettled(
        <VirtualizedCharacterGrid {...gridProps} characters={characters} freezeMeasurements />,
      );

      recorder.animations.length = 0;
      const reordered = permutedHead(characters);
      view.rerender(
        <VirtualizedCharacterGrid {...gridProps} characters={reordered} freezeMeasurements />,
      );

      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);
    });

    it('skips the tween when the reader asked for reduced motion', async () => {
      installLayoutMocks();
      installMotionPreference(false);
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = await renderSettled(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);

      recorder.animations.length = 0;
      const reordered = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={reordered} />);

      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);
    });
  });
});
