/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { Settings2 } from 'lucide-react';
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

function renderPage(preview: WorkshopPreviewContextValue, layout: 'desktop' | 'phone', surface: 'file' | 'tavern' = 'file') {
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
          headerStats={[]}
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
    const autoResolve = screen.getByRole('button', { name: 'Auto-resolve' });
    const task = screen.getByRole('button', { name: 'Read again' });
    expect(autoResolve.compareDocumentPosition(task) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Open checks: / })).toBeInTheDocument();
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
      bridge: { status: 'invalidated', reason: 'closed', dismissible: true },
    })} />);
    expect(screen.getByText('Session expired')).toBeInTheDocument();
  });
});

describe('ConfigurationPageWorkbench on a phone', () => {
  it('leads the status line with the page state, a button to Checks, then the file', () => {
    renderPage(createPreview(), 'phone');
    const status = document.querySelector('.c-mobile-topbar__status')!;
    expect(status).toHaveTextContent('1 to resolve林婉儿.json');
    fireEvent.click(within(status as HTMLElement).getByRole('button', { name: /^Open checks: 1 to resolve/ }));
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
    const trigger = screen.getByRole('button', { name: 'Open filters and settings' });
    act(() => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /^Undo/ })).toHaveTextContent('3 steps');
    expect(within(menu).getByRole('menuitem', { name: /^Reset all/ })).toHaveTextContent('4 changes');
    fireEvent.click(within(menu).getByRole('menuitem', { name: /^Undo/ }));
    expect(preview.actions.undo).toHaveBeenCalledTimes(1);
  });
});
