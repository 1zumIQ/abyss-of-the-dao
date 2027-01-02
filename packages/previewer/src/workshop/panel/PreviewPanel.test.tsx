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
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import { uiMessages } from '@daoyuan/ui/messages';

import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type {
  useWorkshopPreviewDockMemory,
  WorkshopPreviewContextValue,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import {
  createEmptyLocalPreviewProjectionV1,
  type LocalPreviewProjectionV1,
} from '@daoyuan/previewer/view-model';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { localPreviewWorkspaceMessages } from '@daoyuan/previewer/ui/workspace-messages';

import { createPreviewContextFixture, previewViewStateSchema } from '@daoyuan/previewer/testing/workshop-preview-context';
import { presentTestPreviewMessage } from '../../../testing/registry-presentation';

import { PreviewPanel } from './PreviewPanel';
import { PreviewPanelContent } from './PreviewPanelContent';
import { workshopPreviewHeaderStats, workshopPreviewSessionStatus } from './presentation';
import { tavernSnapshotMessages } from './tavern-snapshot-messages';

import { ToastProvider } from '@daoyuan/ui/toast';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

const clock = installEffectTestClock();

const t = (key: keyof typeof localPreviewMessages.en, parameters?: MessageParameters) => (
  translate(localPreviewMessages, 'en', key, parameters)
);
const cfg = (key: keyof typeof configurationWorkbenchMessages.en, parameters?: MessageParameters) => (
  translate(configurationWorkbenchMessages, 'en', key, parameters)
);
const tavern = (key: keyof typeof tavernSnapshotMessages.en, parameters?: MessageParameters, locale: Locale = 'en') => (
  translate(tavernSnapshotMessages, locale, key, parameters)
);
const close = translate(uiMessages, 'en', 'close');

const testState = vi.hoisted(() => ({
  embedMode: 'embed' as 'embed' | 'independent',
  preview: null as WorkshopPreviewContextValue | null,
  dockMemory: null as ReturnType<typeof useWorkshopPreviewDockMemory>,
}));

vi.mock('@daoyuan/workshop-client/shell/use-embed-mode', () => ({
  useEmbedMode: () => testState.embedMode,
}));

// The session's context, read from a presentation fixture; the session itself is covered with its Worker fake.
vi.mock('@daoyuan/previewer/workshop/session/WorkshopPreviewSession', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/previewer/workshop/session/WorkshopPreviewSession')>(),
  useWorkshopPreview: () => {
    if (!testState.preview) throw new Error('Missing preview fixture');
    return testState.preview;
  },
  useWorkshopPreviewDockMemory: () => testState.dockMemory,
}));

/** The panel as the Workshop shell mounts it; it reads `testState.preview` as the session's context. */
function Panel() {
  return <PreviewPanel />;
}

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: ToastProvider });

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function resizeViewport(width: number) {
  act(() => {
    window.innerWidth = width;
    window.dispatchEvent(new Event('resize'));
  });
}

const dock = () => screen.getByRole('region', { name: t('preview') });
const expandToggle = () => screen.getByRole('button', { name: t('expand_preview') });
const collapseToggle = () => screen.getByRole('button', { name: t('collapse_preview') });
/** The workbench's configuration map: present only while the dock is open. */
const findMap = () => screen.findByRole('group', { name: cfg('map.label') });
const queryMap = () => screen.queryByRole('group', { name: cfg('map.label') });
/** The verdict pill's name leads with its catalog prefix, then the verdict it carries. */
const verdictPillName = new RegExp(`^${cfg('verdict.open', { title: '{title}', description: '' }).split('{title}')[0]}`, 'u');
const findVerdictPill = () => screen.findByRole('button', { name: verdictPillName });
const inspector = () => screen.getByRole('region', { name: cfg('inspector.label') });
/** The frame's Auto-resolve: the inspector's Checks note carries its own. */
const frameRepair = () => {
  const repairs = screen.getAllByRole('button', { name: t('resolve_automatically') })
    .filter((button) => !inspector().contains(button));
  expect(repairs).toHaveLength(1);
  return repairs[0]!;
};
const inspectorTab = (key: 'inspector.details' | 'inspector.checks' | 'inspector.adjustments') => (
  screen.getByRole('tab', { name: new RegExp(`^${cfg(key)}`, 'u') })
);

