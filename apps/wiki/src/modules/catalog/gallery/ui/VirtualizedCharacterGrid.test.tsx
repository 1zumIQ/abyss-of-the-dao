import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { act, useState } from 'react';
import { GRID_REFLOW_DURATION } from '@daoyuan/ui/live-grid-reflow';
import { APPLAUSE_FEATURED_TOP_LIMIT } from '@daoyuan/catalog/applause/domain/contracts';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import { GalleryLoadingState } from './GalleryLoadingState';
import { INITIAL_STATIC_CARD_COUNT } from './grid-window';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import type { GalleryCharacter } from '@/modules/catalog/gallery/contracts';

const mockUseWindowVirtualizer = vi.hoisted(() => vi.fn());
const mockMeasure = vi.hoisted(() => vi.fn());
const mockMeasureElement = vi.hoisted(() => vi.fn());

type MockWindowVirtualizerOptions = {
  count: number;
  estimateSize: (index: number) => number;
  getItemKey: (index: number) => string | number;
  scrollMargin?: number;
};

type MockWindowVirtualizer = {
  shouldAdjustScrollPositionOnItemSizeChange?: (
    item: { index: number; start: number },
    delta: number,
    instance: {
      scrollOffset: number | null;
      scrollDirection: 'forward' | 'backward' | null;
    },
  ) => boolean;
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
    measure: mockMeasure,
    measureElement: mockMeasureElement,
    options: {
      scrollMargin: options.scrollMargin ?? 0,
    },
  };
}

function makeCharacter(index: number): GalleryCharacter {
  const name = `测试角色${String(index).padStart(2, '0')}`;

  return {
    id: index,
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

  const onCards = () => animations.filter((entry) => (
    entry.target?.getAttribute('data-testid')?.startsWith('character-card-')
  ));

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
    const cards = Array.from(document.querySelectorAll('.c-character-card'));
    const index = cards.indexOf(this);
    return (index < 0 ? 0 : index) * 500;
  });
}

