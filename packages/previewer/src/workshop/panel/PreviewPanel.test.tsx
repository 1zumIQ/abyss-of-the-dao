/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { renderToString } from 'react-dom/server';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import {
  createEmptyLocalPreviewProjectionV1,
  type LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';
import {
  workshopPreviewWorkerViewStateSchema,
} from '@daoyuan/previewer/worker/protocol';

import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';

import { PreviewPanel } from './PreviewPanel';
import { PreviewPanelContent } from './PreviewPanelContent';
import { workshopPreviewHeaderStats } from './presentation';

import { ToastProvider } from '@daoyuan/ui/toast';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

const testState = vi.hoisted(() => ({
  pathname: '/workshop',
  embedMode: 'embed' as 'embed' | 'independent',
  preview: null as WorkshopPreviewContextValue | null,
}));

vi.mock('@daoyuan/workshop-client/shell/use-embed-mode', () => ({
  useEmbedMode: () => testState.embedMode,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => testState.pathname,
}));

vi.mock('@daoyuan/previewer/workshop/session/WorkshopPreviewSession', () => ({
  useWorkshopPreview: () => {
    if (!testState.preview) throw new Error('Missing preview fixture');
    return testState.preview;
  },
}));

vi.mock('./PreviewDockWorkbench', async () => {
  const { useState } = await import('react');
  return {
    PreviewDockWorkbench: ({
      checksRequest,
      surface,
    }: Readonly<{ checksRequest: number; surface: 'file' | 'tavern' }>) => {
      const [selected, setSelected] = useState(false);
      return (
        <section aria-label="Configuration workbench" data-checks-request={checksRequest} data-surface={surface}>
          <button onClick={() => setSelected(true)} type="button">选择预览节点</button>
          {selected ? <button type="button">节点详情操作</button> : null}
        </section>
      );
    },
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function resizeViewport(width: number) {
  act(() => {
    window.innerWidth = width;
    window.dispatchEvent(new Event('resize'));
  });
}

/** Build a settled blocked graph verdict from an empty projection to verify action visibility. */
function invalidVerdictProjection(): LocalPreviewProjectionV1 {
  const base = createEmptyLocalPreviewProjectionV1('resolution-incomplete');
  const verdict = {
    status: 'verdict' as const,
    verdict: 'invalid' as const,
    reason: null,
    diagnosticCodes: [],
  };
  return {
    ...base,
    kind: 'resolved',
    capabilities: { repair: false, tavernApply: null },
    graph: { ...base.graph, verdict },
  } as LocalPreviewProjectionV1;
}

function createPreview(
  reason: 'pending-card-context' | 'resolution-incomplete' = 'pending-card-context',
  packageIntentDirection: WorkshopPreviewContextValue['state']['packageIntentDirection'] = null,
): WorkshopPreviewContextValue {
  const projection = {
    ...createEmptyLocalPreviewProjectionV1(reason),
    kind: reason === 'resolution-incomplete' ? 'actual-only' as const : 'empty' as const,
    capabilities: {
      repair: reason === 'resolution-incomplete',
      tavernApply: null,
    },
  };
  return createPreviewContextFixture(workshopPreviewWorkerViewStateSchema.parse({
    analysis: {
      status: 'no-verdict',
      verdict: null,
      reason,
    },
    readOnly: false,
    card: {
      status: 'exact',
      coreVersion: '5.2.0',
    },
    undoDepth: 0,
    packageIntentDirection,
    projection,
  }));
}

describe('PreviewPanel', () => {
  const initialWidth = window.innerWidth;

  afterEach(() => {
    window.innerWidth = initialWidth;
  });

  beforeEach(() => {
    testState.pathname = '/workshop';
    testState.embedMode = 'embed';
    testState.preview = createPreview();
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      value: 0,
      writable: true,
    });
  });

  it('counts removed actual packages from the canonical action selection', () => {
    const preview = createPreview();
    const state = {
      ...preview.state,
      projection: {
        ...preview.state.projection,
        kind: 'intent-overlay' as const,
        packages: [{
          packageId: 'dlc:daoyuan.removed',
          actualVersion: '1.0.0',
          proposedVersion: null,
          actual: true,
          proposed: false,
          hardPinned: false,
          intent: { operation: 'remove' as const, version: null },
        }],
      },
    };

    expect(workshopPreviewHeaderStats(state.card, state.projection.packages).slice(2)).toEqual([
      { id: 'installed', label: "Installed", value: '1', emphasis: 'count' },
      { id: 'adjustments', label: "Adjustments", value: '1', emphasis: 'count' },
      { id: 'locked', label: "Locked", value: '0', emphasis: 'count' },
      { id: 'remove', label: "Remove", value: '1', emphasis: 'count' },
    ]);
  });

  it('loads details only on first expansion', async () => {
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });

    expect(screen.getByRole('region', { name: "Preview" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "Full preview" }))
      .toHaveAttribute('href', '/workshop/configurations');
    const toggle = screen.getByRole('button', { name: "Expand preview" });
    const controlledContent = document.getElementById(
      toggle.getAttribute('aria-controls') ?? '',
    );
    expect(controlledContent).toBeInTheDocument();
    expect(controlledContent).toHaveAttribute('hidden');
    expect(screen.queryByRole('region', { name: "Configuration workbench" })).not.toBeInTheDocument();
    expect(testState.preview?.actions.start).not.toHaveBeenCalled();
    fireEvent.click(toggle);

    expect(testState.preview?.actions.start).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: "Collapse preview" }))
      .toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('region', { name: "Configuration workbench" }))
      .toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: "Full preview" })).toHaveLength(1);
    expect(screen.queryByLabelText("Select JSON file")).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Select character card" })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Select an item to view details" }))
      .not.toBeInTheDocument();
    // Expanded, the command bar's verdict pill carries the status alone: no badge and no status line beside it.
    expect(await screen.findByRole('button', { name: /^Open checks: /u })).toHaveTextContent("Select a character card");
    const heading = screen.getByRole('heading', { name: "Preview" });
    expect(heading.parentElement?.querySelector('[data-slot="badge"]')).toBeNull();
    expect(screen.getByRole('region', { name: "Preview" }).querySelector('.c-section-head__description')).toBeNull();
    expect(document.body).not.toHaveTextContent(/Checks passed|No conflicts/iu);
  });

  it('keeps the status badge and line while collapsed, and announces auto-resolve feedback either way', async () => {
    testState.preview = createPreview('resolution-incomplete');
    renderWithNotices(<PreviewPanel />);
    const heading = await screen.findByRole('heading', { name: "Preview" });
    expect(heading.parentElement?.querySelector('[data-slot="badge"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /^Open checks: /u })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    await screen.findByRole('button', { name: /^Open checks: /u });
    expect(screen.getByRole('heading', { name: "Preview" }).parentElement?.querySelector('[data-slot="badge"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Auto-resolve" }));
    const feedback = await screen.findByText("Adjusted automatically.");
    expect(feedback.closest('[aria-live="polite"]')).not.toBeNull();
  });

  it('opens the workbench\'s Checks from the frame\'s verdict once expanded', async () => {
    testState.embedMode = 'independent';
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    // Collapsed, the status badge and its line carry the verdict.
    expect(screen.queryByRole('button', { name: /^Open checks/u })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    const workbench = await screen.findByRole('region', { name: "Configuration workbench" });
    expect(workbench).toHaveAttribute('data-surface', 'file');
    expect(workbench).toHaveAttribute('data-checks-request', '0');
    fireEvent.click(await screen.findByRole('button', { name: /^Open checks: /u }));
    expect(workbench).toHaveAttribute('data-checks-request', '1');
  });

  it('draws the Tavern surface in embed mode', async () => {
    renderWithNotices(<PreviewPanel />);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    expect(await screen.findByRole('region', { name: "Configuration workbench" }))
      .toHaveAttribute('data-surface', 'tavern');
  });

  it('server-renders the collapsed desktop preview before viewport effects', () => {
    testState.embedMode = 'independent';
    const { container } = render(<></>);
    // Query the server HTML without hydrating the panel.
    container.innerHTML = renderToString(<PreviewPanel />);
    const preview = within(container).getByRole('region', { name: 'Preview' });
    expect(within(preview).getByRole('button', { name: 'Expand preview' }))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('keeps inside interactions open and dismisses after an outside click', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    const graph = await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    fireEvent.pointerDown(graph, { pointerType: 'mouse' });
    expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute('aria-expanded', 'true');

    const outside = screen.getByRole('button', { name: '面板外操作' });
    fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' });
    expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(outside, { detail: 1 });
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false'));
    expect(screen.queryByRole('region', { name: "Configuration workbench" })).not.toBeInTheDocument();
  });

  it('dismisses after a child press and parent-button release outside the preview', async () => {
    renderWithNotices(<>
      <button type="button"><span>面板外图片操作</span></button>
      <PreviewPanel />
    </>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    const pressed = screen.getByText('面板外图片操作');
    const outside = pressed.closest('button');
    if (!outside) throw new Error('Missing outside button fixture');
    // Browsers retarget the click to the common ancestor button, so the pressed child is absent
    // from click.composedPath() but present in the pointerdown path.
    fireEvent.pointerDown(pressed, { button: 0, pointerType: 'mouse' });
    fireEvent.click(outside, { detail: 1 });
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false'));
  });

  it.each([1, 2])('dismisses immediately on a %i-button outside press', async (button) => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // Middle/right presses emit auxclick/contextmenu, never click; Radix must dismiss at once.
    fireEvent.pointerDown(screen.getByRole('button', { name: '面板外操作' }), {
      button, pointerType: 'mouse',
    });
    expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('does not dismiss when a click inside the preview follows an outside press', async () => {
    renderWithNotices(<PreviewPanel />);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    const graph = await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // Press the page background outside the dock, then click inside it: the dock click cannot be
    // part of the background press path, so the pending dismissal must not consume it.
    fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
    fireEvent.click(graph, { detail: 1 });
    expect(screen.getByRole('button', { name: "Collapse preview" }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  it('dismisses when a primary press completes without a click', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // A cancelled gesture and a macOS Ctrl+click context menu never click; both dismiss like Radix.
    fireEvent.pointerDown(screen.getByRole('button', { name: '面板外操作' }), { button: 0, pointerType: 'mouse' });
    fireEvent.pointerCancel(document);
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false'));
  });

  it('dismisses when a primary press opens a context menu instead of clicking', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // macOS Ctrl+click reports button 0 and emits contextmenu without a click.
    fireEvent.pointerDown(screen.getByRole('button', { name: '面板外操作' }), { button: 0, pointerType: 'mouse' });
    fireEvent.contextMenu(document);
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false'));
  });

  it('ignores a keyboard-generated click left over from a press that never clicked', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // Keyboard activation dispatches a detail-0 click with no pointer interaction. Because a click on
    // the background itself would dismiss, the stale waiter must reject it on the detail guard alone.
    fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
    fireEvent.click(document.body);
    expect(screen.getByRole('button', { name: "Collapse preview" }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  it('aborts a pending dismissal when the next press starts', async () => {
    renderWithNotices(<><button type="button">面板外操作</button><PreviewPanel /></>);
    fireEvent.click(await screen.findByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    // The second press lands inside the dock, so Radix opens no new waiter. Only the first waiter's
    // supersede abort can keep its click from dismissing the preview.
    fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
    fireEvent.pointerDown(screen.getByRole('region', { name: "Configuration workbench" }), { button: 0, pointerType: 'mouse' });
    fireEvent.click(document.body, { detail: 1 });
    expect(screen.getByRole('button', { name: "Collapse preview" }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  it('dismisses with Escape and returns focus to the preview toggle', async () => {
    renderWithNotices(<PreviewPanel />);
    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" })).toHaveFocus());
  });

  it('suspends hidden mobile dismissal and retains expansion when returning to desktop', async () => {
    testState.preview = createPreview('pending-card-context', 'install');
    renderWithNotices(<><button type="button">Outside action</button><PreviewPanel /></>);
    await screen.findByRole('region', { name: "Configuration workbench" });
    fireEvent.click(screen.getByRole('button', { name: '选择预览节点' }));
    expect(screen.getByRole('button', { name: '节点详情操作' })).toBeInTheDocument();

    resizeViewport(640);
    const outside = screen.getByRole('button', { name: 'Outside action' });
    fireEvent.pointerDown(outside, { pointerType: 'mouse' });
    fireEvent.click(outside, { detail: 1 });
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    fireEvent(document, escape);
    expect(escape.defaultPrevented).toBe(false);

    resizeViewport(641);
    expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '节点详情操作' })).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' });
    fireEvent.click(outside, { detail: 1 });
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false'));
  });

  it('preserves mobile failure feedback and its dismissal across viewport changes', () => {
    window.innerWidth = 390;
    testState.preview = {
      ...createPreview(),
      actionError: {
        code: 'card-invalid', category: 'input', retryable: false, stage: null,
        message: { kind: 'text', key: 'cardInvalid' },
      },
    };
    renderWithNotices(<PreviewPanel />);
    expect(screen.getByRole('alert')).toHaveTextContent('Import failed');

    resizeViewport(1024);
    resizeViewport(390);
    expect(screen.getByRole('alert')).toHaveTextContent('Import failed');
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    resizeViewport(1024);
    resizeViewport(390);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps portaled controls inside the preview and dismisses the topmost layer first', async () => {
    function PreviewWithMenu() {
      const [expanded, setExpanded] = useState(true);
      return <PreviewPanelContent
        expanded={expanded}
        onExpandedChange={setExpanded}
        preview={testState.preview!}
        applyAction={<Popover>
          <PopoverTrigger asChild><button type="button">面板内菜单</button></PopoverTrigger>
          <PopoverContent><button type="button">菜单操作</button></PopoverContent>
        </Popover>}
      />;
    }
    renderWithNotices(<PreviewWithMenu />);
    await screen.findByRole('region', { name: "Configuration workbench" });
    fireEvent.click(await screen.findByRole('button', { name: '面板内菜单' }));
    const menuAction = await screen.findByRole('button', { name: '菜单操作' });
    fireEvent.pointerDown(menuAction, { pointerType: 'mouse' });
    fireEvent.click(menuAction);
    expect(screen.getByRole('button', { name: "Collapse preview" })).toBeInTheDocument();

    fireEvent.keyDown(menuAction, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('button', { name: '菜单操作' })).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: "Collapse preview" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: "Expand preview" })).toHaveFocus());
  });

  it('expands only when a package intent broadcast installs something', async () => {
    const rendered = renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    expect(screen.getByRole('button', { name: "Expand preview" })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Idempotent intent broadcasts carry no direction and change nothing.
    testState.preview = createPreview();
    rendered.rerender(<PreviewPanel />);
    expect(screen.getByRole('button', { name: "Expand preview" })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // Uninstall-direction broadcasts never force the panel open.
    testState.preview = createPreview(
      'pending-card-context',
      'uninstall',
    );
    rendered.rerender(<PreviewPanel />);
    expect(screen.getByRole('button', { name: "Expand preview" })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    testState.preview = createPreview(
      'pending-card-context',
      'install',
    );
    rendered.rerender(<PreviewPanel />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });

    // An uninstall broadcast never collapses an already-expanded panel either.
    testState.preview = createPreview(
      'pending-card-context',
      'uninstall',
    );
    rendered.rerender(<PreviewPanel />);
    expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('runs dependency repair from the dock header without duplicating the action', async () => {
    testState.preview = createPreview('resolution-incomplete');
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });

    fireEvent.click(await screen.findByRole('button', { name: "Auto-resolve" }));

    expect(testState.preview.actions.repair).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Adjusted automatically.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    expect(screen.getAllByRole('button', { name: "Auto-resolve" })).toHaveLength(1);
  });

  it('hides the repair action when the verdict is already determined', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      state: {
        ...preview.state,
        projection: invalidVerdictProjection(),
      },
    };
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    // The frame's command pieces load with the dock; let them settle before looking for the action.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

    expect(screen.queryByRole('button', { name: "Auto-resolve" }))
      .not.toBeInTheDocument();
  });

  it('reports when repair could not change anything', async () => {
    const preview = createPreview('resolution-incomplete');
    testState.preview = {
      ...preview,
      actions: {
        ...preview.actions,
        repair: vi.fn(async () => 'unchanged' as const),
      },
    };
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    fireEvent.click(await screen.findByRole('button', {
      name: "Auto-resolve",
    }));

    expect(await screen.findByText("Nothing to adjust."))
      .toBeInTheDocument();
  });

  it('preserves expanded state across consumer client navigations', async () => {
    const rendered = renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));

    testState.pathname = '/workshop/packages/dlc%3Adaoyuan.winter';
    rendered.rerender(<PreviewPanel />);
    testState.pathname = '/workshop/publishers/pub_v1_example';
    rendered.rerender(<PreviewPanel />);

    expect(screen.getByRole('button', { name: "Collapse preview" })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it.each(['/workshop/configurations', '/workshop/zh/configurations'])(
    'hides the duplicate dock on the full configuration route %s',
    (pathname) => {
      testState.embedMode = 'independent';
      const view = renderWithNotices(<PreviewPanel />);
      expect(screen.getByRole('region', { name: "Preview" })).toBeInTheDocument();

      testState.pathname = pathname;
      view.rerender(<PreviewPanel />);

      expect(screen.queryByRole('region', { name: "Preview" })).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: "Configuration workbench" })).not.toBeInTheDocument();
    },
  );

  it('starts an independent preview on its first expansion', async () => {
    testState.embedMode = 'independent';
    const preview = createPreview();
    testState.preview = {
      ...preview,
      state: {
        ...preview.state,
        analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' },
      },
    };
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    expect(preview.actions.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    expect(preview.actions.start).toHaveBeenCalledOnce();
  });

  it.each(['preparing', 'prepared'] as const)(
    'preserves a %s apply while expanding and collapsing the dock',
    async (status) => {
      const preview = createPreview();
      testState.preview = {
        ...preview,
        tavern: {
          bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
          snapshotAvailable: true,
          operation: status === 'prepared' ? {
            status,
            preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) },
          } : { status },
        },
        state: {
          ...preview.state,
          projection: {
            ...preview.state.projection,
            capabilities: { repair: false, tavernApply: { mode: 'source-target' } },
          },
        },
      };
      renderWithNotices(<PreviewPanel />);
      await screen.findByRole('region', { name: "Preview" });
      fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
      fireEvent.click(screen.getByRole('button', { name: "Collapse preview" }));

      expect(await screen.findByRole('button', {
        name: status === 'prepared' ? "Confirm save" : "Verifying",
      })).toBeInTheDocument();
      expect(preview.actions.start).not.toHaveBeenCalled();
      expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
      if (status === 'prepared') {
        expect(screen.getByRole('dialog'))
          .toHaveTextContent(/No changes/u);
      }
    },
  );

  it('starts a fresh embedded preview before capturing the current Tavern character', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        ...preview.tavern,
        bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
      },
      state: {
        ...preview.state,
        analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' },
      },
    };
    const view = renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });
    expect(preview.actions.start).toHaveBeenCalledOnce();
    expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();

    testState.preview = {
      ...testState.preview,
      state: { ...testState.preview.state, analysis: preview.state.analysis },
    };
    view.rerender(<PreviewPanel />);
    expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
    expect(preview.actions.start).toHaveBeenCalledOnce();
  });

  it('keeps standalone previews available without activating Tavern capture', async () => {
    testState.embedMode = 'independent';
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });

    expect(screen.getByRole('button', { name: "Expand preview" })).toBeEnabled();
    expect(screen.queryByRole('button', { name: "Save" })).not.toBeInTheDocument();
    expect(testState.preview?.actions.activateTavernBridge).not.toHaveBeenCalled();
    expect(testState.preview?.actions.captureTavernSnapshot).not.toHaveBeenCalled();
  });

  it('shows one dismissible apply failure even when directory preview details are closed', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        ...preview.tavern,
        operation: { status: 'failed', action: 'prepare', message: { kind: 'text', key: 'artifact.unavailable' } },
      },
    };
    renderWithNotices(<PreviewPanel />);
    await screen.findByRole('region', { name: "Preview" });

    expect(screen.getByRole('button', { name: "Expand preview" }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('alert'))
      .toHaveTextContent("Installation content unavailable");
    fireEvent.click(screen.getByRole('button', { name: "Expand preview" }));
    await screen.findByRole('region', { name: "Configuration workbench" });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText("Close"));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('applies from the mobile directory without opening a dependency preview', async () => {
    const preview = createPreview();
    testState.preview = {
      ...preview,
      tavern: {
        bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
        operation: { status: 'idle' },
        snapshotAvailable: true,
      },
      state: {
        ...preview.state,
        projection: {
          ...preview.state.projection,
          capabilities: { repair: false, tavernApply: { mode: 'source-target' } },
          diff: {
            ...preview.state.projection.diff,
            summary: { hasChanges: true, changedNodes: 2, changedEntries: 3, unchangedNodes: 0 },
          },
        },
      },
    };
    const renderPanel = () => (
      <LocaleProvider>
        <MobileShell tabs={[]} title="Public directory" scrollToTop linkComponent={TestLink}>
          <PreviewPanel />
        </MobileShell>
      </LocaleProvider>
    );
    const view = renderWithNotices(renderPanel());
    // Phones save from the shell's floating dock, not the top bar.
    const mobile = within(await screen.findByRole('toolbar', { name: 'Page actions' }));
    expect(within(screen.getByRole('banner')).queryByRole('button', { name: "Save" })).not.toBeInTheDocument();
    fireEvent.click(mobile.getByRole('button', { name: "Save" }));
    expect(preview.actions.prepareTavernApply).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: "Open dependency preview" })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: "Configuration workbench" })).not.toBeInTheDocument();
    expect(await within(screen.getByRole('region', { name: "Preview" }))
      .findByRole('button', { name: "Save" })).toBeEnabled();

    testState.preview = {
      ...testState.preview,
      tavern: {
        ...testState.preview.tavern,
        operation: {
          status: 'prepared',
          preview: { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) },
        },
      },
    };
    view.rerender(renderPanel());
    fireEvent.click(mobile.getByRole('button', { name: "Confirm save" }));
    expect(preview.actions.applyTavernPrepared).toHaveBeenCalledWith('preview_0123456789');
    expect(preview.actions.start).not.toHaveBeenCalled();
    const notice = screen.getByRole('dialog');
    expect(notice).toHaveTextContent(/2 adjustments.*3 entries/u);
    try {
      act(() => setClientLocale('zh'));

      expect(notice).toHaveTextContent(/2 项调整.*3 个条目/u);
      expect(notice).toHaveTextContent(/确认后应用/u);
      expect(notice).not.toHaveTextContent(/adjustments|entries|confirm to apply/i);
    } finally {
      act(() => setClientLocale('en'));
    }
  });
});
