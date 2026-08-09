import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ModalCharacterRouteView } from './ModalCharacterRouteView';
import { ModalInteractionProvider } from '../client/ModalInteractionProvider';

const useWikiCatalogAssetDataMock = vi.hoisted(() => vi.fn());
const characterMutate = vi.hoisted(() => vi.fn());
const linksMutate = vi.hoisted(() => vi.fn());

vi.mock('@/modules/catalog/client-data/client', () => ({
  useWikiCatalogAssetData: useWikiCatalogAssetDataMock,
}));
vi.mock('@/modules/catalog/modal/client', () => ({
  ModalBackdrop: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  useModalRouteSession: () => ({
    closeModal: vi.fn(),
    isOpeningCancelled: false,
  }),
}));
vi.mock('@/modules/catalog/modal/loading', () => ({
  CharacterModalLoadingState: ({ label }: { label: string }) => (
    <div role="dialog" aria-label={label} aria-busy="true" />
  ),
}));
vi.mock('./CharacterModalShell', async () => {
  const { SearchHighlightedText } = await import('@/shared/ui/SearchHighlight');
  return {
    CharacterModalShell: ({ character }: { character: { name: string } }) => (
      <div role="dialog" aria-label={character.name}>
        人物详情
        <SearchHighlightedText text={character.name} />
      </div>
    ),
    MissingCharacterModalShell: ({ name }: { name: string }) => (
      <div role="dialog" aria-label={name}>版本缺失</div>
    ),
  };
});

const identity = {
  sourceVersion: 'v53' as const,
  generatedAt: '2026-08-07T15:34:40.000Z',
  revision: `sha256:${'a'.repeat(64)}` as const,
};
const foundData = {
  kind: 'found' as const,
  canonicalName: '林若悠',
  characterAsset: { pathname: '/character.json', identity },
  linksAsset: { pathname: '/links.json', identity },
};

beforeEach(() => {
  window.history.replaceState(null, '', '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  useWikiCatalogAssetDataMock.mockReset();
  characterMutate.mockReset();
  linksMutate.mockReset();
});

describe('modal character static asset route view', () => {
  it('starts both immutable resources while showing the route loading shell', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: characterMutate })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });

    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    expect(screen.getByRole('dialog', { name: '林若悠' })).toHaveAttribute('aria-busy', 'true');
    expect(useWikiCatalogAssetDataMock).toHaveBeenCalledTimes(2);
    expect(useWikiCatalogAssetDataMock.mock.calls.map((call) => call[0])).toEqual([
      '/character.json',
      '/links.json',
    ]);
  });

  it('renders validated projections and retries both resources after failure', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          generatedAt: identity.generatedAt,
          character: { name: '林若悠' },
          versionsWithCharacter: ['v53'],
        },
        error: undefined,
        mutate: characterMutate,
      })
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          generatedAt: identity.generatedAt,
          charactersForNavigation: [],
          loreEntriesForLinks: [],
        },
        error: undefined,
        mutate: linksMutate,
      });

    const { unmount } = render(
      <ModalCharacterRouteView version="v53" data={foundData} />,
    );
    expect(screen.getByRole('dialog', { name: '林若悠' })).toHaveTextContent('人物详情');
    unmount();

    useWikiCatalogAssetDataMock.mockReset();
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: undefined,
        error: new Error('offline'),
        mutate: characterMutate,
      })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    fireEvent.click(screen.getByRole('button', { name: '重新加载人物详情' }));
    expect(characterMutate).toHaveBeenCalledOnce();
    expect(linksMutate).toHaveBeenCalledOnce();
  });

  it('passes the retained Gallery query into canonical modal content', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          generatedAt: identity.generatedAt,
          character: { name: '林若悠' },
          versionsWithCharacter: ['v53'],
        },
        error: undefined,
        mutate: characterMutate,
      })
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          generatedAt: identity.generatedAt,
          charactersForNavigation: [],
          loreEntriesForLinks: [],
        },
        error: undefined,
        mutate: linksMutate,
      });

    const { container } = render(
      <ModalInteractionProvider initialState={{ backgroundSearch: '?q=%E6%9E%97' }}>
        <ModalCharacterRouteView version="v53" data={foundData} />
      </ModalInteractionProvider>,
    );

    expect(container.querySelector('.c-search-highlight')).toHaveTextContent('林');
    expect(window.location.search).toBe('');
  });
});