/**
 * Lets Radix finish registering its outside-press listeners after the dock opens. Radix's
 * DismissableLayer registers them from its own `setTimeout(0)`, a third-party timer the test can
 * only wait out.
 */
async function settleLayer() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function expandWithOutsideButton(label = 'Outside action') {
  renderWithNotices(<><button type="button">{label}</button><Panel /></>);
  fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
  await findMap();
  await settleLayer();
  return screen.getByRole('button', { name: label });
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
  return createPreviewContextFixture(previewViewStateSchema.parse({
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
    baseline: 0,
    undoDepth: 0,
    packageIntentDirection,
    projection,
  }));
}

const PREPARED_PREVIEW = { snapshotId: 'snapshot_0123456789', previewId: 'preview_0123456789', planHash: 'a'.repeat(64) };

/** A Tavern session with a read character and three adjusted entries over two items, ready to save. */
function savablePreview(): WorkshopPreviewContextValue {
  const preview = createPreview();
  return {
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
          summary: { hasChanges: true, changedNodes: 2, changedEntries: 3 },
        },
      },
    },
  };
}

function prepared(preview: WorkshopPreviewContextValue): WorkshopPreviewContextValue {
  return { ...preview, tavern: { ...preview.tavern, operation: { status: 'prepared', preview: PREPARED_PREVIEW } } };
}

function MobilePanel() {
  return (
    <LocaleProvider>
      <MobileShell tabs={[]} title="Public directory" scrollToTop linkComponent={TestLink}>
        <Panel />
      </MobileShell>
    </LocaleProvider>
  );
}

