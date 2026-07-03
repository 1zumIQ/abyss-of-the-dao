import { render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { CharacterData, CharacterRecord } from '../domain/character';
import { PORTRAIT_STORAGE_KEY } from '../domain/preferences';
import { GalleryClient } from './GalleryClient';
import { ModalInteractionProvider } from './ModalInteractionProvider';
import { UserPreferencesProvider } from './UserPreferencesProvider';

const replaceMock = jest.fn();
const pushMock = jest.fn();
const prefetchMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

jest.mock('./FilterPanel', () => ({
  FilterPanel: ({
    query,
    resultCount,
    totalCount,
    defaultPortraitVariant,
    onDefaultPortraitVariantChange,
    hasPortraitVariants,
    onResetFilters,
  }: {
    query: string;
    resultCount: number;
    totalCount: number;
    defaultPortraitVariant: 'male' | 'female';
    onDefaultPortraitVariantChange: (value: 'male' | 'female') => void;
    hasPortraitVariants: boolean;
    onResetFilters: () => void;
  }) => (
    <div
      data-testid="filter-panel"
      data-query={query}
      data-result-count={resultCount}
      data-total-count={totalCount}
    >
      <button
        type="button"
        data-testid="portrait-default-toggle"
        aria-pressed={defaultPortraitVariant === 'female'}
        disabled={!hasPortraitVariants}
        onClick={() => onDefaultPortraitVariantChange(defaultPortraitVariant === 'female' ? 'male' : 'female')}
      >
        ♂
      </button>
      <button id="toolbar-favorites-only" type="button">收藏</button>
      <button type="button" onClick={onResetFilters}>reset filters</button>
    </div>
  ),
  VersionControl: ({ version }: { version: string }) => (
    <div data-testid="version-control" data-version={version} />
  ),
}));

jest.mock('./VirtualizedCharacterGrid', () => ({
  VirtualizedCharacterGrid: ({
    characters,
    portraitVariant,
    getRouteTarget,
    onOpen,
  }: {
    characters: CharacterRecord[];
    portraitVariant?: 'male' | 'female';
    getRouteTarget?: (character: CharacterRecord) => { href: string; displayPath?: string };
    onOpen: (character: CharacterRecord) => void;
  }) => (
    <ul data-testid="character-grid" data-portrait-variant={portraitVariant}>
      {characters.map((character) => (
        <li key={character.id}>
          <button
            type="button"
            data-testid={`open-${character.name}`}
            data-href={getRouteTarget?.(character).href}
            data-display-path={getRouteTarget?.(character).displayPath}
            onClick={() => onOpen(character)}
          >
            {character.name}
          </button>
        </li>
      ))}
    </ul>
  ),
}));

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '',
  personality: '',
  ability: '空明幻体',
  deeds: '',
  rawText: '相关人物：乔梦玉',
  image: 'lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  affiliation: '阵天宗',
  gender: '男',
  world: '玄天界',
  realm: '化神期',
  realmTier: '化神期',
  rawText: '乔梦玉',
  image: 'qiao.png',
} satisfies CharacterRecord;

const han = {
  ...qiao,
  id: 3,
  name: '韩立',
  aliases: [],
  gender: '男',
  affiliation: '阵天宗',
  rawText: '韩立',
  image: 'han-male.webp',
  imageThumb: 'han-male-thumb.webp',
  portraitVariants: {
    female: {
      image: 'han-female.webp',
      imageThumb: 'han-female-thumb.webp',
      imageSize: { width: 900, height: 1300 },
      imageThumbSize: { width: 180, height: 260 },
    },
  },
} satisfies CharacterRecord;

const data = {
  schemaVersion: 2,
  sourceVersion: 'v51',
  generatedAt: '2026-07-02T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 3,
    imageCount: 3,
    excludedEntries: 0,
    namelessCount: 0,
    missingGenderCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [lin, qiao, han],
} satisfies CharacterData;

function renderGallery(backgroundSearch?: string) {
  return render(
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion="v51">
        <ModalInteractionProvider
          initialState={{
            variant: 'gallery',
            backgroundSearch,
            navigationVersion: 'v51',
            navigationEntries: [],
          }}
        >
          <GalleryClient initialData={data} initialVersion="v51" />
        </ModalInteractionProvider>
      </UserPreferencesProvider>
    </NuqsAdapter>,
  );
}

describe('GalleryClient', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('keeps filtering from preserved modal background search on canonical detail URLs', async () => {
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97');

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-result-count', '1');
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-total-count', '3');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
  });

  it('applies the global female portrait default to gallery route targets without changing the gallery URL', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-portrait-variant', 'female');
    });

    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-href',
      '/v51/modal/v51/characters/%E9%9F%A9%E7%AB%8B',
    );
    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-display-path',
      '/v51/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
    );
    expect(window.location.search).not.toContain('portrait');
  });

  it('keeps portrait default outside reset filters', async () => {
    const user = userEvent.setup();

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'false');
    });

    await user.click(screen.getByTestId('portrait-default-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByRole('button', { name: 'reset filters' }));

    expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(JSON.parse(window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? 'null')).toBe('female');
    expect(window.location.search).not.toContain('portrait');
  });

  it('delegates route, filter, and pending-share orchestration to focused gallery hooks', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/GalleryClient.tsx'), 'utf8');

    expect(source).toContain("from './gallery/useGalleryFilters'");
    expect(source).toContain("from './gallery/useGalleryModalOpening'");
    expect(source).toContain("from './gallery/useSharePendingModalTarget'");
    expect(source).not.toContain('function useQueryStateSet');
    expect(source).not.toContain('function characterNameFromPath');
    expect(source).not.toContain('function loreTitleFromPath');
    expect(source).not.toContain('function characterPathWithPortrait');
    expect(source).not.toContain('function modalOpeningImageSize');
  });
});
