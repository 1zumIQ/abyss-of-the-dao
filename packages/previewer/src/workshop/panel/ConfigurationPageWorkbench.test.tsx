/** @vitest-environment jsdom */

import type { DirectoryInjectionStatus } from '@daoyuan/card-data/directory-injection/contract';
import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { Settings2 } from 'lucide-react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';
import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { diagnosticsMessages, uiMessages } from '@daoyuan/ui/messages';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';

import { useConfigurationSession } from './configuration-session';
import { ConfigurationPageWorkbench } from './ConfigurationPageWorkbench';
import { LocalFilePicker } from './LocalFilePicker';
import { useEphemeralFileSelection } from './useEphemeralFileSelection';
import { TavernTaskLine } from './TavernTaskLine';

const t = (key: keyof typeof configurationWorkbenchMessages.en, parameters?: MessageParameters) => (
  translate(configurationWorkbenchMessages, 'en', key, parameters)
);
const graphT = (key: keyof typeof localPreviewGraphMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewGraphMessages, 'en', key, parameters)
);
const fileT = (key: keyof typeof localPreviewWorkspaceMessages.en) => translate(localPreviewWorkspaceMessages, 'en', key);
const uiT = (key: keyof typeof uiMessages.en) => translate(uiMessages, 'en', key);

const empty = createEmptyLocalPreviewProjectionV1();
const autoResolve = graphT('resolve_automatically');

function createPreview(tavern: Partial<WorkshopPreviewContextValue['tavern']> = {}, hasCard = true) {
  const preview = createPreviewContextFixture({
    card: hasCard ? { status: 'exact', coreVersion: '5.2.0' } : null,
    baseline: 0,
    undoDepth: hasCard ? 3 : 0,
    analysis: { status: 'verdict', verdict: 'invalid', reason: null },
    projection: hasCard ? {
      ...empty,
      kind: 'resolved',
      graph: heavyConfigurationGraph(),
      overlay: {
        ...empty.overlay,
        state: 'conflict',
        items: [{
          code: 'DEPENDENCY_CONFLICT',
          severity: 'blocked',
          nodeIds: [ids.qingyun, ids.leijie],
          edgeIds: [],
          unresolvedRelationIds: [],
          details: [],
          omittedDetailCount: 0,
          explanations: [],
        }],
      },
      diff: { groups: [], summary: { hasChanges: true, changedNodes: 4, changedEntries: 14 } },
      capabilities: { repair: true, tavernApply: null },
    } as unknown as WorkshopPreviewContextValue['state']['projection'] : empty,
  });
  return { ...preview, tavern: { ...preview.tavern, ...tavern } };
}

function Link({ href, children, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props}>{children}</a>;
}

function renderPage(
  preview: WorkshopPreviewContextValue,
  layout: 'desktop' | 'phone',
  surface: 'file' | 'tavern' = 'file',
) {
  return render(
    <ToastProvider>
      <MobileShell
        linkComponent={Link}
        tabs={[{ key: 'configuration', label: 'Configuration', icon: Settings2, href: '/configurations', active: true }]}
        title="Configuration"
      >
        <ConfigurationPageWorkbench
          actions={<button type="button">{autoResolve}</button>}
          busy={false}
          feedback={null}
          fileName={surface === 'file' ? '林婉儿.json' : null}
          heading={<h1>Configuration</h1>}
          layout={layout}
          menuItems={[]}
          menuLabel="Configuration menu"
          onSelectedNodeIdChange={() => undefined}
          preview={preview}
          selectedNodeId={null}
          setup={surface === 'tavern' ? <TavernTaskLine preview={preview} /> : <p>Loaded: 林婉儿.json</p>}
          surface={surface}
          task={<button type="button">Read again</button>}
          title="Configuration"
        />
      </MobileShell>
    </ToastProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
});
afterEach(() => vi.unstubAllGlobals());

