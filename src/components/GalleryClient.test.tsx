import { render, screen, waitFor } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { CharacterData, CharacterRecord } from '../domain/character';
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
  FilterPanel: ({ query, resultCount, totalCount }: { query: string; resultCount: number; totalCount: number }) => (
    <div
      data-testid="filter-panel"
      data-query={query}
      data-result-count={resultCount}
      data-total-count={totalCount}
    />
  ),
  VersionControl: ({ version }: { version: string }) => (
    <div data-testid="version-control" data-version={version} />
  ),
}));

jest.mock('./VirtualizedCharacterGrid', () => ({
  VirtualizedCharacterGrid: ({ characters }: { characters: CharacterRecord[] }) => (
    <ul data-testid="character-grid">
      {characters.map((character) => (
        <li key={character.id}>{character.name}</li>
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

const data = {
  schemaVersion: 2,
  sourceVersion: 'v51',
  generatedAt: '2026-07-02T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 2,
    imageCount: 2,
    excludedEntries: 0,
    namelessCount: 0,
    missingGenderCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [lin, qiao],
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
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-total-count', '2');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
  });
});
