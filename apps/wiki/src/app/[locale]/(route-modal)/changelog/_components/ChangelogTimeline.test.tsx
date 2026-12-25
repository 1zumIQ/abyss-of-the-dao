import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ChangelogTimeline } from './ChangelogTimeline';
import { translate } from '@daoyuan/i18n/core';
import { messages } from './messages';
import { type ChangelogItem } from '../_lib/changelog-item';
import { ModalInteractionProvider, useModalInteractionSelector } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

const mockPush = vi.hoisted(() => vi.fn());
const mockUseWindowVirtualizer = vi.hoisted(() => vi.fn());
const mockMeasureElement = vi.hoisted(() => vi.fn());
const mockMeasure = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: mockPush, prefetch: () => undefined }),
}); });

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: (input: Record<string, unknown> & {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => {
      const {
        href,
        prefetch,
        children,
        ...props
      } = input;
      delete props.as;
      delete props.onNavigate;
      delete props.scroll;

      return React.createElement('a', {
        href,
        'data-next-link': 'true',
        ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
        ...props,
      }, children);
    },
  };
});

vi.mock('@tanstack/react-virtual', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-virtual')>(),
  useWindowVirtualizer: (options: unknown) => mockUseWindowVirtualizer(options),
}));

function makeAddedCharacter(index: number): ChangelogItem['added'][number] {
  return {
    name: `新增角色${index}`,
    gender: '女',
    realm: '筑基期',
    affiliation: '玉灵宫',
    portrait: {
      url: `https://cdn.example.com/added-${index}.webp`,
      width: 240,
      height: 360,
    },
  };
}

function makeUpdatedCharacter(index: number): ChangelogItem['updated'][number] {
  return {
    name: `更新角色${index}`,
    settings: [],
    textUpdatedFields: ['description'],
    portrait: {
      url: `https://cdn.example.com/updated-${index}.webp`,
      width: 240,
      height: 360,
    },
  };
}

function makeRemovedCharacter(index: number): ChangelogItem['removed'][number] {
  return {
    name: `下线角色${index}`,
  };
}

function makeChangelogItem(
  overrides: Partial<ChangelogItem> = {},
): ChangelogItem {
  return {
    version: 'v51',
    label: '5.1',
    added: [],
    removed: [],
    updated: [],
    ...overrides,
  };
}

function ModalInteractionSnapshot() {
  const state = useModalInteractionSelector((current) => current);
  return (
    <output aria-label="modal interaction">
      {JSON.stringify({
        variant: state.variant,
        closeToPath: state.closeToPath,
        closeStrategy: state.closeStrategy,
        characterSequenceEntries: state.characterSequenceEntries,
        hasResolveRoute: typeof state.resolveRoute === 'function',
      })}
    </output>
  );
}

/**
 * Renders inside an async act so the window virtualizer's queued enable
 * (one microtask after mount) commits before the test reads the timeline.
 */
async function renderChangelogTimeline(items: ChangelogItem[]) {
  await act(async () => {
    render(
      <ModalInteractionProvider>
        <RouteModalCoordinatorStateProvider>
          <ChangelogTimeline items={items} />
          <ModalInteractionSnapshot />
          <RouteModalOpeningView />
        </RouteModalCoordinatorStateProvider>
      </ModalInteractionProvider>,
    );
  });
}