/** The phone top bar's status line under the title. */
function statusLine() {
  return within(screen.getByRole('banner')).queryByRole('status');
}

describe('ConfigurationPageWorkbench on the desktop', () => {
  it('puts the page task after the adjustment actions in the command bar', () => {
    renderPage(createPreview(), 'desktop');
    // The command bar's, before the Checks note's own.
    const firstAutoResolve = screen.getAllByRole('button', { name: autoResolve })[0]!;
    const task = screen.getByRole('button', { name: 'Read again' });
    expect(firstAutoResolve.compareDocumentPosition(task) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('words a conflict on the verdict pill as what to resolve and how many adjustments wait', () => {
    renderPage(createPreview(), 'desktop');
    expect(screen.getByRole('button', {
      name: t('verdict.open', {
        title: graphT('overlay.conflict.title'),
        description: `${t('verdict.toResolve', { count: 2 })} · ${t('verdict.adjustments', { count: 4 })}`,
      }),
    })).toBeInTheDocument();
  });

  const ready = (dismissible: boolean) => ({ status: 'ready' as const, releaseId: 'release-1', generation: 1, dismissible });
  const planned = { snapshotId: 's', previewId: 'p', planHash: 'a'.repeat(64) };
  it.each([
    { session: 'connecting', tavern: { bridge: { status: 'connecting' as const } }, hasCard: false, title: 'tavern.line.connecting', detail: 'tavern.line.noneDetail' },
    { session: 'reading without a card', tavern: { bridge: ready(true), operation: { status: 'capturing' as const } }, hasCard: false, title: 'tavern.line.none', detail: 'tavern.line.reading' },
    {
      session: 'saving',
      tavern: { bridge: ready(false), operation: { status: 'applying' as const, preview: planned, state: null } },
      hasCard: true,
      title: 'tavern.line.read',
      detail: 'tavern.line.saving',
    },
    { session: 'prepared', tavern: { bridge: ready(true), operation: { status: 'prepared' as const, preview: planned } }, hasCard: true, title: 'tavern.line.read', detail: 'tavern.line.prepared' },
    { session: 'failed', tavern: { bridge: { status: 'failed' as const, reason: 'bridge-unavailable' as const, failure: {} } }, hasCard: false, title: 'tavern.line.failed', detail: 'tavern.line.failedDetail' },
    { session: 'expired', tavern: { bridge: { status: 'invalidated' as const, reason: 'closed' as const, dismissible: true } }, hasCard: true, title: 'tavern.line.expired', detail: 'tavern.line.expiredDetail' },
  ] as const)('words the Tavern line while the session is $session', ({ tavern, hasCard, title, detail }) => {
    render(<TavernTaskLine preview={createPreview(tavern as Partial<WorkshopPreviewContextValue['tavern']>, hasCard)} />);
    expect(screen.getByText(t(title))).toBeInTheDocument();
    expect(screen.getByText(t(detail))).toBeInTheDocument();
  });

  it('says what a failed optional read leaves out and offers one report', () => {
    const known = createPreview();
    const preview = {
      ...known,
      state: {
        ...known.state,
        poolFallback: { reason: 'request-timeout' as const },
        card: {
          status: 'exact' as const,
          coreVersion: '5.2.0',
          originalsUnavailable: { reason: 'network' as const, failureId: '76f711c7-fcef-4db4-902b-b0c67f956ae2' },
        },
      },
    };
    const { result } = renderHook(() => useConfigurationSession(preview, { busy: false }));
    render(<>{result.current.poolNotice}</>);
    expect(screen.getAllByRole('status').map((line) => line.textContent))
      .toEqual(expect.arrayContaining([t('pool.fallback'), t('originals.unavailable')]));
    expect(screen.getAllByRole('button', { name: diagnosticsMessages.en.copyDiagnostics })).toHaveLength(1);
  });

  it('marks the card and core stats empty until they are known', () => {
    const preview = createPreview({}, false);
    const { result } = renderHook(() => useConfigurationSession(preview, { busy: false }));
    expect(result.current.stats).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'character-card', empty: true }),
      expect.objectContaining({ id: 'core', empty: true }),
    ]));
  });

  it('marks the card and core stats known once a card with a core version is read', () => {
    const known = createPreview();
    const preview = { ...known, state: { ...known.state, card: { status: 'exact' as const, coreVersion: '5.2.0' } } };
    const { result } = renderHook(() => useConfigurationSession(preview, { busy: false }));
    expect(result.current.stats).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'character-card', empty: false }),
      expect.objectContaining({ id: 'core', empty: false }),
    ]));
  });
});

