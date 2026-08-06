import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { act, useState } from 'react';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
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
    setGridWidth(width: number) {
      gridWidth = width;
      window.dispatchEvent(new Event('resize'));
    },
  };
}

describe('VirtualizedCharacterGrid', () => {
  beforeEach(() => {
    mockUseWindowVirtualizer.mockImplementation(createMockWindowVirtualizer);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('server-renders one responsive skeleton row before columns are measured', () => {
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

    expect(markup).toContain('c-character-virtual-grid__row-grid--unmeasured');
    expect(markup.match(/c-character-card--loading/g)).toHaveLength(8);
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

  it('renders the static grid as explicit measured rows', async () => {
    installLayoutMocks();

    const { container } = render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        version="v50"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
      />,
    );

    await waitFor(() => {
      expect(container.querySelectorAll('.c-character-virtual-grid__static-row')).toHaveLength(2);
    });

    const rows = container.querySelectorAll('.c-character-virtual-grid__static-row');
    expect(rows[0]?.querySelectorAll('.c-character-card')).toHaveLength(6);
    expect(rows[1]?.querySelectorAll('.c-character-card')).toHaveLength(2);
    expect(container.querySelector('.c-character-virtual-grid--static > .c-character-card')).toBeNull();
  });

  it('inserts exactly one measured skeleton row before static characters while featured data loads', async () => {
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
      expect(container.querySelectorAll('.c-character-virtual-grid__row-grid--loading .c-character-card--loading')).toHaveLength(6);
    });

    const rows = container.querySelectorAll('.c-character-virtual-grid__static-row');
    expect(rows).toHaveLength(3);
    expect(rows[0]?.querySelector('.c-character-virtual-grid__row-grid--loading')).not.toBeNull();
    expect(rows[0]?.querySelector('.c-character-virtual-grid__row-grid--unmeasured')).toBeNull();
    expect(rows[1]?.querySelector('[data-testid="character-card-测试角色01"]')).not.toBeNull();
    expect(container.querySelector('.c-character-virtual-grid')).toHaveAttribute('aria-busy', 'true');
  });

  it('marks only the first character row as the labelled current-week feature', async () => {
    installLayoutMocks();

    const { container } = render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(8)}
        version="v50"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'current' }}
      />,
    );

    const featuredGroup = await screen.findByRole('group', { name: '本周 Top 6，共 6 位人物' });
    expect(featuredGroup).toHaveClass('c-character-virtual-grid__row-grid--featured');
    expect(featuredGroup.querySelectorAll('.c-character-card')).toHaveLength(6);
    const featuredLabel = featuredGroup.querySelector('.c-character-virtual-grid__featured-label');
    expect(featuredLabel).toHaveAttribute('aria-hidden', 'true');
    expect(featuredLabel).toHaveTextContent('本周 Top 6');
    expect(featuredLabel?.querySelector('svg')).not.toBeNull();
    expect(container.querySelectorAll('.c-character-virtual-grid__row-grid--featured')).toHaveLength(1);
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

  it('applies featured row semantics to virtual row zero', async () => {
    installLayoutMocks();

    const { container } = render(
      <VirtualizedCharacterGrid
        characters={makeCharacters(24)}
        version="v52"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        featuredRow={{ state: 'ready', count: 6, source: 'previous' }}
      />,
    );

    await waitFor(() => {
      const virtualRow = container.querySelector('.c-character-virtual-grid__row[data-index="0"]');
      expect(virtualRow?.querySelector('.c-character-virtual-grid__row-grid--featured')).not.toBeNull();
      expect(virtualRow?.querySelectorAll('.c-character-card')).toHaveLength(6);
    });
    const featuredGroup = await screen.findByRole('group', { name: '上周 Top 6，共 6 位人物' });
    expect(featuredGroup.querySelector('.c-character-virtual-grid__featured-label')).toHaveTextContent('上周 Top 6');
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
      expect(container.querySelectorAll('.c-character-card')).toHaveLength(12);
    });
    expect(container.querySelector('.c-character-virtual-grid')).toHaveClass(
      'c-character-virtual-grid--static',
    );
    expect(container.querySelectorAll('.c-character-virtual-grid__row')).toHaveLength(0);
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
});
