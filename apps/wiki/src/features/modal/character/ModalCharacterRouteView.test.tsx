import { messages as modalCopy } from '@/features/modal/messages';
import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { setWikiClientRemoteReporter, type WikiClientFailure } from '@daoyuan/wiki-observability/client';

import { ModalCharacterRouteView } from "./ModalCharacterRouteView";
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { WikiCatalogDataError } from '@/shared/catalog/http';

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
    CharacterModalShell: ({ entry: { character }, linksNotice }: { entry: { character: { name: string } }; linksNotice?: ReactNode }) => (
      <div role="dialog" aria-label={character.name}>
        Character details
        <SearchHighlightedText text={character.name} />
        {linksNotice}
      </div>
    ),
    MissingCharacterModalShell: ({ name }: { name: string }) => (
      <div role="dialog" aria-label={name}>Version missing</div>
    ),
  };
});

const digest = 'a'.repeat(64);
const characterAssetPathname = `/api/v1/catalog/modal/builtin-characters/v53/2.${digest}.json`;
const linksAssetPathname = `/api/v1/catalog/modal/links/${'d'.repeat(64)}/v53.${digest}.json`;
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

const loadedCharacter = {
  data: { sourceVersion: 'v53', character: { name: '林若悠' }, versionsWithCharacter: ['v53'] },
  error: undefined,
  mutate: characterMutate,
};