describe('ChangelogTimeline', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    // Row measurement repeats on the next animation frame. The assertions read
    // the first committed layout, so frames are queued and never run: no frame
    // lands after the test on jsdom's frame timer.
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 1;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const handle = nextFrame++;
      frames.set(handle, callback);
      return handle;
    });
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
      frames.delete(handle);
    });
    mockPush.mockClear();
    mockMeasureElement.mockClear();
    mockMeasure.mockClear();
    mockUseWindowVirtualizer.mockReset();
    mockUseWindowVirtualizer.mockImplementation(({ count, rangeExtractor }) => ({
      getVirtualItems: () => rangeExtractor({ startIndex: 0, endIndex: 2, count, overscan: 0 })
        .map((index: number) => ({ index, key: index, start: index * 100, end: (index + 1) * 100 })),
      getTotalSize: () => 100,
      measureElement: mockMeasureElement,
      resizeItem: vi.fn(),
      measure: mockMeasure,
      options: { scrollMargin: 0 },
    }));
  });

  it('adds a worldbook change notice while preserving existing setting details', async () => {
    const character = makeUpdatedCharacter(0);
    character.textUpdatedFields = ['rawText', 'description'];
    character.settings = [
      { field: '宗门/势力', oldValue: '旧势力', newValue: '新势力' },
      { field: '境界', oldValue: '筑基期', newValue: '金丹期' },
    ];
    await renderChangelogTimeline([makeChangelogItem({ updated: [character] })]);

    expect(screen.getByRole('heading', { name: "Lore and artwork changes" })).toBeInTheDocument();
    expect(screen.getByText('Character lore updated:')).toBeInTheDocument();
    expect(screen.getByText("Description")).toBeInTheDocument();
    expect(screen.getByText('旧势力')).toBeInTheDocument();
    expect(screen.getByText('新势力')).toBeInTheDocument();
    expect(screen.getByText('筑基期')).toBeInTheDocument();
    expect(screen.getByText('金丹期')).toBeInTheDocument();
    expect(screen.queryByText('rawText')).not.toBeInTheDocument();
  });

  it('shows only a short notice for worldbook-only changes', async () => {
    const character = makeUpdatedCharacter(0);
    character.textUpdatedFields = ['rawText'];
    await renderChangelogTimeline([makeChangelogItem({ updated: [character] })]);

    expect(screen.getByText("Character lore updated")).toBeInTheDocument();
  });

  it('shows the artwork a version replaced beside its own', async () => {
    const previousPortrait = { url: 'https://cdn.example.com/previous-0.webp', width: 240, height: 360 };
    await renderChangelogTimeline([makeChangelogItem({
      updated: [{ ...makeUpdatedCharacter(0), previousPortrait }, makeUpdatedCharacter(1)],
    })]);

    // Only the changed character compares: the other shows its portrait alone.
    expect(screen.getByRole('img', { name: t('previousArtwork') })).toHaveAttribute('src', expect.stringContaining('previous-0.webp'));
    expect(screen.getByRole('img', { name: t('newArtwork') })).toHaveAttribute('src', expect.stringContaining('updated-0.webp'));
  });

  it('renders long changelog character lists through virtual rows', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
    const added = Array.from({ length: 30 }, (_, index) => makeAddedCharacter(index));
    const updated = Array.from({ length: 14 }, (_, index) => makeUpdatedCharacter(index));

    await renderChangelogTimeline([
      makeChangelogItem({ added, updated }),
    ]);

    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.queryByText('新增角色29')).not.toBeInTheDocument();
    expect(screen.queryByText('更新角色0')).not.toBeInTheDocument();
    expect(screen.queryByText('更新角色13')).not.toBeInTheDocument();
  });

  it('keeps short changelog character lists fully rendered', async () => {
    const added = Array.from({ length: 4 }, (_, index) => makeAddedCharacter(index));

    await renderChangelogTimeline([makeChangelogItem({ added })]);

    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.getByText('新增角色3')).toBeInTheDocument();
  });

  it('stores changelog modal navigation entries in the shared modal interaction context', async () => {
    await renderChangelogTimeline([
      makeChangelogItem({
        version: 'v51',
        added: [makeAddedCharacter(0)],
        removed: [makeRemovedCharacter(0)],
        updated: [makeUpdatedCharacter(0)],
      }),
    ]);

    const snapshot = screen.getByLabelText('modal interaction');

    await waitFor(() => {
      expect(snapshot).toHaveTextContent('新增角色0');
    });

    expect(JSON.parse(snapshot.textContent ?? '{}')).toEqual({
      variant: 'changelog',
      closeToPath: '/changelog',
      closeStrategy: 'history-first',
      characterSequenceEntries: [
        { version: 'v51', name: '新增角色0' },
        { version: 'v50', name: '下线角色0' },
        { version: 'v51', name: '更新角色0' },
      ],
      hasResolveRoute: true,
    });
  });
});
