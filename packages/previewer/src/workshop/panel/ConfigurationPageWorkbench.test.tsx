/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Settings2 } from 'lucide-react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEmptyLocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { ToastProvider } from '@daoyuan/ui/toast';

import {
  configurationTestIds as ids,
  heavyConfigurationGraph,
} from '@daoyuan/previewer/testing/configuration-overview-fixture';
import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';

import { ConfigurationPageWorkbench } from './ConfigurationPageWorkbench';
import { LocalFilePicker } from './LocalFilePicker';
import { workshopPreviewHeaderStats } from './presentation';
import { useEphemeralFileSelection } from './useEphemeralFileSelection';
import { TavernTaskLine } from './TavernTaskLine';

const empty = createEmptyLocalPreviewProjectionV1();

function createPreview(tavern: Partial<WorkshopPreviewContextValue['tavern']> = {}, hasCard = true) {
  const preview = createPreviewContextFixture({
    card: hasCard ? { status: 'exact', coreVersion: '5.2.0' } : null,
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
          explanations: [],
        }],
      },
      diff: { groups: [], summary: { hasChanges: true, changedNodes: 4, changedEntries: 14, unchangedNodes: 308 } },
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
  headerStats: ComponentProps<typeof ConfigurationPageWorkbench>['headerStats'] = [],
) {
  return render(
    <ToastProvider>
      <MobileShell
        linkComponent={Link}
        tabs={[{ key: 'configuration', label: 'Configuration', icon: Settings2, href: '/configurations', active: true }]}
        title="Configuration"
      >
        <ConfigurationPageWorkbench
          actions={<button type="button">Auto-resolve</button>}
          busy={false}
          feedback={null}
          fileName={surface === 'file' ? '林婉儿.json' : null}
          headerStats={headerStats}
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

describe('ConfigurationPageWorkbench on the desktop', () => {
  it('puts the page task after the adjustment actions in the command bar', () => {
    renderPage(createPreview(), 'desktop');
    // The command bar's, before the Checks note's own.
    const autoResolve = screen.getAllByRole('button', { name: 'Auto-resolve' })[0]!;
    const task = screen.getByRole('button', { name: 'Read again' });
    expect(autoResolve.compareDocumentPosition(task) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A conflict reads as what to resolve and how many adjustments wait, as the board words it.
    expect(screen.getByRole('button', { name: /^Open checks: / })).toHaveTextContent('Conflicts found2 to resolve · 4 adjustments');
  });

  it('words the Tavern line from the session and the task', () => {
    const view = renderPage(createPreview({ bridge: { status: 'connecting' } }, false), 'desktop', 'tavern');
    expect(screen.getByText('Connecting')).toBeInTheDocument();
    view.rerender(<TavernTaskLine preview={createPreview({
      bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
      operation: { status: 'capturing' },
    }, false)} />);
    expect(screen.getByText('No character read')).toBeInTheDocument();
    expect(screen.getByText('Reading from SillyTavern')).toBeInTheDocument();
    view.rerender(<TavernTaskLine preview={createPreview({
      bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: false },
      operation: { status: 'applying', preview: { snapshotId: 's', previewId: 'p', planHash: 'a'.repeat(64) }, state: null },
    })} />);
    expect(screen.getByText('Character read')).toBeInTheDocument();
    expect(screen.getByText('Saving to SillyTavern')).toBeInTheDocument();
    view.rerender(<TavernTaskLine preview={createPreview({
      bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
      operation: { status: 'prepared', preview: { snapshotId: 's', previewId: 'p', planHash: 'a'.repeat(64) } },
    })} />);
    expect(screen.getByText('Character read')).toBeInTheDocument();
    expect(screen.getByText('Save prepared')).toBeInTheDocument();
    view.rerender(<TavernTaskLine preview={createPreview({
      bridge: { status: 'invalidated', reason: 'closed', dismissible: true },
    })} />);
    expect(screen.getByText('Session expired')).toBeInTheDocument();
  });

  it('dims the card and core stats until they are known', () => {
    const preview = createPreview({}, false);
    renderPage(preview, 'desktop', 'file', workshopPreviewHeaderStats(null, []));
    const stats = screen.getByText('Character card').closest('dl')!;
    expect(within(stats).getByText('Character card').parentElement).toHaveAttribute('data-empty', 'true');
    expect(within(stats).getByText('Core').parentElement).toHaveAttribute('data-empty', 'true');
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
              headerStats={[]}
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

  it('imports a dropped JSON file through the file picker, and its button opens the same input', async () => {
    const preview = createPreview({}, false);
    const { container } = render(<ToastProvider><FilePage preview={preview} /></ToastProvider>);
    const zone = screen.getByRole('region', { name: 'Drop a character card JSON file' });
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(within(zone).getByRole('button', { name: 'Select JSON file' }));
    expect(click).toHaveBeenCalled();

    const card = new File(['{}'], '林婉儿.json', { type: 'application/json' });
    await act(async () => {
      fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [card] } });
    });
    expect(preview.actions.importCardFile).toHaveBeenCalledWith(card);
    expect(await screen.findByText('林婉儿.json')).toBeInTheDocument();
  });
});

describe('ConfigurationPageWorkbench on a phone', () => {
  it('leads the status line with the page state, a button to Checks, then the file', () => {
    renderPage(createPreview(), 'phone');
    const status = document.querySelector('.c-mobile-topbar__status')!;
    // The board's few words: what the Checks sheet lists to resolve first, as conflicts.
    expect(status).toHaveTextContent(/^\d+ conflicts?林婉儿\.json$/u);
    fireEvent.click(within(status as HTMLElement).getByRole('button', { name: /^Open checks: \d+ conflicts?/u }));
    expect(screen.getByRole('dialog', { name: 'Checks and adjustments' })).toBeInTheDocument();
  });

  it('says no file is selected before a card, and Tavern leaves the line to the session', () => {
    const view = renderPage(createPreview({}, false), 'phone');
    expect(document.querySelector('.c-mobile-topbar__status')).toHaveTextContent('No file selected');
    view.unmount();
    renderPage(createPreview({}, false), 'phone', 'tavern');
    expect(document.querySelector('.c-mobile-topbar__status')).toBeNull();
  });

  it('adds Undo, Reset all and Legend to the ⋯ menu', async () => {
    const preview = createPreview();
    renderPage(preview, 'phone');
    const trigger = screen.getByRole('button', { name: 'More' });
    act(() => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /^Undo/ })).toHaveTextContent('3 steps');
    expect(within(menu).getByRole('menuitem', { name: /^Reset all/ })).toHaveTextContent('4 changes');
    // Legend is a plain row: it opens the legend over the map.
    expect(within(menu).getByRole('menuitem', { name: 'Legend' })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Undo/ }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });

  it('puts Fit view in the float slot, and hands search to the top bar from the find row', async () => {
    renderPage(createPreview(), 'phone');
    expect(await screen.findByRole('button', { name: 'Fit view' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Search 312 items and entries' }));
    const field = await within(screen.getByRole('banner')).findByRole('searchbox', { name: 'Search items, groups and entries' });
    expect(screen.queryByRole('button', { name: 'Fit view' })).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: '青云' } });
    expect(await screen.findByRole('listbox', { name: 'Search results' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Search 312 items and entries' })).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).queryByRole('searchbox')).not.toBeInTheDocument();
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
            headerStats={[]}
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
    expect(screen.getByRole('button', { name: 'More, 3 unread notifications' })).toBeInTheDocument();
  });
});
