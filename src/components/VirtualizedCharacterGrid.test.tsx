import { render, waitFor } from '@testing-library/react';
import { VirtualizedCharacterGrid } from './VirtualizedCharacterGrid';
import type { CharacterRecord } from '../domain/character';

const mockUseWindowVirtualizer = jest.fn();
const mockMeasure = jest.fn();
const mockMeasureElement = jest.fn();

type MockWindowVirtualizerOptions = {
  estimateSize: (index: number) => number;
  scrollMargin?: number;
};

jest.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: (options: MockWindowVirtualizerOptions) => (
    mockUseWindowVirtualizer(options)
  ),
}));

function makeCharacter(index: number): CharacterRecord {
  const name = `测试角色${String(index).padStart(2, '0')}`;

  return {
    id: index,
    name,
    aliases: [],
    enabled: true,
    sourceComment: `详细人物:${name}`,
    affiliation: '玉灵宫',
    identity: '测试身份',
    position: '',
    gender: index % 2 === 0 ? '男' : '女',
    world: '玄天界',
    realm: '筑基初期',
    realmTier: '筑基期',
    appearance: '测试外貌',
    personality: '测试性格',
    ability: '',
    deeds: '',
    rawText: `${name} 测试资料`,
    image: `${name}.png`,
    imageThumb: `${name}.thumb.png`,
  };
}

function makeCharacters(count: number): CharacterRecord[] {
  return Array.from({ length: count }, (_, index) => makeCharacter(index + 1));
}

function installLayoutMocks() {
  jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  jest.spyOn(window, 'getComputedStyle').mockImplementation((element) => ({
    getPropertyValue: (property: string) => {
      if (element instanceof HTMLElement && element.classList.contains('c-character-virtual-grid')) {
        if (property === '--character-grid-card-min') return '11.125rem';
        if (property === '--character-grid-gap') return '1rem';
        if (property === '--character-card-body-height') return '8.5rem';
      }

      return '';
    },
  } as CSSStyleDeclaration));
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(this: HTMLElement) {
    if (this.classList.contains('c-character-virtual-grid')) {
      return {
        x: 0,
        y: 226,
        top: 226,
        left: 0,
        right: 1248,
        bottom: 720,
        width: 1248,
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
}

describe('VirtualizedCharacterGrid', () => {
  beforeEach(() => {
    mockUseWindowVirtualizer.mockImplementation((options: MockWindowVirtualizerOptions) => ({
      getTotalSize: () => options.estimateSize(0),
      getVirtualItems: () => [{
        index: 0,
        key: 'row-0',
        start: options.scrollMargin ?? 0,
        size: options.estimateSize(0),
      }],
      measure: mockMeasure,
      measureElement: mockMeasureElement,
      options: {
        scrollMargin: options.scrollMargin ?? 0,
      },
    }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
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
      />,
    );

    await waitFor(() => {
      const latestOptions = mockUseWindowVirtualizer.mock.calls.at(-1)?.[0] as
        | MockWindowVirtualizerOptions
        | undefined;

      expect(latestOptions?.estimateSize(0)).toBe(427);
    });

    unmount();
    mockUseWindowVirtualizer.mockClear();
    mockMeasure.mockClear();
    mockMeasureElement.mockClear();

    render(
      <VirtualizedCharacterGrid
        characters={characters}
        version="v51"
        favoriteNames={new Set()}
        onToggleFavorite={() => undefined}
        onOpen={() => undefined}
        freezeMeasurements
      />,
    );

    const firstFrozenOptions = mockUseWindowVirtualizer.mock.calls[0]?.[0] as
      | MockWindowVirtualizerOptions
      | undefined;

    expect(firstFrozenOptions?.estimateSize(0)).toBe(427);
  });
});