function catalogDataError(
  reason: WikiCatalogDataError['reason'],
  status: number | null,
): WikiCatalogDataError {
  return new WikiCatalogDataError(reason, 'sensitive response detail', status);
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

  it('keeps the character visible and mounted while the version links arrive', () => {
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce(loadedCharacter)
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    const view = render(<ModalCharacterRouteView version="v53" data={foundData} />);
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    expect(dialog).toHaveTextContent('Character details');
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce(loadedCharacter)
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          charactersForNavigation: [],
          loreEntriesForLinks: [],
        },
        error: undefined,
        mutate: linksMutate,
      });

    view.rerender(<ModalCharacterRouteView version="v53" data={foundData} />);
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBe(dialog);
  });

  it('refreshes the current route for a missing character asset and reports safe context', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({
        data: undefined,
        error: catalogDataError('http-status', 404),
        mutate: characterMutate,
      })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    // A 404 shows that the asset is missing, not that it is older.
    expect(screen.getByRole('alert')).toHaveTextContent('Details not found.');
    expect(screen.getByRole('alert')).not.toHaveTextContent(/older/u);
    fireEvent.click(screen.getByRole('button', { name: "Reload" }));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(characterMutate).not.toHaveBeenCalled();
    expect(linksMutate).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('catalog_asset_read failed'),
        expect.objectContaining({ message: 'sensitive response detail' }),
        {
          resource: 'character',
          version: 'v53',
          httpStatus: 404,
          pathname: characterAssetPathname,
        },
      );
    });
  });

  it('refreshes the current route for a published asset whose pinned revision is gone', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pinned = `/api/v1/catalog/modal/links/${'b'.repeat(64)}/v53.${digest}.json`;
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce(loadedCharacter)
      .mockReturnValueOnce({ data: undefined, error: catalogDataError('http-status', 410), mutate: linksMutate });
    render(<ModalCharacterRouteView
      version="v53"
      data={{ ...foundData, linksAsset: { pathname: pinned, identity } }}
    />);

    expect(screen.getByRole('alert')).toHaveTextContent(modalCopy.en.characterLinksFailed);
    fireEvent.click(screen.getByRole('button', { name: "Reload" }));
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(linksMutate).not.toHaveBeenCalled();
  });

  it.each([
    { linksStatus: 503, validating: false, characters: 1, links: 1, refreshes: 0 },
    { linksStatus: 503, validating: true, characters: 1, links: 0, refreshes: 0 },
    { linksStatus: 410, validating: false, characters: 0, links: 0, refreshes: 1 },
  ])('recovers both failed assets in one action with links $linksStatus and validating=$validating', ({
    linksStatus, validating, characters, links, refreshes,
  }) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    useWikiCatalogAssetDataMock
      .mockReturnValueOnce({ error: catalogDataError('http-status', 503), mutate: characterMutate })
      .mockReturnValueOnce({ error: catalogDataError('http-status', linksStatus), isValidating: validating, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    fireEvent.click(screen.getByRole('button', { name: modalCopy.en.reloadCharacterDetails }));
    expect(characterMutate).toHaveBeenCalledTimes(characters);
    expect(linksMutate).toHaveBeenCalledTimes(links);
    expect(refreshMock).toHaveBeenCalledTimes(refreshes);
  });

  it('retries only the failed links and preserves links diagnostics', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    useWikiCatalogAssetDataMock
      .mockReturnValueOnce(loadedCharacter)
      .mockReturnValueOnce({
        data: undefined,
        error: catalogDataError('response-incompatible', 200),
        mutate: linksMutate,
      });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    fireEvent.click(screen.getByRole('button', { name: "Reload" }));
    expect(characterMutate).not.toHaveBeenCalled();
    expect(linksMutate).toHaveBeenCalledOnce();
    expect(refreshMock).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        expect.stringContaining('catalog_asset_read failed'),
        expect.objectContaining({ message: 'sensitive response detail' }),
        {
          resource: 'links',
          version: 'v53',
          httpStatus: 200,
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
      .mockReturnValueOnce({ data: undefined, error: catalogDataError('response-incompatible', 200), mutate: characterMutate })
      .mockReturnValueOnce({ data: undefined, error: undefined, mutate: linksMutate });
    render(<ModalCharacterRouteView version="v53" data={foundData} />);

    expect(screen.getByRole('alert')).toHaveTextContent(modalCopy.en.characterDetailsUnreadable);
    // Diagnostics sit below the panel's actions, in the shared disclosure.
    fireEvent.click(screen.getByText(diagnosticsMessages.en.diagnostics));
    fireEvent.click(screen.getByRole('button', { name: diagnosticsMessages.en.copyDiagnostics }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const report = String(writeText.mock.calls[0]?.[0]);
    expect(report).toContain('Operation: catalog_asset_read');
    expect(report).toContain('Reason: response-incompatible');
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
      .mockReturnValueOnce(loadedCharacter)
      .mockReturnValueOnce({
        data: {
          sourceVersion: 'v53',
          charactersForNavigation: [],
          loreEntriesForLinks: [],
        },
        error: undefined,
        mutate: linksMutate,
      });

    render(
      <ModalInteractionProvider initialState={{ backgroundSearch: '?q=%E6%9E%97' }}>
        <ModalCharacterRouteView version="v53" data={foundData} />
      </ModalInteractionProvider>,
    );

    expect(screen.getByRole('mark')).toHaveTextContent('林');
    expect(window.location.search).toBe('');
  });

  describe('copied report and per-failure send', () => {
    const diagnosticsCopy = {
      summary: diagnosticsMessages.en.diagnostics,
      sendAutomatically: diagnosticsUploadMessages.en.sendAutomatically,
      copy: diagnosticsMessages.en.copyDiagnostics,
    } as const;
    const serverFailureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const rayId = '8f2a1b3c4d5e6f70-SJC';
    const reporter = createFakeBrowserFailureReporter<WikiClientFailure>();

    beforeAll(() => { setWikiClientRemoteReporter(reporter); });
    beforeEach(() => {
      // Until the user opts in, the installed reporter captures nothing.
      reporter.settleAs('not-captured');
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
    });

    function failCharacterAsset(error: WikiCatalogDataError) {
      useWikiCatalogAssetDataMock.mockImplementation((pathname: string) => ({
        data: undefined,
        error: pathname === characterAssetPathname ? error : undefined,
        mutate: pathname === characterAssetPathname ? characterMutate : linksMutate,
      }));
    }

    function serverFailure(): WikiCatalogDataError {
      return Object.assign(new WikiCatalogDataError('http-status', 'sensitive response detail', 503), {
        failureId: serverFailureId,
        requestId: rayId,
      });
    }

    async function copyReport(): Promise<string> {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
      fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));
      fireEvent.click(screen.getByRole('button', { name: diagnosticsCopy.copy }));
      await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
      return String(writeText.mock.calls[0]?.[0]);
    }

    it('copies the canonical report with the response references and no response detail', async () => {
      failCharacterAsset(serverFailure());
      render(<ModalCharacterRouteView version="v53" data={foundData} />);

      const report = await copyReport();

      expect(report.split('\n')).toEqual(expect.arrayContaining([
        // The browser reports under the server record's ID, so one search finds both.
        `Diagnostic ID: ${serverFailureId}`,
        'App: wiki',
        'Operation: catalog_asset_read',
        'Stage: rejected',
        'Reason: http-status',
        'HTTP status: 503',
        `Ray ID: ${rayId}`,
        'Resource: character',
        'Version: v53',
      ]));
      expect(report).not.toContain('sensitive response detail');
    });

    it('sends the failure under its copied ID when the user turns diagnostics on', async () => {
      failCharacterAsset(serverFailure());
      render(<DiagnosticsUploadAvailability available>
        <ModalCharacterRouteView version="v53" data={foundData} />
      </DiagnosticsUploadAvailability>);
      const reference = /^Diagnostic ID: (\S+)$/mu.exec(await copyReport())?.[1];

      reporter.settleAs('accepted');
      await act(async () => { fireEvent.click(screen.getByRole('switch', { name: diagnosticsCopy.sendAutomatically })); });

      await waitFor(() => expect(reporter.reports.at(-1)?.failure).toMatchObject({
        failureId: reference,
        operation: 'catalog_asset_read',
        httpStatus: 503,
        details: { resource: 'character' },
      }));
    });

    it('offers no switch when the deployment cannot report', () => {
      failCharacterAsset(serverFailure());
      render(<DiagnosticsUploadAvailability available={false}>
        <ModalCharacterRouteView version="v53" data={foundData} />
      </DiagnosticsUploadAvailability>);
      fireEvent.click(screen.getByText(diagnosticsCopy.summary, { selector: 'summary' }));

      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: diagnosticsCopy.copy })).toBeEnabled();
    });
  });
});
