import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ChangelogTimeline, type ChangelogItem } from './ChangelogTimeline';
import {
  ModalInteractionProvider,
  resetPrefetchedRoutes,
  useModalInteraction,
} from '@/modules/catalog/modal/client';

const mockPush = vi.hoisted(() => vi.fn());
const mockPrefetch = vi.hoisted(() => vi.fn());
const mockUseWindowVirtualizer = vi.hoisted(() => vi.fn());
const mockMeasureElement = vi.hoisted(() => vi.fn());
const mockMeasure = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, prefetch: mockPrefetch }),
}));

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

vi.mock('@tanstack/react-virtual', () => ({
  useWindowVirtualizer: (options: unknown) => mockUseWindowVirtualizer(options),
}));

function makeAddedCharacter(index: number): ChangelogItem['added'][number] {
  return {
    name: `新增角色${index}`,
    gender: '女',
    realm: '筑基期',
    realmTier: '筑基期',
    affiliation: '玉灵宫',
    imageThumb: `https://cdn.example.com/added-${index}.thumb.webp`,
  };
}

function makeUpdatedCharacter(index: number): ChangelogItem['updated'][number] {
  return {
    name: `更新角色${index}`,
    settings: [],
    textUpdatedFields: ['description'],
    gender: '男',
    realm: '金丹期',
    realmTier: '金丹期',
    affiliation: '青云门',
    imageThumb: `https://cdn.example.com/updated-${index}.thumb.webp`,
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
  const { state } = useModalInteraction();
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

function renderChangelogTimeline(items: ChangelogItem[]) {
  return render(
    <ModalInteractionProvider>
      <ChangelogTimeline items={items} />
      <ModalInteractionSnapshot />
    </ModalInteractionProvider>,
  );
}

describe('ChangelogTimeline', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    mockPush.mockClear();
    mockPrefetch.mockClear();
    mockMeasureElement.mockClear();
    mockMeasure.mockClear();
    resetPrefetchedRoutes();
    mockUseWindowVirtualizer.mockReset();
    mockUseWindowVirtualizer.mockImplementation(() => ({
      getVirtualItems: () => [{ index: 0, key: 'row-0', start: 0 }],
      getTotalSize: () => 100,
      measureElement: mockMeasureElement,
      measure: mockMeasure,
      options: { scrollMargin: 0 },
    }));
  });

  it('renders long changelog character lists through virtual rows', () => {
    const added = Array.from({ length: 30 }, (_, index) => makeAddedCharacter(index));
    const updated = Array.from({ length: 14 }, (_, index) => makeUpdatedCharacter(index));

    renderChangelogTimeline([makeChangelogItem({ added, updated })]);

    expect(mockUseWindowVirtualizer).toHaveBeenCalledWith(
      expect.objectContaining({
        count: added.length,
        enabled: true,
      }),
    );
    expect(mockUseWindowVirtualizer).toHaveBeenCalledWith(
      expect.objectContaining({
        count: updated.length,
        enabled: true,
      }),
    );
    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.queryByText('新增角色29')).not.toBeInTheDocument();
    expect(screen.getByText('更新角色0')).toBeInTheDocument();
    expect(screen.queryByText('更新角色13')).not.toBeInTheDocument();
  });

  it('keeps short changelog character lists fully rendered', () => {
    const added = Array.from({ length: 4 }, (_, index) => makeAddedCharacter(index));

    renderChangelogTimeline([makeChangelogItem({ added })]);

    expect(screen.getByText('新增角色0')).toBeInTheDocument();
    expect(screen.getByText('新增角色3')).toBeInTheDocument();
  });

  it('prefetches visible duplicated changelog character links once before user intent', () => {
    const observerCallbacks: IntersectionObserverCallback[] = [];
    const observeMock = vi.fn();
    const disconnectMock = vi.fn();
    vi.stubGlobal('IntersectionObserver', vi.fn(function MockIntersectionObserver(
      callback: IntersectionObserverCallback,
    ) {
      observerCallbacks.push(callback);
      return {
        observe: observeMock,
        disconnect: disconnectMock,
        unobserve: vi.fn(),
        takeRecords: vi.fn(() => []),
        root: null,
        rootMargin: '0px',
        thresholds: [],
      } as IntersectionObserver;
    }));

    renderChangelogTimeline([makeChangelogItem({ added: [makeAddedCharacter(0)] })]);

    const links = screen.getAllByRole('link', { name: '新增角色0' });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }
    expect(observeMock).toHaveBeenCalledWith(links[0]);
    expect(observeMock).toHaveBeenCalledWith(links[1]);
    expect(mockPrefetch).not.toHaveBeenCalled();

    observerCallbacks[0]?.([
      { isIntersecting: true, target: links[0] } as unknown as IntersectionObserverEntry,
    ], {} as IntersectionObserver);

    expect(disconnectMock).toHaveBeenCalled();
    expect(mockPrefetch).toHaveBeenCalledTimes(1);
    expect(mockPrefetch).toHaveBeenCalledWith(
      `/changelog/(..)v51/characters/${encodeURIComponent('新增角色0')}`,
      { kind: 'full', onInvalidate: expect.any(Function) },
    );

    fireEvent.mouseEnter(links[0]);
    fireEvent.focus(links[1]);

    expect(mockPrefetch).toHaveBeenCalledTimes(1);
  });

  it('stores changelog modal navigation entries in the shared modal interaction context', async () => {
    renderChangelogTimeline([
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