/** 数 SSR 标记里的节点:解析成 DOM 再按测试 id 查询,不切分字符串、不认 BEM 类名。 */
function countInMarkup(markup: string, selector: string): number {
  return new DOMParser().parseFromString(markup, 'text/html').querySelectorAll(selector).length;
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
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(this: HTMLElement) {
    if (this.classList.contains('c-character-virtual-grid')) {
      return {
        x: 0,
        y: 226,
        top: 226,
        left: 0,
        right: gridWidth,
        bottom: 720,
        width: gridWidth,
        height: 494,
        toJSON: () => ({}),
      } as DOMRect;
    }

    if (this.classList.contains('c-character-card')) {
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 194.66,
        bottom: 427,
        width: 194.66,
        height: 427,
        toJSON: () => ({}),
      } as DOMRect;
    }

    return {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      toJSON: () => ({}),
    } as DOMRect;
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
  });

  it('server-renders an aria-busy grid before columns are measured', () => {
    const markup = renderToString(
      <VirtualizedCharacterGrid
        characters={[]}
        version="v49"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'loading' }}
      />,
    );

    expect(markup).toContain('aria-busy="true"');
  });

  it('reports measured column changes without publishing the unmeasured fallback', async () => {
    const layout = installLayoutMocks();
    const onColumnCountChange = vi.fn();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        version="v49"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        onColumnCountChange={onColumnCountChange}
      />,
    );

    await waitFor(() => {
      expect(onColumnCountChange).toHaveBeenLastCalledWith(6);
    });
    expect(onColumnCountChange).not.toHaveBeenCalledWith(1);

    act(() => {
      layout.setGridWidth(400);
    });

    await waitFor(() => {
      expect(onColumnCountChange).toHaveBeenLastCalledWith(2);
    });
    expect(onColumnCountChange.mock.calls.map(([columns]) => columns)).toEqual([6, 2]);
  });

  it('remeasures synchronously for a sidebar layout change before resize observers run', async () => {
    const layout = installLayoutMocks();
    const onColumnCountChange = vi.fn();
    const props = { characters: makeCharacters(24), version: 'v52' as const, favoriteNames: new Set<string>(),
      onToggleFavorite: () => undefined, onOpen: () => undefined, onColumnCountChange };
    const view = render(<VirtualizedCharacterGrid {...props} layoutKey="expanded" />);
    layout.setGridWidth(2000, false);
    view.rerender(<VirtualizedCharacterGrid {...props} layoutKey="collapsed" />);
    expect(onColumnCountChange).toHaveBeenLastCalledWith(10);
    await flushPendingUpdates();
  });

  it('keeps static characters visible and the grid busy while featured data loads', async () => {
    installLayoutMocks();

    const { container } = render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        version="v50"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'loading' }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-testid="character-card-测试角色01"]')).not.toBeNull();
    });
    expect(screen.getByRole('region', { name: '人物列表' })).toHaveAttribute('aria-busy', 'true');
  });

  it('exposes the current-week feature row as a labelled group', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        version="v50"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'current' }}
      />,
    );

    await screen.findByRole('group', { name: '本周 Top 6，共 6 位人物' });
  });

  it('updates the Top number from the measured responsive column count', async () => {
    const layout = installLayoutMocks();

    function ResponsiveFeaturedGrid() {
      const [columnCount, setColumnCount] = useState<number>();

      return (
        <VirtualizedCharacterGrid
          characters={makeCharacters(8)}
          version="v50"
          favoriteNames={new Set()}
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

    await screen.findByRole('group', { name: '本周 Top 6，共 6 位人物' });

    act(() => {
      layout.setGridWidth(400);
    });

    await screen.findByRole('group', { name: '本周 Top 2，共 2 位人物' });
  });

  it('exposes the previous-week feature row as a labelled group', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        version="v52"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
      />,
    );

    await screen.findByRole('group', { name: '上周 Top 6，共 6 位人物' });
  });

  it('limits the weekly group to its ten-character cap when a row has more columns', async () => {
    installLayoutMocks(2200);
    render(<VirtualizedCharacterGrid characters={makeCharacters(24)} version="v52"
      favoriteNames={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined}
      featuredRow={{ state: 'ready', count: APPLAUSE_FEATURED_TOP_LIMIT, source: 'previous' }} />);
    const group = await screen.findByRole('group', { name: `上周 Top ${APPLAUSE_FEATURED_TOP_LIMIT}，共 ${APPLAUSE_FEATURED_TOP_LIMIT} 位人物` });
    expect(within(group).getAllByRole('link')).toHaveLength(APPLAUSE_FEATURED_TOP_LIMIT);
    expect(within(group).queryByRole('link', { name: /测试角色11/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /测试角色11/ })).toBeInTheDocument();
  });

  it('gives the loading shell the grid\u2019s pre-measure window', () => {
    const shell = render(<GalleryLoadingState />);
    expect(shell.getAllByTestId('card-skeleton')).toHaveLength(INITIAL_STATIC_CARD_COUNT);
    shell.unmount();

    const preMeasureMarkup = renderToString(
      <VirtualizedCharacterGrid characters={makeCharacters(24)} version="v52"
        favoriteNames={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined} />,
    );
    const unmeasuredRowMarkup = renderToString(
      <VirtualizedCharacterGrid characters={[]} version="v52"
        favoriteNames={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined}
        featuredRow={{ state: 'loading' }} />,
    );

    // 骨架与网格铺同一份窗口,替换时首屏不跳;「不超过一屏」由 CSS 裁剪负责
    // (见 .c-gallery-loading__grid)。
    expect(countInMarkup(preMeasureMarkup, '[data-testid^="character-card-"]'))
      .toBe(INITIAL_STATIC_CARD_COUNT);
    expect(countInMarkup(unmeasuredRowMarkup, '[data-testid="card-skeleton"]'))
      .toBe(INITIAL_STATIC_CARD_COUNT);
  });

  it('puts the whole loading row inside the weekly group while the columns fit the cap', async () => {
    installLayoutMocks();
    const loading = render(
      <VirtualizedCharacterGrid characters={makeCharacters(12)} version="v52"
        favoriteNames={new Set()} onToggleFavorite={() => undefined} onOpen={() => undefined}
        featuredRow={{ state: 'loading' }} />,
    );

    await waitFor(() => {
      expect(loading.container.querySelector('.c-character-virtual-grid__featured-group')).not.toBeNull();
    });
    const row = loading.container.querySelector<HTMLElement>('.c-character-virtual-grid__static-row')!;
    const groupSlots = row.querySelector('.c-character-virtual-grid__featured-group')!
      .querySelectorAll('[data-testid="card-skeleton"]').length;

    expect(groupSlots).toBeGreaterThan(1);
    // Narrower than the cap: the span follows the measured columns, so a group
    // that fell back to the cap would be wider than the row.
    expect(groupSlots).toBeLessThan(APPLAUSE_FEATURED_TOP_LIMIT);
    expect(row.querySelectorAll('[data-testid="card-skeleton"]').length).toBe(groupSlots);
    await flushPendingUpdates();
  });

  it('shapes the weekly loading row like the row it is replaced by', async () => {
    installLayoutMocks(2200);
    const props = {
      characters: makeCharacters(12),
      version: 'v52' as const,
      favoriteNames: new Set<string>(),
      onToggleFavorite: () => undefined,
      onOpen: () => undefined,
    };
    const loading = render(
      <VirtualizedCharacterGrid {...props} featuredRow={{ state: 'loading' }} />,
    );

    await waitFor(() => {
      expect(loading.container.querySelector('.c-character-virtual-grid__featured-group')).not.toBeNull();
    });
    const loadingRow = loading.container.querySelector<HTMLElement>('.c-character-virtual-grid__static-row')!;
    const loadingGroup = loadingRow.querySelector('.c-character-virtual-grid__featured-group')!;
    const loadingGroupSlots = loadingGroup.querySelectorAll('[data-testid="card-skeleton"]').length;
    const loadingTailSlots = loadingRow.querySelectorAll('[data-testid="card-skeleton"]').length - loadingGroupSlots;

    expect(loadingGroupSlots).toBe(APPLAUSE_FEATURED_TOP_LIMIT);
    expect(loadingTailSlots).toBeGreaterThan(0);
    loading.unmount();

    const resolved = render(
      <VirtualizedCharacterGrid {...props}
        featuredRow={{ state: 'ready', count: APPLAUSE_FEATURED_TOP_LIMIT, source: 'previous' }} />,
    );
    const resolvedRow = resolved.container.querySelector<HTMLElement>('.c-character-virtual-grid__static-row')!;
    const resolvedGroup = within(resolvedRow).getByRole('group');
    const resolvedGroupSlots = resolvedGroup.querySelectorAll('.c-character-card').length;

    expect(resolvedGroupSlots).toBe(loadingGroupSlots);
    expect(resolvedRow.querySelectorAll('.c-character-card').length - resolvedGroupSlots)
      .toBe(loadingTailSlots);
    await flushPendingUpdates();
  });

  it('keeps first-screen cards visible until the virtualizer publishes visible rows', async () => {
    installLayoutMocks();
    mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => (
      createMockWindowVirtualizer(options, [])
    ));

    const { container } = render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        version="v52"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector('[data-testid="character-card-测试角色01"]')).not.toBeNull();
    });
  });

  it('remeasures virtual rows when featured chrome is removed without changing row count', async () => {
    installLayoutMocks();
    const characters = makeCharacters(24);
    const props = {
      characters,
      version: 'v52' as const,
      favoriteNames: new Set<string>(),
      onToggleFavorite: () => undefined,
      onOpen: () => undefined,
    };
    const { rerender } = render(
      <VirtualizedCharacterGrid
        {...props}
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
      />,
    );

    await waitFor(() => {
      expect(mockMeasure).toHaveBeenCalled();
    });
    mockMeasure.mockClear();

    rerender(<VirtualizedCharacterGrid {...props} />);

    await waitFor(() => {
      expect(mockMeasure).toHaveBeenCalled();
    });
  });

  it('never lets row-zero featured chrome measurement rewrite the window scroll position', async () => {
    installLayoutMocks();
    const characters = makeCharacters(24);
    const props = {
      characters,
      version: 'v52' as const,
      favoriteNames: new Set<string>(),
      onToggleFavorite: () => undefined,
      onOpen: () => undefined,
    };
    const { rerender } = render(
      <VirtualizedCharacterGrid {...props} featuredRow={{ state: 'loading' }} />,
    );
    // The window virtualizer enables itself on the next microtask; settle it
    // before the rerender commits measurement.
    await flushPendingUpdates();

    rerender(
      <VirtualizedCharacterGrid
        {...props}
        featuredRow={{ state: 'ready', count: 6, source: 'current' }}
      />,
    );

    const latestVirtualizer = mockUseWindowVirtualizer.mock.results.at(-1)?.value as
      | MockWindowVirtualizer
      | undefined;
    const shouldAdjust = latestVirtualizer?.shouldAdjustScrollPositionOnItemSizeChange;
    expect(shouldAdjust).toBeDefined();
    const forwardInstance = {
      scrollOffset: 900,
      scrollDirection: 'forward' as const,
    };

    expect(shouldAdjust?.({ index: 0, start: 226 }, 26, forwardInstance)).toBe(false);
    expect(shouldAdjust?.({ index: 1, start: 700 }, 12, forwardInstance)).toBe(true);
    expect(shouldAdjust?.(
      { index: 1, start: 700 },
      12,
      { ...forwardInstance, scrollDirection: 'backward' },
    )).toBe(false);
    expect(shouldAdjust?.({ index: 3, start: 1_200 }, 12, forwardInstance)).toBe(false);
  });

  it('uses the rendered card height as the virtual row estimate so cache resets do not shift rows', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        version="v51"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
      />,
    );

    await waitFor(() => {
      const latestOptions = mockUseWindowVirtualizer.mock.calls.at(-1)?.[0] as
        | MockWindowVirtualizerOptions
        | undefined;

      expect(latestOptions?.estimateSize(0)).toBe(427);
    });
  });

  it('freezes row measurement while the background gallery is locked behind a modal', async () => {
    installLayoutMocks();

    render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        version="v51"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        freezeMeasurements
      />,
    );

    await waitFor(() => {
      expect(mockUseWindowVirtualizer).toHaveBeenCalled();
    });
    expect(mockMeasure).not.toHaveBeenCalled();
    expect(mockMeasureElement).not.toHaveBeenCalled();
  });

  it('reuses measured metrics for the first frame of a frozen modal background remount', async () => {
    installLayoutMocks();

    const characters = makeCharacters(24);
    const { unmount } = render(
      <VirtualizedCharacterGrid
        characters={characters}
        version="v51"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
      />,
    );

    await waitFor(() => {
      const latestOptions = mockUseWindowVirtualizer.mock.calls.at(-1)?.[0] as
        | MockWindowVirtualizerOptions
        | undefined;

      // 427 card + 1.625rem chrome (1.125 start + 0.5 end); gap is separate.
      expect(latestOptions?.estimateSize(0)).toBe(453);
      expect(latestOptions?.estimateSize(1)).toBe(427);
    });

    unmount();
    mockUseWindowVirtualizer.mockClear();
    mockMeasure.mockClear();
    mockMeasureElement.mockClear();
    const onColumnCountChange = vi.fn();

    render(
      <VirtualizedCharacterGrid
        characters={characters}
        version="v51"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        freezeMeasurements
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
        onColumnCountChange={onColumnCountChange}
      />,
    );

    const firstFrozenOptions = mockUseWindowVirtualizer.mock.calls[0]?.[0] as
      | MockWindowVirtualizerOptions
      | undefined;

    expect(firstFrozenOptions?.estimateSize(0)).toBe(453);
    expect(firstFrozenOptions?.estimateSize(1)).toBe(427);
    expect(onColumnCountChange).toHaveBeenCalledWith(6);

    await flushPendingUpdates();
  });

  describe('order changes', () => {
    const gridProps = {
      version: 'v52' as const,
      favoriteNames: new Set<string>(),
      onToggleFavorite: () => undefined,
      onOpen: () => undefined,
    };
    /** Moves the first row's characters into a new order while keeping every
     * mounted card the same character. */
    const permutedHead = (characters: GalleryCharacter[]) => (
      [...characters.slice(0, 6)].reverse().concat(characters.slice(6))
    );
    const firstCardName = () => screen.getAllByRole('article')[0]?.querySelector('h2')?.textContent;

    it('tweens the mounted cards when the order changes', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

      // 只认这次重排产生的动画:挂载与度量那几次提交已经动过卡片。
      recorder.animations.length = 0;
      const reordered = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={reordered} />);

      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations().length).toBeGreaterThan(0);
    });

    it('tweens a grid that is still rendered statically', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(8);
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

      recorder.animations.length = 0;
      const reordered = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={reordered} />);

      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations().length).toBeGreaterThan(0);
    });

    it('still tweens when the next reorder lands while the previous tween plays', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes({ orderAware: true });
      const recorder = installAnimationRecorder({ playing: true });
      const characters = makeCharacters(24);
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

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
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

      recorder.animations.length = 0;
      // 收藏变化会重建 candidates 与排序结果(新数组),但顺序没有变。
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={[...characters]} />);

      expect(firstCardName()).toBe(characters[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);
    });

    it('leaves the cards alone when only the mounted window moves', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

      mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => (
        createMockWindowVirtualizer(options, [{
          index: 1,
          key: options.getItemKey(1),
          start: options.scrollMargin ?? 0,
          size: options.estimateSize(1),
        }])
      ));
      recorder.animations.length = 0;
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);

      // 窗口确实换了(第 2 行进场),但条目数组没变,这不是重排:连进场的淡入都
      // 不该有,否则就是把滚动当成了重排。
      expect(screen.getByText('测试角色07')).toBeInTheDocument();
      expect(recorder.allCardAnimations()).toHaveLength(0);
    });

    it('skips the tween while the gallery is frozen behind a modal', async () => {
      installLayoutMocks();
      installMotionPreference();
      installCardBoxes();
      const recorder = installAnimationRecorder();
      const characters = makeCharacters(24);
      const view = render(
        <VirtualizedCharacterGrid {...gridProps} characters={characters} freezeMeasurements />,
      );
      await flushPendingUpdates();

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
      const view = render(<VirtualizedCharacterGrid {...gridProps} characters={characters} />);
      await flushPendingUpdates();

      recorder.animations.length = 0;
      const reordered = permutedHead(characters);
      view.rerender(<VirtualizedCharacterGrid {...gridProps} characters={reordered} />);

      expect(firstCardName()).toBe(reordered[0].name);
      expect(recorder.cardAnimations()).toHaveLength(0);
    });
  });
});
