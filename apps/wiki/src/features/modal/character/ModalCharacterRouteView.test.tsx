import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ModalCharacterRouteView } from "./ModalCharacterRouteView";
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import type { WikiCatalogDataError } from '@/shared/catalog/http';

const useWikiCatalogAssetDataMock = vi.hoisted(() => vi.fn());
const characterMutate = vi.hoisted(() => vi.fn());
const linksMutate = vi.hoisted(() => vi.fn());
const refreshMock = vi.hoisted(() => vi.fn());

vi.mock('@/shared/catalog/use-wiki-catalog-data', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/catalog/use-wiki-catalog-data')>(),
  useWikiCatalogAssetData: useWikiCatalogAssetDataMock,
}));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    useRouter: () => ({ refresh: refreshMock }),
  });
});
vi.mock('@/features/modal/navigation/useModalRouteSession', () => ({
  useModalRouteSession: () => ({
    closeModal: vi.fn(),
    isOpeningCancelled: false,
  }),
}));
vi.mock("@/features/modal/loading/ModalLoadingStates", () => ({
  CharacterModalLoadingState: ({ label }: { label: string }) => (
    <div role="dialog" aria-label={label} aria-busy="true" />
  ),
}));
vi.mock("./CharacterModalShell", async () => {
  const { SearchHighlightedText } = await import("@/shared/search/SearchHighlight");
  return {
    CharacterModalShell: ({ entry: { character } }: { entry: { character: { name: string } } }) => (
      <div role="dialog" aria-label={character.name}>
        Character details
        <SearchHighlightedText text={character.name} />
      </div>
    ),
    MissingCharacterModalShell: ({ name }: { name: string }) => (
      <div role="dialog" aria-label={name}>Version missing</div>
    ),
  };
});

const digest = 'a'.repeat(64);
const characterAssetPathname = `/_daoyuan/catalog-modal/v53/characters/2.${digest}.json`;
const linksAssetPathname = `/_daoyuan/catalog-modal/v53/links.${digest}.json`;
const identity = {
  sourceVersion: 'v53' as const,
  revision: `sha256:${digest}` as const,
};
const foundData = {
  kind: 'found' as const,
  canonicalName: '林若悠',
  characterAsset: { pathname: characterAssetPathname, identity },
  linksAsset: { pathname: linksAssetPathname, identity },
};

function catalogDataError(
  kind: WikiCatalogDataError['kind'],
  status: number | null,
): WikiCatalogDataError {
  return Object.assign(new Error('sensitive response detail'), { kind, status });
}

beforeEach(() => {
  window.history.replaceState(null, '', '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  useWikiCatalogAssetDataMock.mockReset();
  characterMutate.mockReset();
  linksMutate.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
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
      characterAssetPathname,
      linksAssetPathname,
    ]);
  });

  it('renders validated projections', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          character: { name: '林若悠' },
          versionsWithCharacter: ['v53'],
        },
        error: undefined,
        mutate: characterMutate,
      })
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          charactersForNavigation: [],
          loreEntriesForLinks: [],
        },
        error: undefined,
        mutate: linksMutate,
      });

    render(<ModalCharacterRouteView version="v53" data={foundData} />);
    expect(screen.getByRole('dialog', { name: '林若悠' })).toHaveTextContent("Character details");
  });

  it('refreshes the current route for a missing character asset and reports safe context', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: undefined,
        error: catalogDataError('http', 404),
        mutate: characterMutate,
      })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    // A 404 shows that the asset is missing, not that it is older.
    expect(screen.getByRole('alert')).toHaveTextContent('These details were not found at the address this page expected.');
    expect(screen.getByRole('alert')).not.toHaveTextContent(/older/u);
    fireEvent.click(screen.getByRole('button', { name: "Reload character details" }));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(characterMutate).not.toHaveBeenCalled();
    expect(linksMutate).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('catalog_asset_read failed'),
        expect.objectContaining({ message: 'sensitive response detail' }),
        {
          code: 'WIKI_CATALOG_ASSET_REQUEST_FAILED',
          resource: 'character',
          version: 'v53',
          kind: 'http',
          status: 404,
          pathname: characterAssetPathname,
        },
      );
    });
  });

  it('refreshes the current route for a published asset whose pinned revision is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pinned = `/api/v1/catalog/modal/links/${'b'.repeat(64)}/v53.${digest}.json`;
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: characterMutate })
      .mockReturnValueOnce({ data: undefined, error: catalogDataError('http', 410), mutate: linksMutate });
    render(<ModalCharacterRouteView
      version="v53"
      data={{ ...foundData, linksAsset: { pathname: pinned, identity } }}
    />);

    expect(screen.getByRole('alert')).toHaveTextContent('These details were not found at the address this page expected.');
    fireEvent.click(screen.getByRole('button', { name: "Reload character details" }));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(linksMutate).not.toHaveBeenCalled();
  });

  it('retries both resources for other failures and preserves links diagnostics', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: characterMutate })
      .mockReturnValueOnce({
        data: undefined,
        error: catalogDataError('decode', 200),
        mutate: linksMutate,
      });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    fireEvent.click(screen.getByRole('button', { name: "Reload character details" }));
    expect(characterMutate).toHaveBeenCalledOnce();
    expect(linksMutate).toHaveBeenCalledOnce();
    expect(refreshMock).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('catalog_asset_read failed'),
        expect.objectContaining({ message: 'sensitive response detail' }),
        {
          code: 'WIKI_CATALOG_ASSET_REQUEST_FAILED',
          resource: 'links',
          version: 'v53',
          kind: 'decode',
          status: 200,
          pathname: linksAssetPathname,
        },
      );
    });
  });

  it('names the failure reason and copies the ID its report uses', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({ data: undefined, error: catalogDataError('decode', 200), mutate: characterMutate })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    expect(screen.getByRole('alert')).toHaveTextContent('The details that arrived could not be read. Try again later.');
    // Diagnostics sit below the panel's actions, in the shared disclosure.
    fireEvent.click(screen.getByText('Diagnostics'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy diagnostics' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const report = String(writeText.mock.calls[0]?.[0]);
    expect(report).toContain('Operation: catalog_asset_read');
    expect(report).toContain('Reason: decode');
    expect(report).not.toContain('sensitive response detail');
    const reportedId = /Diagnostic ID: (\S+)/u.exec(report)?.[1];
    await waitFor(() => expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining(`(${reportedId})`),
      expect.anything(),
      expect.anything(),
    ));
  });

  it('passes the retained Gallery query into canonical modal content', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          character: { name: '林若悠' },
          versionsWithCharacter: ['v53'],
        },
        error: undefined,
        mutate: characterMutate,
      })
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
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

    expect(container.querySelector('mark')).toHaveTextContent('林');
    expect(window.location.search).toBe('');
  });
});