describe('PreviewPanel', () => {
  const initialWidth = window.innerWidth;

  afterEach(() => {
    window.innerWidth = initialWidth;
  });

  beforeEach(() => {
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
    const packages = [{
      packageId: 'dlc:daoyuan.removed',
      actualVersion: '1.0.0',
      proposedVersion: null,
      actual: true,
      proposed: false,
      hardPinned: false,
      intent: { operation: 'remove' as const, version: null },
    }];

    expect(workshopPreviewHeaderStats(preview.state.card, packages, 2).slice(2)).toMatchObject([
      { id: 'installed', value: '1' },
      { id: 'adjustments', value: '2' },
      { id: 'locked', value: '0' },
      { id: 'remove', value: '1' },
    ]);
  });

  describe('expansion', () => {
    it('starts collapsed, linking to the full preview without loading the workbench', async () => {
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      expect(screen.getByRole('link', { name: t('view_full_preview') })).toHaveAttribute('href', '/workshop/configurations');
      const toggle = expandToggle();
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      // The region the toggle controls exists and is hidden.
      expect(document.getElementById(toggle.getAttribute('aria-controls') ?? '')).not.toBeVisible();
      expect(queryMap()).not.toBeInTheDocument();
      expect(testState.preview?.actions.start).not.toHaveBeenCalled();
    });

    it('loads the workbench on first expansion, without restarting a settled session', async () => {
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));

      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
      expect(await findMap()).toBeInTheDocument();
      expect(testState.preview?.actions.start).not.toHaveBeenCalled();
      expect(screen.getAllByRole('link', { name: t('view_full_preview') })).toHaveLength(1);
      // The directory reads its card from Tavern, so the dock offers no file picker.
      expect(screen.queryByLabelText(translate(localPreviewWorkspaceMessages, 'en', 'select_json_file'))).not.toBeInTheDocument();
    });

    it('lets the command bar’s verdict carry the status alone once expanded', async () => {
      const status = workshopPreviewSessionStatus(testState.preview!.state);
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));

      const pill = await findVerdictPill();
      expect(pill).toHaveTextContent(status.label);
      // Beyond the pill and the workbench's own checks, the dock repeats neither the badge nor the status line.
      const actions = screen.getByLabelText(t('preview_actions'));
      const repeated = [...screen.queryAllByText(status.label), ...screen.queryAllByText(status.detail)]
        .filter((element) => !actions.contains(element) && !inspector().contains(element));
      expect(repeated).toEqual([]);
      expect(dock()).not.toHaveTextContent(t('checks_passed'));
    });

    it('keeps the status badge and line while collapsed', async () => {
      testState.preview = createPreview('resolution-incomplete');
      const status = workshopPreviewSessionStatus(testState.preview.state);
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      expect(within(dock()).getByText(status.label)).toBeInTheDocument();
      expect(within(dock()).getByText(status.detail)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: verdictPillName })).not.toBeInTheDocument();
    });

    it('announces auto-resolve feedback in a polite live status once expanded', async () => {
      testState.preview = createPreview('resolution-incomplete');
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      await findVerdictPill();
      fireEvent.click(frameRepair());

      await waitFor(() => {
        const live = within(dock()).getAllByRole('status')
          .find((element) => element.textContent === t('adjusted_automatically'));
        expect(live).toHaveAttribute('aria-live', 'polite');
      });
    });

    it('opens the workbench’s Checks from the frame’s verdict once expanded', async () => {
      testState.embedMode = 'independent';
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      await findMap();
      fireEvent.click(inspectorTab('inspector.details'));
      expect(inspectorTab('inspector.checks')).toHaveAttribute('aria-selected', 'false');

      fireEvent.click(await findVerdictPill());
      expect(inspectorTab('inspector.checks')).toHaveAttribute('aria-selected', 'true');
    });

    it.each([
      ['independent', 'adjustments.intro'],
      ['embed', 'adjustments.introTavern'],
    ] as const)('words the %s workbench’s adjustments for its surface', async (embedMode, intro) => {
      testState.embedMode = embedMode;
      testState.preview = savablePreview();
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      await findMap();
      fireEvent.click(inspectorTab('inspector.adjustments'));
      expect(screen.getByText(cfg(intro, { adjustments: 2, entries: 3 }))).toBeInTheDocument();
    });

    it('server-renders the collapsed desktop preview before viewport effects', () => {
      testState.embedMode = 'independent';
      const { container } = render(<></>);
      // Query the server HTML without hydrating the panel.
      container.innerHTML = renderToString(<Panel />);
      const preview = within(container).getByRole('region', { name: t('preview') });
      expect(within(preview).getByRole('button', { name: t('expand_preview') })).toHaveAttribute('aria-expanded', 'false');
    });

    it('starts an independent preview on its first expansion', async () => {
      testState.embedMode = 'independent';
      const preview = createPreview();
      testState.preview = {
        ...preview,
        state: { ...preview.state, analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' } },
      };
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      expect(preview.actions.start).not.toHaveBeenCalled();
      fireEvent.click(expandToggle());
      expect(preview.actions.start).toHaveBeenCalledOnce();
    });
  });

  describe('package intent broadcasts', () => {
    it.each([null, 'uninstall'] as const)('stays collapsed on a %s broadcast', async (direction) => {
      const rendered = renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      testState.preview = createPreview('pending-card-context', direction);
      rendered.rerender(<Panel />);
      expect(expandToggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it('expands when a broadcast installs something', async () => {
      const rendered = renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      testState.preview = createPreview('pending-card-context', 'install');
      rendered.rerender(<Panel />);
      await waitFor(() => expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true'));
    });

    it('never collapses an expanded panel on an uninstall broadcast', async () => {
      testState.preview = createPreview('pending-card-context', 'install');
      const rendered = renderWithNotices(<Panel />);
      await findMap();

      testState.preview = createPreview('pending-card-context', 'uninstall');
      rendered.rerender(<Panel />);
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
    });
  });

  it.each([true, false])('keeps its open state (%s) across a route without the dock', async (open) => {
    testState.preview = createPreview('pending-card-context', 'install');
    testState.dockMemory = { last: null };
    const shell = (dock: boolean) => <>{dock ? <Panel /> : null}</>;
    const rendered = renderWithNotices(shell(true));
    await findMap();
    if (!open) fireEvent.click(collapseToggle());
    rendered.rerender(shell(false));
    rendered.rerender(shell(true));
    expect(open ? collapseToggle() : expandToggle()).toHaveAttribute('aria-expanded', String(open));
    testState.dockMemory = null;
  });

  describe('dismissal', () => {
    it('stays open when pressing inside the workbench', async () => {
      await expandWithOutsideButton();
      fireEvent.pointerDown(await findMap(), { pointerType: 'mouse' });
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
    });

    it('lets an outside press finish its click, then dismisses', async () => {
      const outside = await expandWithOutsideButton();
      fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' });
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(outside, { detail: 1 });
      await waitFor(() => expect(expandToggle()).toHaveAttribute('aria-expanded', 'false'));
      expect(queryMap()).not.toBeInTheDocument();
    });

    it('dismisses after a child press and parent-button release outside the preview', async () => {
      renderWithNotices(<>
        <button type="button"><span>Outside image action</span></button>
        <Panel />
      </>);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      await findMap();
      await settleLayer();

      const pressed = screen.getByText('Outside image action');
      const outside = screen.getByRole('button', { name: 'Outside image action' });
      // Browsers retarget the click to the common ancestor button, so the pressed child is absent
      // from click.composedPath() but present in the pointerdown path.
      fireEvent.pointerDown(pressed, { button: 0, pointerType: 'mouse' });
      fireEvent.click(outside, { detail: 1 });
      await waitFor(() => expect(expandToggle()).toHaveAttribute('aria-expanded', 'false'));
    });

    it.each([1, 2])('dismisses immediately on a %i-button outside press', async (button) => {
      const outside = await expandWithOutsideButton();
      // Middle/right presses emit auxclick/contextmenu, never click; Radix must dismiss at once.
      fireEvent.pointerDown(outside, { button, pointerType: 'mouse' });
      expect(expandToggle()).toHaveAttribute('aria-expanded', 'false');
    });

    it('does not dismiss when a click inside the preview follows an outside press', async () => {
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      const map = await findMap();
      await settleLayer();

      // Press the page background outside the dock, then click inside it: the dock click cannot be
      // part of the background press path, so the pending dismissal must not consume it.
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
      fireEvent.click(map, { detail: 1 });
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
    });

    it.each([
      ['a cancelled gesture', () => fireEvent.pointerCancel(document)],
      // macOS Ctrl+click reports button 0 and emits contextmenu without a click.
      ['a context menu', () => fireEvent.contextMenu(document)],
    ])('dismisses when a primary press ends in %s instead of a click', async (_case, end) => {
      const outside = await expandWithOutsideButton();
      fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' });
      end();
      await waitFor(() => expect(expandToggle()).toHaveAttribute('aria-expanded', 'false'));
    });

    it('ignores a keyboard-generated click left over from a press that never clicked', async () => {
      await expandWithOutsideButton();
      // Keyboard activation dispatches a detail-0 click with no pointer interaction. Because a click on
      // the background itself would dismiss, the stale waiter must reject it on the detail guard alone.
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
      fireEvent.click(document.body);
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
    });

    it('aborts a pending dismissal when the next press starts', async () => {
      await expandWithOutsideButton();
      // The second press lands inside the dock, so Radix opens no new waiter. Only the first waiter's
      // supersede abort can keep its click from dismissing the preview.
      fireEvent.pointerDown(document.body, { button: 0, pointerType: 'mouse' });
      fireEvent.pointerDown(await findMap(), { button: 0, pointerType: 'mouse' });
      fireEvent.click(document.body, { detail: 1 });
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
    });

    it('dismisses with Escape and returns focus to the preview toggle', async () => {
      renderWithNotices(<Panel />);
      fireEvent.click(expandToggle());
      await findMap();

      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(expandToggle()).toHaveFocus());
    });

    it('suspends hidden mobile dismissal and keeps the workbench’s state when returning to desktop', async () => {
      testState.preview = createPreview('pending-card-context', 'install');
      renderWithNotices(<><button type="button">Outside action</button><Panel /></>);
      await findMap();
      fireEvent.click(inspectorTab('inspector.details'));

      resizeViewport(640);
      const outside = screen.getByRole('button', { name: 'Outside action' });
      fireEvent.pointerDown(outside, { pointerType: 'mouse' });
      fireEvent.click(outside, { detail: 1 });
      const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      fireEvent(document, escape);
      expect(escape.defaultPrevented).toBe(false);

      resizeViewport(641);
      expect(collapseToggle()).toHaveAttribute('aria-expanded', 'true');
      expect(inspectorTab('inspector.details')).toHaveAttribute('aria-selected', 'true');
    });

    it('dismisses on an outside press again once back on desktop', async () => {
      testState.preview = createPreview('pending-card-context', 'install');
      renderWithNotices(<><button type="button">Outside action</button><Panel /></>);
      await findMap();
      resizeViewport(640);
      resizeViewport(641);
      await settleLayer();

      const outside = screen.getByRole('button', { name: 'Outside action' });
      fireEvent.pointerDown(outside, { button: 0, pointerType: 'mouse' });
      fireEvent.click(outside, { detail: 1 });
      await waitFor(() => expect(expandToggle()).toHaveAttribute('aria-expanded', 'false'));
    });

    it('keeps portaled controls inside the preview and dismisses the topmost layer first', async () => {
      function PreviewWithMenu() {
        const [expanded, setExpanded] = useState(true);
        return <PreviewPanelContent
          expanded={expanded}
          onExpandedChange={setExpanded}
          onViewRequest={() => undefined}
          preview={testState.preview!}
          viewRequest={null}
          applyAction={<Popover>
            <PopoverTrigger asChild><button type="button">Panel menu</button></PopoverTrigger>
            <PopoverContent><button type="button">Menu action</button></PopoverContent>
          </Popover>}
        />;
      }
      renderWithNotices(<PreviewWithMenu />);
      await findMap();
      fireEvent.click(await screen.findByRole('button', { name: 'Panel menu' }));
      const menuAction = await screen.findByRole('button', { name: 'Menu action' });
      fireEvent.pointerDown(menuAction, { pointerType: 'mouse' });
      fireEvent.click(menuAction);
      expect(collapseToggle()).toBeInTheDocument();

      fireEvent.keyDown(menuAction, { key: 'Escape' });
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Menu action' })).not.toBeInTheDocument());
      expect(collapseToggle()).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      await waitFor(() => expect(expandToggle()).toHaveFocus());
    });
  });

  describe('failure feedback', () => {
    it('preserves mobile failure feedback and its dismissal across viewport changes', () => {
      window.innerWidth = 390;
      const message = { kind: 'text', key: 'cardInvalid' } as const;
      testState.preview = {
        ...createPreview(),
        actionError: { code: 'card-invalid', category: 'input', retryable: false, stage: null, message },
      };
      renderWithNotices(<Panel />);
      const text = presentTestPreviewMessage(message, 'en');
      expect(screen.getByRole('alert')).toHaveTextContent(text);

      resizeViewport(1024);
      resizeViewport(390);
      expect(screen.getByRole('alert')).toHaveTextContent(text);
      fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(close));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      resizeViewport(1024);
      resizeViewport(390);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows one dismissible apply failure even when directory preview details are closed', async () => {
      const message = { kind: 'text', key: 'artifact.unavailable' } as const;
      const preview = createPreview();
      testState.preview = {
        ...preview,
        tavern: { ...preview.tavern, operation: { status: 'failed', action: 'prepare', message } },
      };
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      expect(expandToggle()).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByRole('alert')).toHaveTextContent(presentTestPreviewMessage(message, 'en'));
      fireEvent.click(expandToggle());
      await findMap();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      fireEvent.click(within(screen.getByRole('alertdialog', { hidden: true })).getByLabelText(close));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  describe('repair', () => {
    it.each([
      ['applied', 'adjusted_automatically'],
      ['unchanged', 'automatic_resolution_attempted_no_adjustable_content_found'],
    ] as const)('runs dependency repair from the dock header and reports an %s outcome', async (outcome, feedback) => {
      const preview = createPreview('resolution-incomplete');
      testState.preview = { ...preview, actions: { ...preview.actions, repair: vi.fn(async () => outcome) } };
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('resolve_automatically') }));

      expect(testState.preview.actions.repair).toHaveBeenCalledTimes(1);
      expect(await screen.findByText(t(feedback))).toBeInTheDocument();
    });

    it('clears the repair feedback after five seconds', async () => {
      const preview = createPreview('resolution-incomplete');
      testState.preview = { ...preview, actions: { ...preview.actions, repair: vi.fn(async () => 'applied' as const) } };
      render(<clock.Provider><ToastProvider><Panel /></ToastProvider></clock.Provider>);
      fireEvent.click(await screen.findByRole('button', { name: t('resolve_automatically') }));
      await screen.findByText(t('adjusted_automatically'));

      await clock.advance(4_999);
      expect(screen.getByText(t('adjusted_automatically'))).toBeInTheDocument();
      await clock.advance(1);
      expect(screen.queryByText(t('adjusted_automatically'))).not.toBeInTheDocument();
    });

    it('keeps one Auto-resolve in the frame once expanded, beside the Checks note’s own', async () => {
      testState.preview = createPreview('resolution-incomplete');
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('expand_preview') }));
      await findMap();
      await findVerdictPill();
      expect(frameRepair()).toBeEnabled();
      expect(within(inspector()).getAllByRole('button', { name: t('resolve_automatically') })).toHaveLength(1);
    });

    it('withdraws the last result when a newer repair fails', async () => {
      const preview = createPreview('resolution-incomplete');
      const repair = vi.fn<WorkshopPreviewContextValue['actions']['repair']>(async () => 'failed').mockResolvedValueOnce('applied');
      testState.preview = { ...preview, actions: { ...preview.actions, repair } };
      renderWithNotices(<Panel />);
      fireEvent.click(await screen.findByRole('button', { name: t('resolve_automatically') }));
      await screen.findByText(t('adjusted_automatically'));
      fireEvent.click(await screen.findByRole('button', { name: t('resolve_automatically') }));
      await waitFor(() => expect(screen.queryByText(t('adjusted_automatically'))).not.toBeInTheDocument());
    });

    it('hides the repair action when the verdict is already determined', async () => {
      const preview = createPreview();
      testState.preview = { ...preview, state: { ...preview.state, projection: invalidVerdictProjection() } };
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      // The frame's command pieces load with the dock; let them settle before looking for the action.
      await settleLayer();

      expect(screen.queryByRole('button', { name: t('resolve_automatically') })).not.toBeInTheDocument();
    });
  });

  describe('Tavern save', () => {
    it.each([
      ['preparing', tavern('verifying')],
      ['prepared', tavern('confirm_apply_to_sillytavern')],
    ] as const)('preserves a %s apply while expanding and collapsing the dock', async (status, action) => {
      const preview = createPreview();
      testState.preview = {
        ...preview,
        tavern: {
          bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true },
          snapshotAvailable: true,
          operation: status === 'prepared' ? { status, preview: PREPARED_PREVIEW } : { status },
        },
        state: {
          ...preview.state,
          projection: { ...preview.state.projection, capabilities: { repair: false, tavernApply: { mode: 'source-target' } } },
        },
      };
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      fireEvent.click(expandToggle());
      fireEvent.click(collapseToggle());

      expect(await screen.findByRole('button', { name: action })).toBeInTheDocument();
      expect(preview.actions.start).not.toHaveBeenCalled();
      expect(preview.actions.cancelTavernPrepared).not.toHaveBeenCalled();
      if (status === 'prepared') expect(screen.getByRole('dialog')).toHaveTextContent(tavern('diff.summary.none'));
    });

    it('starts a fresh embedded preview before capturing the current Tavern character', async () => {
      const preview = createPreview();
      testState.preview = {
        ...preview,
        tavern: { ...preview.tavern, bridge: { status: 'ready', releaseId: 'release-1', generation: 1, dismissible: true } },
        state: { ...preview.state, analysis: { status: 'no-verdict', verdict: null, reason: 'initializing' } },
      };
      const view = renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      expect(preview.actions.start).toHaveBeenCalledOnce();
      expect(preview.actions.captureTavernSnapshot).not.toHaveBeenCalled();

      testState.preview = { ...testState.preview, state: { ...testState.preview.state, analysis: preview.state.analysis } };
      view.rerender(<Panel />);
      expect(preview.actions.captureTavernSnapshot).toHaveBeenCalledOnce();
      expect(preview.actions.start).toHaveBeenCalledOnce();
    });

    it('keeps standalone previews available without activating Tavern capture', async () => {
      testState.embedMode = 'independent';
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });

      expect(expandToggle()).toBeEnabled();
      expect(screen.queryByRole('button', { name: tavern('apply_to_sillytavern') })).not.toBeInTheDocument();
      expect(testState.preview?.actions.activateTavernBridge).not.toHaveBeenCalled();
      expect(testState.preview?.actions.captureTavernSnapshot).not.toHaveBeenCalled();
    });
  });

  describe('Tavern card on screen', () => {
    const retired = (fields: Partial<WorkshopPreviewContextValue['tavern']>): WorkshopPreviewContextValue => {
      const preview = savablePreview();
      return { ...preview, tavern: { ...preview.tavern, snapshotAvailable: false, ...fields } };
    };

    it.each([
      ['a failed reread', {}, 'tavern.previous', 'tavern.previous.detail'],
      ['an ended session', { bridge: { status: 'invalidated', reason: 'closed', dismissible: true } }, 'tavern.expired', 'tavern.reopenPrevious'],
    ] as const)('says in the dock, closed and open, that the card is the previous preview after %s', async (_name, fields, title, detail) => {
      testState.preview = retired(fields);
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      const text = `${t(title)} · ${t(detail)}`;
      expect(within(dock()).getByText(text)).toBeVisible();
      fireEvent.click(expandToggle());
      await findMap();
      expect(within(dock()).getByText(text)).toBeVisible();
    });

    it('opens the dock on what a prepared save changes', async () => {
      testState.preview = prepared(savablePreview());
      renderWithNotices(<Panel />);
      await screen.findByRole('region', { name: t('preview') });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: tavern('review_changes') }));
      await findMap();
      expect(inspectorTab('inspector.adjustments')).toHaveAttribute('aria-selected', 'true');
      // The same request works again after the player looked elsewhere.
      fireEvent.click(inspectorTab('inspector.checks'));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: tavern('review_changes') }));
      expect(inspectorTab('inspector.adjustments')).toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('Tavern save on a phone', () => {
    const pageActions = async () => within(
      await screen.findByRole('toolbar', { name: translate(uiMessages, 'en', 'pageActions') }),
    );

    it('saves from the shell’s floating dock without opening the workbench', async () => {
      testState.preview = savablePreview();
      renderWithNotices(<MobilePanel />);
      const dockActions = await pageActions();
      // Phones save from the shell's floating dock, not the top bar.
      expect(within(screen.getByRole('banner')).queryByRole('button', { name: tavern('apply_to_sillytavern') })).not.toBeInTheDocument();
      fireEvent.click(dockActions.getByRole('button', { name: tavern('apply_to_sillytavern') }));

      expect(testState.preview.actions.prepareTavernApply).toHaveBeenCalledOnce();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(queryMap()).not.toBeInTheDocument();
      expect(await within(dock()).findByRole('button', { name: tavern('apply_to_sillytavern') })).toBeEnabled();
    });

    it('confirms a prepared save from the shell’s floating dock', async () => {
      const preview = prepared(savablePreview());
      testState.preview = preview;
      renderWithNotices(<MobilePanel />);
      fireEvent.click((await pageActions()).getByRole('button', { name: tavern('confirm_apply_to_sillytavern') }));

      expect(preview.actions.applyTavernPrepared).toHaveBeenCalledWith(PREPARED_PREVIEW.previewId);
      expect(preview.actions.start).not.toHaveBeenCalled();
    });

    it.each(['en', 'zh'] as const)('words the prepared save’s counts in %s', async (locale) => {
      testState.preview = prepared(savablePreview());
      renderWithNotices(<MobilePanel />);
      await pageActions();
      try {
        act(() => setClientLocale(locale));
        const counts = tavern('diff.summary.counts', { adjustments: 2, entries: 3 }, locale);
        expect(screen.getByRole('dialog')).toHaveTextContent(
          tavern('prepared.summary', { changes: counts }, locale),
        );
      } finally {
        act(() => setClientLocale('en'));
      }
    });
  });
});
