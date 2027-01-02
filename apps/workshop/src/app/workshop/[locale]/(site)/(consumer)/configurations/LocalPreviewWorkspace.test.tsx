import { tavernSnapshotMessages } from '@daoyuan/previewer/workshop/panel/tavern-snapshot-messages';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import {
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV1,
  verifyRegistryIndexCanonicalBytes,
} from '@daoyuan/domain/registry/snapshot';
import { createPreviewContextFixture, previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';
import {
  presentWorkshopPreviewUiMessage,
  type WorkshopPreviewUiMessage,
} from '@daoyuan/previewer/workshop/session/failure-messages';
import { presentWorkshopRegistryFailure } from '@daoyuan/registry/ui/client/registry-failure-presentation';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/empty-projection';
import { createLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model/projection';
import type { WorkshopPreviewWorkerViewState } from '@daoyuan/previewer/worker/protocol';

import { WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { WorkshopMobileShell } from '@daoyuan/workshop-client/shell/WorkshopMobileShell';
import {
  translate,
  type LocalizedMessages,
  type MessageParameters,
} from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import { messages as applicationMessages } from '@/app/workshop/_lib/application-messages';
import { buildWorkshopSiteNavigation } from '../../_components/site-navigation';
import { messages as siteNavigationMessages } from '../../_components/site-navigation-messages';
import { LocalPreviewWorkspaceView } from './LocalPreviewWorkspace';
import { getLocalPreviewDiagnosticOverlayCopy } from '@daoyuan/previewer/ui/components/diagnostic-copy';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

function catalog<Key extends string>(messages: LocalizedMessages<Key>) {
  return (key: Key, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);
}
const page = catalog(applicationMessages);
const ui = catalog(uiMessages);
const workbench = catalog(configurationWorkbenchMessages);
const panel = catalog(localPreviewMessages);
const workspace = catalog(localPreviewWorkspaceMessages);
const explorer = catalog(localPreviewExplorerMessages);
const failure = (message: WorkshopPreviewUiMessage) => (
  presentWorkshopPreviewUiMessage(message, 'en', presentWorkshopRegistryFailure)
);

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}
function startsWith(text: string): RegExp {
  return new RegExp(`^${literal(text)}`, 'u');
}
const [searchBefore = '', searchAfter = ''] = workbench('phone.search', { count: '\u0000' }).split('\u0000');
/** The phone's find row, whatever the item count. */
const phoneSearch = new RegExp(`^${literal(searchBefore)}\\d+${literal(searchAfter)}$`, 'u');
const selectJsonFile = workspace('select_json_file');
const noFileSelected = workspace('no_file_selected');
const configurationMap = workbench('map.label');

/** The session analysis's own copy, as the command bar and Checks tab word it. */
function cardVerdict(state: WorkshopPreviewWorkerViewState) {
  return getLocalPreviewDiagnosticOverlayCopy(
    state.projection.overlay,
    state.analysis,
    (key, params) => translate(localPreviewGraphMessages, 'en', key, params),
  );
}

/** Pretends this Workshop surface lives inside a parent Tavern iframe for the rest of the test. */
function embedInTavern(): void {
  const originalParent = Object.getOwnPropertyDescriptor(window, 'parent');
  Object.defineProperty(window, 'parent', { configurable: true, value: { postMessage: vi.fn() } });
  onTestFinished(() => {
    if (originalParent) Object.defineProperty(window, 'parent', originalParent);
    else Reflect.deleteProperty(window, 'parent');
  });
}

const configurationNavigation = buildWorkshopSiteNavigation(
  '/workshop/configurations',
  'independent',
  (key) => translate(siteNavigationMessages, 'en', key),
);

import { ToastProvider } from '@daoyuan/ui/toast';

const clock = installEffectTestClock();

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, {
  wrapper: ({ children }) => <clock.Provider><ToastProvider>{children}</ToastProvider></clock.Provider>,
});

/** The selected item's detail settles: this UI fixture supplies none, so the detail says it is unavailable. */
async function selectedDetailSettles(): Promise<void> {
  expect(await screen.findAllByText(startsWith(explorer('details_could_not_be_loaded')))).not.toHaveLength(0);
}

const selectedPackageId = 'dlc:daoyuan.winter';
const selectedVersion = '2.0.0';

const INITIAL_STATE = previewViewStateSchema.parse({
  analysis: {
    status: 'no-verdict',
    verdict: null,
    reason: 'pending-card-context',
  },
  readOnly: false,
  card: null,
  baseline: 0,
  undoDepth: 0,
  closure: null,
  transition: 'registry-ready',
  packageIntentDirection: null,
  projection: createEmptyLocalPreviewProjectionV1(),
});

async function createCardState(): Promise<WorkshopPreviewWorkerViewState> {
  const index = registryIndexWireSchemaV1.parse({
    schemaVersion: 1,
    cardManifests: [],
    packages: [{
      packageId: selectedPackageId,
      type: 'dlc',
      availability: 'available',
      publisher: null,
      releases: [{
        version: selectedVersion,
        availability: 'available',
        displayName: '冬日扩展',
        summary: '冬日扩展测试版本',
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
        counts: {
          dependencies: 1,
          conflicts: 0,
          worldbookEntries: 1,
          characterEntries: 0,
          regexEntries: 0,
          styles: 0,
          assets: 0,
        },
        artifact: {
          sha256: 'a'.repeat(64),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        thumbnail: null,
        releaseDocument: {
          pathname: 'packages/01890d57-02d8-7cc1-98a1-123456789ab1'
            + `/releases/${selectedVersion}/release-document.json`,
          sha256: 'b'.repeat(64),
          byteLength: 1_024,
          mediaType: 'application/json',
        },
      }],
    }],
  });
  const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, index);
  const pinnedIndex = await verifyRegistryIndexCanonicalBytes(encoded.bytes);
  const projection = createLocalPreviewProjectionV1({
    registryIndex: pinnedIndex,
    actual: null,
    closure: null,
    packageContent: new Map(),
    packageIntents: new Map([[selectedPackageId, {
      operation: 'pin',
      version: selectedVersion,
    }]]),
    checking: false,
    readOnly: false,
    tavernInstallationPackageIds: null,
    missingActualReason: 'pending-card-context',
  });
  return previewViewStateSchema.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
    },
    readOnly: false,
    card: {
      status: 'exact',
      coverage: 'partial',
      coreVersion: '5.2.0',
      managedEntries: {
        exact: 7,
        modified: 2,
        unverified: 0,
        ambiguous: 1,
        unmatched: 0,
      },
      diagnostics: [],
    },
    baseline: 0,
    undoDepth: 1,
    closure: null,
    transition: 'intent-updated',
    packageIntentDirection: null,
    projection,
  });
}