describe('ConfigurationPageWorkbench empty canvas', () => {
  function FilePage({ preview }: Readonly<{ preview: WorkshopPreviewContextValue }>) {
    const selection = useEphemeralFileSelection(preview.actions);
    return (
      <LocalFilePicker preview={preview} selection={selection}>
        {({ action, input, details, emptyCanvas }) => (
          <>
            {input}
            <ConfigurationPageWorkbench
              actions={null}
              busy={false}
              emptyCanvas={emptyCanvas}
              feedback={null}
              fileName={selection.selectedFileName}
              heading={<h1>Configuration</h1>}
              layout="desktop"
              menuItems={[]}
              menuLabel="Configuration menu"
              onSelectedNodeIdChange={() => undefined}
              preview={preview}
              selectedNodeId={null}
              setup={details}
              surface="file"
              task={action}
              title="Configuration"
            />
          </>
        )}
      </LocalFilePicker>
    );
  }

  function renderFilePage() {
    const preview = createPreview({}, false);
    render(<ToastProvider><FilePage preview={preview} /></ToastProvider>);
    return { preview, zone: screen.getByRole('region', { name: t('map.empty.dropZone') }) };
  }

  it('opens the file picker’s input from the empty canvas’s button', () => {
    const { zone } = renderFilePage();
    const click = vi.spyOn(screen.getByLabelText<HTMLInputElement>(fileT('select_json_file'), { selector: 'input' }), 'click');
    fireEvent.click(within(zone).getByRole('button', { name: fileT('select_json_file') }));
    expect(click).toHaveBeenCalled();
  });

  it('imports a dropped JSON file through the file picker and names it', async () => {
    const { preview, zone } = renderFilePage();
    const card = new File(['{}'], '林婉儿.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [card] } });
    });
    expect(preview.actions.importCardFile).toHaveBeenCalledWith(card);
    expect(await screen.findByText('林婉儿.json')).toBeInTheDocument();
  });
});