let cardState: WorkshopPreviewWorkerViewState;

function createPreview(state = INITIAL_STATE) {
  const value = createPreviewContextFixture(state, {
    presentMessage: (message, locale) => presentWorkshopPreviewUiMessage(message, locale, presentWorkshopRegistryFailure),
    registry: { status: 'available', error: null },
  });
  return { actions: value.actions, value };
}

const READY_BRIDGE = { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true } as const;

/** A read card whose save waits for confirmation. */
function prepared(preview: WorkshopPreviewContextValue): WorkshopPreviewContextValue {
  return { ...preview, tavern: {
    bridge: READY_BRIDGE, snapshotAvailable: true,
    operation: { status: 'prepared', preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) } },
  } };
}

describe('LocalPreviewWorkspace', () => {
  beforeAll(async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => undefined)));
    cardState = await createCardState();
  });

  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => vi.clearAllMocks());

  it('starts the shared session once across rerenders', async () => {
    const preview = createPreview({ ...INITIAL_STATE, analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' } });
    const rendered = renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    await waitFor(() => {
      expect(preview.actions.start).toHaveBeenCalledTimes(1);
    });
    rendered.rerender(<LocalPreviewWorkspaceView preview={preview.value} />);
    expect(preview.actions.start).toHaveBeenCalledTimes(1);
  });

  it('leaves a session the directory already started alone, so its prepared save stays', () => {
    const preview = prepared(createPreview(cardState).value);
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview} />);
    expect(preview.actions.start).not.toHaveBeenCalled();
  });

  it('starts as an anonymous in-memory file shell without saved configuration UI', () => {
    const preview = createPreview();
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.getByLabelText(selectJsonFile)).toBeEnabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // The file's format sits in the status line beside the title, not behind a help hint.
    expect(screen.getAllByRole('button', { name: startsWith(ui('viewHelpFor', { label: '' })) })).toHaveLength(1);
    expect(screen.getAllByText(workspace('sillytavern_character_card_json_up_to_16_mib')).length).toBeGreaterThan(0);
    // Before a card the map says what to select, and the inspector rests on Details.
    expect(screen.getByRole('heading', { name: workbench('map.empty.title') })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: workbench('inspector.details') })).toHaveAttribute('aria-selected', 'true');
  });

  it('explains the configuration page from its help hint', async () => {
    const preview = createPreview();
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    const configurationHelp = screen.getByRole('button', {
      name: ui('viewHelpFor', { label: page('localpreviewpageheader.configuration') }),
    });
    act(() => {
      configurationHelp.focus();
    });
    expect(await screen.findByRole('tooltip'))
      .toHaveTextContent(page('localpreviewpageheader.selectACharacterCardToViewInstalledContentAnd'));
  });

  it('uses one accessible page heading without nesting another main landmark', () => {
    const preview = createPreview();
    renderWithNotices(
      <main>
        <LocalPreviewWorkspaceView preview={preview.value} />
      </main>,
    );

    const title = page('localpreviewpageheader.configuration');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('shows the Registry’s and the action’s failures as separate warnings', () => {
    const preview = createPreview();
    const registryFailure = { kind: 'registry', reason: 'INDEX_INTEGRITY_INVALID' } as const;
    const actionFailure = { kind: 'text', key: 'checkEngineFailed' } as const;
    const degradedPreview = {
      ...preview.value,
      registry: {
        status: 'unavailable' as const,
        error: {
          code: 'registry-unavailable' as const,
          category: 'registry' as const,
          message: registryFailure,
          retryable: true,
          stage: 'registry-load' as const,
        },
      },
      actionError: {
        code: 'check-engine-failed' as const,
        category: 'resolver' as const,
        message: actionFailure,
        retryable: true,
        stage: 'worker-runtime' as const,
      },
    } satisfies WorkshopPreviewContextValue;

    renderWithNotices(<LocalPreviewWorkspaceView preview={degradedPreview} />);

    const alerts = screen.getAllByRole('alert').map(({ textContent }) => textContent);
    expect(alerts).toEqual(expect.arrayContaining([
      expect.stringContaining(failure(registryFailure)), expect.stringContaining(failure(actionFailure)),
    ]));
    expect(alerts).toHaveLength(2);
  });

  it('passes the selected File directly to the shared local session', async () => {
    const preview = createPreview();
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);
    const input = screen.getByLabelText(selectJsonFile);
    const file = new File(['{}'], '桃幽.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: { 0: file, length: 1, item: () => file },
    });

    fireEvent.change(input);

    await waitFor(() => {
      expect(preview.actions.importCardFile).toHaveBeenCalledWith(file);
    });
    expect(preview.actions.importCardFile).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('桃幽.json')).toBeInTheDocument();
  });

  it('clears visible file state on bfcache pagehide and fences a pending import', async () => {
    const preview = createPreview();
    let finishPendingImport!: (imported: boolean) => void;
    preview.actions.importCardFile
      .mockResolvedValueOnce(true)
      .mockImplementationOnce(() => new Promise<boolean>((resolve) => {
        finishPendingImport = resolve;
      }));
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);
    const input = screen.getByLabelText(selectJsonFile) as HTMLInputElement;
    const selectFile = (file: File) => {
      Object.defineProperty(input, 'files', {
        configurable: true,
        value: { 0: file, length: 1, item: () => file },
      });
      fireEvent.change(input);
    };

    selectFile(new File(['{}'], '桃幽.json', { type: 'application/json' }));
    expect(await screen.findByText('桃幽.json')).toBeInTheDocument();

    selectFile(new File(['{}'], '晚雪.json', { type: 'application/json' }));
    expect(await screen.findByLabelText(workspace('reading_locally'))).toBeDisabled();

    const pageHide = new Event('pagehide');
    Object.defineProperty(pageHide, 'persisted', { value: true });
    fireEvent(window, pageHide);

    expect(screen.getByText(noFileSelected)).toBeInTheDocument();
    expect(screen.queryByText('桃幽.json')).not.toBeInTheDocument();
    expect(input).toHaveValue('');

    await act(async () => {
      finishPendingImport(true);
      await Promise.resolve();
    });
    expect(screen.queryByText('晚雪.json')).not.toBeInTheDocument();
    expect(screen.getByText(noFileSelected)).toBeInTheDocument();
  });

  it('renders only the bounded Worker graph and diff without inventing a verdict', async () => {
    const preview = createPreview(cardState);
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    const map = await screen.findByRole('group', { name: configurationMap });
    expect(within(map).getByRole('button', { name: /^冬日扩展, DLC, / })).toBeInTheDocument();
    expect(screen.queryByText(panel('checks_passed'))).not.toBeInTheDocument();

    // Diagnostics and the diff are the inspector's Checks and Adjustments tabs; Checks sums the Worker's verdict.
    expect(within(screen.getByRole('tabpanel')).getAllByRole('status')[0]).toHaveTextContent(cardVerdict(cardState).title);
    fireEvent.click(screen.getByRole('tab', { name: startsWith(workbench('inspector.adjustments')) }));
    expect(await screen.findByText(startsWith(`${workspace('not_installed')} → v2.0.0`))).toBeInTheDocument();
    expect(screen.queryByText(workspace('no_adjustments_yet'))).not.toBeInTheDocument();
  });

  it('undoes through the shared session', async () => {
    const preview = createPreview(cardState);
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    await screen.findByRole('group', { name: configurationMap });

    fireEvent.click(screen.getByRole('button', {
      name: panel('undo_adjustment_value_undo_steps_available', { value1: cardState.undoDepth }),
    }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('disables file replacement and undo when the session becomes read-only', async () => {
    const preview = createPreview(previewViewStateSchema.parse({
      ...cardState,
      analysis: {
        status: 'no-verdict',
        verdict: null,
        reason: 'snapshot-expired',
      },
      readOnly: true,
    }));
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    await screen.findByRole('group', { name: configurationMap });

    expect(screen.getByLabelText(workspace('select_again_after_refreshing'))).toBeDisabled();
    expect(screen.getByRole('button', {
      name: panel('undo_adjustment_value_undo_steps_available', { value1: cardState.undoDepth }),
    })).toBeDisabled();
  });

  it('hides manual JSON import inside a Tavern iframe so the bridge path stays the single source of truth', () => {
    // The tavern-bridge client still can't talk to anyone in unit tests, but
    // the embed-mode switch flips the consumer UI to the Tavern bridge picker
    // and refuses to render the manual JSON file picker at the same time.
    embedInTavern();
    const preview = createPreview();
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    expect(screen.queryByLabelText(selectJsonFile)).not.toBeInTheDocument();
    expect(screen.queryByText(noFileSelected)).not.toBeInTheDocument();
    expect(screen.queryByText(workspace('sillytavern_character_card_json_up_to_16_mib'))).not.toBeInTheDocument();
  });

  it('uses the shared dismissible Tavern feedback without a duplicate page notice', () => {
    embedInTavern();
    const preview = createPreview();
    const tavernFailure = { kind: 'text', key: 'artifact.unavailable' } as const;
    renderWithNotices(<LocalPreviewWorkspaceView preview={{
      ...preview.value,
      tavern: {
        ...preview.value.tavern,
        operation: { status: 'failed', action: 'prepare', message: tavernFailure },
      },
    }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(failure(tavernFailure));
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(ui('close')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('time-shares the setup bar with the auto-resolve feedback', async () => {
    const preview = createPreview({
      ...cardState,
      projection: {
        ...cardState.projection,
        capabilities: { repair: true, tavernApply: null },
        graph: {
          ...cardState.projection.graph,
          verdict: {
            status: 'no-verdict' as const,
            verdict: null,
            reason: 'resolution-incomplete' as const,
            diagnosticCodes: [],
          },
        },
      },
    });
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    await screen.findByRole('group', { name: configurationMap });

    // The setup bar normally displays the picker detail row.
    const loadedDetail = workspace('loaded_replacing_the_file_resets_adjustments');
    expect(screen.getByText(loadedDetail)).toBeInTheDocument();

    // The command bar's, before the Checks note's own.
    fireEvent.click((await screen.findAllByRole('button', { name: panel('resolve_automatically') }))[0]!);

    // Feedback temporarily replaces the detail row without changing layout height, and says what it left to resolve.
    expect(await screen.findByText(panel('repair.appliedRemaining', { count: 1 }))).toBeInTheDocument();
    expect(screen.queryByText(loadedDetail)).not.toBeInTheDocument();
  });

  it('shows and clears auto-resolve feedback when Tavern has no idle detail', async () => {
    embedInTavern();
    const preview = createPreview({
      ...INITIAL_STATE,
      projection: {
        ...INITIAL_STATE.projection,
        capabilities: { repair: true, tavernApply: null },
      },
    });
    renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

    // Finish lazy canvas loading first so its dynamic-import updates do not escape act.
    await screen.findByRole(
      'heading',
      { level: 2, name: workbench('map.dependencies') },
      { timeout: 15_000 },
    );

    fireEvent.click(screen.getByRole('button', { name: panel('resolve_automatically') }));
    expect(await screen.findByText(panel('adjusted_automatically'))).toHaveAttribute('role', 'status');

    // The feedback clears on the virtual clock after its display interval.
    await clock.advance('5 seconds');
    expect(screen.queryByText(panel('adjusted_automatically'))).not.toBeInTheDocument();
  });

  it('renders the mobile file action in MobileShell and delegates click to the file input', async () => {
    const preview = createPreview();
    renderWithNotices(
      <WorkshopBrowserAuthProvider>
        <WorkshopMobileShell navigation={configurationNavigation}>
          <LocalPreviewWorkspaceView preview={preview.value} />
        </WorkshopMobileShell>
      </WorkshopBrowserAuthProvider>,
    );

    await screen.findByRole(
      'heading',
      { level: 2, name: workbench('map.dependencies') },
      { timeout: 15_000 },
    );

    // The dock's button; the empty canvas draws its own Select JSON file through the same input.
    const mobileButton = within(screen.getByRole('toolbar', { name: ui('pageActions') }))
      .getByRole('button', { name: selectJsonFile });

    const input = screen.getByLabelText<HTMLInputElement>(selectJsonFile, { selector: 'input[type="file"]' });
    const inputClickSpy = vi.spyOn(input, 'click');

    fireEvent.click(mobileButton);
    expect(inputClickSpy).toHaveBeenCalledTimes(1);
  });

  it('updates the mobile action button label and disabled state with session transitions', async () => {
    const preview = createPreview(previewViewStateSchema.parse({
      ...cardState,
      readOnly: true,
    }));
    renderWithNotices(
      <WorkshopBrowserAuthProvider>
        <WorkshopMobileShell navigation={configurationNavigation}>
          <LocalPreviewWorkspaceView preview={preview.value} />
        </WorkshopMobileShell>
      </WorkshopBrowserAuthProvider>,
    );

    await screen.findByRole('group', { name: configurationMap });

    const mobileButton = screen.getByRole('button', { name: workspace('select_again_after_refreshing') });
    expect(mobileButton).toBeDisabled();
  });

  describe('desktop workbench', () => {
    it('shows the command bar, browse rail and empty canvas before a card is read', () => {
      const preview = createPreview();
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      expect(screen.getByText(noFileSelected)).toBeInTheDocument();
      // Below 1440px the rail rests collapsed, with no control of its own: the top bar's toggle opens it.
      const rail = screen.getByRole('complementary', { name: workbench('rail.title') });
      expect(within(rail).queryByRole('heading', { name: workbench('rail.title') })).not.toBeInTheDocument();
      expect(within(rail).queryByRole('button', { name: /browse/iu })).not.toBeInTheDocument();
      // The phone page's find row is not drawn on the desktop.
      expect(screen.queryByRole('button', { name: phoneSearch })).not.toBeInTheDocument();
    });

    it('imports a JSON file dropped on the empty canvas', async () => {
      const preview = createPreview();
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      const zone = screen.getByRole('region', { name: workbench('map.empty.dropZone') });
      const card = new File(['{}'], '桃幽.json', { type: 'application/json' });
      await act(async () => {
        fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [card] } });
      });
      expect(preview.actions.importCardFile).toHaveBeenCalledWith(card);
    });

    it('puts Tavern’s task after the adjustment actions, in place of the file picker', () => {
      embedInTavern();
      const preview = createPreview(cardState);
      renderWithNotices(<LocalPreviewWorkspaceView preview={{
        ...preview.value,
        tavern: {
          bridge: READY_BRIDGE,
          operation: { status: 'idle' },
          snapshotAvailable: true,
        },
      }} />);
      expect(screen.queryByLabelText(selectJsonFile)).not.toBeInTheDocument();
      expect(screen.getByText(panel('tavern.read'))).toBeInTheDocument();
      expect(screen.getByText(panel('tavern.read.detail'))).toBeInTheDocument();
      const undo = screen.getByRole('button', {
        name: panel('undo_adjustment_value_undo_steps_available', { value1: cardState.undoDepth }),
      });
      const readAgain = screen.getByRole('button', { name: tavernSnapshotMessages.en.read_again });
      expect(undo.compareDocumentPosition(readAgain) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('opens the adjustments a prepared save would write from its notification', () => {
      embedInTavern();
      renderWithNotices(<LocalPreviewWorkspaceView preview={prepared(createPreview(cardState).value)} />);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: tavernSnapshotMessages.en.review_changes }));
      expect(screen.getByRole('tab', { name: startsWith(workbench('inspector.adjustments')) })).toHaveAttribute('aria-selected', 'true');
    });

    it('focuses a package from the overview map', async () => {
      const preview = createPreview(cardState);
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      const map = screen.getByRole('group', { name: configurationMap });
      fireEvent.click(within(map).getByRole('button', { name: /^冬日扩展, DLC, / }));
      const crumbs = screen.getByRole('heading', { level: 2, name: /冬日扩展/u });
      expect(within(crumbs).getByRole('button', { name: workbench('map.overview') })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: workbench('inspector.details') })).toHaveAttribute('aria-selected', 'true');
      await selectedDetailSettles();
    });

    it('opens Checks from the verdict and returns the map to its dependencies', async () => {
      const preview = createPreview(cardState);
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);
      const map = screen.getByRole('group', { name: configurationMap });
      fireEvent.click(within(map).getByRole('button', { name: /^冬日扩展, DLC, / }));

      const verdict = cardVerdict(cardState);
      fireEvent.click(screen.getByRole('button', {
        name: workbench('verdict.open', { title: verdict.title, description: verdict.description }),
      }));
      expect(screen.getByRole('tab', { name: startsWith(workbench('inspector.checks')) }))
        .toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('heading', { level: 2, name: workbench('map.dependencies') })).toBeInTheDocument();
    });

    it('undoes from the Adjustments tab', async () => {
      const preview = createPreview(cardState);
      renderWithNotices(<LocalPreviewWorkspaceView preview={preview.value} />);

      fireEvent.click(screen.getByRole('tab', { name: startsWith(workbench('inspector.adjustments')) }));
      fireEvent.click(await screen.findByRole('button', {
        name: workbench('adjustments.undo', { count: cardState.undoDepth }),
      }));
      expect(preview.actions.undo).toHaveBeenCalledTimes(1);
    });
  });
  describe('phone page', () => {
    const originalWidth = window.innerWidth;
    beforeEach(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    });
    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth });
    });

    function renderPhone(preview: WorkshopPreviewContextValue) {
      return renderWithNotices(
        <WorkshopBrowserAuthProvider>
          <WorkshopMobileShell navigation={configurationNavigation}>
            <LocalPreviewWorkspaceView preview={preview} />
          </WorkshopMobileShell>
        </WorkshopBrowserAuthProvider>,
      );
    }

    it('draws the map under Search and Browse, the verdict in the status line and the file task in the dock', async () => {
      const preview = createPreview(cardState);
      renderPhone(preview.value);
      expect(screen.getByRole('region', { name: page('localpreviewpageheader.configuration') })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: phoneSearch })).toBeInTheDocument();
      expect(screen.getByRole('group', { name: configurationMap })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: workbench('inspector.label') })).not.toBeInTheDocument();
      expect(screen.getByRole('toolbar', { name: ui('pageActions') })).toContainElement(
        screen.getByRole('button', { name: workspace('replace_json_file') }),
      );
    });

    it('opens Checks and adjustments from the status line', async () => {
      const preview = createPreview(cardState);
      renderPhone(preview.value);
      fireEvent.click(screen.getByRole('button', { name: startsWith(workbench('phone.status.open', { state: '' })) }));
      expect(screen.getByRole('dialog', { name: workbench('phone.sheet.checks') })).toBeInTheDocument();
    });

    it('reads the character from the dock in Tavern', () => {
      embedInTavern();
      const preview = createPreview();
      renderPhone({
        ...preview.value,
        tavern: {
          bridge: READY_BRIDGE,
          operation: { status: 'idle' },
          snapshotAvailable: false,
        },
      });
      expect(screen.getByRole('toolbar', { name: ui('pageActions') })).toContainElement(
        screen.getByRole('button', { name: tavernSnapshotMessages.en.read_current_character }),
      );
      expect(screen.getByRole('heading', { name: workbench('map.emptyTavern.title') })).toBeInTheDocument();
    });

    it('opens the adjustments a prepared save would write in the Checks sheet', () => {
      embedInTavern();
      renderPhone(prepared(createPreview(cardState).value));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: tavernSnapshotMessages.en.review_changes }));
      const sheet = within(screen.getByRole('dialog', { name: workbench('phone.sheet.checks') }));
      expect(sheet.getByRole('tab', { name: startsWith(workbench('inspector.adjustments')) })).toHaveAttribute('aria-selected', 'true');
      expect(sheet.getByText(workbench('phone.commitTavern'))).toBeVisible();
    });

    it('marks a card whose last read failed as the previous preview after its notification is dismissed', () => {
      embedInTavern();
      const preview = createPreview(cardState).value;
      renderPhone({ ...preview, tavern: {
        bridge: READY_BRIDGE, snapshotAvailable: false,
        operation: { status: 'failed', action: 'capture', message: { kind: 'text', key: 'checkEngineFailed' } },
      } });
      const previous = () => screen.getByText(panel('tavern.previous')).closest('p');
      expect(previous()).toHaveTextContent(panel('tavern.previous.detail'));
      fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(ui('close')));
      expect(previous()).toBeVisible();
      expect(screen.getByRole('button', { name: tavernSnapshotMessages.en.read_again })).toBeEnabled();
      expect(screen.queryByRole('button', { name: tavernSnapshotMessages.en.apply_to_sillytavern })).not.toBeInTheDocument();
    });
  });
});