describe('ConfigurationPageWorkbench on a phone', () => {
  it('leads the status line with a button to Checks naming the page state, then the file', () => {
    renderPage(createPreview(), 'phone');
    const status = statusLine()!;
    // The board's few words: what the Checks sheet lists to resolve first, as conflicts.
    const open = within(status).getByRole('button', { name: startsWithOpenChecks() });
    expect(open).toHaveTextContent(t('phone.status.conflicts', { count: 2 }));
    const file = within(status).getByText('林婉儿.json');
    expect(open.compareDocumentPosition(file) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens Checks from the status line', () => {
    renderPage(createPreview(), 'phone');
    fireEvent.click(within(statusLine()!).getByRole('button', { name: startsWithOpenChecks() }));
    expect(screen.getByRole('dialog', { name: t('phone.sheet.checks') })).toBeInTheDocument();
  });

  it('says no file is selected before a card', () => {
    renderPage(createPreview({}, false), 'phone');
    expect(statusLine()).toHaveTextContent(fileT('no_file_selected'));
  });

  it('leaves the status line to the Tavern session', () => {
    renderPage(createPreview({}, false), 'phone', 'tavern');
    expect(statusLine()).toBeNull();
  });

  async function openMenu() {
    act(() => {
      fireEvent.pointerDown(screen.getByRole('button', { name: t('phone.menu.moreNone') }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    });
    return screen.findByRole('menu');
  }

  it('adds Undo, Reset all and Legend to the ⋯ menu with their counts', async () => {
    renderPage(createPreview(), 'phone');
    const menu = await openMenu();
    expect(within(menu).getByRole('menuitem', { name: startsWith(t('phone.menu.undo')) })).toHaveTextContent(t('phone.menu.steps', { count: 3 }));
    expect(within(menu).getByRole('menuitem', { name: startsWith(t('phone.menu.reset')) })).toHaveTextContent(t('phone.menu.changes', { count: 4 }));
    // Legend is a plain row: it opens the legend over the map.
    expect(within(menu).getByRole('menuitem', { name: t('map.legend') })).toBeInTheDocument();
  });

  it('undoes one step from the ⋯ menu', async () => {
    const preview = createPreview();
    renderPage(preview, 'phone');
    const menu = await openMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: startsWith(t('phone.menu.undo')) }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('puts Fit view in the float slot until search takes the top bar', async () => {
    renderPage(createPreview(), 'phone');
    expect(await screen.findByRole('button', { name: t('map.fit') })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('phone.search', { count: 312 }) }));
    await within(screen.getByRole('banner')).findByRole('searchbox', { name: t('search.label') });
    expect(screen.queryByRole('button', { name: t('map.fit') })).not.toBeInTheDocument();
  });

  it('hands search to the top bar from the find row, and Cancel gives the row back', async () => {
    renderPage(createPreview(), 'phone');
    const find = t('phone.search', { count: 312 });
    fireEvent.click(screen.getByRole('button', { name: find }));
    const banner = within(screen.getByRole('banner'));
    fireEvent.change(await banner.findByRole('searchbox', { name: t('search.label') }), { target: { value: '青云' } });
    expect(await screen.findByRole('listbox', { name: t('search.results') })).toBeInTheDocument();
    fireEvent.click(banner.getByRole('button', { name: uiT('cancel') }));
    expect(await screen.findByRole('button', { name: find })).toBeInTheDocument();
    expect(banner.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('names the ⋯ trigger with the unread notifications its badge shows', () => {
    const preview = createPreview();
    render(
      <ToastProvider>
        <MobileShell
          linkComponent={Link}
          menuBadgeCount={3}
          tabs={[{ key: 'configuration', label: 'Configuration', icon: Settings2, href: '/configurations', active: true }]}
          title="Configuration"
        >
          <ConfigurationPageWorkbench
            actions={null}
            busy={false}
            feedback={null}
            fileName="林婉儿.json"
            heading={<h1>Configuration</h1>}
            layout="phone"
            menuItems={[]}
            menuLabel="Configuration menu"
            onSelectedNodeIdChange={() => undefined}
            preview={preview}
            selectedNodeId={null}
            setup={null}
            surface="file"
            task={null}
            title="Configuration"
          />
        </MobileShell>
      </ToastProvider>,
    );
    expect(screen.getByRole('button', { name: t('phone.menu.more', { count: 3 }) })).toBeInTheDocument();
  });
});

function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function startsWith(text: string): RegExp {
  return new RegExp(`^${literal(text)}`, 'u');
}

function startsWithOpenChecks(): RegExp {
  return startsWith(t('phone.status.open', { state: '' }));
}


it('keeps bundle installation independent from native switches', async () => {
  const preview = createPreviewContextFixture({
    card: {
      status: 'exact', coreVersion: '5.7.0',
      bundleControls: {
        directoryChanged: true,
        bundles: [{
          packageId: 'dlc:daoyuan.taohuazhuozhuo', displayName: '桃花灼灼', installed: true,
          entries: [
            { entryId: 'daoyuan.worldbook.势力详情_桃花宗', name: '桃花宗', enabled: false, editable: true },
            { entryId: 'daoyuan.character.桃幽', name: '桃幽', enabled: true, editable: true },
          ],
        }],
      },
    },
    poolPlan: 'suggested',
  });
  renderPage(preview, 'phone');
  expect(screen.queryByText(t('injection.suggested'))).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: t('rail.title') }));
  fireEvent.click(screen.getByRole('button', { name: t('rail.categoryLabel', { label: t('category.dlc'), count: 1 }) }));
  fireEvent.click(screen.getByRole('button', { name: /桃花灼灼/u }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('switch', { name: graphT('value_toggle', { value1: '桃花宗' }) })).not.toBeChecked();
  await act(async () => { fireEvent.click(dialog.getByRole('switch', { name: graphT('value_toggle', { value1: '桃幽' }) })); });
  expect(preview.actions.applyDirectSwitch).toHaveBeenCalledExactlyOnceWith({
    kind: 'set-entry-enabled', owner: { kind: 'core', id: DAOYUAN_CORE_ID },
    entryId: 'daoyuan.character.桃幽', enabled: false,
  });
  await act(async () => {
    fireEvent.click(dialog.getByRole('switch', { name: t('bundle.install', { name: '桃花灼灼' }) }));
  });
  expect(preview.actions.setPackageIntent).toHaveBeenCalledExactlyOnceWith('dlc:daoyuan.taohuazhuozhuo', { operation: 'remove' });
});

describe('Workshop Injection on the configuration page', () => {
  const injection = 'dlc:daoyuan.workshop_character_pool';
  const working = { reason: null, recovery: null };
  const reset = { reason: 'controller-original', recovery: 'restore' } as const;
  const unrecorded = { reason: 'managed-worldbook-missing', recovery: 'record' } as const;
  const sync = { kind: 'sync', from: '5.7.0', to: '5.7.1' } as const;
  const why = (status: DirectoryInjectionStatus) => describeDirectoryInjection(status, 'en', { besidePlan: true })!;
  type Injection = NonNullable<NonNullable<WorkshopPreviewContextValue['state']['card']>['injection']>;

  function renderInjection(status: Partial<Injection>, state: Partial<WorkshopPreviewContextValue['state']> = {}) {
    const preview = createPreviewContextFixture({
      card: { status: 'exact', coreVersion: '5.7.1', injection: { live: working, pending: [], resets: [], ...status } },
      ...state,
    });
    renderPage(preview, 'desktop', 'tavern');
    fireEvent.click(screen.getByRole('tab', { name: startsWith(t('inspector.checks')) }));
    return preview;
  }
  const statuses = () => screen.queryAllByRole('status').map(({ textContent }) => textContent);

  it.each([
    ['a sync that older scripts may not filter before', { pending: [sync] },
      [t('injection.live.sync'), t('injection.pending.sync', { from: '5.7.0', to: '5.7.1' })]],
    ['a reset draw list while chat still filters', { pending: [{ kind: 'restore', entries: 1 }] },
      [t('injection.live'), t('injection.pending.restore', { count: 1 })]],
    ['a sync after the new card reset the controllers', { live: reset, pending: [sync] },
      [why(reset), t('injection.pending.sync', { from: '5.7.0', to: '5.7.1' })]],
    ['a planned recovery', { live: unrecorded, pending: [{ kind: 'record' }] }, [why(unrecorded), t('injection.pending.record')]],
    ['a planned reset recovery', { live: reset, pending: [{ kind: 'restore', entries: 2 }] },
      [t('injection.pending.restore', { count: 2 })]],
    ['nothing planned for directories that chat cannot filter', { live: unrecorded }, [why(unrecorded)]],
  ] satisfies [string, Partial<Injection>, string[]][])('separates what chat does now from what saving does: %s', (_name, status, expected) => {
    renderInjection(status);
    expect(statuses()).toEqual(expect.arrayContaining(expected));
    expect(statuses().includes(t('injection.live'))).toBe(expected.includes(t('injection.live')));
    expect(statuses().includes(why(reset))).toBe(expected.includes(why(reset)));
  });

  it('says nothing while chat filters the directories and no change is planned', () => {
    renderInjection({});
    expect(screen.queryByText(t('injection.live'))).not.toBeInTheDocument();
  });

  it('explains a suggested recovery once and lets the player decline it', async () => {
    const preview = renderInjection({ live: unrecorded, pending: [{ kind: 'record' }] }, { poolPlan: 'suggested' });
    expect(screen.queryByText(t('pool.suggested'))).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('pool.decline') })); });
    expect(preview.actions.setPackageIntent).toHaveBeenCalledExactlyOnceWith(injection, { operation: 'remove' });
  });

  it('offers no way to decline completing the records of an installed injection', () => {
    renderInjection({ live: { reason: 'injection-unrecorded', recovery: 'record' }, pending: [{ kind: 'record' }] });
    expect(statuses()).toContain(t('injection.pending.record'));
    expect(screen.queryByRole('button', { name: t('pool.decline') })).not.toBeInTheDocument();
  });

  it('keeps a declined recovery on offer', async () => {
    const preview = renderInjection({ live: unrecorded }, { poolPlan: 'static' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('injection.add') })); });
    expect(preview.actions.setPackageIntent).toHaveBeenCalledExactlyOnceWith(injection, { operation: 'add-unlocked' });
  });

  function phoneDirectoryChecks() {
    const live = { reason: 'controller-incomplete', recovery: null } as const;
    const overview = createPreview().state.projection;
    const target = { packageId: DAOYUAN_CORE_ID, entryId: 'daoyuan.worldbook.controller' };
    const source = { title: 'Controller', uid: 93 };
    const directories = [24, 36].map(uid => ({
      kind: 'static-directory' as const, entryId: 'daoyuan.worldbook.' + uid, uid, title: 'Directory ' + uid, editable: true,
    }));
    const finding = { nodeIds: [ids.core], edgeIds: [], unresolvedRelationIds: [], explanations: [], omittedDetailCount: 0 };
    const preview = createPreviewContextFixture({
      card: { status: 'exact', coreVersion: '5.7.1', injection: { live, pending: [], resets: [] } },
      analysis: { status: 'verdict', verdict: 'invalid', reason: null },
      undoDepth: 2,
      projection: {
        ...overview,
        overlay: { ...empty.overlay, state: 'blocked', items: [
          { ...finding, code: 'STATIC_DIRECTORY_ENABLED', severity: 'warning', details: directories },
          { ...finding, code: 'CHARACTER_POOL_SLOT_INVALID', severity: 'blocked', details: [{
            ...target, kind: 'replacement', reason: 'template', source, canRestore: true, ownerVersion: '5.7.1',
            pointer: null, contributors: [], omittedContributorCount: 0,
          }] },
        ] },
      },
    });
    renderPage(preview, 'phone', 'tavern');
    const open = () => {
      fireEvent.click(within(statusLine()!).getByRole('button', { name: startsWithOpenChecks() }));
      return within(screen.getByRole('dialog', { name: t('phone.sheet.checks') }));
    };
    return { preview, live, source, target, directories, open };
  }

  it('shows each directory and its UID in Checks without duplicating the warnings at the top', () => {
    const { live, source, directories, open } = phoneDirectoryChecks();
    expect(screen.queryByText(why(live))).not.toBeInTheDocument();
    expect(screen.queryByText(graphT('static_directory_enabled'))).not.toBeInTheDocument();
    const sheet = open();
    expect(sheet.queryByText(why(live))).not.toBeInTheDocument();
    expect(sheet.getByRole('button', { name: source.title })).toBeVisible();
    const rows = sheet.getAllByRole('listitem');
    for (const { title, uid } of directories) {
      const row = rows.find(item => within(item).queryByRole('button', { name: title }));
      expect(row).toHaveTextContent(graphT('diagnostic.fact.uid') + ' ' + uid);
    }
  });

  it('closes only the chosen directory switch', async () => {
    const { preview, directories, open } = phoneDirectoryChecks();
    const directory = directories[1]!;
    const close = open().getByRole('button', { name: t('checks.disableNamed', { name: directory.title }) });
    await act(async () => { fireEvent.click(close); });
    expect(preview.actions.applyDirectSwitch).toHaveBeenCalledExactlyOnceWith({
      kind: 'set-entry-enabled', owner: { kind: 'core', id: DAOYUAN_CORE_ID }, entryId: directory.entryId, enabled: false,
    });
  });

  it('restores only the selected controller and releases the controls when the session refuses the edit', async () => {
    const { preview, source, target, directories, open } = phoneDirectoryChecks();
    const sheet = open();
    const restore = sheet.getByRole('button', { name: t('checks.restoreNamed', { name: source.title }) });
    const close = sheet.getByRole('button', { name: t('checks.disableNamed', { name: directories[0]!.title }) });
    let finish!: (applied: boolean) => void;
    preview.actions.restoreReplacementTargets.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    fireEvent.click(restore);
    expect(restore).toBeDisabled();
    expect(close).toBeDisabled();
    await act(async () => { finish(false); });
    expect(restore).toBeEnabled();
    expect(close).toBeEnabled();
    expect(preview.actions.restoreReplacementTargets).toHaveBeenCalledExactlyOnceWith([target]);
    expect(preview.actions.setPackageIntent).not.toHaveBeenCalled();
  });

  it('undoes the last edit from Checks', () => {
    const { preview, open } = phoneDirectoryChecks();
    fireEvent.click(open().getByRole('button', { name: t('checks.undo') }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('keeps the injection suggestion and its decision together in Checks', () => {
    renderInjection({}, { poolPlan: 'suggested' });
    expect(screen.getByText(t('pool.suggested'))).toBeVisible();
    expect(screen.getByRole('button', { name: t('pool.decline') })).toBeEnabled();
  });

  it('keeps a verified slot reset actionable when the card has no blocking check', async () => {
    const target = { packageId: DAOYUAN_CORE_ID, entryId: 'daoyuan.regex.slot' };
    const preview = renderInjection({ live: null, resets: [{ target, title: 'Draw slot' }] });
    expect(screen.getByText(t('injection.reset', { names: 'Draw slot' }))).toBeVisible();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('injection.reset.restore') })); });
    expect(preview.actions.restoreReplacementTargets).toHaveBeenCalledExactlyOnceWith([target]);
  });

  it('offers to restore only the listed resets from the check that blocks saving', async () => {
    const resets = [93, 155].map((uid) => ({
      target: { packageId: DAOYUAN_CORE_ID, entryId: `daoyuan.worldbook.${uid}` }, title: `Controller ${uid}`,
    }));
    const preview = renderInjection({ live: reset, resets }, {
      analysis: { status: 'verdict', verdict: 'invalid', reason: null },
      projection: {
        ...createPreview().state.projection,
        overlay: {
          ...empty.overlay, state: 'blocked',
          items: [{
            code: 'CHARACTER_POOL_SLOT_INVALID', severity: 'blocked', nodeIds: [ids.core], edgeIds: [],
            unresolvedRelationIds: [], details: [], omittedDetailCount: 0, explanations: [],
          }],
        },
      },
    });
    const explanation = t('injection.reset', { names: 'Controller 93, Controller 155' });
    const finding = within(screen.getAllByRole('article').find(article => (
      within(article).queryByText(graphT('character_pool_slot_invalid'))
    ))!);
    expect(finding.getByText(explanation)).toBeInTheDocument();
    expect(screen.getAllByText(explanation)).toHaveLength(1);
    expect(statuses()).not.toContain(why(reset));
    await act(async () => { fireEvent.click(finding.getByRole('button', { name: t('injection.reset.restore') })); });
    expect(preview.actions.restoreReplacementTargets).toHaveBeenCalledExactlyOnceWith(resets.map(({ target }) => target));
  });
});
